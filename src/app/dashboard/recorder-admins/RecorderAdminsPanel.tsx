"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./page.module.css";
import { apiFetch, ApiError } from "./api";
import type { RecorderAdmin } from "./types";
import RecorderAdminFormModal from "./RecorderAdminFormModal";
import ResetPasswordModal from "./ResetPasswordModal";
import ConfirmStatusChangeModal from "./ConfirmStatusChangeModal";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

interface RecorderAdminsPanelProps {
  /** Lets the page header's "Add" button open the create dialog. */
  createRequested: number;
}

export default function RecorderAdminsPanel({
  createRequested,
}: RecorderAdminsPanelProps) {
  const [admins, setAdmins] = useState<RecorderAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  // "" = all, otherwise "active" | "inactive"
  const [statusFilter, setStatusFilter] = useState("");

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<RecorderAdmin | null>(null);
  const [resetting, setResetting] = useState<RecorderAdmin | null>(null);
  const [pendingStatus, setPendingStatus] = useState<RecorderAdmin | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Open the create dialog whenever the page header button is clicked.
  useEffect(() => {
    if (createRequested > 0) setCreating(true);
  }, [createRequested]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await apiFetch<RecorderAdmin[]>("/recorder-admins");
        if (!cancelled) setAdmins(data);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Couldn't load recorder admins."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, []);

  function showNotice(message: string) {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 4000);
  }

  function replaceAdmin(updated: RecorderAdmin) {
    setAdmins((prev) =>
      prev.map((a) => (a.user_id === updated.user_id ? updated : a))
    );
  }

  function handleSaved(saved: RecorderAdmin, created: boolean) {
    if (created) {
      setAdmins((prev) => [saved, ...prev]);
      showNotice(`${saved.username} was added.`);
    } else {
      replaceAdmin(saved);
      showNotice(`${saved.username} was updated.`);
    }
    setCreating(false);
    setEditing(null);
  }

  function handleStatusChanged(updated: RecorderAdmin) {
    replaceAdmin(updated);
    setPendingStatus(null);
    showNotice(
      `${updated.username} was ${updated.is_active ? "activated" : "deactivated"}.`
    );
  }

  function handlePasswordReset(admin: RecorderAdmin) {
    setResetting(null);
    showNotice(`Password reset for ${admin.username}.`);
  }

  // The list endpoint isn't paginated, so search and status filter run here.
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return admins.filter((a) => {
      if (statusFilter === "active" && !a.is_active) return false;
      if (statusFilter === "inactive" && a.is_active) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.username.toLowerCase().includes(q) ||
        (a.email ?? "").toLowerCase().includes(q)
      );
    });
  }, [admins, search, statusFilter]);

  const hasFilters = search.trim() !== "" || statusFilter !== "";

  return (
    <div className={styles.card}>
      <div className={styles.panelHeader}>
        <div className={styles.filters}>
          <input
            type="search"
            placeholder="Search by name, username, or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={styles.searchInput}
            aria-label="Search recorder admins"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={styles.filterSelect}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
        <span className={styles.countText}>
          {visible.length}
          {hasFilters ? ` of ${admins.length}` : ""}{" "}
          {admins.length === 1 && !hasFilters ? "recorder admin" : "recorder admins"}
        </span>
      </div>

      {notice && <p className={styles.successText}>{notice}</p>}

      {error ? (
        <p className={styles.errorText}>Couldn't load recorder admins: {error}</p>
      ) : loading ? (
        <p className={styles.subtitle}>Loading recorder admins…</p>
      ) : visible.length === 0 ? (
        <div className={styles.emptyState}>
          <p>
            {hasFilters
              ? "No recorder admins match your search or filter."
              : "No recorder admins yet."}
          </p>
        </div>
      ) : (
        <div className={styles.tableWrapper}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Username</th>
                <th>Email</th>
                <th>Status</th>
                <th className={styles.colCreated}>Created</th>
                <th className={styles.colUpdated}>Updated</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {visible.map((admin) => (
                <tr key={admin.user_id}>
                  <td data-label="Name">{admin.name}</td>
                  <td data-label="Username" className={styles.mutedCell}>
                    {admin.username}
                  </td>
                  <td
                    data-label="Email"
                    className={`${styles.mutedCell} ${styles.emailCell}`}
                    title={admin.email || undefined}
                  >
                    {admin.email || "—"}
                  </td>
                  <td data-label="Status">
                    <span
                      className={`${styles.statusDot} ${
                        admin.is_active
                          ? styles.statusActive
                          : styles.statusInactive
                      }`}
                    >
                      {admin.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td
                    data-label="Created"
                    className={`${styles.mutedCell} ${styles.nowrapCell} ${styles.colCreated}`}
                  >
                    {formatDate(admin.created_at)}
                  </td>
                  <td
                    data-label="Updated"
                    className={`${styles.mutedCell} ${styles.nowrapCell} ${styles.colUpdated}`}
                  >
                    {formatDateTime(admin.updated_at)}
                  </td>
                  <td className={styles.actionCell}>
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        className={styles.ghostBtn}
                        onClick={() => setEditing(admin)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className={styles.ghostBtn}
                        onClick={() => setResetting(admin)}
                      >
                        Reset password
                      </button>
                      <button
                        type="button"
                        className={styles.ghostBtn}
                        onClick={() => setPendingStatus(admin)}
                      >
                        {admin.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creating && (
        <RecorderAdminFormModal
          onClose={() => setCreating(false)}
          onSaved={handleSaved}
        />
      )}

      {editing && (
        <RecorderAdminFormModal
          admin={editing}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
        />
      )}

      {resetting && (
        <ResetPasswordModal
          admin={resetting}
          onClose={() => setResetting(null)}
          onDone={handlePasswordReset}
        />
      )}

      {pendingStatus && (
        <ConfirmStatusChangeModal
          admin={pendingStatus}
          onClose={() => setPendingStatus(null)}
          onChanged={handleStatusChanged}
        />
      )}
    </div>
  );
}