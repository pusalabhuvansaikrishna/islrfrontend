"use client";

import { useState } from "react";
import styles from "./page.module.css";
import { apiFetch, ApiError } from "./api";
import type {
  ChangeRoleUser,
  RoleOption,
  UpdateUserRolePayload,
} from "./types";

interface ConfirmRoleChangeModalProps {
  user: ChangeRoleUser;
  newRole: RoleOption;
  onClose: () => void;
  onChanged: (user: ChangeRoleUser) => void;
}

export default function ConfirmRoleChangeModal({
  user,
  newRole,
  onClose,
  onChanged,
}: ConfirmRoleChangeModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (submitting) return;

    setSubmitting(true);
    setError(null);

    const payload: UpdateUserRolePayload = { role_id: newRole.role_id };

    try {
      const updated = await apiFetch<ChangeRoleUser>(
        `/change-role/users/${user.user_id}/role`,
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
        err instanceof ApiError ? err.message : "Couldn't change this role."
      );
      setSubmitting(false);
    }
  }

  return (
    <div
      className={styles.modalOverlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-role-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className={styles.modal}>
        <div className={styles.modalHeader}>
          <h3 id="change-role-title" className={styles.modalTitle}>
            Change role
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
          Change <strong>{user.username}</strong> from{" "}
          <strong>{user.role.name}</strong> to <strong>{newRole.name}</strong>?
        </p>
        <p className={styles.modalNote}>
          Their access and the pages they can see will change.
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
            {submitting ? "Changing…" : "Change role"}
          </button>
        </div>
      </div>
    </div>
  );
}