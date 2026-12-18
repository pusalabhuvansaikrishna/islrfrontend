"use client";

// Location: src/app/dashboard/validators/page.tsx
//
// Validator accounts: list, add, edit, activate / deactivate and reset
// passwords. Same screens as Annotators (../annotators), pointed at the
// /validators endpoints (routers/validators.py) via VALIDATOR_KIND, so the two
// roles are managed independently.

import { useState } from "react";
import styles from "../admins/page.module.css";
import AnnotatorsPanel from "../annotators/AnnotatorsPanel";
import CreateAnnotatorModal from "../annotators/CreateAnnotatorModal";
import RequireRole from "@/components/RequireRole";
import { VALIDATOR_KIND } from "../annotators/types";

export default function ValidatorsPage() {
  const [createOpen, setCreateOpen] = useState(false);
  // Bumping this forces the panel to refetch after a successful create.
  const [refreshKey, setRefreshKey] = useState(0);

  function handleCreated() {
    setCreateOpen(false);
    setRefreshKey((k) => k + 1);
  }

  return (
    <RequireRole allowed={["SuperAdmin", "Admin", "RecorderAdmin"]}>
      <div className={styles.wrap}>
        <div className={styles.pageHeader}>
          <div>
            <h2 className={styles.welcomeText}>Validators</h2>
            <p className={styles.subtitle}>Manage who can validate submitted videos.</p>
          </div>

          <button type="button" className={styles.primaryBtn} onClick={() => setCreateOpen(true)}>
            Add validator
          </button>
        </div>

        <AnnotatorsPanel refreshKey={refreshKey} kind={VALIDATOR_KIND} />

        {createOpen && (
          <CreateAnnotatorModal
            kind={VALIDATOR_KIND}
            onClose={() => setCreateOpen(false)}
            onCreated={handleCreated}
          />
        )}
      </div>
    </RequireRole>
  );
}
