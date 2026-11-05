"use client";

import { useState } from "react";
import styles from "./page.module.css";
import { apiFetch, ApiError } from "./api";
import Modal from "./Modal";
import type { RecorderAdmin, UpdateRecorderAdminStatusPayload } from "./types";

interface ConfirmStatusChangeModalProps {
  admin: RecorderAdmin;
  onClose: () => void;
  onChanged: (admin: RecorderAdmin) => void;
}

export default function ConfirmStatusChangeModal({
  admin,
  onClose,
  onChanged,
}: ConfirmStatusChangeModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The modal always flips the current status.
  const activating = !admin.is_active;
  const actionLabel = activating ? "Activate" : "Deactivate";

  async function handleConfirm() {
    if (submitting) return;

    setSubmitting(true);
    setError(null);

    const payload: UpdateRecorderAdminStatusPayload = { is_active: activating };

    try {
      const updated = await apiFetch<RecorderAdmin>(
        `/recorder-admins/${admin.user_id}/status`,
        { method: "PATCH", body: JSON.stringify(payload) }
      );
      onChanged(updated);
    } catch (err) {
      // e.g. "You can't deactivate your own account"
      setError(
        err instanceof ApiError ? err.message : "Couldn't update this account."
      );
      setSubmitting(false);
    }
  }

  return (
    <Modal
      title={`${actionLabel} account`}
      titleId="recorder-admin-status-title"
      onClose={onClose}
      busy={submitting}
    >
      <p className={styles.subtitle}>
        {actionLabel} <strong>{admin.username}</strong>?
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
    </Modal>
  );
}