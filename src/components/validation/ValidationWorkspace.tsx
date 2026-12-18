"use client";

// Location: src/components/validation/ValidationWorkspace.tsx
//
// The Validator's workspace. The current video is a card on top of a stack
// (the Validator's queue): transcription (read-only), the video with the
// shared playback controls (PlaybackBar), and two buttons:
//   VALID      -> records the decision straight away.
//   NOT VALID  -> opens a reason box BELOW the card (the page scrolls to it);
//                 Submit stays disabled until a non-blank reason is typed.
// The card is sized to the window, so the video and both buttons are visible
// together without scrolling; only the reason box sits below the fold.
//
// After a successful decision the next pending task assigned to the logged-in
// Validator slides in as the next card (oldest assignment first), so the
// Validator works through the queue without going back to the list. When none
// is left a completion message is shown. A failed decision never moves on:
// the error is shown and the same video stays on screen.
//
// Deliberately shows no session / take / validity badges, IDs or technical
// metadata, and no translations / notes / tags. Everything comes from the
// Validator-scoped endpoints (/validator/tasks/...), which the server limits to
// tasks assigned to the caller.

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import PlaybackBar from "@/components/annotations/PlaybackBar";
import {
  ApiError,
  decideValidationTask,
  getMyValidationTask,
  listMyValidationTasks,
  takeVideoUrl,
  type ValidationDecision,
  type ValidatorTask,
} from "@/lib/api";
import {
  MAX_REASON_LENGTH,
  decisionNotice,
  normalizeReason,
  pickNextPending,
  reasonError,
} from "@/lib/validationFlow";
import styles from "./ValidationWorkspace.module.css";

type Phase =
  | { kind: "loading" }
  | { kind: "ready"; task: ValidatorTask }
  | { kind: "done" }
  | { kind: "error"; message: string; decisionSaved: boolean };

/** How many pending tasks to fetch when looking for the next one. */
const NEXT_LOOKAHEAD = 5;

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function ValidationWorkspace({
  initialTaskId,
  onClose,
}: {
  /** The task to open first. */
  initialTaskId: string;
  /** `changed` = at least one decision was recorded, so the list should refresh. */
  onClose: (changed: boolean) => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [pending, setPending] = useState<number | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  /** The decision failed because the task is gone / already decided: offer to move on. */
  const [staleTask, setStaleTask] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  /** The NOT VALID reason box (below the card) is open. */
  const [reasonOpen, setReasonOpen] = useState(false);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  // Synchronous guard against double clicks / Enter repeats: state updates are
  // async, so two quick clicks could both see submitting === false.
  const submittingRef = useRef(false);
  const changedRef = useRef(false);

  const task = phase.kind === "ready" ? phase.task : null;
  const isPending = task?.status === "ASSIGNED";

  // ---- loading ----

  /** Loads the next pending task (or the completion state). Throws on network/API errors. */
  const loadNext = useCallback(async (justDecidedId: string | null): Promise<boolean> => {
    const list = await listMyValidationTasks({
      status: "ASSIGNED",
      sort_by: "assigned_at",
      order: "asc",
      limit: NEXT_LOOKAHEAD,
    });
    const next = pickNextPending(list.items, justDecidedId);
    setPending(list.total);
    setReasonOpen(false);
    setPhase(next ? { kind: "ready", task: next } : { kind: "done" });
    // The new card starts at the top of the workspace.
    bodyRef.current?.scrollTo({ top: 0 });
    return next !== null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [first, list] = await Promise.all([
          getMyValidationTask(initialTaskId),
          listMyValidationTasks({ status: "ASSIGNED", limit: 1 }),
        ]);
        if (cancelled) return;
        setPending(list.total);
        setPhase({ kind: "ready", task: first });
      } catch (err) {
        if (cancelled) return;
        setPhase({
          kind: "error",
          message:
            err instanceof ApiError && err.status === 404
              ? "This video is no longer assigned to you."
              : errorMessage(err, "Couldn't load the video."),
          decisionSaved: false,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialTaskId]);

  // ---- page behaviour ----

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const close = useCallback(() => {
    if (submittingRef.current) return;
    onClose(changedRef.current);
  }, [onClose]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (reasonOpen) {
        if (!submittingRef.current) setReasonOpen(false);
      } else {
        close();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reasonOpen, close]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  // ---- playback ----

  const applyRate = useCallback(() => {
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    applyRate();
  }, [applyRate, task?.task_id]);

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => undefined);
    else v.pause();
  }

  function restart() {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = 0;
    void v.play().catch(() => undefined);
  }

  // ---- decisions ----

  async function decide(decision: ValidationDecision, reason: string | null): Promise<boolean> {
    if (!task || submittingRef.current) return false;
    // Belt and braces: NOT VALID never goes out without a reason (the backend refuses it too).
    if (decision === "INVALID" && !normalizeReason(reason ?? "")) return false;
    submittingRef.current = true;
    setSubmitting(true);
    setActionError(null);
    setStaleTask(false);
    try {
      try {
        await decideValidationTask(task.task_id, decision, reason);
      } catch (err) {
        // Not saved: stay on this video.
        if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
          setStaleTask(true);
          setActionError(
            err.status === 409
              ? "This video has already been decided, so your answer wasn't saved."
              : "This video is no longer assigned to you, so your answer wasn't saved."
          );
        } else {
          setActionError(errorMessage(err, "Couldn't save your decision. Please try again."));
        }
        return false;
      }
      changedRef.current = true;
      setDoneCount((n) => n + 1);
      try {
        const hasNext = await loadNext(task.task_id);
        setNotice(decisionNotice(decision, hasNext));
      } catch (err) {
        setReasonOpen(false);
        setPhase({
          kind: "error",
          message: `Your decision was saved, but the next video couldn't be loaded: ${errorMessage(err, "network error")}`,
          decisionSaved: true,
        });
      }
      return true;
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function goToNextPending() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setActionError(null);
    setStaleTask(false);
    try {
      await loadNext(task?.task_id ?? null);
    } catch (err) {
      setPhase({ kind: "error", message: errorMessage(err, "Couldn't load the next video."), decisionSaved: false });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function openReason() {
    if (submittingRef.current) return;
    setActionError(null);
    setReasonOpen(true);
  }

  // ---- render ----

  // Cards still waiting behind the current one (drawn as the stack under it).
  const behind = pending === null ? 0 : Math.max(0, pending - (isPending ? 1 : 0));

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Validate video">
      <div className={styles.shell}>
        <header className={styles.header}>
          <div>
            <span className={styles.headerTitle}>Validate video</span>
            {pending !== null && (
              <span className={styles.headerMeta}>
                {pending === 0 ? "Nothing left to validate" : `${pending} left in your queue`}
                {doneCount > 0 ? ` · ${doneCount} done this session` : ""}
              </span>
            )}
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={close}
            disabled={submitting}
            aria-label="Close"
            title="Close (Esc)"
          >
            ✕
          </button>
        </header>

        <div className={styles.body} ref={bodyRef}>
          {phase.kind === "loading" && (
            <div className={styles.centerState}>
              <p className={styles.stateText}>Loading…</p>
            </div>
          )}

          {phase.kind === "error" && (
            <div className={styles.centerState}>
              <p className={styles.errorText}>{phase.message}</p>
              <div className={styles.row}>
                <button type="button" className={styles.primaryButton} onClick={goToNextPending} disabled={submitting}>
                  {phase.decisionSaved ? "Try loading the next video" : "Go to next pending video"}
                </button>
                <button type="button" className={styles.secondaryButton} onClick={close} disabled={submitting}>
                  Back to my validations
                </button>
              </div>
            </div>
          )}

          {phase.kind === "done" && (
            <div className={styles.centerState}>
              {notice && (
                <div className={styles.notice} role="status">
                  {notice}
                </div>
              )}
              <p className={styles.doneTitle}>All done!</p>
              <p className={styles.stateText}>
                There are no more videos waiting for your validation
                {doneCount > 0 ? ` — you validated ${doneCount} this session.` : "."}
              </p>
              <button type="button" className={styles.primaryButton} onClick={close}>
                Back to my validations
              </button>
            </div>
          )}

          {task && (
            <>
              {/* Exactly the height of the workspace: video + buttons always fit on screen. */}
              <div className={styles.stage}>
                {notice && (
                  <div className={styles.notice} role="status">
                    {notice}
                  </div>
                )}

                <div
                  className={`${styles.stack} ${behind >= 1 ? styles.stackOne : ""} ${behind >= 2 ? styles.stackTwo : ""}`}
                >
                  {/* key: every task is a fresh card, which slides in. */}
                  <article key={task.task_id} className={styles.card} aria-label="Video to validate">
                    <div className={styles.transcription}>
                      <div className={styles.transcriptionLabel}>Transcription</div>
                      <p className={styles.transcriptionText}>{task.sentence || "—"}</p>
                    </div>

                    <div className={styles.videoBox}>
                      <video
                        ref={videoRef}
                        className={styles.video}
                        src={takeVideoUrl(task)}
                        controls
                        controlsList="nodownload"
                        onContextMenu={(e) => e.preventDefault()}
                        autoPlay
                        playsInline
                        preload="metadata"
                        crossOrigin="use-credentials"
                        loop={loop}
                        onLoadedMetadata={applyRate}
                      />
                    </div>
                    <PlaybackBar
                      rate={rate}
                      loop={loop}
                      onTogglePlay={togglePlay}
                      onRestart={restart}
                      onRateChange={setRate}
                      onLoopChange={setLoop}
                    />

                    {isPending ? (
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className={styles.validButton}
                          onClick={() => void decide("VALID", null)}
                          disabled={submitting}
                        >
                          {submitting && !reasonOpen ? "Saving…" : "✓ VALID"}
                        </button>
                        <button
                          type="button"
                          className={`${styles.invalidButton} ${reasonOpen ? styles.invalidButtonActive : ""}`}
                          onClick={openReason}
                          disabled={submitting}
                          aria-expanded={reasonOpen}
                          aria-controls="not-valid-panel"
                        >
                          ✕ NOT VALID
                        </button>
                      </div>
                    ) : (
                      <div className={styles.decided}>
                        {task.decision === "VALID" ? (
                          <span className={styles.decidedValid}>You marked this video as valid.</span>
                        ) : task.decision === "INVALID" ? (
                          <>
                            <span className={styles.decidedInvalid}>You marked this video as not valid.</span>
                            {task.invalid_reason && <p className={styles.decidedReason}>{task.invalid_reason}</p>}
                          </>
                        ) : (
                          <span className={styles.stateText}>This video is not waiting for a decision.</span>
                        )}
                        <button
                          type="button"
                          className={styles.primaryButton}
                          onClick={goToNextPending}
                          disabled={submitting}
                        >
                          Go to next pending video
                        </button>
                      </div>
                    )}

                    {actionError && !reasonOpen && (
                      <p className={styles.actionError} role="alert">
                        {actionError}
                      </p>
                    )}
                    {staleTask && !reasonOpen && (
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={goToNextPending}
                        disabled={submitting}
                      >
                        Go to next pending video
                      </button>
                    )}
                  </article>
                </div>
              </div>

              {reasonOpen && isPending && (
                <ReasonPanel
                  // Remounting per task clears the reason when the video changes.
                  key={task.task_id}
                  submitting={submitting}
                  serverError={actionError}
                  staleTask={staleTask}
                  onCancel={() => {
                    if (!submittingRef.current) setReasonOpen(false);
                  }}
                  onSubmit={(reason) => decide("INVALID", reason)}
                  onNextPending={goToNextPending}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The NOT VALID reason, below the card. Opening it scrolls it into view and
 * focuses the text box; Submit stays disabled until there is a non-blank reason.
 */
function ReasonPanel({
  submitting,
  serverError,
  staleTask,
  onCancel,
  onSubmit,
  onNextPending,
}: {
  submitting: boolean;
  serverError: string | null;
  staleTask: boolean;
  onCancel: () => void;
  onSubmit: (reason: string) => Promise<boolean>;
  onNextPending: () => void;
}) {
  const [reason, setReason] = useState("");
  const [attempted, setAttempted] = useState(false);
  const panelRef = useRef<HTMLFormElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const error = reasonError(reason);
  const length = reason.trim().length;

  useEffect(() => {
    textareaRef.current?.focus({ preventScroll: true });
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    panelRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "end" });
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAttempted(true);
    const value = normalizeReason(reason);
    if (error || !value) {
      textareaRef.current?.focus();
      return;
    }
    await onSubmit(value);
  }

  const shownError = attempted && error ? error : serverError;

  return (
    <form
      ref={panelRef}
      id="not-valid-panel"
      className={styles.reasonPanel}
      onSubmit={submit}
      noValidate
      aria-labelledby="not-valid-title"
    >
      <h2 id="not-valid-title" className={styles.reasonTitle}>
        Why is this video not valid?
      </h2>
      <label htmlFor="not-valid-reason" className={styles.label}>
        Reason <span aria-hidden="true">*</span>
        <span className={styles.srOnly}> (required)</span>
      </label>
      <textarea
        ref={textareaRef}
        id="not-valid-reason"
        className={styles.textarea}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Explain why this video is not valid (required)"
        required
        maxLength={MAX_REASON_LENGTH + 200}
        aria-invalid={attempted && error !== null}
        aria-describedby="not-valid-hint"
        disabled={submitting}
      />
      <div id="not-valid-hint" className={styles.hintRow}>
        <span className={styles.fieldError} role={shownError ? "alert" : undefined}>
          {shownError ?? (error ? "A reason is required before you can submit." : "")}
        </span>
        <span>
          {length}/{MAX_REASON_LENGTH}
        </span>
      </div>
      <div className={styles.reasonFooter}>
        {staleTask && (
          <button type="button" className={styles.secondaryButton} onClick={onNextPending} disabled={submitting}>
            Go to next pending video
          </button>
        )}
        <button type="button" className={styles.secondaryButton} onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
        <button
          type="submit"
          className={styles.dangerButton}
          disabled={submitting || error !== null}
          title={error ?? undefined}
        >
          {submitting ? "Submitting…" : "Submit as not valid"}
        </button>
      </div>
    </form>
  );
}
