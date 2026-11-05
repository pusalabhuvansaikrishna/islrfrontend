"use client";

import type { ReactNode } from "react";
import styles from "./page.module.css";

interface ModalProps {
  title: string;
  titleId: string;
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
}

// Shared shell for all dialogs on this page.
export default function Modal({
  title,
  titleId,
  onClose,
  busy = false,
  children,
}: ModalProps) {
  return (
    <div
      className={styles.modalOverlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className={styles.modal}>
        <div className={styles.modalHeader}>
          <h3 id={titleId} className={styles.modalTitle}>
            {title}
          </h3>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}