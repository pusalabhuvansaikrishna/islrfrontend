// Rules of the Validator's workspace (components/validation/ValidationWorkspace.tsx).
//
// Pure functions only, unit tested in validationFlow.test.mjs (`npm test`).
// The backend enforces the same rules; these keep the UI from even trying.

/** Must match MAX_TEXT in the backend (routers/validation_tasks.py). */
export const MAX_REASON_LENGTH = 2000;

/** The reason as it will be sent: trimmed, or null when there is nothing to send. */
export function normalizeReason(text: string): string | null {
  const value = text.trim();
  return value ? value : null;
}

/** Why the NOT VALID reason can't be submitted yet, or null when it can. */
export function reasonError(text: string): string | null {
  const value = normalizeReason(text);
  if (!value) return "Please explain why this video is not valid.";
  if (value.length > MAX_REASON_LENGTH) return `Keep the reason under ${MAX_REASON_LENGTH} characters.`;
  return null;
}

type PendingCandidate = { task_id: string; status: string };

/**
 * The task to open after a decision: the first ASSIGNED task in `candidates`
 * (already in the order the Validator should work through them) that isn't the
 * one just decided. null = nothing left to validate.
 */
export function pickNextPending<T extends PendingCandidate>(candidates: T[], justDecidedId: string | null): T | null {
  return candidates.find((t) => t.status === "ASSIGNED" && t.task_id !== justDecidedId) ?? null;
}

/** Confirmation shown after a successful decision. */
export function decisionNotice(decision: "VALID" | "INVALID", hasNext: boolean): string {
  const what = decision === "VALID" ? "Marked as valid." : "Marked as not valid.";
  return hasNext ? `${what} Here is the next video.` : what;
}
