// Background uploads of ORIGINAL videos through the GoPro Agent.
//
// The browser never holds a video in memory any more. It tells the agent on
// this PC which clips to upload (startBackgroundUpload) and the agent sends
// the original files to the backend in chunks, resuming by itself after a
// dropped connection, a page refresh, or a restart of the agent / backend.
//
// Two sources of truth are combined for the progress display (mergeUploads):
//   - the BACKEND (listSessionUploads in lib/api.ts): which videos exist, how
//     many bytes have arrived, verified or not. Always available, also after
//     a refresh and from another computer.
//   - the AGENT (listAgentUploads, only reachable on the recording PC): what
//     it is doing right now -- paused, retrying after a network error, still
//     waiting for the clip to be copied off the camera.
//
// How the two are combined into what the user sees lives in
// lib/uploadProgress.ts (no I/O, unit tested in uploadProgress.test.ts).

import { BASE_URL } from "@/config/api";
import { AGENT_HTTP_URL } from "@/hooks/useAgentConnection";
import { createUploadGrant } from "@/lib/api";
import type { AgentUpload } from "@/lib/uploadProgress";

export * from "@/lib/uploadProgress";

export type BackgroundUploadClip = {
  cameraId: string;
  /** The ORIGINAL clip's filename as the agent reported it, e.g. GX010001.MP4. */
  filename: string;
  angle: string;
  camera?: {
    make?: string | null;
    model?: string | null;
    serial_number?: string | null;
    firmware_version?: string | null;
  } | null;
};

/** The agent on this PC is too old to upload by itself (no POST /uploads). */
export class AgentUploadUnsupportedError extends Error {
  constructor() {
    super("This GoPro Agent version cannot upload original videos by itself. Please update it.");
  }
}

export class AgentUploadError extends Error {}

/** Absolute backend URL for the agent (BASE_URL may be relative, e.g. "/isl/api"). */
export function absoluteApiBaseUrl(): string {
  return new URL(BASE_URL, window.location.origin).toString().replace(/\/$/, "");
}

async function agentJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${AGENT_HTTP_URL}${path}`, init);
  } catch {
    throw new AgentUploadError("The GoPro Agent on this computer is not reachable.");
  }
  if (response.status === 404 || response.status === 405) {
    throw new AgentUploadUnsupportedError();
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || body === null) {
    throw new AgentUploadError(body?.error ?? `The GoPro Agent answered ${response.status}.`);
  }
  return body;
}

/**
 * Hands one recording attempt (one take: a clip per camera angle) to the
 * agent for background upload. Returns as soon as the agent has queued it --
 * the transfer itself can take minutes or hours and continues without this
 * page. Safe to call again for the same clips: nothing is uploaded twice.
 *
 * Throws AgentUploadUnsupportedError if the agent is too old, so the caller
 * can fall back to the browser upload.
 */
export async function startBackgroundUpload(params: {
  jobId: string;
  sessionId: string;
  transcriptionId: string;
  /** The agent's take folder (the transcription id, see RecorderPanel). */
  takeId: string;
  isValid: boolean;
  clips: BackgroundUploadClip[];
}): Promise<AgentUpload[]> {
  const grant = await createUploadGrant(params.jobId, params.sessionId);
  const result = await agentJson<{ uploads: AgentUpload[] }>("/uploads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      backendUrl: absoluteApiBaseUrl(),
      token: grant.token,
      sessionId: params.sessionId,
      transcriptionId: params.transcriptionId,
      takeId: params.takeId,
      isValid: params.isValid,
      clips: params.clips,
    }),
  });
  return result.uploads;
}

/** The agent's uploads for a session. Rejects if the agent is not reachable. */
export async function listAgentUploads(sessionId: string): Promise<AgentUpload[]> {
  const result = await agentJson<{ uploads: AgentUpload[] }>(
    `/uploads?sessionId=${encodeURIComponent(sessionId)}`
  );
  return result.uploads;
}

export async function agentUploadAction(
  id: string,
  action: "pause" | "resume" | "cancel"
): Promise<AgentUpload> {
  return agentJson<AgentUpload>(`/uploads/${encodeURIComponent(id)}/${action}`, { method: "POST" });
}
