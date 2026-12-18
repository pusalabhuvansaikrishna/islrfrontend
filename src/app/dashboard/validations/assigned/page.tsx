"use client";

// Location: src/app/dashboard/validations/assigned/page.tsx
//
// "My Validations": the videos assigned to the logged-in Validator.
// Wired to GET /validator/tasks and /validator/tasks/summary (permission
// ValidateVideo). The backend scopes both to the caller; no user id is sent.
//
// "Start validating" opens the workspace (components/validation/
// ValidationWorkspace) on the oldest pending video; it then moves through the
// remaining pending videos by itself after each decision. Clicking a row opens
// that video. Deliberately simple: the transcription, dates and the decision,
// no session / take / validity badges or other technical details.

import { useCallback, useEffect, useState } from "react";
import styles from "../../annotations/assigned/page.module.css";
import ValidationWorkspace from "@/components/validation/ValidationWorkspace";
import {
  ApiError,
  getMyValidationSummary,
  listMyValidationTasks,
  type ValidationStatus,
  type ValidatorSummary,
  type ValidatorTask,
} from "@/lib/api";

type Filter = "ASSIGNED" | "VALIDATED" | "REJECTED" | "all";

const FILTER_LABEL: Record<Filter, string> = {
  ASSIGNED: "Pending",
  VALIDATED: "Valid",
  REJECTED: "Not valid",
  all: "All",
};

const STATUS_LABEL: Record<ValidationStatus, string> = {
  PENDING_ASSIGNMENT: "Pending",
  ASSIGNED: "Pending",
  VALIDATED: "Valid",
  REJECTED: "Not valid",
};

const STATUS_BADGE_CLASS: Record<ValidationStatus, string> = {
  PENDING_ASSIGNMENT: styles.badgePending,
  ASSIGNED: styles.badgePending,
  VALIDATED: styles.badgeCompleted,
  REJECTED: styles.badgeFailed,
};

const PAGE_SIZE = 10;

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function loadErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 403) {
    return "You need the ValidateVideo permission to see the videos assigned to you for validation.";
  }
  return err instanceof Error && err.message ? err.message : "Couldn't load your validations.";
}

function summaryCount(summary: ValidatorSummary | null, filter: Filter): number | null {
  if (!summary) return null;
  if (filter === "ASSIGNED") return summary.assigned;
  if (filter === "VALIDATED") return summary.validated;
  if (filter === "REJECTED") return summary.rejected;
  return summary.total;
}

export default function MyValidationsPage() {
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [filter, setFilter] = useState<Filter>("ASSIGNED");
  const [skip, setSkip] = useState(0);
  // Bumped to refetch after the workspace recorded decisions.
  const [reloadKey, setReloadKey] = useState(0);

  const [items, setItems] = useState<ValidatorTask[] | null>(null);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<ValidatorSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The task the workspace opens on (null = closed).
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  useEffect(() => {
    const handle = setTimeout(() => {
      setSearchTerm(searchInput.trim());
      setSkip(0);
    }, 350);
    return () => clearTimeout(handle);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [list, counts] = await Promise.all([
          listMyValidationTasks({
            status: filter === "all" ? undefined : filter,
            q: searchTerm || undefined,
            // Pending: oldest assignment first (the order the workspace works in).
            sort_by: filter === "ASSIGNED" ? "assigned_at" : filter === "all" ? "assigned_at" : "decided_at",
            order: filter === "ASSIGNED" ? "asc" : "desc",
            skip,
            limit: PAGE_SIZE,
          }),
          getMyValidationSummary(),
        ]);
        if (cancelled) return;
        setItems(list.items);
        setTotal(list.total);
        setSummary(counts);
      } catch (err) {
        if (!cancelled) setError(loadErrorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filter, searchTerm, skip, reloadKey]);

  function changeFilter(next: Filter) {
    if (next === filter) return;
    setFilter(next);
    setSkip(0);
  }

  /** Opens the workspace on the oldest pending task (regardless of the current filter / search). */
  async function startValidating() {
    if (starting) return;
    setStarting(true);
    setStartError(null);
    try {
      const res = await listMyValidationTasks({ status: "ASSIGNED", sort_by: "assigned_at", order: "asc", limit: 1 });
      if (res.items.length === 0) {
        setStartError("There are no videos waiting for your validation.");
        setReloadKey((k) => k + 1);
      } else {
        setOpenTaskId(res.items[0].task_id);
      }
    } catch (err) {
      setStartError(loadErrorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  const closeWorkspace = useCallback((changed: boolean) => {
    setOpenTaskId(null);
    if (changed) setReloadKey((k) => k + 1);
  }, []);

  const pendingCount = summary?.assigned ?? 0;
  const rangeStart = total === 0 ? 0 : skip + 1;
  const rangeEnd = Math.min(skip + PAGE_SIZE, total);
  const hasPrev = skip > 0;
  const hasNext = skip + PAGE_SIZE < total;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>My Validations</h1>
        <p className={styles.subtitle}>
          Watch each video and decide whether it matches its transcription. Mark it VALID, or NOT VALID with a short
          reason.
        </p>
      </div>

      <div className={styles.controls}>
        <button
          type="button"
          className={styles.doneButton}
          onClick={startValidating}
          disabled={starting || (summary !== null && pendingCount === 0)}
        >
          {starting
            ? "Opening…"
            : summary === null
              ? "Start validating"
              : pendingCount === 0
                ? "Nothing to validate"
                : `Start validating (${pendingCount} pending)`}
        </button>
        <input
          type="text"
          placeholder="Search by transcription…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className={styles.searchInput}
        />
        <div className={styles.segmented} aria-label="Status">
          {(Object.keys(FILTER_LABEL) as Filter[]).map((f) => {
            const count = summaryCount(summary, f);
            return (
              <button
                key={f}
                type="button"
                className={`${styles.segmentButton} ${filter === f ? styles.segmentButtonActive : ""}`}
                onClick={() => changeFilter(f)}
                aria-pressed={filter === f}
              >
                {FILTER_LABEL[f]}
                {count !== null ? ` (${count})` : ""}
              </button>
            );
          })}
        </div>
      </div>

      {startError && <p className={styles.errorText}>{startError}</p>}

      {error ? (
        <p className={styles.errorText}>{error}</p>
      ) : loading && items === null ? (
        <p className={styles.stateText}>Loading your validations…</p>
      ) : !items || items.length === 0 ? (
        <p className={styles.stateText}>
          {searchTerm
            ? "No videos match this search."
            : filter === "ASSIGNED"
              ? "No videos are waiting for your validation."
              : filter === "all"
                ? "Nothing has been assigned to you for validation yet."
                : "No videos here yet."}
        </p>
      ) : (
        <>
          <p className={styles.resultCount}>
            {total} video{total === 1 ? "" : "s"}
          </p>

          <ul className={`${styles.list} ${loading ? styles.listLoading : ""}`}>
            {items.map((item) => (
              <ValidationRow key={item.task_id} item={item} onOpen={() => setOpenTaskId(item.task_id)} />
            ))}
          </ul>

          <div className={styles.pagination}>
            <span className={styles.paginationInfo}>
              Showing {rangeStart}–{rangeEnd} of {total}
            </span>
            <div className={styles.paginationButtons}>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={!hasPrev || loading}
                onClick={() => setSkip(Math.max(0, skip - PAGE_SIZE))}
              >
                Previous
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={!hasNext || loading}
                onClick={() => setSkip(skip + PAGE_SIZE)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      {openTaskId && <ValidationWorkspace initialTaskId={openTaskId} onClose={closeWorkspace} />}
    </div>
  );
}

/** One assigned video: the transcription, when it was assigned, and the decision. */
function ValidationRow({ item, onOpen }: { item: ValidatorTask; onOpen: () => void }) {
  const pending = item.status === "ASSIGNED";
  return (
    <li className={styles.row}>
      <div className={styles.rowMain}>
        <div className={styles.sentence}>{item.sentence || "—"}</div>
        {item.assigned_at && <div className={styles.rowMeta}>Assigned {formatDateTime(item.assigned_at)}</div>}
        {item.decided_at && <div className={styles.rowMeta}>Decided {formatDateTime(item.decided_at)}</div>}
        {item.decision === "INVALID" && item.invalid_reason && (
          <div className={styles.rowMeta}>Reason: {item.invalid_reason}</div>
        )}
      </div>

      <div className={styles.rowSide}>
        <span className={`${styles.badge} ${STATUS_BADGE_CLASS[item.status]}`}>{STATUS_LABEL[item.status]}</span>
        <button type="button" className={pending ? styles.doneButton : styles.secondaryButton} onClick={onOpen}>
          {pending ? "Validate" : "View"}
        </button>
      </div>
    </li>
  );
}
