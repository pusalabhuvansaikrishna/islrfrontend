import type { ReactNode } from "react";
import Link from "next/link";
import styles from "./AuthShell.module.css";
import ThemeToggle from "@/components/ThemeToggle";

/** Page frame for the signed-out pages next to the login page (forgot /
 *  reset password): the same header, and one centred card. */
export default function AuthShell({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/" className={styles.brandGroup} aria-label="ISLR Data Capture: back to login">
          <span className={styles.logoWrap} aria-hidden="true">
            <svg viewBox="0 0 48 48" width="18" height="18" fill="none">
              <path
                d="M14 26V13a3 3 0 0 1 6 0v9M20 22v-4a3 3 0 0 1 6 0v4M26 22.5v-2a3 3 0 0 1 6 0V24M32 24v-1a2.6 2.6 0 0 1 5.2 0v9.2c0 5.5-4.3 10.8-11.4 10.8h-2.2C16.8 43 12 38 12 32.6V27l-3.4-3.6a2.4 2.4 0 0 1 3.3-3.5L14 22"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className={styles.portalTitle}>ISLR DATA CAPTURE</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className={styles.main}>
        <div className={styles.card}>
          <h1 className={styles.title}>{title}</h1>
          {intro && <p className={styles.intro}>{intro}</p>}
          {children}
        </div>
      </main>
    </div>
  );
}

export { styles as authStyles };
