"use client";

// "Forgot username?": e-mails the username(s) registered with an address
// (POST /auth/forgot-username, routers/username_reminder.py in the backend).
// The username is never shown here, only sent to the account's own mailbox.

import { useState, type FormEvent } from "react";
import Link from "next/link";
import AuthShell, { authStyles as styles } from "@/components/AuthShell";
import { EMAIL_PATTERN, postPasswordApi } from "@/lib/password";

// Shown whether or not the address belongs to an account, so this page
// cannot be used to find out who is registered.
const GENERIC_MESSAGE =
  "If an account exists with this email address, you will receive an email with your username.";

export default function ForgotUsernamePage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading) return;
    setError("");

    const address = email.trim();
    if (!address) {
      setError("Please enter your email address.");
      return;
    }
    if (address.length > 255 || !EMAIL_PATTERN.test(address)) {
      setError("Please enter a valid email address.");
      return;
    }

    setLoading(true);
    const result = await postPasswordApi(
      "/auth/forgot-username",
      { email: address },
      "Something went wrong. Please try again.",
    );
    setLoading(false);

    if (result.ok) {
      setSent(true);
    } else if (result.status === 422) {
      setError("Please enter a valid email address.");
    } else {
      setError(result.message);
    }
  };

  return (
    <AuthShell
      title="Forgot your username?"
      intro={sent ? undefined : "Enter the email address of your account and we will email you your username."}
    >
      {sent ? (
        <>
          <p className={styles.notice} role="status">
            {GENERIC_MESSAGE}
          </p>
          <p className={styles.hint} style={{ margin: "0 0 8px" }}>
            If nothing arrives, check your spam folder, or ask an administrator for help.
          </p>
          <Link href="/" className={styles.primaryBtn}>
            Back to login
          </Link>
        </>
      ) : (
        <>
          <form onSubmit={handleSubmit} noValidate>
            <div className={styles.fieldGroup}>
              <label htmlFor="forgot-username-email" className={styles.label}>
                Email address
              </label>
              <input
                id="forgot-username-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={styles.input}
                maxLength={255}
                spellCheck={false}
                disabled={loading}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "forgot-username-error" : undefined}
              />
            </div>

            {error && (
              <p id="forgot-username-error" className={styles.error} role="alert">
                {error}
              </p>
            )}

            <button type="submit" className={styles.primaryBtn} disabled={loading}>
              {loading ? <span className={styles.spinner} aria-label="Sending" /> : "Submit"}
            </button>
          </form>

          <p className={styles.footerText}>
            Remembered it?{" "}
            <Link href="/" className={styles.link}>
              Back to login
            </Link>
          </p>
          <p className={styles.footerText}>
            Forgot your password instead?{" "}
            <Link href="/forgot-password" className={styles.link}>
              Reset it
            </Link>
          </p>
        </>
      )}
    </AuthShell>
  );
}
