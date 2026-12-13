// What the user sees for the background uploads of a recording session:
// one display state, progress and the possible actions per video, plus the
// totals for the whole session.
//
// Pure functions only -- no fetch, no React, no imports with side effects --
// so the rules can be unit tested (uploadProgress.test.ts, `npm test`).
// The I/O lives in lib/backgroundUploads.ts.

import type { SessionUpload, SessionUploads } from "./api";

/** The agent's own job states (uploader.py). */
export type AgentUploadStatus =
  | "queued"
  | "waiting"
  | "hashing"
  | "uploading"
  | "retrying"
  | "paused"
  | "verifying"
  | "completed"
  | "failed"
  | "cancelled";

export type AgentUpload = {
  id: string;
  /** Backend upload id; null until the agent has registered the upload. */
  uploadId: string | null;
  sessionId: string;
  transcriptionId: string;
  takeId: string;
  cameraId: string;
  filename: string;
  angle: string;
  isValid: boolean;
  status: AgentUploadStatus;
  error: string | null;
  totalBytes: number;
  sentBytes: number;
  /** Failed attempts in a row right now (0 once it is through again). */
  retries: number;
  /** All failed attempts of this upload so far. */
  totalRetries: number;
  createdAt: number;
  updatedAt: number;
};

/** What the user sees. */
export type UploadDisplayState =
  | "pending"
  | "uploading"
  | "paused"
  | "interrupted"
  | "failed"
  | "verifying"
  | "completed";

export const UPLOAD_STATE_LABEL: Record<UploadDisplayState, string> = {
  pending: "Pending",
  uploading: "Uploading",
  paused: "Paused",
  interrupted: "Interrupted",
  failed: "Failed",
  verifying: "Verifying",
  completed: "Completed",
};

export type UploadRow = {
  key: string;
  /** Backend upload id, if the backend knows this upload already. */
  uploadId: string | null;
  /** Agent job id, if the agent on this PC is handling this upload. */
  agentId: string | null;
  transcriptionId: string;
  transcriptionText: string | null;
  rowNumber: number | null;
  angle: string;
  filename: string;
  state: UploadDisplayState;
  /** One line explaining the state (why it is interrupted, what it waits for...). */
  detail: string | null;
  totalBytes: number;
  doneBytes: number;
  /** 0..100 */
  percent: number;
  retries: number;
  totalRetries: number;
  canPause: boolean;
  canResume: boolean;
  canCancel: boolean;
};

export type UploadsSummary = {
  total: number;
  completed: number;
  failed: number;
  /** Not completed and not failed. */
  active: number;
  totalBytes: number;
  doneBytes: number;
  /** 0..100 over all videos of the session */
  percent: number;
};

function percentOf(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (done / total) * 100));
}

const AGENT_WORKING: AgentUploadStatus[] = ["queued", "waiting", "hashing", "uploading", "retrying", "verifying"];

/**
 * One display state from what the backend and (if reachable) the agent say.
 * The backend decides whether a video is really finished; the agent only
 * explains what is happening to an unfinished one.
 */
export function displayState(
  server: Pick<SessionUpload, "status" | "error"> | null,
  agent: Pick<AgentUpload, "status" | "error" | "retries"> | null,
  agentReachable: boolean
): { state: UploadDisplayState; detail: string | null } {
  if (server?.status === "COMPLETED") return { state: "completed", detail: null };
  if (server?.status === "VERIFYING") {
    return { state: "verifying", detail: "The server is checking the file against the original's checksum." };
  }

  if (agent) {
    switch (agent.status) {
      case "completed":
        // The agent is done; the backend list just hasn't been re-read yet.
        return server ? { state: "verifying", detail: null } : { state: "completed", detail: null };
      case "paused":
        return { state: "paused", detail: "Paused. Resume to continue where it stopped." };
      case "retrying":
        return {
          state: "interrupted",
          detail: `${agent.error ?? "Connection problem"} — retrying automatically (attempt ${agent.retries}).`,
        };
      case "failed":
        return { state: "failed", detail: agent.error ?? "The upload failed." };
      case "verifying":
        return { state: "verifying", detail: "The server is checking the file against the original's checksum." };
      case "uploading":
        return { state: "uploading", detail: null };
      case "waiting":
        return { state: "pending", detail: "Waiting for the clip to be copied off the camera." };
      case "hashing":
        return { state: "pending", detail: "Preparing: computing the file's checksum." };
      case "queued":
        return { state: "pending", detail: "Waiting for its turn." };
      case "cancelled":
        break; // fall through to what the backend says
    }
  }

  if (server?.status === "FAILED") {
    return { state: "failed", detail: server.error ?? "The file did not pass verification." };
  }
  if (server) {
    // The backend has an unfinished upload but no agent here is working on it.
    return {
      state: "interrupted",
      detail: agentReachable
        ? "Not running on this computer. It continues from the computer it was recorded on."
        : "The GoPro Agent is not running. Start it and the upload continues where it stopped.",
    };
  }
  return { state: "pending", detail: null };
}

/**
 * Joins the backend's list with the agent's jobs into one row per video.
 * `agent` is null when the agent is not reachable from this browser.
 */
export function mergeUploads(server: SessionUpload[], agent: AgentUpload[] | null): UploadRow[] {
  const agentReachable = agent !== null;
  const jobs = (agent ?? []).filter((j) => j.status !== "cancelled");
  const byUploadId = new Map<string, AgentUpload>();
  jobs.forEach((j) => {
    if (j.uploadId) byUploadId.set(j.uploadId, j);
  });
  const known = new Set(server.map((s) => s.upload_id));

  const rows: UploadRow[] = server
    .filter((s) => s.status !== "CANCELLED")
    .map((s) => {
      const job = byUploadId.get(s.upload_id) ?? null;
      const { state, detail } = displayState(s, job, agentReachable);
      const finished = state === "completed";
      // While the agent is sending, its byte count is the fresher one.
      const liveBytes = job && AGENT_WORKING.includes(job.status) ? job.sentBytes : 0;
      const doneBytes = finished ? s.total_bytes : Math.min(s.total_bytes, Math.max(s.received_bytes, liveBytes));
      const working = !!job && AGENT_WORKING.includes(job.status);
      return {
        key: s.upload_id,
        uploadId: s.upload_id,
        agentId: job?.id ?? null,
        transcriptionId: s.transcription_id,
        transcriptionText: s.transcription_text,
        rowNumber: s.row_number,
        angle: s.angle,
        filename: s.filename,
        state,
        detail,
        totalBytes: s.total_bytes,
        doneBytes,
        percent: finished ? 100 : percentOf(doneBytes, s.total_bytes),
        retries: job?.retries ?? 0,
        totalRetries: job?.totalRetries ?? 0,
        canPause: working && state !== "verifying",
        canResume: !!job && (job.status === "paused" || job.status === "failed"),
        canCancel: !finished && state !== "verifying",
      };
    });

  // Jobs the agent has queued but not yet registered with the backend
  // (still copying the clip off the camera, computing its checksum...).
  jobs
    .filter((j) => !j.uploadId || !known.has(j.uploadId))
    .filter((j) => j.status !== "completed")
    .forEach((j) => {
      const { state, detail } = displayState(null, j, agentReachable);
      rows.push({
        key: `agent:${j.id}`,
        uploadId: null,
        agentId: j.id,
        transcriptionId: j.transcriptionId,
        transcriptionText: null,
        rowNumber: null,
        angle: j.angle,
        filename: j.filename,
        state,
        detail,
        totalBytes: j.totalBytes,
        doneBytes: Math.min(j.sentBytes, j.totalBytes),
        percent: percentOf(j.sentBytes, j.totalBytes),
        retries: j.retries,
        totalRetries: j.totalRetries,
        canPause: AGENT_WORKING.includes(j.status),
        canResume: j.status === "paused" || j.status === "failed",
        canCancel: true,
      });
    });

  return rows;
}

/** Overall progress of the recording session, over every video in `rows`. */
export function summarizeUploads(rows: UploadRow[]): UploadsSummary {
  const totalBytes = rows.reduce((sum, r) => sum + r.totalBytes, 0);
  const doneBytes = rows.reduce((sum, r) => sum + r.doneBytes, 0);
  const completed = rows.filter((r) => r.state === "completed").length;
  const failed = rows.filter((r) => r.state === "failed").length;
  return {
    total: rows.length,
    completed,
    failed,
    active: rows.length - completed - failed,
    totalBytes,
    doneBytes,
    // Rows whose size isn't known yet count through the completed ratio.
    percent:
      totalBytes > 0 ? percentOf(doneBytes, totalBytes) : percentOf(completed, rows.length),
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / 1024 ** 2;
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

/** True when there is nothing left that could still change by itself. */
export function uploadsSettled(summary: Pick<SessionUploads, "active"> | UploadsSummary): boolean {
  return summary.active === 0;
}
