"use client";

import { useState, type FormEvent } from "react";
import styles from "./page.module.css";
import { apiFetch, ApiError } from "./api";
import Modal from "./Modal";
import { PASSWORD_HINT, validatePassword } from "./password";
import type {
  RecorderAdmin,
  ResetRecorderAdminPasswordPayload,
} from "./types";

interface ResetPasswordModalProps {
  admin: RecorderAdmin;
  onClose: () => void;
  onDone: (admin: RecorderAdmin) => void;
}

export default function ResetPasswordModal({
  admin,
  onClose,
  onDone,
}: ResetPasswordModalProps) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const pwError = validatePassword(password);
    if (pwError) {
      setError(pwError);
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setSubmitting(true);
    setError(null);

    const payload: ResetRecorderAdminPasswordPayload = { new_password: password };

    try {
      await apiFetch<{ detail: string }>(
        `/recorder-admins/${admin.user_id}/reset-password`,
        { method: "POST", body: JSON.stringify(payload) }
      );
      onDone(admin);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Couldn't reset the password."
      );
      setSubmitting(false);
    }
  }

  return (
    <Modal
      title="Reset password"
      titleId="recorder-admin-reset-title"
      onClose={onClose}
      busy={submitting}
    >
      <p className={styles.subtitle}>
        Set a new password for <strong>{admin.username}</strong>.
      </p>

      <form onSubmit={handleSubmit} className={styles.form}>
        <label className={styles.field}>
          <span className={styles.label}>New password</span>
          <input
            className={styles.input}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            autoFocus
            required
          />
          <span className={styles.hint}>{PASSWORD_HINT}</span>
        </label>

        <label className={styles.field}>
          <span className={styles.label}>Confirm password</span>
          <input
            className={styles.input}
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            required
          />
        </label>

        {error && <p className={styles.errorText}>{error}</p>}

        <div className={styles.modalActions}>
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </button>
          <button type="submit" className={styles.primaryBtn} disabled={submitting}>
            {submitting ? "Saving…" : "Reset password"}
          </button>
        </div>
      </form>
    </Modal>
  );
}