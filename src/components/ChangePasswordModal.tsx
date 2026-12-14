"use client";

import { useEffect, useState, type FormEvent } from "react";
import styles from "./RequestAccountModal.module.css";
import PasswordField from "./PasswordField";
import { ApiError, changePassword } from "@/lib/api";
import { PASSWORD_HINT, validateNewPassword } from "@/lib/password";

/** "Change password" for the logged-in user (profile menu in the header).
 *  Separate from the forgot-password flow: it asks for the current password. */
export default function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  // Lock page scroll while the modal is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Close on Escape (not while submitting)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [loading, onClose]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading) return;
    setError("");

    if (!current) {
      setError("Please enter your current password.");
      return;
    }
    const problem = validateNewPassword(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    if (password === current) {
      setError("The new password must be different from the current password.");
      return;
    }

    setLoading(true);
    try {
      await changePassword({
        current_password: current,
        new_password: password,
        confirm_password: confirm,
      });
      setCurrent("");
      setPassword("");
      setConfirm("");
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError) {
        // 422 messages arrive as "body.new_password: Value error, ..."
        setError(err.message.replace(/(^|;\s*)[\w.]*:\s*(Value error,\s*)?/g, "$1"));
      } else {
        setError("Unable to connect to the server. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={styles.overlay}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div
        className={styles.dialog}
        style={{ maxWidth: 440 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
      >
        <div className={styles.dialogHeader}>
          <h2 id="change-password-title" className={styles.title}>
            Change password
          </h2>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            disabled={loading}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {done ? (
          <div className={styles.success}>
            <p className={styles.successText} role="status">
              Your password has been changed. Other devices signed in to your account have been
              signed out.
            </p>
            <button type="button" className={styles.primaryBtn} onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <p className={styles.intro}>
              Enter your current password, then choose a new one.
            </p>

            <PasswordField
              id="change-current"
              label="Current password"
              autoComplete="current-password"
              autoFocus
              value={current}
              onChange={setCurrent}
              disabled={loading}
            />
            <PasswordField
              id="change-new"
              label="New password"
              autoComplete="new-password"
              value={password}
              onChange={setPassword}
              disabled={loading}
            />
            <PasswordField
              id="change-confirm"
              label="Confirm new password"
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

            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={onClose}
                disabled={loading}
              >
                Cancel
              </button>
              <button type="submit" className={styles.primaryBtn} disabled={loading}>
                {loading ? <span className={styles.spinner} /> : "Change password"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
