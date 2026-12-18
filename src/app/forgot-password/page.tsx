"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import AuthShell, { authStyles as styles } from "@/components/AuthShell";
import { EMAIL_PATTERN, postPasswordApi } from "@/lib/password";

// Shown whether or not the address belongs to an account, so this page
// cannot be used to find out who is registered.
const GENERIC_MESSAGE =
  "If an account exists with this email address, you will receive a password reset link.";

export default function ForgotPasswordPage() {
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
      "/auth/forgot-password",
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
      title="Forgot your password?"
      intro={
        sent
          ? undefined
          : "Enter the email address of your account and we will send you a link to choose a new password."
      }
    >
      {sent ? (
        <>
          <p className={styles.notice} role="status">
            {GENERIC_MESSAGE}
          </p>
          <p className={styles.hint} style={{ margin: "0 0 8px" }}>
            The link works for 15 minutes and can be used once. If nothing arrives, check your spam
            folder, or ask an administrator to reset your password.
          </p>
          <Link href="/" className={styles.primaryBtn}>
            Back to login
          </Link>
        </>
      ) : (
        <>
          <form onSubmit={handleSubmit} noValidate>
            <div className={styles.fieldGroup}>
              <label htmlFor="forgot-email" className={styles.label}>
                Email address
              </label>
              <input
                id="forgot-email"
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
                aria-describedby={error ? "forgot-error" : undefined}
              />
            </div>

            {error && (
              <p id="forgot-error" className={styles.error} role="alert">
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
            Forgot your username instead?{" "}
            <Link href="/forgot-username" className={styles.link}>
              Get it by email
            </Link>
          </p>
        </>
      )}
    </AuthShell>
  );
}
