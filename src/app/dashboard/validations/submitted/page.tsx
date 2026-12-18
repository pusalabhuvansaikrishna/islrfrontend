"use client";

// Location: src/app/dashboard/validations/submitted/page.tsx
//
// "Submitted Validations": every video submitted for validation, newest first,
// kept separate from annotation submissions. Admin roles assign a submission to
// a Validator, reassign an undecided one, and see each submission's history.
//
// Wired to (routers/validation_tasks.py; SuperAdmin / Admin / RecorderAdmin +
// ApproveValidations):
//   GET  /validation-tasks               list (status / search / paging)
//   GET  /validation-tasks/summary       counts per status
//   GET  /validation-tasks/validators    active Validators (+ ListValidators)
//   GET  /validation-tasks/{id}          details + full audit history
//   POST /validation-tasks/{id}/assign   first assignment
//   POST /validation-tasks/{id}/reassign optimistic: sends the Validator shown
//                                        on screen; 409 if it changed meanwhile
//   POST /validation-tasks/bulk-assign   tick unassigned submissions (max 100,
//                                        kept across pages) and assign them all
//                                        to one Validator
//
// Click a thumbnail to watch the video in the (read-only) review workspace.

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../../annotations/all/page.module.css";
import AnnotationReviewModal from "@/components/annotations/AnnotationReviewModal";
import RequireRole from "@/components/RequireRole";
import {
  ApiError,
  assignValidationTask,
  assignValidationTasksBulk,
  getValidationCounts,
  getValidationTask,
  listValidationTasks,
  listValidatorOptions,
  reassignValidationTask,
  takeVideoUrl,
  type ValidationCounts,
  type ValidationEvent,
  type ValidationStatus,
  type ValidationTask,
  type ValidationTaskDetail,
  type ValidatorOption,
} from "@/lib/api";

type StatusFilter = "all" | ValidationStatus;

const STATUS_LABEL: Record<StatusFilter, string> = {
  all: "All",
  PENDING_ASSIGNMENT: "Awaiting assignment",
  ASSIGNED: "Assigned",
  VALIDATED: "Valid",
  REJECTED: "Not valid",
};

const STATUS_BADGE_CLASS: Record<ValidationStatus, string> = {
  PENDING_ASSIGNMENT: styles.badgePending,
  ASSIGNED: styles.badgeProcessing,
  VALIDATED: styles.badgeCompleted,
  REJECTED: styles.badgeFailed,
};

const EVENT_LABEL: Record<ValidationEvent["event_type"], string> = {
  SUBMITTED: "Submitted",
  ASSIGNED: "Assigned",
  REASSIGNED: "Reassigned",
  VALIDATED: "Marked valid",
  REJECTED: "Marked not valid",
};

const PAGE_SIZE = 10;

/** Most tasks one bulk assign may cover (backend MAX_BULK). */
const MAX_BULK_ASSIGN = 100;

/** Bulk assign only gives unassigned tasks a Validator; it never moves assigned ones. */
const canBulkAssign = (status: ValidationStatus) => status === "PENDING_ASSIGNMENT";

/** Only undecided tasks can be (re)assigned; mirrors the backend. */
const canAssign = (status: ValidationStatus) => status === "PENDING_ASSIGNMENT" || status === "ASSIGNED";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) return "—";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function loadErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 403) {
    return "You need the ApproveValidations permission and the SuperAdmin, Admin or RecorderAdmin role to see submitted validations.";
  }
  return errorMessage(err, "Couldn't load submitted validations.");
}

/** Esc closes the modal, and the page behind it stops scrolling while it's open. */
function useModalBehavior(onClose: () => void) {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);
}

export default function SubmittedValidationsPage() {
  return (
    <RequireRole allowed={["SuperAdmin", "Admin", "RecorderAdmin"]}>
      <SubmittedValidations />
    </RequireRole>
  );
}

function SubmittedValidations() {
  const [searchInput, setSearchInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [skip, setSkip] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  const [items, setItems] = useState<ValidationTask[] | null>(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<ValidationCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [preview, setPreview] = useState<ValidationTask | null>(null);
  const [assignTarget, setAssignTarget] = useState<ValidationTask | null>(null);
  const [historyTarget, setHistoryTarget] = useState<ValidationTask | null>(null);

  // Ticked unassigned tasks for bulk assign. Lives here so it survives paging.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);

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
        const [list, summary] = await Promise.all([
          listValidationTasks({
            status: status === "all" ? undefined : status,
            q: searchTerm || undefined,
            sort_by: "submitted_at",
            order: "desc",
            skip,
            limit: PAGE_SIZE,
          }),
          getValidationCounts(),
        ]);
        if (cancelled) return;
        setItems(list.items);
        setTotal(list.total);
        setCounts(summary);
      } catch (err) {
        if (!cancelled) setError(loadErrorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, searchTerm, skip, reloadKey]);

  function changeStatus(next: StatusFilter) {
    if (next === status) return;
    setStatus(next);
    setSkip(0);
  }

  async function submitAssign(task: ValidationTask, validator: ValidatorOption, note: string) {
    // Reassign is optimistic: it tells the server which Validator we saw, so
    // a concurrent change by another admin is reported instead of overwritten.
    const updated = task.assigned_to_user_id
      ? await reassignValidationTask(task.task_id, validator.user_id, task.assigned_to_user_id, note.trim() || null)
      : await assignValidationTask(task.task_id, validator.user_id);
    setAssignTarget(null);
    setNotice(`${task.assigned_to_user_id ? "Reassigned" : "Assigned"} to ${validator.name}.`);
    setItems((prev) => (prev ? prev.map((i) => (i.task_id === updated.task_id ? updated : i)) : prev));
    // Counts per status changed; refetch so the tabs and filters stay right.
    setReloadKey((k) => k + 1);
  }

  // ---- Selection / bulk assign ----

  function toggleSelected(taskId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else if (next.size < MAX_BULK_ASSIGN) next.add(taskId);
      return next;
    });
  }

  const assignableOnPage = useMemo(
    () => (items ?? []).filter((i) => canBulkAssign(i.status)).map((i) => i.task_id),
    [items],
  );
  const selectedOnPage = assignableOnPage.filter((id) => selected.has(id)).length;
  const allOnPageSelected = assignableOnPage.length > 0 && selectedOnPage === assignableOnPage.length;
  const someOnPageSelected = selectedOnPage > 0 && !allOnPageSelected;

  function toggleAllOnPage() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        assignableOnPage.forEach((id) => next.delete(id));
      } else {
        for (const id of assignableOnPage) {
          if (next.size >= MAX_BULK_ASSIGN) break;
          next.add(id);
        }
      }
      return next;
    });
  }

  /** Ticks every unassigned submission matching the search (oldest first, up to MAX_BULK_ASSIGN). */
  async function selectAllUnassigned() {
    if (selectingAll) return;
    setSelectingAll(true);
    try {
      const res = await listValidationTasks({
        status: "PENDING_ASSIGNMENT",
        q: searchTerm || undefined,
        sort_by: "submitted_at",
        order: "asc",
        skip: 0,
        limit: MAX_BULK_ASSIGN,
      });
      setSelected(new Set(res.items.map((i) => i.task_id)));
    } catch (err) {
      setNotice(errorMessage(err, "Couldn't select the unassigned submissions."));
    } finally {
      setSelectingAll(false);
    }
  }

  async function submitBulkAssign(validator: ValidatorOption) {
    const ids = Array.from(selected);
    const res = await assignValidationTasksBulk(ids, validator.user_id);
    setSelected(new Set());
    setBulkAssignOpen(false);

    const parts = [`${res.assigned} assigned to ${validator.name}`];
    if (res.skipped_already_assigned > 0) parts.push(`${res.skipped_already_assigned} already had a validator`);
    if (res.skipped_decided > 0) parts.push(`${res.skipped_decided} already decided`);
    if (res.skipped_own_annotation > 0) {
      parts.push(`${res.skipped_own_annotation} skipped because ${validator.name} annotated them`);
    }
    if (res.not_found > 0) parts.push(`${res.not_found} not found`);
    setNotice(parts.join(" · "));
    // Statuses and counts changed; refetch so the tabs and rows stay right.
    setReloadKey((k) => k + 1);
  }

  const selectedCount = selected.size;
  const selectionAtLimit = selectedCount >= MAX_BULK_ASSIGN;
  const unassignedTotal = counts?.PENDING_ASSIGNMENT ?? 0;

  const rangeStart = total === 0 ? 0 : skip + 1;
  const rangeEnd = Math.min(skip + PAGE_SIZE, total);
  const hasPrev = skip > 0;
  const hasNext = skip + PAGE_SIZE < total;
  const hasFilters = Boolean(searchTerm) || status !== "all";

  return (
    <div className={`${styles.page} ${selectedCount > 0 ? styles.pageWithBar : ""}`}>
      <div className={styles.header}>
        <h1 className={styles.title}>Submitted Validations</h1>
        <p className={styles.subtitle}>
          Videos submitted for validation. Assign each one to a Validator, who marks it valid or not valid. Tick
          unassigned videos (or select all unassigned) to assign many to one Validator at once.
        </p>
      </div>

      <div className={styles.controls}>
        <input
          type="text"
          placeholder="Search by sentence or video id…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className={styles.searchInput}
        />
        <div className={styles.segmented} aria-label="Status">
          {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((s) => {
            const count = counts ? (s === "all" ? counts.total : counts[s]) : null;
            return (
              <button
                key={s}
                type="button"
                className={`${styles.segmentButton} ${status === s ? styles.segmentButtonActive : ""}`}
                onClick={() => changeStatus(s)}
                aria-pressed={status === s}
              >
                {STATUS_LABEL[s]}
                {count !== null ? ` (${count})` : ""}
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div className={styles.notice} role="status">
          <span>{notice}</span>
          <button type="button" className={styles.noticeClose} onClick={() => setNotice(null)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      {error ? (
        <p className={styles.errorText}>{error}</p>
      ) : loading && items === null ? (
        <p className={styles.stateText}>Loading submitted validations…</p>
      ) : !items || items.length === 0 ? (
        <p className={styles.stateText}>
          {hasFilters ? "No submissions match these filters." : "No videos have been submitted for validation yet."}
        </p>
      ) : (
        <>
          <div className={styles.listToolbar}>
            <div className={styles.selectAll}>
              <label className={styles.selectAll}>
                <RowCheckbox
                  checked={allOnPageSelected}
                  indeterminate={someOnPageSelected}
                  disabled={assignableOnPage.length === 0}
                  onChange={toggleAllOnPage}
                  label="Select all unassigned videos on this page"
                />
                <span>Select unassigned on this page</span>
              </label>
              {unassignedTotal > assignableOnPage.length && (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => void selectAllUnassigned()}
                  disabled={selectingAll}
                  title={`Tick every unassigned submission${searchTerm ? " matching the search" : ""}, oldest first (max ${MAX_BULK_ASSIGN})`}
                >
                  {selectingAll
                    ? "Selecting…"
                    : `Select all unassigned (${Math.min(unassignedTotal, MAX_BULK_ASSIGN)}${unassignedTotal > MAX_BULK_ASSIGN ? ` of ${unassignedTotal}` : ""})`}
                </button>
              )}
            </div>
            <p className={styles.resultCount}>
              {total} submission{total === 1 ? "" : "s"}
            </p>
          </div>

          <ul className={`${styles.list} ${loading ? styles.listLoading : ""}`}>
            {items.map((item) => (
              <TaskRow
                key={item.task_id}
                item={item}
                selected={selected.has(item.task_id)}
                onToggleSelected={() => toggleSelected(item.task_id)}
                onPreview={() => setPreview(item)}
                onAssign={() => setAssignTarget(item)}
                onHistory={() => setHistoryTarget(item)}
              />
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

      {/* Floating bar: appears while submissions are ticked. */}
      {selectedCount > 0 && (
        <div className={styles.bulkBar} role="region" aria-label="Bulk actions">
          <div className={styles.bulkBarInfo}>
            <span className={styles.bulkBarCount}>
              {selectedCount} video{selectedCount === 1 ? "" : "s"} selected
            </span>
            {selectionAtLimit && <span className={styles.bulkBarNote}>Maximum of {MAX_BULK_ASSIGN} per action</span>}
          </div>
          <div className={styles.bulkBarActions}>
            <button type="button" className={styles.bulkBarClear} onClick={() => setSelected(new Set())}>
              Clear
            </button>
            <button type="button" className={styles.bulkBarPrimary} onClick={() => setBulkAssignOpen(true)}>
              Assign selected
            </button>
          </div>
        </div>
      )}

      {preview && (
        <AnnotationReviewModal
          target={preview}
          readOnly
          singleVideo
          extraBadges={
            <span className={`${styles.badge} ${STATUS_BADGE_CLASS[preview.status]}`}>
              Validation: {STATUS_LABEL[preview.status]}
            </span>
          }
          onClose={() => setPreview(null)}
        />
      )}
      {assignTarget && (
        <AssignValidatorModal
          task={assignTarget}
          onClose={() => setAssignTarget(null)}
          onSubmit={(validator, note) => submitAssign(assignTarget, validator, note)}
        />
      )}
      {bulkAssignOpen && (
        <AssignValidatorModal
          bulkCount={selectedCount}
          onClose={() => setBulkAssignOpen(false)}
          onSubmit={(validator) => submitBulkAssign(validator)}
        />
      )}
      {historyTarget && <HistoryModal task={historyTarget} onClose={() => setHistoryTarget(null)} />}
    </div>
  );
}

/** One submission: thumbnail, sentence, who submitted / annotated it, status, validator and actions. */
function TaskRow({
  item,
  selected,
  onToggleSelected,
  onPreview,
  onAssign,
  onHistory,
}: {
  item: ValidationTask;
  selected: boolean;
  onToggleSelected: () => void;
  onPreview: () => void;
  onAssign: () => void;
  onHistory: () => void;
}) {
  const selectable = canBulkAssign(item.status);
  return (
    <li className={`${styles.row} ${selected ? styles.rowSelected : ""}`}>
      <RowCheckbox
        checked={selected}
        disabled={!selectable}
        onChange={onToggleSelected}
        label={`Select ${item.angle} video: ${item.sentence}`}
        title={selectable ? undefined : "Only unassigned videos can be bulk assigned (use Reassign for the others)"}
      />
      <button type="button" className={styles.thumbButton} onClick={onPreview} aria-label={`Open ${item.angle} video`}>
        <LazyThumb src={takeVideoUrl(item)} />
        <span className={styles.angleLabel}>{item.angle}</span>
        <span className={styles.durationLabel}>{formatDuration(item.duration_seconds)}</span>
        <span className={styles.playOverlay} aria-hidden="true">
          ▶
        </span>
      </button>

      <div className={styles.rowMain}>
        <div className={styles.sentence}>{item.sentence}</div>
        <div className={styles.rowMeta}>
          #{item.row_number ?? "—"} · Take {item.take_number}
          <span className={`${styles.miniBadge} ${item.take_is_valid ? styles.miniValid : styles.miniInvalid}`}>
            Signer status: {item.take_is_valid ? "Valid" : "Invalid"}
          </span>
        </div>
        <div className={styles.rowMeta}>
          Submitted by <span className={styles.raisedBy}>{item.submitted_by_name ?? "—"}</span> ·{" "}
          {formatDateTime(item.submitted_at)}
          {item.annotated_by_name && (
            <>
              {" "}
              · Annotated by <span className={styles.raisedBy}>{item.annotated_by_name}</span>
            </>
          )}
        </div>
        {item.submission_notes && <div className={styles.rowMeta}>Notes: {item.submission_notes}</div>}
        {item.decision && (
          <div className={styles.rowMeta}>
            {item.decision === "VALID" ? "Marked valid" : "Marked not valid"}
            {item.decided_by_name ? ` by ${item.decided_by_name}` : ""}
            {item.decided_at ? ` · ${formatDateTime(item.decided_at)}` : ""}
            {item.invalid_reason ? ` — ${item.invalid_reason}` : ""}
          </div>
        )}
      </div>

      <div className={styles.rowSide}>
        <span className={`${styles.badge} ${STATUS_BADGE_CLASS[item.status]}`}>{STATUS_LABEL[item.status]}</span>
        {item.assigned_to_name ? (
          <div className={styles.assignee}>
            <span className={styles.assigneeLabel}>Validator</span>
            <span className={styles.assigneeName}>{item.assigned_to_name}</span>
            {item.assigned_at && (
              <span className={styles.assigneeMeta}>
                {item.assigned_by_name ? `by ${item.assigned_by_name} · ` : ""}
                {formatDateTime(item.assigned_at)}
              </span>
            )}
          </div>
        ) : (
          <span className={styles.unassigned}>Not assigned yet</span>
        )}

        <div className={styles.rowActions}>
          {canAssign(item.status) && (
            <button type="button" className={styles.primaryButtonSmall} onClick={onAssign}>
              {item.assigned_to_user_id ? "Reassign" : "Assign"}
            </button>
          )}
          <button type="button" className={styles.secondaryButton} onClick={onHistory}>
            History
          </button>
        </div>
      </div>
    </li>
  );
}

/** A thumbnail that only loads its video once it scrolls near the viewport. */
/** A native checkbox that can show the "some selected" dash. */
function RowCheckbox({
  checked,
  indeterminate = false,
  disabled = false,
  onChange,
  label,
  title,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: () => void;
  label: string;
  title?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);

  return (
    <input
      ref={ref}
      type="checkbox"
      className={styles.checkbox}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      aria-label={label}
      title={title}
    />
  );
}

function LazyThumb({ src }: { src: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Without IntersectionObserver (very old browsers) just load it straight away.
  const [show, setShow] = useState(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    const el = ref.current;
    if (!el || show) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShow(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [show]);

  return (
    <div ref={ref} className={styles.thumbWrap}>
      {show && (
        <video
          className={styles.thumb}
          src={`${src}#t=0.1`}
          preload="metadata"
          muted
          playsInline
          crossOrigin="use-credentials"
          tabIndex={-1}
        />
      )}
    </div>
  );
}

/** Pick a Validator for a submission. Reassigning also takes an optional note for the audit trail. */
function AssignValidatorModal({
  task,
  bulkCount,
  onClose,
  onSubmit,
}: {
  /** The one task to assign / reassign. Leave out for a bulk assign. */
  task?: ValidationTask;
  /** Bulk assign: how many ticked tasks will be assigned. */
  bulkCount?: number;
  onClose: () => void;
  /** Throws on failure; the message is shown here. */
  onSubmit: (validator: ValidatorOption, note: string) => Promise<void>;
}) {
  useModalBehavior(onClose);
  const reassigning = !!task?.assigned_to_user_id;
  const currentId = task?.assigned_to_user_id ?? null;

  const [validators, setValidators] = useState<ValidatorOption[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(currentId);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listValidatorOptions()
      .then((res) => {
        if (!cancelled) setValidators(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError && err.status === 403
            ? "You need the ListValidators permission to see the list of validators."
            : errorMessage(err, "Couldn't load validators."),
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => {
    if (!validators) return [];
    const term = filter.trim().toLowerCase();
    if (!term) return validators;
    return validators.filter((v) =>
      [v.name, v.username, v.email ?? ""].some((field) => field.toLowerCase().includes(term)),
    );
  }, [validators, filter]);

  const unchanged = selectedId === currentId;

  async function submit() {
    const validator = validators?.find((v) => v.user_id === selectedId);
    if (!validator || unchanged || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSubmit(validator, note);
    } catch (err) {
      setSaveError(
        err instanceof ApiError && err.status === 409
          ? `${err.message} Close this dialog to refresh the list.`
          : errorMessage(err, "Couldn't assign."),
      );
      setSaving(false);
    }
  }

  const title = bulkCount
    ? `Assign ${bulkCount} video${bulkCount === 1 ? "" : "s"} for validation`
    : reassigning
      ? "Reassign validation"
      : "Assign validation";
  const subtitle = bulkCount
    ? "Every selected video goes to the validator you pick. Videos that already have a validator or a decision, or that this validator annotated, are skipped."
    : task?.sentence;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        className={`${styles.modal} ${styles.smallModal}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header className={styles.modalHeader}>
          <div className={styles.modalHeaderMain}>
            <div className={styles.modalTitle}>{title}</div>
            <div className={styles.modalSentence}>{subtitle}</div>
          </div>
          <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Close" title="Close (Esc)">
            ✕
          </button>
        </header>

        <div className={styles.modalBody}>
          {loadError ? (
            <p className={styles.errorText}>{loadError}</p>
          ) : validators === null ? (
            <p className={styles.stateText}>Loading validators…</p>
          ) : validators.length === 0 ? (
            <p className={styles.stateText}>There are no active validators to assign to.</p>
          ) : (
            <>
              <input
                type="text"
                placeholder="Search validators…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className={styles.searchInput}
                autoFocus
              />
              <ul className={styles.annotatorList} role="radiogroup" aria-label="Validators">
                {visible.length === 0 ? (
                  <li className={styles.stateText}>No validators match “{filter.trim()}”.</li>
                ) : (
                  visible.map((v) => {
                    const isSelected = selectedId === v.user_id;
                    return (
                      <li key={v.user_id}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          className={`${styles.annotatorItem} ${isSelected ? styles.annotatorItemActive : ""}`}
                          onClick={() => setSelectedId(v.user_id)}
                        >
                          <span className={styles.annotatorName}>
                            {v.name}
                            {currentId === v.user_id && <span className={styles.currentTag}>Current</span>}
                          </span>
                          <span className={styles.annotatorMeta}>
                            @{v.username}
                            {v.email ? ` · ${v.email}` : ""} · {v.open_tasks} open
                          </span>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
              {reassigning && (
                <input
                  type="text"
                  placeholder="Note for the history (optional)"
                  value={note}
                  maxLength={2000}
                  onChange={(e) => setNote(e.target.value)}
                  className={styles.searchInput}
                  aria-label="Reassignment note"
                />
              )}
            </>
          )}

          {saveError && <p className={styles.formError}>{saveError}</p>}
        </div>

        <footer className={styles.modalFooter}>
          <button type="button" className={styles.secondaryButton} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={submit}
            disabled={!selectedId || unchanged || saving}
          >
            {saving ? "Saving…" : reassigning ? "Reassign" : bulkCount ? `Assign ${bulkCount}` : "Assign"}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** The submission's audit trail: who submitted, assigned, reassigned and decided, and when. */
function HistoryModal({ task, onClose }: { task: ValidationTask; onClose: () => void }) {
  useModalBehavior(onClose);
  const [detail, setDetail] = useState<ValidationTaskDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getValidationTask(task.task_id)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err, "Couldn't load the history."));
      });
    return () => {
      cancelled = true;
    };
  }, [task.task_id]);

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        className={`${styles.modal} ${styles.smallModal}`}
        role="dialog"
        aria-modal="true"
        aria-label="Validation history"
        onClick={(e) => e.stopPropagation()}
      >
        <header className={styles.modalHeader}>
          <div className={styles.modalHeaderMain}>
            <div className={styles.modalTitle}>History</div>
            <div className={styles.modalSentence}>{task.sentence}</div>
          </div>
          <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Close" title="Close (Esc)">
            ✕
          </button>
        </header>

        <div className={styles.modalBody}>
          {loadError ? (
            <p className={styles.errorText}>{loadError}</p>
          ) : detail === null ? (
            <p className={styles.stateText}>Loading…</p>
          ) : detail.history.length === 0 ? (
            <p className={styles.stateText}>No events recorded.</p>
          ) : (
            <ol className={styles.annotatorList}>
              {detail.history.map((ev) => (
                <li key={ev.event_id} className={styles.confirmText}>
                  <strong>{EVENT_LABEL[ev.event_type]}</strong> by {ev.actor_name ?? "—"} · {formatDateTime(ev.created_at)}
                  {ev.event_type === "ASSIGNED" && ev.to_validator_name && <> → {ev.to_validator_name}</>}
                  {ev.event_type === "REASSIGNED" && (
                    <>
                      {" "}
                      ({ev.from_validator_name ?? "—"} → {ev.to_validator_name ?? "—"})
                    </>
                  )}
                  {ev.reason && <div className={styles.rowMeta}>{ev.reason}</div>}
                </li>
              ))}
            </ol>
          )}
        </div>

        <footer className={styles.modalFooter}>
          <button type="button" className={styles.secondaryButton} onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
