"use client";

// Location: src/app/dashboard/videos/page.tsx
//
// Hierarchy shown on this page:
//   sentence (transcription)
//     └─ take (take_id)  -- Valid / Invalid, session badge, signer
//          └─ videos     -- one tile per camera angle, with its annotation status
//
// The modal is a review workspace for one video at a time:
//   - player with speed / loop controls, or all angles of the take side by side
//   - notes / tags / translations on the right, with one-click tag suggestions
//
// "Submit for validation" (POST /validation-tasks) sits next to it, and every
// take shows "Signer status" (the signer's own Valid / Invalid review of the
// take) while every video shows "Validator status" (the latest validation
// task's outcome).
// "Submit for annotation" (POST /videos/{id}/annotation-jobs) is available on
// every video tile and in the modal's side panel.
//
// Selecting videos for bulk actions:
//   - tick videos one by one (or a whole take), max 100
//   - "Select this page" ticks everything visible
//   - "Select all N videos in these results" selects every video the current
//     filters match (sentence text, validity, CSV file), across all pages. The
//     page sends the filters, not ids, and the server resolves them.
// The floating bar at the bottom (BulkDownloadBar) then offers "Download ZIP"
// and "Submit for annotation" (POST /videos/annotation-jobs/bulk) for the selection.
//
// Filters: sentence text, take validity, CSV file (= Record job, filtered on the
// server so paging stays correct) and annotation status (client-side, this page only).

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import styles from "./page.module.css";
import SelectCheckbox from "./SelectCheckbox";
import BulkDownloadBar, { type BulkMessage } from "./BulkDownloadBar";
import { useVideoSelection } from "./useVideoSelection";
import { AnnotateIcon, ValidateIcon } from "./ActionIcons";
import {
  searchTakeVideos,
  listVideoJobs,
  takeVideoUrl,
  addVideoNote,
  addVideoTags,
  addVideoTranslation,
  getTranslationKeys,
  getVideoCount,
  submitVideoForAnnotation,
  submitVideosForAnnotation,
  submitVideoForValidation,
  submitVideosForValidation,
  downloadTakeVideo,
  ApiError,
  type JobStatus,
  type VideoJob,
  type VideoAnnotationStatus,
  type VideoValidationStatus,
  type ValidationStatus,
  type TranscriptionGroup,
  type VideoTake,
  type TakeVideo,
  type VideoNote,
  type VideoTag,
  type Translation,
  type TranslationKey,
  type VideoCount,
  type VideoFilters,
  type ValidatorStatusFilter,
} from "@/lib/api";

type ValidityFilter = "all" | "valid" | "invalid";
type AnnotationFilter = "all" | "todo" | "done";

const VALIDITY_LABEL: Record<ValidityFilter, string> = {
  all: "All",
  valid: "Valid",
  invalid: "Invalid",
};

/** "Validator status" filter: "all" = no filter; the rest go to the API as-is. */
type ValidatorFilter = "all" | ValidatorStatusFilter;

const VALIDATOR_FILTER_LABEL: Record<ValidatorFilter, string> = {
  all: "All",
  valid: "Valid",
  invalid: "Invalid",
  pending: "Awaiting / in review",
  none: "Not validated",
};

const VALIDITY_TO_PARAM: Record<ValidityFilter, boolean | undefined> = {
  all: undefined,
  valid: true,
  invalid: false,
};

const ANNOTATION_LABEL: Record<AnnotationFilter, string> = {
  all: "Any video",
  todo: "Not annotated",
  done: "Annotated",
};

const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.5];

// Paging is over sentences, and each sentence can hold many takes.
const PAGE_SIZE = 5;

// Value of the CSV dropdown when no file is selected.
const ALL_CSV = "all";

// How long the bulk-submit result stays in the floating bar once nothing is selected.
const BULK_MESSAGE_MS = 6000;

function displayJobId(jobId: string): string {
  return `JOB-${jobId.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

function displaySessionId(sessionId: string): string {
  return `SES-${sessionId.replace(/-/g, "").slice(0, 4).toUpperCase()}`;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) return "—";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** A stable colour per session, so takes from the same session look alike at a glance. */
function sessionHue(sessionId: string): number {
  let h = 0;
  for (const ch of sessionId) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/**
 * A stable colour per tag name (case-insensitive), so "Blurry" is the same
 * colour on every video. FNV-1a spreads similar names ("camera1", "camera2")
 * far apart on the colour wheel, which a simple sum would not.
 */
function tagHue(name: string): number {
  let h = 2166136261;
  for (const ch of name.toLowerCase()) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % 360;
}

type Selection = ReturnType<typeof useVideoSelection>;

type VideoChange = (video: TakeVideo) => Partial<TakeVideo>;

/** One video together with the take and sentence it belongs to. */
type Entry = { group: TranscriptionGroup; take: VideoTake; video: TakeVideo };

/**
 * Everything the "Submit for annotation" buttons need, created once in the
 * page and handed down to the tiles and the modal. Whether a video has
 * already been submitted comes from the video itself (`video.annotation`,
 * which the API returns), so it survives a reload.
 *   submitting - requests currently in flight
 *   errors     - last error message per video
 */
type SubmitControl = {
  submitting: Set<string>;
  errors: Record<string, string>;
  onSubmit: (videoId: string) => void;
  /** Validation requests currently in flight. Errors share `errors`. */
  validating: Set<string>;
  onSubmitValidation: (videoId: string) => void;
};

function annotationCount(v: TakeVideo): number {
  return v.notes.length + v.tags.length + v.translations.length;
}

function flatten(groups: TranscriptionGroup[]): Entry[] {
  const out: Entry[] = [];
  for (const group of groups) {
    for (const take of group.takes) {
      for (const video of take.videos) out.push({ group, take, video });
    }
  }
  return out;
}

/**
 * Applies the "annotated / not annotated" filter to what is already loaded.
 * The video open in the modal is always kept, so annotating it doesn't make it
 * vanish from the page behind the viewer while you're still looking at it.
 */
function filterGroups(
  groups: TranscriptionGroup[],
  filter: AnnotationFilter,
  keepVideoId: string | null,
): TranscriptionGroup[] {
  if (filter === "all") return groups;
  const keep = (v: TakeVideo) =>
    v.video_id === keepVideoId || (filter === "todo" ? annotationCount(v) === 0 : annotationCount(v) > 0);
  return groups
    .map((g) => ({
      ...g,
      takes: g.takes.map((t) => ({ ...t, videos: t.videos.filter(keep) })).filter((t) => t.videos.length > 0),
    }))
    .filter((g) => g.takes.length > 0);
}

function submitErrorMessage(err: unknown, kind: "annotation" | "validation" = "annotation"): string {
  if (err instanceof ApiError && err.status === 403) {
    return `You need the ${kind === "annotation" ? "SubmitforAnnotation" : "SubmitforValidation"} permission to do this.`;
  }
  return err instanceof Error && err.message ? err.message : `Couldn't submit the video for ${kind}.`;
}

const ANNOTATION_STATUS_LABEL: Record<JobStatus, string> = {
  PENDING: "Pending",
  PROCESSING: "In progress",
  COMPLETED: "Completed",
  FAILED: "Failed",
};

const ANNOTATION_STATUS_CLASS: Record<JobStatus, string> = {
  PENDING: styles.annPending,
  PROCESSING: styles.annProcessing,
  COMPLETED: styles.annCompleted,
  FAILED: styles.annFailed,
};

/** An annotation job that is still open (the backend refuses a second one). */
function isActiveAnnotation(a: VideoAnnotationStatus | null | undefined): boolean {
  return !!a && (a.status === "PENDING" || a.status === "PROCESSING");
}

/** The video's latest annotation request as a status badge (null if it was never submitted). */
function AnnotationBadge({ video }: { video: TakeVideo }) {
  const { annotation } = video;
  if (!annotation) return null;
  const active = isActiveAnnotation(annotation);
  return (
    <span
      className={`${styles.annBadge} ${ANNOTATION_STATUS_CLASS[annotation.status]}`}
      title={
        `Submitted for annotation by ${annotation.raised_by_name} on ${formatDateTime(annotation.created_at)}` +
        (annotation.assigned_to_name ? ` · assigned to ${annotation.assigned_to_name}` : " · not assigned yet")
      }
    >
      {active ? "✓ Submitted for annotation" : "Last request"} · {ANNOTATION_STATUS_LABEL[annotation.status]}
    </span>
  );
}

/** The "Submit for annotation" button. */
function AnnotateButton({ video, submit }: { video: TakeVideo; submit: SubmitControl }) {
  const busy = submit.submitting.has(video.video_id);
  return (
    <button
      type="button"
      className={styles.submitButton}
      disabled={busy}
      onClick={() => submit.onSubmit(video.video_id)}
      title="Raise an annotation task for this video"
    >
      <AnnotateIcon />
      {busy ? "Submitting…" : video.annotation ? "Submit for annotation again" : "Submit for annotation"}
    </button>
  );
}

/**
 * Both submit actions, side by side (bottom right of a tile, and the
 * viewer's panel heading):
 *  - annotation: an open request (pending / in progress) shows its status
 *    badge in place of the button; after a finished one (completed / failed)
 *    the button offers to submit again, with the last request's badge above
 *  - validation: see ValidateAction (hidden while a validation task is open)
 */
function SubmitActions({ video, submit }: { video: TakeVideo; submit: SubmitControl }) {
  const active = isActiveAnnotation(video.annotation);
  return (
    <>
      {!active && <AnnotationBadge video={video} />}
      <div className={styles.submitRow}>
        {active ? <AnnotationBadge video={video} /> : <AnnotateButton video={video} submit={submit} />}
        <ValidateAction video={video} submit={submit} />
      </div>
    </>
  );
}

/** "Signer: <name>" -- who signed the take; the tooltip adds their details. */
function SignerBadge({ signer }: { signer: VideoTake["signer"] }) {
  const details = `${signer.age} · ${signer.gender === "MALE" ? "Male" : "Female"}${signer.is_deaf ? " · Deaf" : ""}`;
  return (
    <span className={`${styles.badge} ${styles.badgeSigner}`} title={`Signer: ${signer.name} (${details})`}>
      <span className={styles.badgeLabel}>Signer:</span> {signer.name}
    </span>
  );
}

/** "Signer status: Valid / Invalid" -- the signer's own review of the take. */
function SignerStatusBadge({ valid }: { valid: boolean }) {
  return (
    <span
      className={`${styles.badge} ${valid ? styles.badgeValid : styles.badgeInvalid}`}
      title="Set by the signer when reviewing this take"
    >
      <span className={styles.badgeLabel}>Signer status:</span> {valid ? "Valid" : "Invalid"}
    </span>
  );
}

const VALIDATOR_STATUS: Record<ValidationStatus, { text: string; className: string }> = {
  PENDING_ASSIGNMENT: { text: "Awaiting validator", className: styles.annPending },
  ASSIGNED: { text: "In review", className: styles.annProcessing },
  VALIDATED: { text: "Valid", className: styles.badgeValid },
  REJECTED: { text: "Invalid", className: styles.badgeInvalid },
};

/** A validation task that is still open (the backend refuses a second one). */
function isOpenValidation(v: VideoValidationStatus | null | undefined): boolean {
  return !!v && (v.status === "PENDING_ASSIGNMENT" || v.status === "ASSIGNED");
}

function validationTitle(v: VideoValidationStatus): string {
  const parts = [`Submitted for validation by ${v.submitted_by_name} on ${formatDateTime(v.created_at)}`];
  parts.push(v.assigned_to_name ? `validator: ${v.assigned_to_name}` : "no validator assigned yet");
  if (v.decided_at) parts.push(`decided ${formatDateTime(v.decided_at)}`);
  if (v.invalid_reason) parts.push(`reason: ${v.invalid_reason}`);
  return parts.join(" · ");
}

/**
 * "Validator status: ..." -- the outcome of the video's latest validation task:
 * Valid / Invalid once decided, Awaiting validator / In review while open,
 * Not validated when it was never submitted.
 */
function ValidatorStatusBadge({ video }: { video: TakeVideo }) {
  const v = video.validation;
  const s = v ? VALIDATOR_STATUS[v.status] : null;
  return (
    <span
      className={`${styles.badge} ${s ? s.className : styles.badgeNeutral}`}
      title={v ? validationTitle(v) : "Not submitted for validation yet"}
    >
      <span className={styles.badgeLabel}>Validator status:</span> {s ? s.text : "Not validated"}
    </span>
  );
}

function validatorStatusText(video: TakeVideo): string {
  return video.validation ? VALIDATOR_STATUS[video.validation.status].text : "Not validated";
}

/**
 * Validator status for a whole take, shown next to its Signer status.
 * Validators decide per video (camera angle); with one video, or when all of
 * the take's videos agree, that status is shown. Otherwise it reads "Mixed"
 * and the tooltip lists each angle.
 */
function TakeValidatorStatusBadge({ take }: { take: VideoTake }) {
  if (take.videos.length === 0) return null;
  if (take.videos.length === 1) return <ValidatorStatusBadge video={take.videos[0]} />;
  const texts = take.videos.map(validatorStatusText);
  if (texts.every((t) => t === texts[0])) return <ValidatorStatusBadge video={take.videos[0]} />;
  return (
    <span
      className={`${styles.badge} ${styles.badgeNeutral}`}
      title={take.videos.map((v, i) => `${v.angle}: ${texts[i]}`).join(" · ")}
    >
      <span className={styles.badgeLabel}>Validator status:</span> Mixed
    </span>
  );
}

/**
 * The "Submit for validation" button. Hidden while a validation task is open
 * (the Validator status badge already says it's waiting); after a decision it
 * offers to submit the video again.
 */
function ValidateAction({ video, submit }: { video: TakeVideo; submit: SubmitControl }) {
  if (isOpenValidation(video.validation)) return null;
  const busy = submit.validating.has(video.video_id);
  return (
    <button
      type="button"
      className={`${styles.submitButton} ${styles.validateButton}`}
      disabled={busy}
      onClick={() => submit.onSubmitValidation(video.video_id)}
      title="Raise a validation task for this video"
    >
      <ValidateIcon />
      {busy ? "Submitting…" : video.validation ? "Submit for validation again" : "Submit for validation"}
    </button>
  );
}

/** File name (without extension) used when the server doesn't send one. */
function downloadName(take: VideoTake, video: TakeVideo): string {
  return `take${take.take_number}_${video.angle}_${video.video_id.slice(0, 8)}`.replace(/[^\w.-]+/g, "_");
}

/**
 * Downloads one video's file. Keeps its own busy / error state. The button is
 * only busy for the quick preflight check; after that the browser's own
 * download manager takes over and shows the progress.
 *   large   - the bigger size at the top right of a video row (matches the submit buttons)
 *   inBar   - placed in the modal's playback bar (pushed to the far right)
 */
function DownloadButton({
  take,
  video,
  large = false,
  inBar = false,
}: {
  take: VideoTake;
  video: TakeVideo;
  large?: boolean;
  inBar?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await downloadTakeVideo(video, downloadName(take, video));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't download the video.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={`${styles.downloadButton} ${large ? styles.downloadButtonLarge : ""} ${inBar ? styles.downloadButtonBar : ""}`}
        disabled={busy}
        onClick={() => void download()}
        title={`Download the ${video.angle} video`}
      >
        {busy ? (
          <span className={styles.downloadSpinner} aria-hidden="true" />
        ) : (
          <svg
            className={styles.downloadIcon}
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M8 2v8.5M4.5 7.5 8 11l3.5-3.5M2.5 13.5h11" />
          </svg>
        )}
        {busy ? "Starting…" : "Download"}
      </button>
      {error && <p className={styles.downloadError}>{error}</p>}
    </>
  );
}

/**
 * The row above the results with the select-all controls:
 *  - "Select this page": ticks every video that is visible
 *  - "Select all N videos in these results": every video the current filters
 *    match, on every page (the server resolves the filters)
 * Once "all results" is on, it shows that instead, with a link to clear it.
 */
function SelectionToolbar({
  selection,
  visibleIds,
  matchCount,
  matchFilters,
  annotationFiltered,
}: {
  selection: Selection;
  visibleIds: string[];
  matchCount: VideoCount | null;
  matchFilters: VideoFilters;
  annotationFiltered: boolean;
}) {
  if (selection.matching) {
    const n = selection.matching.count;
    return (
      <div className={styles.selectBar}>
        <span>
          All <strong>{n}</strong> video{n === 1 ? "" : "s"} in these results {n === 1 ? "is" : "are"} selected.
        </span>
        <button type="button" className={styles.selectLink} onClick={() => selection.clear()}>
          Clear selection
        </button>
      </div>
    );
  }

  const { all, some } = selection.groupState(visibleIds);
  const total = matchCount?.video_count ?? 0;
  const tooMany = !!matchCount && total > matchCount.max_selectable;
  // Only offer it when there is more than what is already visible.
  const offerAll = !!matchCount && total > visibleIds.length;

  return (
    <div className={styles.selectBar}>
      <label className={styles.selectAllLabel}>
        <SelectCheckbox
          checked={all}
          indeterminate={some}
          onChange={() => selection.setMany(visibleIds, !all)}
          label="Select all videos on this page"
        />
        Select this page ({visibleIds.length})
      </label>

      {offerAll && matchCount && (
        <>
          <button
            type="button"
            className={styles.selectLink}
            disabled={tooMany || annotationFiltered}
            onClick={() => selection.selectAllMatching(matchFilters, total)}
          >
            Select all {total} videos in these results
          </button>
          {tooMany && (
            <span className={styles.selectHint}>
              Too many to select at once (max {matchCount.max_selectable}). Narrow the filters.
            </span>
          )}
          {!tooMany && annotationFiltered && (
            <span className={styles.selectHint}>Set the annotation filter to “Any video” to select everything.</span>
          )}
        </>
      )}
    </div>
  );
}

export default function VideosPage() {
  // Raw text box value vs. the debounced term actually sent to the API.
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [validity, setValidity] = useState<ValidityFilter>("all");
  const [validatorFilter, setValidatorFilter] = useState<ValidatorFilter>("all");
  const [annotation, setAnnotation] = useState<AnnotationFilter>("all");
  const [skip, setSkip] = useState(0);

  // CSV file filter: the selected file's job_id (or ALL_CSV), plus the list for the dropdown.
  const [jobId, setJobId] = useState<string>(ALL_CSV);
  const [csvFiles, setCsvFiles] = useState<VideoJob[]>([]);

  const [groups, setGroups] = useState<TranscriptionGroup[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The video open in the modal (null = closed). Only the id is kept; the modal
  // reads live data from `groups`, so a note added there shows up immediately.
  const [openId, setOpenId] = useState<string | null>(null);

  // "Submit for annotation" state, shared by the tiles and the modal.
  // Bumped to re-run the search (e.g. after a 409, or after a select-all submit,
  // to pick up the new requests' status).
  const [reloadKey, setReloadKey] = useState(0);
  const [submitting, setSubmitting] = useState<Set<string>>(new Set());
  const [submitErrors, setSubmitErrors] = useState<Record<string, string>>({});
  const [validating, setValidating] = useState<Set<string>>(new Set());

  // Bulk "Submit for annotation" (button lives in the floating BulkDownloadBar).
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkValidationBusy, setBulkValidationBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<BulkMessage | null>(null);

  // Load the CSV files once, for the dropdown.
  useEffect(() => {
    let cancelled = false;
    listVideoJobs()
      .then((rows) => {
        if (!cancelled) setCsvFiles(rows);
      })
      .catch(() => {
        if (!cancelled) setCsvFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounce the search box into searchTerm (and go back to page 1).
  useEffect(() => {
    const handle = setTimeout(() => {
      setSearchTerm(searchInput.trim());
      setSkip(0);
    }, 350);
    return () => clearTimeout(handle);
  }, [searchInput]);

  // Refetch whenever the term, validity, CSV file or page changes. `cancelled` stops a
  // slow earlier request from overwriting a newer one's results.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    searchTakeVideos({
      q: searchTerm || undefined,
      isValid: VALIDITY_TO_PARAM[validity],
      validatorStatus: validatorFilter === "all" ? undefined : validatorFilter,
      jobId: jobId === ALL_CSV ? undefined : jobId,
      skip,
      limit: PAGE_SIZE,
    })
      .then((res) => {
        if (cancelled) return;
        setGroups(res.items);
        setTotal(res.total);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : "Couldn't load videos.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [searchTerm, validity, validatorFilter, jobId, skip, reloadKey]);

  // Let the bulk-submit result disappear by itself after a few seconds.
  useEffect(() => {
    if (!bulkMessage) return;
    const handle = setTimeout(() => setBulkMessage(null), BULK_MESSAGE_MS);
    return () => clearTimeout(handle);
  }, [bulkMessage]);

  function handleValidityChange(next: ValidityFilter) {
    if (next === validity) return;
    setValidity(next);
    setSkip(0);
  }

  function handleValidatorFilterChange(next: ValidatorFilter) {
    if (next === validatorFilter) return;
    setValidatorFilter(next);
    setSkip(0);
  }

  function handleJobChange(next: string) {
    if (next === jobId) return;
    setJobId(next);
    setSkip(0);
    setOpenId(null);
  }

  // ---- Local updates after a successful add, so the UI changes without a refetch ----

  function updateVideo(videoId: string, change: VideoChange) {
    setGroups(
      (prev) =>
        prev &&
        prev.map((g) => ({
          ...g,
          takes: g.takes.map((t) => ({
            ...t,
            videos: t.videos.map((v) => (v.video_id === videoId ? { ...v, ...change(v) } : v)),
          })),
        })),
    );
  }

  function handleTranslationAdded(videoId: string, translation: Translation) {
    updateVideo(videoId, (v) => ({
      translations: [...v.translations, translation].sort((a, b) => a.key.localeCompare(b.key)),
    }));
  }

  // ---- Submit for annotation ----

  function clearSubmitError(videoId: string) {
    setSubmitErrors((prev) => {
      const rest = { ...prev };
      delete rest[videoId];
      return rest;
    });
  }

  async function handleSubmitForAnnotation(videoId: string) {
    if (submitting.has(videoId)) return;

    setSubmitting((prev) => new Set(prev).add(videoId));
    clearSubmitError(videoId);

    try {
      const job = await submitVideoForAnnotation(videoId);
      // Show the new request on the video straight away.
      updateVideo(videoId, () => ({
        annotation: {
          job_id: job.job_id,
          status: job.status,
          created_at: job.created_at,
          raised_by_name: job.raised_by_name,
          assigned_to_name: job.assigned_to_name,
        },
      }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Someone already raised an open request for this video: reload to show it.
        setReloadKey((k) => k + 1);
      } else {
        setSubmitErrors((prev) => ({ ...prev, [videoId]: submitErrorMessage(err) }));
      }
    } finally {
      setSubmitting((prev) => {
        const next = new Set(prev);
        next.delete(videoId);
        return next;
      });
    }
  }

  // ---- Submit for validation ----

  async function handleSubmitForValidation(videoId: string) {
    if (validating.has(videoId)) return;

    setValidating((prev) => new Set(prev).add(videoId));
    clearSubmitError(videoId);

    try {
      const task = await submitVideoForValidation(videoId);
      // Show the new task on the video straight away.
      updateVideo(videoId, () => ({
        validation: {
          task_id: task.task_id,
          status: task.status,
          created_at: task.submitted_at,
          submitted_by_name: task.submitted_by_name ?? "you",
          assigned_to_name: task.assigned_to_name,
          decided_at: null,
          invalid_reason: null,
        },
      }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Already waiting for validation (someone else submitted it): reload to show it.
        setReloadKey((k) => k + 1);
      } else {
        setSubmitErrors((prev) => ({ ...prev, [videoId]: submitErrorMessage(err, "validation") }));
      }
    } finally {
      setValidating((prev) => {
        const next = new Set(prev);
        next.delete(videoId);
        return next;
      });
    }
  }

  const submitControl: SubmitControl = {
    submitting,
    errors: submitErrors,
    onSubmit: (id) => void handleSubmitForAnnotation(id),
    validating,
    onSubmitValidation: (id) => void handleSubmitForValidation(id),
  };

  // ---- Derived data ----

  const allEntries = useMemo(() => flatten(groups ?? []), [groups]);
  const visibleGroups = useMemo(
    () => filterGroups(groups ?? [], annotation, openId),
    [groups, annotation, openId],
  );
  const navList = useMemo(() => flatten(visibleGroups), [visibleGroups]);
  const visibleIds = useMemo(() => navList.map((e) => e.video.video_id), [navList]);

  // Selected videos for bulk download / bulk submit. Lives here so it survives paging.
  // It needs the visible ids so unticking one video during "select all results" can
  // fall back to "this page minus that video".
  const selection = useVideoSelection(visibleIds);

  // The filters that define "all results": the same ones the search request uses.
  const matchFilters = useMemo<VideoFilters>(
    () => ({
      q: searchTerm || undefined,
      is_valid: VALIDITY_TO_PARAM[validity],
      validator_status: validatorFilter === "all" ? undefined : validatorFilter,
      job_id: jobId === ALL_CSV ? undefined : jobId,
    }),
    [searchTerm, validity, validatorFilter, jobId],
  );

  // How many VIDEOS (not sentences) those filters match, for "Select all N videos".
  const [matchCount, setMatchCount] = useState<VideoCount | null>(null);
  useEffect(() => {
    let cancelled = false;
    setMatchCount(null);
    getVideoCount(matchFilters)
      .then((c) => {
        if (!cancelled) setMatchCount(c);
      })
      .catch(() => {
        if (!cancelled) setMatchCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [matchFilters]);

  // "All results" stops meaning the same thing once the filters change, so drop it.
  const { clearMatching } = selection;
  useEffect(() => {
    clearMatching();
  }, [matchFilters, annotation, clearMatching]);

  // ---- Bulk submit for annotation ----

  async function handleBulkSubmit() {
    const matching = selection.matching;
    const ids = selection.ids;
    if ((!matching && ids.length === 0) || bulkBusy) return;

    setBulkBusy(true);
    setBulkMessage(null);
    try {
      const res = await submitVideosForAnnotation(matching ? { filters: matching.filters } : { videoIds: ids });

      if (matching) {
        // Could be thousands of videos: just reload this page to pick up the new statuses.
        setReloadKey((k) => k + 1);
      } else {
        // Show the new / existing requests on the videos that are on this page.
        for (const item of res.items) {
          if (item.annotation) {
            const ann = item.annotation;
            updateVideo(item.video_id, () => ({ annotation: ann }));
          }
        }
      }

      const parts = [`${res.created} submitted`];
      if (res.skipped_active > 0) parts.push(`${res.skipped_active} already in progress`);
      if (res.not_found > 0) parts.push(`${res.not_found} not found`);
      setBulkMessage({ kind: "ok", text: parts.join(" · ") });
      selection.clear();
    } catch (err) {
      setBulkMessage({ kind: "error", text: submitErrorMessage(err) });
    } finally {
      setBulkBusy(false);
    }
  }

  // ---- Bulk submit for validation ----

  async function handleBulkValidationSubmit() {
    const matching = selection.matching;
    const ids = selection.ids;
    if ((!matching && ids.length === 0) || bulkValidationBusy) return;

    setBulkValidationBusy(true);
    setBulkMessage(null);
    try {
      const res = await submitVideosForValidation(matching ? { filters: matching.filters } : { videoIds: ids });
      // Reload this page so every video shows its new Validator status.
      setReloadKey((k) => k + 1);

      const parts = [`${res.created} submitted for validation`];
      if (res.skipped_open > 0) parts.push(`${res.skipped_open} already waiting for validation`);
      if (res.not_found > 0) parts.push(`${res.not_found} not found`);
      setBulkMessage({ kind: "ok", text: parts.join(" · ") });
      selection.clear();
    } catch (err) {
      setBulkMessage({ kind: "error", text: submitErrorMessage(err, "validation") });
    } finally {
      setBulkValidationBusy(false);
    }
  }

  const openEntry = openId ? allEntries.find((e) => e.video.video_id === openId) : undefined;

  // Annotation progress per sentence, from the unfiltered data so it stays honest under a filter.
  const progressByTranscription = useMemo(() => {
    const map = new Map<string, { done: number; total: number }>();
    for (const e of allEntries) {
      const id = e.group.transcription.transcription_id;
      const p = map.get(id) ?? { done: 0, total: 0 };
      p.total += 1;
      if (annotationCount(e.video) > 0) p.done += 1;
      map.set(id, p);
    }
    return map;
  }, [allEntries]);

  const videosOnPage = allEntries.length;
  const todoOnPage = allEntries.filter((e) => annotationCount(e.video) === 0).length;

  // Tags already used on this page, most common first: one-click suggestions in the modal.
  const tagSuggestions = useMemo(() => {
    const counts = new Map<string, { name: string; n: number }>();
    for (const e of allEntries) {
      for (const t of e.video.tags) {
        const k = t.name.toLowerCase();
        const cur = counts.get(k);
        if (cur) cur.n += 1;
        else counts.set(k, { name: t.name, n: 1 });
      }
    }
    return [...counts.values()].sort((a, b) => b.n - a.n).map((c) => c.name);
  }, [allEntries]);

  const rangeStart = total === 0 ? 0 : skip + 1;
  const rangeEnd = Math.min(skip + PAGE_SIZE, total);
  const hasPrev = skip > 0;
  const hasNext = skip + PAGE_SIZE < total;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>Videos</h1>
        <p className={styles.subtitle}>
          Search by sentence text or pick a CSV file, then open a video to review it. Tick videos, or use “Select all”
          to pick everything in the results, then submit them for annotation or validation, or download them. Inside the
          viewer use Space to play or pause, and add notes, tags and translations on the right.
        </p>
      </div>

      <div className={styles.controls}>
        <input
          type="text"
          placeholder="Search by sentence text…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className={styles.searchInput}
        />
        <div className={styles.selectWrap}>
          <select
            className={styles.select}
            value={jobId}
            onChange={(e) => handleJobChange(e.target.value)}
            aria-label="Filter by CSV file"
          >
            <option value={ALL_CSV}>All CSV files</option>
            {csvFiles.map((f) => (
              <option key={f.job_id} value={f.job_id}>
                {f.filename} · {displayJobId(f.job_id)}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.filterGroup}>
          <span className={styles.filterLabel} id="signer-status-filter">
            Signer status
          </span>
          <div className={styles.segmented} role="group" aria-labelledby="signer-status-filter">
            {(Object.keys(VALIDITY_LABEL) as ValidityFilter[]).map((v) => (
              <button
                key={v}
                type="button"
                className={`${styles.segmentButton} ${validity === v ? styles.segmentButtonActive : ""}`}
                onClick={() => handleValidityChange(v)}
              >
                {VALIDITY_LABEL[v]}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.filterGroup}>
          <label className={styles.filterLabel} htmlFor="validator-status-filter">
            Validator status
          </label>
          <div className={styles.selectWrap}>
            <select
              id="validator-status-filter"
              className={styles.select}
              value={validatorFilter}
              onChange={(e) => handleValidatorFilterChange(e.target.value as ValidatorFilter)}
            >
              {(Object.keys(VALIDATOR_FILTER_LABEL) as ValidatorFilter[]).map((v) => (
                <option key={v} value={v}>
                  {VALIDATOR_FILTER_LABEL[v]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className={styles.segmented} aria-label="Annotation status (this page)">
          {(Object.keys(ANNOTATION_LABEL) as AnnotationFilter[]).map((a) => (
            <button
              key={a}
              type="button"
              className={`${styles.segmentButton} ${annotation === a ? styles.segmentButtonActive : ""}`}
              onClick={() => setAnnotation(a)}
            >
              {ANNOTATION_LABEL[a]}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p className={styles.errorText}>{error}</p>
      ) : loading && groups === null ? (
        <p className={styles.stateText}>Loading videos…</p>
      ) : !groups || groups.length === 0 ? (
        <p className={styles.stateText}>
          {searchTerm
            ? `No takes found for "${searchTerm}".`
            : jobId !== ALL_CSV
              ? "No recorded takes found for this CSV file."
              : "No recorded takes found."}
        </p>
      ) : (
        <>
          <p className={styles.resultCount}>
            {total} sentence{total === 1 ? "" : "s"} found
            {matchCount ? ` · ${matchCount.video_count} video${matchCount.video_count === 1 ? "" : "s"} in total` : ""}{" "}
            · {videosOnPage} video{videosOnPage === 1 ? "" : "s"} on this page ·{" "}
            <span className={todoOnPage > 0 ? styles.todoText : undefined}>{todoOnPage} not annotated yet</span>
          </p>

          {visibleGroups.length > 0 && (
            <SelectionToolbar
              selection={selection}
              visibleIds={visibleIds}
              matchCount={matchCount}
              matchFilters={matchFilters}
              annotationFiltered={annotation !== "all"}
            />
          )}

          {visibleGroups.length === 0 ? (
            <p className={styles.stateText}>
              {annotation === "todo"
                ? "Every video on this page already has annotations. 🎉"
                : "No annotated videos on this page."}
            </p>
          ) : (
            <div className={`${styles.groups} ${loading ? styles.groupsLoading : ""}`}>
              {visibleGroups.map((group) => (
                <SentenceGroup
                  key={group.transcription.transcription_id}
                  group={group}
                  progress={progressByTranscription.get(group.transcription.transcription_id)}
                  submit={submitControl}
                  selection={selection}
                  onOpenVideo={(video) => setOpenId(video.video_id)}
                />
              ))}
            </div>
          )}

          <div className={styles.pagination}>
            <span className={styles.paginationInfo}>
              Showing {rangeStart}–{rangeEnd} of {total}
            </span>
            <div className={styles.paginationButtons}>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={!hasPrev || loading}
                onClick={() => setSkip(Math.max(0, skip - PAGE_SIZE))}
              >
                Previous
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={!hasNext || loading}
                onClick={() => setSkip(skip + PAGE_SIZE)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      {/* Floating bar: Download ZIP + Submit for annotation / validation for every selected video. */}
      <BulkDownloadBar
        videoIds={selection.ids}
        matching={selection.matching}
        onClear={selection.clear}
        onSubmitForAnnotation={() => void handleBulkSubmit()}
        submitBusy={bulkBusy}
        onSubmitForValidation={() => void handleBulkValidationSubmit()}
        validationBusy={bulkValidationBusy}
        message={bulkMessage}
        onDismissMessage={() => setBulkMessage(null)}
      />

      {openEntry && (
        <ReviewModal
          entry={openEntry}
          tagSuggestions={tagSuggestions}
          submit={submitControl}
          onSelect={setOpenId}
          onVideoChange={updateVideo}
          onTranslationAdded={handleTranslationAdded}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

/** Level 1: one sentence, with all of its takes underneath. */
function SentenceGroup({
  group,
  progress,
  submit,
  selection,
  onOpenVideo,
}: {
  group: TranscriptionGroup;
  progress: { done: number; total: number } | undefined;
  submit: SubmitControl;
  selection: Selection;
  onOpenVideo: (video: TakeVideo) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const { transcription, job } = group;
  const complete = progress ? progress.total > 0 && progress.done === progress.total : false;

  return (
    <section className={styles.group}>
      <header className={styles.groupHeader}>
        <div className={styles.groupHeaderMain}>
          <div className={styles.sentence}>{transcription.text}</div>
          <div className={styles.groupMeta}>
            <span className={styles.mono}>{displayJobId(job.job_id)}</span> · {job.filename} · {job.requestor_name} · #
            {transcription.row_number ?? "—"} · needs {transcription.required_signer_count} signer
            {transcription.required_signer_count === 1 ? "" : "s"}
          </div>
        </div>
        <div className={styles.groupHeaderSide}>
          <span className={styles.countText}>
            {group.take_count} take{group.take_count === 1 ? "" : "s"} · {group.valid_take_count} valid
          </span>
          {progress && (
            <span className={`${styles.progressText} ${complete ? styles.progressDone : ""}`}>
              {progress.done}/{progress.total} videos annotated
            </span>
          )}
          <button type="button" className={styles.collapseButton} onClick={() => setCollapsed((c) => !c)}>
            {collapsed ? "Show takes" : "Hide takes"}
          </button>
        </div>
      </header>

      {!collapsed && (
        <div className={styles.takes}>
          {group.takes.map((take) => (
            <TakeRow key={take.take_id} take={take} submit={submit} selection={selection} onOpenVideo={onOpenVideo} />
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * The session a take was recorded in, as a coloured badge. Take numbers restart
 * in every session, so "Take 1" can appear several times for one sentence; the
 * badge (same colour = same session) is what tells those takes apart.
 */
function SessionBadge({ take }: { take: VideoTake }) {
  const { session } = take;
  return (
    <span
      className={styles.sessionBadge}
      style={{ "--hue": sessionHue(session.session_id) } as CSSProperties}
      title={`Session ${displaySessionId(session.session_id)} · ${formatDateTime(session.session_datetime)} · recorded by ${session.recorder_name}`}
    >
      {displaySessionId(session.session_id)}
    </span>
  );
}

/** Level 2: one take, with a tile for each of its camera angles. */
function TakeRow({
  take,
  submit,
  selection,
  onOpenVideo,
}: {
  take: VideoTake;
  submit: SubmitControl;
  selection: Selection;
  onOpenVideo: (video: TakeVideo) => void;
}) {
  const videoIds = take.videos.map((v) => v.video_id);
  const { all, some } = selection.groupState(videoIds);

  return (
    <div className={`${styles.take} ${take.is_valid ? "" : styles.takeInvalid}`}>
      <div className={styles.takeHeader}>
        {videoIds.length > 0 && (
          <SelectCheckbox
            checked={all}
            indeterminate={some}
            onChange={() => selection.setMany(videoIds, !all)}
            label={`Select all videos in take ${take.take_number}`}
          />
        )}
        <span className={styles.takeTitle}>Take {take.take_number}</span>
        <SignerBadge signer={take.signer} />
        <SignerStatusBadge valid={take.is_valid} />
        <TakeValidatorStatusBadge take={take} />
        <SessionBadge take={take} />
        <span className={styles.takeMeta}>{formatDateTime(take.created_at)}</span>
      </div>

      {take.videos.length === 0 ? (
        <p className={styles.noVideos}>No videos for this take.</p>
      ) : (
        <div className={styles.tiles}>
          {take.videos.map((v) => (
            <VideoTile key={v.video_id} take={take} video={v} submit={submit} selection={selection} onOpen={() => onOpenVideo(v)} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A thumbnail that only loads its video once it scrolls near the viewport.
 * A page can hold dozens of videos, and loading all of them up front is slow.
 */
function LazyThumb({ src }: { src: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || show) return;
    if (typeof IntersectionObserver === "undefined") {
      setShow(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShow(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [show]);

  return (
    <div ref={ref} className={styles.thumbWrap}>
      {show && (
        <video
          className={styles.thumb}
          // "#t=0.1" asks the browser to show a frame instead of a black box.
          src={`${src}#t=0.1`}
          preload="metadata"
          muted
          playsInline
          crossOrigin="use-credentials"
          tabIndex={-1}
        />
      )}
    </div>
  );
}

/** Level 3: one camera angle -- a still frame, what has been added to it, and its annotation request. */
function VideoTile({
  take,
  video,
  submit,
  selection,
  onOpen,
}: {
  take: VideoTake;
  video: TakeVideo;
  submit: SubmitControl;
  selection: Selection;
  onOpen: () => void;
}) {
  const notes = video.notes.length;
  const tags = video.tags.length;
  const translations = video.translations.length;
  const annotated = notes + tags + translations > 0;
  const submitError = submit.errors[video.video_id];

  return (
    <div className={styles.tileWrap}>
      <SelectCheckbox
        className={styles.tileCheck}
        checked={selection.isSelected(video.video_id)}
        onChange={() => selection.toggle(video.video_id)}
        label={`Select ${video.angle} video`}
      />
      <button type="button" className={styles.tile} onClick={onOpen} aria-label={`Open ${video.angle} video`}>
        <LazyThumb src={takeVideoUrl(video)} />
        <span className={styles.angleLabel}>{video.angle}</span>
        <span className={styles.tileDuration}>{formatDuration(video.duration_seconds)}</span>
        <span className={styles.playOverlay} aria-hidden="true">
          ▶
        </span>
      </button>

      <div className={styles.tileInfo}>
        {annotated ? (
          <div className={styles.tileStatus}>
            <span title="Notes">{notes} note{notes === 1 ? "" : "s"}</span>
            <span title="Tags">{tags} tag{tags === 1 ? "" : "s"}</span>
            <span title="Translations">{translations} transl.</span>
          </div>
        ) : (
          <div className={`${styles.tileStatus} ${styles.tileStatusEmpty}`}>Not annotated</div>
        )}

        {/* Download at the top right; "Submit for annotation" and "Submit for validation" side by side at the bottom right. */}
        <div className={styles.tileActions}>
          <div className={styles.tileActionGroup}>
            <DownloadButton take={take} video={video} large />
          </div>
          <div className={styles.tileActionGroup}>
            <SubmitActions video={video} submit={submit} />
            {submitError && <p className={styles.submitError}>{submitError}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------
// Modal: review workspace
// --------------------------------------------------------------------------

function DetailCard({
  title,
  rows,
  wide = false,
}: {
  title: string;
  rows: [string, ReactNode][];
  /** Span the full width of the card grid. */
  wide?: boolean;
}) {
  return (
    <section className={`${styles.card} ${wide ? styles.cardWide : ""}`}>
      <h3 className={styles.cardTitle}>{title}</h3>
      <dl className={styles.cardList}>
        {rows.map(([label, value]) => (
          <div key={label} className={styles.cardRow}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * "Validator details" for the video open in the modal: the latest validation
 * task's status, who submitted it and when, and who validated it and when.
 */
function ValidatorDetailsCard({ video }: { video: TakeVideo }) {
  const v = video.validation;
  const title = `Validator details · ${video.angle}`;
  if (!v) {
    return <DetailCard wide title={title} rows={[["Status", "Not submitted for validation"]]} />;
  }
  const decided = v.status === "VALIDATED" || v.status === "REJECTED";
  const rows: [string, ReactNode][] = [
    [
      "Status",
      <span key="s" className={`${styles.badge} ${VALIDATOR_STATUS[v.status].className}`}>
        {VALIDATOR_STATUS[v.status].text}
      </span>,
    ],
    ["Submitted by", v.submitted_by_name],
    ["Submitted at", formatDateTime(v.created_at)],
    [decided ? "Validated by" : "Validator", v.assigned_to_name ?? "Not assigned yet"],
    ["Validated at", v.decided_at ? formatDateTime(v.decided_at) : "Not yet"],
  ];
  if (v.invalid_reason) rows.push(["Reason", v.invalid_reason]);
  return <DetailCard wide title={title} rows={rows} />;
}

type ViewMode = "single" | "all";

function ReviewModal({
  entry,
  tagSuggestions,
  submit,
  onSelect,
  onVideoChange,
  onTranslationAdded,
  onClose,
}: {
  entry: Entry;
  tagSuggestions: string[];
  submit: SubmitControl;
  onSelect: (videoId: string) => void;
  onVideoChange: (videoId: string, change: VideoChange) => void;
  onTranslationAdded: (videoId: string, translation: Translation) => void;
  onClose: () => void;
}) {
  const { group, take, video: activeVideo } = entry;
  const { transcription, job } = group;

  const [mode, setMode] = useState<ViewMode>("single");
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(false);
  const playerRef = useRef<HTMLDivElement>(null);

  function applyPlayback(el: HTMLVideoElement) {
    el.playbackRate = rate;
    el.loop = loop;
  }

  // Re-apply speed / loop whenever they change or a different set of videos is on screen.
  useEffect(() => {
    playerRef.current?.querySelectorAll("video").forEach(applyPlayback);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rate, loop, mode, take.take_id, activeVideo.video_id]);

  function playerVideos(): HTMLVideoElement[] {
    return Array.from(playerRef.current?.querySelectorAll("video") ?? []);
  }

  function togglePlay() {
    const vids = playerVideos();
    if (vids.length === 0) return;
    const anyPlaying = vids.some((v) => !v.paused && !v.ended);
    vids.forEach((v) => {
      if (anyPlaying) v.pause();
      else void v.play().catch(() => {});
    });
  }

  function restart() {
    playerVideos().forEach((v) => {
      v.currentTime = 0;
      void v.play().catch(() => {});
    });
  }

  // Keyboard shortcuts (Esc closes, Space plays / pauses). There is no
  // previous / next video navigation in the viewer: close it and open another. The handler is registered
  // once and reads the latest values through a ref, so it never goes stale.
  const latest = useRef({ onClose, togglePlay });
  latest.current = { onClose, togglePlay };

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const tag = target.tagName;
      const l = latest.current;

      if (e.key === "Escape") {
        l.onClose();
        return;
      }
      // Don't hijack typing, or the native controls of the video itself.
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "VIDEO" || target.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === " " && tag !== "BUTTON") {
        e.preventDefault();
        l.togglePlay();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const cameraText = activeVideo.camera
    ? [activeVideo.camera.make, activeVideo.camera.model].filter(Boolean).join(" ") || activeVideo.camera.label
    : "";

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="Take details"
        onClick={(e) => e.stopPropagation()}
      >
        <header className={styles.modalHeader}>
          <div className={styles.modalHeaderMain}>
            <div className={styles.sentence}>{transcription.text}</div>
            <div className={styles.badgesRow}>
              <span className={styles.takeTitle}>Take {take.take_number}</span>
              <SignerBadge signer={take.signer} />
              <SignerStatusBadge valid={take.is_valid} />
              <ValidatorStatusBadge video={activeVideo} />
              <SessionBadge take={take} />
            </div>
          </div>
          <div className={styles.modalNav}>
            <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Close" title="Close (Esc)">
              ✕
            </button>
          </div>
        </header>

        <div className={styles.modalBody}>
          <div className={styles.playerCol}>
            <div className={styles.playerToolbar}>
              <div className={styles.angleTabs}>
                {take.videos.map((v) => (
                  <button
                    key={v.video_id}
                    type="button"
                    className={`${styles.angleTab} ${v.video_id === activeVideo.video_id ? styles.angleTabActive : ""}`}
                    onClick={() => onSelect(v.video_id)}
                  >
                    {v.angle}
                    {annotationCount(v) > 0 && <span className={styles.angleDot} title="Has annotations" />}
                  </button>
                ))}
              </div>
              {take.videos.length > 1 && (
                <div className={styles.modeToggle}>
                  <button
                    type="button"
                    className={`${styles.modeButton} ${mode === "single" ? styles.modeButtonActive : ""}`}
                    onClick={() => setMode("single")}
                  >
                    One angle
                  </button>
                  <button
                    type="button"
                    className={`${styles.modeButton} ${mode === "all" ? styles.modeButtonActive : ""}`}
                    onClick={() => setMode("all")}
                  >
                    All angles
                  </button>
                </div>
              )}
            </div>

            <div ref={playerRef}>
              {mode === "single" || take.videos.length < 2 ? (
                <video
                  key={activeVideo.video_id}
                  className={styles.video}
                  src={takeVideoUrl(activeVideo)}
                  controls
                  // Hides the player's Download button, and the right-click "Save video as…".
                  controlsList="nodownload"
                  onContextMenu={(e) => e.preventDefault()}
                  onLoadedMetadata={(e) => applyPlayback(e.currentTarget)}
                  autoPlay
                  playsInline
                  preload="metadata"
                  crossOrigin="use-credentials"
                />
              ) : (
                <div className={styles.angleGrid}>
                  {take.videos.map((v) => (
                    <div
                      key={v.video_id}
                      className={`${styles.gridCell} ${v.video_id === activeVideo.video_id ? styles.gridCellActive : ""}`}
                    >
                      <video
                        className={styles.gridVideo}
                        src={takeVideoUrl(v)}
                        muted
                        controlsList="nodownload"
                        onContextMenu={(e) => e.preventDefault()}
                        onLoadedMetadata={(e) => applyPlayback(e.currentTarget)}
                        playsInline
                        preload="metadata"
                        crossOrigin="use-credentials"
                      />
                      <button type="button" className={styles.gridLabel} onClick={() => onSelect(v.video_id)}>
                        {v.angle}
                        {v.video_id === activeVideo.video_id ? " · annotating" : " · click to annotate"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.playbackBar}>
              <button type="button" className={styles.playButton} onClick={togglePlay} title="Play / pause (Space)">
                ⏯ {mode === "all" ? "Play / pause all" : "Play / pause"}
              </button>
              <button type="button" className={styles.rateButton} onClick={restart}>
                ↺ Restart
              </button>
              <span className={styles.barDivider} />
              <span className={styles.barLabel}>Speed</span>
              {PLAYBACK_RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`${styles.rateButton} ${rate === r ? styles.rateButtonActive : ""}`}
                  onClick={() => setRate(r)}
                >
                  {r}×
                </button>
              ))}
              <span className={styles.barDivider} />
              <button
                type="button"
                className={`${styles.rateButton} ${loop ? styles.rateButtonActive : ""}`}
                aria-pressed={loop}
                onClick={() => setLoop((l) => !l)}
              >
                ⟳ Loop
              </button>
              <DownloadButton key={activeVideo.video_id} take={take} video={activeVideo} inBar />
            </div>

            <p className={styles.videoMeta}>
              {formatDuration(activeVideo.duration_seconds)}
              {activeVideo.resolution ? ` · ${activeVideo.resolution}` : ""}
              {activeVideo.fps ? ` · ${activeVideo.fps} fps` : ""}
              {cameraText ? ` · ${cameraText}` : ""}
            </p>

            <div className={styles.cards}>
              <DetailCard
                title="Take"
                rows={[
                  ["Signer status", take.is_valid ? "Valid" : "Invalid"],
                  [
                    "Reviewed by",
                    <>
                      {take.review.reviewed_by_signer_name ?? "—"}
                      {take.review.reviewed_at ? ` · ${formatDateTime(take.review.reviewed_at)}` : ""}
                    </>,
                  ],
                  ["Recorded", formatDateTime(take.created_at)],
                ]}
              />
              <DetailCard
                title="Signer"
                rows={[
                  ["Name", take.signer.name],
                  [
                    "Details",
                    `${take.signer.age} · ${take.signer.gender === "MALE" ? "Male" : "Female"}${take.signer.is_deaf ? " · Deaf" : ""}`,
                  ],
                ]}
              />
              <DetailCard
                title="Session"
                rows={[
                  ["Session", <SessionBadge key="s" take={take} />],
                  ["Date & time", formatDateTime(take.session.session_datetime)],
                  ["Recorder", take.session.recorder_name],
                  ["Assigned by", take.session.created_by_name],
                  ["State", take.session.ended_at ? `Ended ${formatDateTime(take.session.ended_at)}` : "Open"],
                ]}
              />
              <DetailCard
                title="Job"
                rows={[
                  [
                    "Job",
                    <span key="j" className={styles.mono}>
                      {displayJobId(job.job_id)}
                    </span>,
                  ],
                  ["File", job.filename],
                  ["Requestor", job.requestor_name],
                  [
                    "Sentence",
                    `#${transcription.row_number ?? "—"} · needs ${transcription.required_signer_count} signer${transcription.required_signer_count === 1 ? "" : "s"}`,
                  ],
                ]}
              />
              <ValidatorDetailsCard video={activeVideo} />
            </div>
          </div>

          <div className={styles.sideCol}>
            {/* key: switching video starts a fresh panel for that video */}
            <AnnotationPanel
              key={activeVideo.video_id}
              video={activeVideo}
              tagSuggestions={tagSuggestions}
              submit={submit}
              onNoteAdded={(note) => onVideoChange(activeVideo.video_id, (v) => ({ notes: [note, ...v.notes] }))}
              onTagsChanged={(tags) => onVideoChange(activeVideo.video_id, () => ({ tags }))}
              onTranslationAdded={(translation) => onTranslationAdded(activeVideo.video_id, translation)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------
// Notes / tags / translations panel (one per video)
// --------------------------------------------------------------------------

type PanelTab = "notes" | "tags" | "translations";

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 403) {
    return "You need the AnnotateVideo permission to do this.";
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

function AnnotationPanel({
  video,
  tagSuggestions,
  submit,
  onNoteAdded,
  onTagsChanged,
  onTranslationAdded,
}: {
  video: TakeVideo;
  tagSuggestions: string[];
  submit: SubmitControl;
  onNoteAdded: (note: VideoNote) => void;
  onTagsChanged: (tags: VideoTag[]) => void;
  onTranslationAdded: (translation: Translation) => void;
}) {
  const [tab, setTab] = useState<PanelTab>("notes");
  const submitError = submit.errors[video.video_id];

  const tabs: { id: PanelTab; label: string; count: number }[] = [
    { id: "notes", label: "Notes", count: video.notes.length },
    { id: "tags", label: "Tags", count: video.tags.length },
    { id: "translations", label: "Translations", count: video.translations.length },
  ];

  // All three tabs stay mounted (just hidden) so a half-typed note isn't lost
  // when you flip to another tab.
  return (
    <aside className={styles.panel} aria-label={`Notes, tags and translations for the ${video.angle} video`}>
      <div className={styles.panelHeading}>
        <span>
          {video.angle} video <span className={styles.panelHeadingSub}>· notes, tags &amp; translations</span>
        </span>
        <div className={styles.panelHeadingActions}>
          <SubmitActions video={video} submit={submit} />
        </div>
      </div>
      {submitError && <p className={`${styles.submitError} ${styles.submitErrorPanel}`}>{submitError}</p>}

      {/* Always-visible summary, so you can see what's already on the video whichever tab is open. */}
      {(video.tags.length > 0 || video.translations.length > 0) && (
        <div className={styles.summary}>
          {video.tags.length > 0 && (
            <ul className={styles.chips}>
              {video.tags.map((t) => (
                <li key={t.tag_id} className={styles.chip} style={{ "--hue": tagHue(t.name) } as CSSProperties}>
                  {t.name}
                </li>
              ))}
            </ul>
          )}
          {video.translations.length > 0 && (
            <ul className={styles.summaryTranslations}>
              {video.translations.map((t) => (
                <li key={t.translation_id}>
                  <span className={styles.summaryKey}>{t.key}</span> {t.value}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className={styles.panelTabs} role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`${styles.panelTab} ${tab === t.id ? styles.panelTabActive : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.count > 0 && <span className={styles.panelTabCount}>{t.count}</span>}
          </button>
        ))}
      </div>

      <div className={styles.panelBody}>
        <div hidden={tab !== "notes"}>
          <NotesTab videoId={video.video_id} notes={video.notes} onNoteAdded={onNoteAdded} />
        </div>
        <div hidden={tab !== "tags"}>
          <TagsTab
            videoId={video.video_id}
            tags={video.tags}
            suggestions={tagSuggestions}
            onTagsChanged={onTagsChanged}
          />
        </div>
        <div hidden={tab !== "translations"}>
          <TranslationsTab
            videoId={video.video_id}
            translations={video.translations}
            onTranslationAdded={onTranslationAdded}
          />
        </div>
      </div>
    </aside>
  );
}

function NotesTab({
  videoId,
  notes,
  onNoteAdded,
}: {
  videoId: string;
  notes: VideoNote[];
  onNoteAdded: (note: VideoNote) => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      const note = await addVideoNote(videoId, value);
      onNoteAdded(note);
      setText("");
    } catch (err) {
      setError(errorMessage(err, "Couldn't add the note."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.tabContent}>
      <div className={styles.form}>
        <textarea
          className={styles.textarea}
          rows={3}
          placeholder="Write a note about this video…  (Ctrl/⌘ + Enter to add)"
          value={text}
          maxLength={5000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className={styles.formRow}>
          <button type="button" className={styles.addButton} disabled={busy || !text.trim()} onClick={submit}>
            {busy ? "Adding…" : "Add note"}
          </button>
        </div>
        {error && <p className={styles.formError}>{error}</p>}
      </div>

      {notes.length === 0 ? (
        <p className={styles.emptyText}>No notes on this video yet.</p>
      ) : (
        <ul className={styles.list}>
          {notes.map((n) => (
            <li key={n.note_id} className={styles.listItem}>
              <p className={styles.noteText}>{n.text}</p>
              <p className={styles.itemMeta}>
                {n.created_by_name} · {formatDateTime(n.created_at)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TagsTab({
  videoId,
  tags,
  suggestions,
  onTagsChanged,
}: {
  videoId: string;
  tags: VideoTag[];
  suggestions: string[];
  onTagsChanged: (tags: VideoTag[]) => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addNames(names: string[]) {
    if (names.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      // The API returns every tag on the video after the change.
      const updated = await addVideoTags(videoId, names);
      onTagsChanged(updated);
      setText("");
    } catch (err) {
      setError(errorMessage(err, "Couldn't add the tags."));
    } finally {
      setBusy(false);
    }
  }

  function submitText() {
    void addNames(
      text
        .split(",")
        .map((n) => n.trim())
        .filter(Boolean),
    );
  }

  // Tags used elsewhere on this page that this video doesn't have yet.
  const have = new Set(tags.map((t) => t.name.toLowerCase()));
  const typed = text.trim().toLowerCase();
  const available = suggestions
    .filter((s) => !have.has(s.toLowerCase()))
    .filter((s) => !typed || s.toLowerCase().includes(typed))
    .slice(0, 12);

  return (
    <div className={styles.tabContent}>
      <div className={styles.form}>
        <div className={styles.formRow}>
          <input
            type="text"
            className={styles.fieldInput}
            placeholder="Add tags, separated by commas"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitText();
              }
            }}
          />
          <button type="button" className={styles.addButton} disabled={busy || !text.trim()} onClick={submitText}>
            {busy ? "Adding…" : "Add"}
          </button>
        </div>

        {available.length > 0 && (
          <div className={styles.keyHints}>
            <span className={styles.keyHintLabel}>Used on this page — click to add:</span>
            {available.map((s) => (
              <button
                key={s}
                type="button"
                className={styles.keyHint}
                disabled={busy}
                onClick={() => void addNames([s])}
              >
                + {s}
              </button>
            ))}
          </div>
        )}
        {error && <p className={styles.formError}>{error}</p>}
      </div>

      {tags.length === 0 ? (
        <p className={styles.emptyText}>No tags on this video yet.</p>
      ) : (
        <ul className={styles.chips}>
          {tags.map((t) => (
            <li key={t.tag_id} className={styles.chip} style={{ "--hue": tagHue(t.name) } as CSSProperties}>
              {t.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TranslationsTab({
  videoId,
  translations,
  onTranslationAdded,
}: {
  videoId: string;
  translations: Translation[];
  onTranslationAdded: (translation: Translation) => void;
}) {
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<TranslationKey[]>([]);

  // Ask the API for existing keys that match or look like what's being typed
  // ("telgu" -> "Telugu"). With an empty box it returns the most used keys.
  // Needs the AnnotateVideo permission; without it there are simply no hints.
  useEffect(() => {
    let cancelled = false;
    const term = key.trim();
    const handle = setTimeout(
      () => {
        getTranslationKeys({ q: term || undefined, limit: 12 })
          .then((rows) => {
            if (!cancelled) setExisting(rows);
          })
          .catch(() => {
            if (!cancelled) setExisting([]);
          });
      },
      term ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [key]);

  // A video holds one value per key. Keys this video already has are still
  // shown (so you can see the match), but greyed out and not clickable, and
  // listed after the ones you can use.
  const usedHere = new Set(translations.map((t) => t.key.toLowerCase()));
  const hints = existing
    .map((h) => ({ ...h, used: usedHere.has(h.key.toLowerCase()) }))
    .sort((a, b) => Number(a.used) - Number(b.used))
    .slice(0, 6);

  async function submit() {
    const k = key.trim();
    const v = value.trim();
    if (!k || !v || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await addVideoTranslation(videoId, k, v);
      onTranslationAdded(created);
      setKey("");
      setValue("");
    } catch (err) {
      setError(errorMessage(err, "Couldn't add the translation."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.tabContent}>
      <div className={styles.form}>
        <input
          type="text"
          className={styles.fieldInput}
          placeholder="Language or label, e.g. Telugu"
          value={key}
          maxLength={100}
          onChange={(e) => setKey(e.target.value)}
        />

        {hints.length > 0 && (
          <div className={styles.keyHints}>
            <span className={styles.keyHintLabel}>{key.trim() ? "Similar existing keys:" : "Existing keys:"}</span>
            {hints.map((h) => (
              <button
                key={h.key}
                type="button"
                className={`${styles.keyHint} ${h.used ? styles.keyHintUsed : ""}`}
                disabled={h.used}
                title={
                  h.used
                    ? `This video already has a ${h.key} translation`
                    : `Used on ${h.usage_count} video${h.usage_count === 1 ? "" : "s"}`
                }
                onClick={() => setKey(h.key)}
              >
                {h.key}
                {h.used ? " · added" : ""}
              </button>
            ))}
          </div>
        )}

        <textarea
          className={styles.textarea}
          rows={3}
          placeholder="Translation…  (Ctrl/⌘ + Enter to add)"
          value={value}
          maxLength={2048}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className={styles.formRow}>
          <button
            type="button"
            className={styles.addButton}
            disabled={busy || !key.trim() || !value.trim()}
            onClick={submit}
          >
            {busy ? "Adding…" : "Add translation"}
          </button>
        </div>
        {error && <p className={styles.formError}>{error}</p>}
      </div>

      {translations.length === 0 ? (
        <p className={styles.emptyText}>No translations on this video yet.</p>
      ) : (
        <ul className={styles.list}>
          {translations.map((t) => (
            <li key={t.translation_id} className={styles.listItem}>
              <p className={styles.translationKey}>{t.key}</p>
              <p className={styles.noteText}>{t.value}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}