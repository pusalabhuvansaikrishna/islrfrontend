"use client";

// Location: src/components/uploads/UploadsPanel.tsx
//
// Progress of the background uploads of a recording session's ORIGINAL
// videos: one bar per video, one for the whole session, and
// Pause / Resume / Cancel per video.
//
// The transfers themselves run in the GoPro Agent, not in this page (see
// lib/backgroundUploads.ts), so this component only polls two small JSON
// endpoints and never touches video data -- the page stays responsive however
// large the files are, and it can be refreshed or closed at any time.
//
// What is shown comes from the backend (authoritative: survives a refresh,
// correct on any computer) and, when the agent is reachable on this PC, the
// agent's live view of each upload (paused / retrying / waiting).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./UploadsPanel.module.css";
import { ApiError, cancelSessionUpload, listSessionUploads, type SessionUpload } from "@/lib/api";
import {
  UPLOAD_STATE_LABEL,
  agentUploadAction,
  formatBytes,
  listAgentUploads,
  mergeUploads,
  summarizeUploads,
  type AgentUpload,
  type UploadRow,
} from "@/lib/backgroundUploads";

// While something is moving the agent is asked often (it's on localhost) and
// the backend every few ticks; when nothing is active, both only rarely.
const ACTIVE_TICK_MS = 2000;
const SERVER_EVERY_N_TICKS = 3;
const IDLE_TICK_MS = 15000;

type Props = {
  jobId: string;
  sessionId: string;
  /** Change this value to make the panel re-read right away (e.g. after queueing an upload). */
  refreshKey?: number;
  /** Fires when another video has been verified and stored on the backend. */
  onVideoCompleted?: () => void;
  /** Number of uploads that are not finished yet (for the End session warning). */
  onActiveCountChange?: (active: number) => void;
};

export default function UploadsPanel({
  jobId,
  sessionId,
  refreshKey = 0,
  onVideoCompleted,
  onActiveCountChange,
}: Props) {
  const [serverItems, setServerItems] = useState<SessionUpload[]>([]);
  // null = the agent is not reachable from this browser.
  const [agentItems, setAgentItems] = useState<AgentUpload[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<boolean | null>(null); // null = automatic

  const completedRef = useRef<number | null>(null);
  const onVideoCompletedRef = useRef(onVideoCompleted);
  const onActiveCountChangeRef = useRef(onActiveCountChange);
  useEffect(() => {
    onVideoCompletedRef.current = onVideoCompleted;
    onActiveCountChangeRef.current = onActiveCountChange;
  }, [onVideoCompleted, onActiveCountChange]);

  const readServer = useCallback(async () => {
    try {
      const result = await listSessionUploads(jobId, sessionId);
      setServerItems(result.items);
      setLoadError(null);
      if (completedRef.current !== null && result.completed > completedRef.current) {
        onVideoCompletedRef.current?.();
      }
      completedRef.current = result.completed;
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Couldn't load the upload status.");
    }
  }, [jobId, sessionId]);

  const readAgent = useCallback(async () => {
    try {
      setAgentItems(await listAgentUploads(sessionId));
    } catch {
      setAgentItems(null); // agent not running here, or too old: backend data only
    }
  }, [sessionId]);

  const rows = useMemo(() => mergeUploads(serverItems, agentItems), [serverItems, agentItems]);
  const summary = useMemo(() => summarizeUploads(rows), [rows]);
  const hasActive = summary.active > 0;

  // Polling loop. Re-created when `hasActive` flips, which also switches
  // between the fast and the slow rhythm.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let tick = 0;

    const run = async () => {
      if (cancelled) return;
      const readBackend = !hasActive || tick % SERVER_EVERY_N_TICKS === 0;
      tick += 1;
      await Promise.all([readAgent(), readBackend ? readServer() : Promise.resolve()]);
      if (!cancelled) timer = setTimeout(run, hasActive ? ACTIVE_TICK_MS : IDLE_TICK_MS);
    };
    void run();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [hasActive, readAgent, readServer, refreshKey]);

  useEffect(() => {
    onActiveCountChangeRef.current?.(summary.active);
  }, [summary.active]);

  const act = useCallback(
    async (row: UploadRow, action: "pause" | "resume" | "cancel") => {
      if (action === "cancel") {
        const ok = window.confirm(
          `Cancel the upload of ${row.filename} (${row.angle})?\n\n` +
            "What was already sent is discarded. The original stays on the recording computer."
        );
        if (!ok) return;
      }
      setBusyKey(row.key);
      setActionError(null);
      try {
        if (row.agentId) {
          await agentUploadAction(row.agentId, action);
        } else if (action === "cancel" && row.uploadId) {
          await cancelSessionUpload(row.uploadId);
        }
        await Promise.all([readAgent(), readServer()]);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "That didn't work.");
      } finally {
        setBusyKey(null);
      }
    },
    [readAgent, readServer]
  );

  if (rows.length === 0) {
    return loadError ? <p className={styles.error}>{loadError}</p> : null;
  }

  const open = expanded ?? (hasActive || summary.failed > 0);
  const headline =
    summary.active > 0
      ? `Uploading original videos — ${summary.completed} of ${summary.total} done`
      : summary.failed > 0
      ? `Uploads — ${summary.failed} of ${summary.total} failed`
      : `All ${summary.total} original video${summary.total === 1 ? "" : "s"} uploaded and verified`;

  return (
    <section className={styles.panel} aria-label="Video uploads">
      <button
        type="button"
        className={styles.header}
        onClick={() => setExpanded(!open)}
        aria-expanded={open}
      >
        <span className={styles.headline}>
          <span className={styles.chevron} data-open={open ? "true" : "false"} aria-hidden>
            ▸
          </span>
          {headline}
        </span>
        <span className={styles.headerMeta}>
          {formatBytes(summary.doneBytes)} / {formatBytes(summary.totalBytes)} ·{" "}
          {Math.floor(summary.percent)}%
        </span>
      </button>

      <div
        className={styles.track}
        role="progressbar"
        aria-label="Overall upload progress of this session"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(summary.percent)}
      >
        <div
          className={styles.fill}
          data-state={summary.active === 0 && summary.failed === 0 ? "completed" : "uploading"}
          style={{ width: `${summary.percent}%` }}
        />
      </div>

      {agentItems === null && hasActive && (
        <p className={styles.notice}>
          The GoPro Agent isn&apos;t reachable from this browser, so this shows what has arrived on the
          server. Uploads run on the recording computer and continue there while its agent is running.
        </p>
      )}
      {loadError && <p className={styles.error}>{loadError}</p>}
      {actionError && <p className={styles.error}>{actionError}</p>}

      {open && (
        <ul className={styles.list}>
          {rows.map((row) => (
            <li key={row.key} className={styles.row}>
              <div className={styles.rowTop}>
                <span className={styles.rowTitle}>
                  <span className={styles.angle}>{row.angle}</span>
                  <span className={styles.sentence} title={row.transcriptionText ?? undefined}>
                    {row.rowNumber != null ? `${row.rowNumber}. ` : ""}
                    {row.transcriptionText ?? row.filename}
                  </span>
                </span>
                <span className={styles.state} data-state={row.state}>
                  {UPLOAD_STATE_LABEL[row.state]}
                </span>
              </div>

              <div
                className={styles.track}
                role="progressbar"
                aria-label={`Upload progress of ${row.filename}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.floor(row.percent)}
              >
                <div className={styles.fill} data-state={row.state} style={{ width: `${row.percent}%` }} />
              </div>

              <div className={styles.rowBottom}>
                <span className={styles.rowMeta}>
                  {row.filename} · {formatBytes(row.doneBytes)} / {formatBytes(row.totalBytes)} ·{" "}
                  {Math.floor(row.percent)}%
                  {row.totalRetries > 0 &&
                    ` · ${row.totalRetries} retr${row.totalRetries === 1 ? "y" : "ies"}`}
                </span>
                <span className={styles.actions}>
                  {row.canPause && (
                    <button
                      type="button"
                      className={styles.actionBtn}
                      disabled={busyKey === row.key}
                      onClick={() => void act(row, "pause")}
                    >
                      Pause
                    </button>
                  )}
                  {row.canResume && (
                    <button
                      type="button"
                      className={styles.actionBtn}
                      disabled={busyKey === row.key}
                      onClick={() => void act(row, "resume")}
                    >
                      {row.state === "failed" ? "Retry" : "Resume"}
                    </button>
                  )}
                  {row.canCancel && (
                    <button
                      type="button"
                      className={`${styles.actionBtn} ${styles.dangerBtn}`}
                      disabled={busyKey === row.key}
                      onClick={() => void act(row, "cancel")}
                    >
                      Cancel
                    </button>
                  )}
                </span>
              </div>

              {row.detail && (
                <p className={styles.detail} data-state={row.state}>
                  {row.detail}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
