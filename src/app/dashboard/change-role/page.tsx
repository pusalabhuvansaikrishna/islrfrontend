"use client";

import styles from "./page.module.css";
import ChangeRolePanel from "./ChangeRolePanel";
import RequireRole from "@/components/RequireRole";

export default function ChangeRolePage() {
  return (
    <RequireRole>
      <div className={styles.wrap}>
        <div className={styles.pageHeader}>
          <div>
            <h2 className={styles.welcomeText}>Change role</h2>
            <p className={styles.subtitle}>
              Search for a user, assign a different role, or activate and deactivate accounts.
            </p>
          </div>
        </div>

        <ChangeRolePanel />
      </div>
    </RequireRole>
  );
}