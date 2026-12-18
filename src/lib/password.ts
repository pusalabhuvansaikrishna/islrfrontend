import { BASE_URL } from "@/config/api";
import {
  PASSWORD_HINT,
  validatePassword,
} from "@/app/dashboard/recorder-admins/password";

export { PASSWORD_HINT };

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** The application's password policy plus "both fields match". Returns the
 *  problem as text, or null when the pair can be sent. Mirrors the backend. */
export function validateNewPassword(password: string, confirm: string): string | null {
  const problem = validatePassword(password);
  if (problem) return problem;
  // bcrypt (backend) only uses the first 72 bytes
  if (new TextEncoder().encode(password).length > 72) {
    return "Password is too long (max 72 bytes).";
  }
  if (password !== confirm) return "Passwords do not match.";
  return null;
}

/** FastAPI answers with a string (4xx) or a list of validation errors (422). */
export function extractApiError(detail: unknown, fallback: string): string {
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail)) {
    const text = detail
      .map((d: { msg?: string }) => (d?.msg ?? "").replace(/^Value error,\s*/i, ""))
      .filter(Boolean)
      .join(" ");
    if (text) return text;
  }
  return fallback;
}

export type PasswordApiResult = { ok: boolean; status: number; message: string };

/**
 * POST to one of the public password endpoints. The body goes only to the
 * backend API and nothing is kept in the browser (no local/session storage,
 * no cookie). Never throws: a network failure comes back as status 0.
 */
export async function postPasswordApi(
  path: "/auth/forgot-password" | "/auth/reset-password" | "/auth/forgot-username",
  body: Record<string, string>,
  fallbackError: string,
): Promise<PasswordApiResult> {
  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include", // lets the backend clear a stale session after a reset
      cache: "no-store",
      referrerPolicy: "no-referrer",
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      return { ok: true, status: response.status, message: typeof data.message === "string" ? data.message : "" };
    }
    return { ok: false, status: response.status, message: extractApiError(data.detail, fallbackError) };
  } catch {
    return { ok: false, status: 0, message: "Unable to connect to the server. Please try again." };
  }
}
