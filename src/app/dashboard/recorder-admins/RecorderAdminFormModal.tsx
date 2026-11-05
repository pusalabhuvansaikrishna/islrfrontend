"use client";

import { useState, type FormEvent } from "react";
import styles from "./page.module.css";
import { apiFetch, ApiError } from "./api";
import Modal from "./Modal";
import { PASSWORD_HINT, validatePassword } from "./password";
import type {
  CreateRecorderAdminPayload,
  RecorderAdmin,
  UpdateRecorderAdminPayload,
} from "./types";

interface RecorderAdminFormModalProps {
  /** Pass an admin to edit; omit to create a new one. */
  admin?: RecorderAdmin;
  onClose: () => void;
  onSaved: (admin: RecorderAdmin, created: boolean) => void;
}

export default function RecorderAdminFormModal({
  admin,
  onClose,
  onSaved,
}: RecorderAdminFormModalProps) {
  const editing = !!admin;

  const [name, setName] = useState(admin?.name ?? "");
  const [username, setUsername] = useState(admin?.username ?? "");
  const [email, setEmail] = useState(admin?.email ?? "");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    if (!name.trim() || !username.trim()) {
      setError("Name and username are required.");
      return;
    }
    if (!editing) {
      const pwError = validatePassword(password);
      if (pwError) {
        setError(pwError);
        return;
      }
    }

    setSubmitting(true);
    setError(null);

    try {
      if (admin) {
        const payload: UpdateRecorderAdminPayload = {
          name: name.trim(),
          username: username.trim(),
        };
        if (email.trim()) payload.email = email.trim();

        const updated = await apiFetch<RecorderAdmin>(
          `/recorder-admins/${admin.user_id}`,
          { method: "PUT", body: JSON.stringify(payload) }
        );
        onSaved(updated, false);
      } else {
        const payload: CreateRecorderAdminPayload = {
          name: name.trim(),
          username: username.trim(),
          password,
        };
        if (email.trim()) payload.email = email.trim();

        const created = await apiFetch<RecorderAdmin>("/recorder-admins", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onSaved(created, true);
      }
    } catch (err) {
      // Backend explains conflicts (username / email taken, weak password...).
      setError(
        err instanceof ApiError
          ? err.message
          : editing
            ? "Couldn't update this recorder admin."
            : "Couldn't create this recorder admin."
      );
      setSubmitting(false);
    }
  }

  return (
    <Modal
      title={editing ? "Edit recorder admin" : "Add recorder admin"}
      titleId="recorder-admin-form-title"
      onClose={onClose}
      busy={submitting}
    >
      <form onSubmit={handleSubmit} className={styles.form}>
        <label className={styles.field}>
          <span className={styles.label}>Name</span>
          <input
            className={styles.input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            required
          />
        </label>

        <label className={styles.field}>
          <span className={styles.label}>Username</span>
          <input
            className={styles.input}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
            required
          />
        </label>

        <label className={styles.field}>
          <span className={styles.label}>Email (optional)</span>
          <input
            className={styles.input}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        {!editing && (
          <label className={styles.field}>
            <span className={styles.label}>Password</span>
            <input
              className={styles.input}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
            <span className={styles.hint}>{PASSWORD_HINT}</span>
          </label>
        )}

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
            {submitting ? "Saving…" : editing ? "Save changes" : "Create"}
          </button>
        </div>
      </form>
    </Modal>
  );
}