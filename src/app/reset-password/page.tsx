"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import AuthShell, { authStyles as styles } from "@/components/AuthShell";
import PasswordField from "@/components/PasswordField";
import { PASSWORD_HINT, postPasswordApi, validateNewPassword } from "@/lib/password";

/** Takes the reset token out of the address: "#token=..." (what the e-mail
 *  uses; a fragment is never sent to a server) or "?token=...". */
function readTokenFromLocation(): string | null {
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token");
  const token = fromHash || new URLSearchParams(window.location.search).get("token");
  return token && token.trim() ? token.trim() : null;
}

// The token from the link, read once and kept in memory only (never in
// localStorage, sessionStorage or a cookie). undefined = not read yet.
let linkToken: string | null | undefined;

function getLinkToken(): string | null {
  if (linkToken === undefined) linkToken = readTokenFromLocation();
  return linkToken;
}

function subscribeToLink(onChange: () => void): () => void {
  // A new link pasted into the address bar of this same page.
  const onHashChange = () => {
    const pasted = readTokenFromLocation();
    if (pasted) {
      linkToken = pasted;
      onChange();
    }
  };
  window.addEventListener("hashchange", onHashChange);
  return () => window.removeEventListener("hashchange", onHashChange);
}

export default function ResetPasswordPage() {
  // undefined while the page is still server-rendered HTML (no address yet).
  const token = useSyncExternalStore(subscribeToLink, getLinkToken, () => undefined);
  // How the attempt with a given link ended. Tied to that link, so a new
  // link opened in this same tab starts again with the form.
  const [outcome, setOutcome] = useState<{ token: string; result: "done" | "expired" } | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Remove the token from the address bar and the browser history so it
  // cannot be copied, bookmarked or sent on in a Referer header.
  useEffect(() => {
    if (token && (window.location.hash || window.location.search)) {
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
  }, [token]);

  const stage =
    token === undefined
      ? "checking"
      : !token
        ? "missing"
        : outcome?.token === token
          ? outcome.result
          : "form";

  const finish = (usedToken: string, result: "done" | "expired") => {
    setPassword("");
    setConfirm("");
    setOutcome({ token: usedToken, result });
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading) return;
    setError("");

    const problem = validateNewPassword(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }

    if (!token) return;
    setLoading(true);
    const result = await postPasswordApi(
      "/auth/reset-password",
      { token, new_password: password, confirm_password: confirm },
      "Something went wrong. Please try again.",
    );
    setLoading(false);

    if (result.ok) {
      // Any earlier session is over; clear the marker the dashboard guard reads.
      document.cookie = "has_session=; path=/; max-age=0; SameSite=Lax";
      finish(token, "done");
    } else if (result.status === 400) {
      finish(token, "expired"); // the link is used, expired or not valid
    } else {
      setError(result.message);
    }
  };

  if (stage === "checking") {
    return (
      <AuthShell title="Reset your password">
        <p className={styles.intro} style={{ margin: 0 }} role="status">
          Checking your link…
        </p>
      </AuthShell>
    );
  }

  if (stage === "done") {
    return (
      <AuthShell title="Password updated">
        <p className={styles.notice} role="status">
          Your password has been reset. You can now log in with your new password.
        </p>
        <Link href="/" className={styles.primaryBtn}>
          Go to login
        </Link>
      </AuthShell>
    );
  }

  if (stage === "missing" || stage === "expired") {
    return (
      <AuthShell title="This link can't be used">
        <p className={`${styles.notice} ${styles.noticeDanger}`} role="alert">
          {stage === "expired"
            ? "This password reset link has expired or has already been used. Links work for 15 minutes and only once."
            : "This password reset link is incomplete. Open the link from your email again, or request a new one."}
        </p>
        <Link href="/forgot-password" className={styles.primaryBtn}>
          Request a new link
        </Link>
        <p className={styles.footerText}>
          <Link href="/" className={styles.link}>
            Back to login
          </Link>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Reset your password" intro="Choose a new password for your account.">
      <form onSubmit={handleSubmit} noValidate>
        <PasswordField
          id="reset-password"
          label="New password"
          autoComplete="new-password"
          autoFocus
          value={password}
          onChange={setPassword}
          disabled={loading}
        />
        <PasswordField
          id="reset-confirm"
          label="Confirm password"
          autoComplete="new-password"
          value={confirm}
          onChange={setConfirm}
          disabled={loading}
        />
        <p className={styles.hint}>{PASSWORD_HINT}</p>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <button type="submit" className={styles.primaryBtn} disabled={loading}>
          {loading ? <span className={styles.spinner} aria-label="Saving" /> : "Reset Password"}
        </button>
      </form>

      <p className={styles.footerText}>
        <Link href="/" className={styles.link}>
          Back to login
        </Link>
      </p>
    </AuthShell>
  );
}
