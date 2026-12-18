"use client";

import { useState } from "react";
import styles from "./page.module.css";
import RecorderAdminsPanel from "./RecorderAdminsPanel";
import RequireAccess from "@/components/RequireAccess";

export default function RecorderAdminsPage() {
  // Bumped each time the header button is clicked; the panel opens its
  // "Add" dialog in response.
  const [createRequested, setCreateRequested] = useState(0);

  return (
    <RequireAccess href="/dashboard/recorder-admins">
      <div className={styles.wrap}>
        <div className={styles.pageHeader}>
          <div>
            <h2 className={styles.welcomeText}>Recorder Admins</h2>
            <p className={styles.subtitle}>
              Add, edit, activate or deactivate recorder admin accounts and reset their passwords.
            </p>
          </div>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => setCreateRequested((n) => n + 1)}
          >
            + Add Recorder Admin
          </button>
        </div>

        <RecorderAdminsPanel createRequested={createRequested} />
      </div>
    </RequireAccess>
  );
}