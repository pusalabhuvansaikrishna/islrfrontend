"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./page.module.css";
import { apiFetch, ApiError } from "./api";
import type { ChangeRoleUser, ChangeRoleUserList, RoleOption } from "./types";
import ConfirmRoleChangeModal from "./ConfirmRoleChangeModal";
import ConfirmStatusChangeModal from "./ConfirmStatusChangeModal";

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function ChangeRolePanel() {
  const [users, setUsers] = useState<ChangeRoleUser[]>([]);
  const [total, setTotal] = useState(0);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rolesError, setRolesError] = useState<string | null>(null);

  // `searchInput` is what's typed; `search` is the debounced value sent to
  // the backend.
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  // "" = all, otherwise "active" | "inactive"
  const [statusFilter, setStatusFilter] = useState("");
  const [offset, setOffset] = useState(0);

  // A role change waiting for the user to confirm it.
  const [pending, setPending] = useState<{
    user: ChangeRoleUser;
    role: RoleOption;
  } | null>(null);
  // An activate / deactivate waiting for the user to confirm it.
  const [pendingStatus, setPendingStatus] = useState<ChangeRoleUser | null>(
    null
  );
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Assignable roles (everything except SuperAdmin) — loaded once.
  useEffect(() => {
    let cancelled = false;

    async function loadRoles() {
      try {
        const data = await apiFetch<RoleOption[]>("/change-role/roles");
        if (!cancelled) setRoles(data);
      } catch (err) {
        if (!cancelled) {
          setRolesError(
            err instanceof ApiError ? err.message : "Couldn't load roles."
          );
        }
      }
    }

    loadRoles();
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounce typing so we don't hit the API on every keystroke, and jump
  // back to the first page whenever the search changes.
  useEffect(() => {
    const next = searchInput.trim();
    if (next === search) return;
    const t = setTimeout(() => {
      setSearch(next);
      setOffset(0);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [searchInput, search]);

  // Users — refetched whenever search, role filter or page changes.
  useEffect(() => {
    let cancelled = false;

    async function loadUsers() {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(offset),
      });
      if (search) params.set("search", search);
      if (roleFilter) params.set("role", roleFilter);
      if (statusFilter) {
        params.set("is_active", statusFilter === "active" ? "true" : "false");
      }

      try {
        const data = await apiFetch<ChangeRoleUserList>(
          `/change-role/users?${params.toString()}`
        );
        if (!cancelled) {
          setUsers(data.items);
          setTotal(data.total);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : "Couldn't load users."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadUsers();
    return () => {
      cancelled = true;
    };
  }, [search, roleFilter, statusFilter, offset]);

  useEffect(() => {
    return () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, []);

  function handleSelectRole(user: ChangeRoleUser, roleId: string) {
    if (roleId === user.role.role_id) return;
    const role = roles.find((r) => r.role_id === roleId);
    if (role) setPending({ user, role });
  }

  function handleChanged(updated: ChangeRoleUser) {
    setUsers((prev) =>
      prev.map((u) => (u.user_id === updated.user_id ? updated : u))
    );
    setPending(null);
    showNotice(`${updated.username} is now ${updated.role.name}.`);
  }

  function handleStatusChanged(updated: ChangeRoleUser) {
    setUsers((prev) =>
      prev.map((u) => (u.user_id === updated.user_id ? updated : u))
    );
    setPendingStatus(null);
    showNotice(
      `${updated.username} was ${updated.is_active ? "activated" : "deactivated"}.`
    );
  }

  function showNotice(message: string) {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 4000);
  }

  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + users.length, total);
  const hasFilters = search !== "" || roleFilter !== "" || statusFilter !== "";

  return (
    <div className={styles.card}>
      <div className={styles.panelHeader}>
        <div className={styles.filters}>
          <input
            type="search"
            placeholder="Search by name, username, or email"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className={styles.searchInput}
            aria-label="Search users"
          />
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setOffset(0);
            }}
            className={styles.filterSelect}
            aria-label="Filter by role"
          >
            <option value="">All roles</option>
            {roles.map((r) => (
              <option key={r.role_id} value={r.name}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setOffset(0);
            }}
            className={styles.filterSelect}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
        <span className={styles.countText}>
          {total} {total === 1 ? "user" : "users"}
        </span>
      </div>

      {notice && <p className={styles.successText}>{notice}</p>}
      {rolesError && (
        <p className={styles.errorText}>
          Couldn't load roles: {rolesError}. Role changes are unavailable.
        </p>
      )}

      {error ? (
        <p className={styles.errorText}>Couldn't load users: {error}</p>
      ) : loading && users.length === 0 ? (
        <p className={styles.subtitle}>Loading users…</p>
      ) : users.length === 0 ? (
        <div className={styles.emptyState}>
          <p>
            {hasFilters
              ? "No users match your search or filter."
              : "No users available."}
          </p>
        </div>
      ) : (
        <>
          <div
            className={`${styles.tableWrapper} ${
              loading ? styles.tableLoading : ""
            }`}
          >
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Username</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th className={styles.colCreated}>Created</th>
                  <th className={styles.colUpdated}>Updated</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  // Make sure the current role is always an option, even if
                  // the roles list hasn't loaded.
                  const options = roles.some(
                    (r) => r.role_id === user.role.role_id
                  )
                    ? roles
                    : [user.role, ...roles];

                  return (
                    <tr key={user.user_id}>
                      <td data-label="Name">{user.name}</td>
                      <td data-label="Username" className={styles.mutedCell}>
                        {user.username}
                      </td>
                      <td
                        data-label="Email"
                        className={`${styles.mutedCell} ${styles.emailCell}`}
                        title={user.email || undefined}
                      >
                        {user.email || "—"}
                      </td>
                      <td data-label="Role">
                        {user.role_locked ? (
                          <span className={styles.lockedRole}>
                            {user.role.name}
                            <span className={styles.lockedBadge}>Locked</span>
                          </span>
                        ) : (
                          <select
                            value={user.role.role_id}
                            onChange={(e) =>
                              handleSelectRole(user, e.target.value)
                            }
                            className={styles.roleSelect}
                            aria-label={`Role for ${user.username}`}
                            disabled={roles.length === 0}
                          >
                            {options.map((r) => (
                              <option key={r.role_id} value={r.role_id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td data-label="Status">
                        <span
                          className={`${styles.statusDot} ${
                            user.is_active
                              ? styles.statusActive
                              : styles.statusInactive
                          }`}
                        >
                          {user.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td
                        data-label="Created"
                        className={`${styles.mutedCell} ${styles.nowrapCell} ${styles.colCreated}`}
                      >
                        {formatDate(user.created_at)}
                      </td>
                      <td
                        data-label="Updated"
                        className={`${styles.mutedCell} ${styles.nowrapCell} ${styles.colUpdated}`}
                      >
                        {formatDateTime(user.updated_at)}
                      </td>
                      <td className={styles.actionCell}>
                        {user.role_locked ? (
                          <span className={styles.mutedCell}>—</span>
                        ) : (
                          <button
                            type="button"
                            className={styles.ghostBtn}
                            onClick={() => setPendingStatus(user)}
                          >
                            {user.is_active ? "Deactivate" : "Activate"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className={styles.pagination}>
            <span className={styles.countText}>
              Showing {from}–{to} of {total}
            </span>
            <div className={styles.paginationButtons}>
              <button
                type="button"
                className={styles.ghostBtn}
                onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
                disabled={offset === 0 || loading}
              >
                Previous
              </button>
              <button
                type="button"
                className={styles.ghostBtn}
                onClick={() => setOffset((o) => o + PAGE_SIZE)}
                disabled={offset + PAGE_SIZE >= total || loading}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      {pending && (
        <ConfirmRoleChangeModal
          user={pending.user}
          newRole={pending.role}
          onClose={() => setPending(null)}
          onChanged={handleChanged}
        />
      )}

      {pendingStatus && (
        <ConfirmStatusChangeModal
          user={pendingStatus}
          onClose={() => setPendingStatus(null)}
          onChanged={handleStatusChanged}
        />
      )}
    </div>
  );
}