"use client";

import { useState } from "react";
import styles from "./page.module.css";
import { apiFetch, ApiError } from "./api";
import type { ChangeRoleUser, UpdateUserStatusPayload } from "./types";

interface ConfirmStatusChangeModalProps {
  user: ChangeRoleUser;
  onClose: () => void;
  onChanged: (user: ChangeRoleUser) => void;
}

export default function ConfirmStatusChangeModal({
  user,
  onClose,
  onChanged,
}: ConfirmStatusChangeModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The modal always flips the current status.
  const activating = !user.is_active;
  const actionLabel = activating ? "Activate" : "Deactivate";

  async function handleConfirm() {
    if (submitting) return;

    setSubmitting(true);
    setError(null);

    const payload: UpdateUserStatusPayload = { is_active: activating };

    try {
      const updated = await apiFetch<ChangeRoleUser>(
        `/change-role/users/${user.user_id}/status`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      );
      onChanged(updated);
    } catch (err) {
      // Backend explains rejections (own account, SuperAdmin, missing
      // permission, ...) — show its message as-is.
      setError(
        err instanceof ApiError ? err.message : "Couldn't update this account."
      );
      setSubmitting(false);
    }
  }

  return (
    <div
      className={styles.modalOverlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-status-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className={styles.modal}>
        <div className={styles.modalHeader}>
          <h3 id="change-status-title" className={styles.modalTitle}>
            {actionLabel} account
          </h3>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <p className={styles.subtitle}>
          {actionLabel} <strong>{user.username}</strong>?
        </p>
        <p className={styles.modalNote}>
          {activating
            ? "They'll be able to sign in again."
            : "They won't be able to sign in until the account is activated again."}
        </p>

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
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={handleConfirm}
            disabled={submitting}
          >
            {submitting ? "Saving…" : actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}