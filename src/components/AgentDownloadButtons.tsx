"use client";

import { useEffect, useState } from "react";
import styles from "./AgentDownloadButtons.module.css";
import { BASE_URL } from "@/config/api";

/**
 * "Download agent" buttons (Windows / Linux) for the login page header.
 *
 * Everything comes from the backend's public agent-distribution API, so no
 * GitHub URL, version or file name is hard-coded here:
 *   GET {BASE_URL}/agents/gopro-agent           -> latest release + per-platform download_path
 *   GET {BASE_URL}{download_path}               -> 302 redirect to the installer
 *
 * Each button links to the exact version shown (download_path contains
 * &version=...), so a release published while the page is open can't change
 * what gets downloaded. If the metadata request fails (backend unreachable,
 * GitHub outage), the buttons fall back to "latest stable" download links and
 * the login page shows no error.
 *
 * A click only downloads the installer (GitHub serves it as an attachment;
 * browsers never run it by themselves). A short note then tells the user
 * where the file went and how to install it whenever they're ready.
 */

const AGENT_ID = "gopro-agent";
const AGENT_NAME = "GoPro Agent";
const ARCH = "x64";
const METADATA_TIMEOUT_MS = 8000;
const NOTICE_MS = 20000;

type OsKey = "windows" | "linux";

interface AgentPackage {
  os: string;
  arch: string;
  format: string;
  package: string;
  size: number;
  sha256: string;
  download_path: string;
}

interface AgentInfo {
  name: string;
  latest: { version: string; platforms: AgentPackage[] } | null;
}

type Status =
  | { state: "loading" }
  | { state: "ready"; info: AgentInfo }
  | { state: "fallback" } // metadata unavailable: link to latest stable
  | { state: "unavailable" }; // backend doesn't offer this agent

const PLATFORMS: { os: OsKey; label: string; Icon: () => React.JSX.Element }[] = [
  { os: "windows", label: "Windows", Icon: WindowsIcon },
  { os: "linux", label: "Linux", Icon: LinuxIcon },
];

interface Notice {
  os: OsKey;
  file: string | null; // null when metadata was unavailable (fallback link)
}

function noticeText({ os, file }: Notice): React.ReactNode {
  const name = file ? <strong>{file}</strong> : "the installer";
  if (os === "windows") {
    return (
      <>
        Downloading {name} to your Downloads folder. Double-click it whenever you&apos;re ready to install. If Windows
        says &ldquo;Windows protected your PC&rdquo;, click <strong>More info</strong> &rsaquo;{" "}
        <strong>Run anyway</strong>.
      </>
    );
  }
  return (
    <>
      Downloading {name} to your Downloads folder. Install it whenever you&apos;re ready with{" "}
      <code>sudo apt install ./{file ?? "goproagent_*.deb"}</code> from that folder.
    </>
  );
}

function fallbackHref(os: OsKey): string {
  const query = new URLSearchParams({ platform: os, arch: ARCH });
  return `${BASE_URL}/agents/${AGENT_ID}/download?${query}`;
}

function describePackage(pkg: AgentPackage): string {
  const ext = pkg.package.includes(".") ? pkg.package.slice(pkg.package.lastIndexOf(".")) : pkg.format;
  const mb = pkg.size / (1024 * 1024);
  const size = pkg.size <= 0 ? "" : mb < 10 ? `, ${Math.max(mb, 0.1).toFixed(1)} MB` : `, ${Math.round(mb)} MB`;
  return `${ext}${size}`;
}

export default function AgentDownloadButtons() {
  const [status, setStatus] = useState<Status>({ state: "loading" });
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    let unmounted = false;
    const controller = new AbortController();
    // A slow backend must not leave the buttons in "loading": give up and use the fallback links.
    const timer = window.setTimeout(() => controller.abort(), METADATA_TIMEOUT_MS);

    const load = async () => {
      let next: Status;
      try {
        // Public endpoint: plain fetch, no cookies, no /refresh retry.
        const response = await fetch(`${BASE_URL}/agents/${AGENT_ID}`, { signal: controller.signal });
        const body = await response.json().catch(() => null);
        if (response.ok && body) {
          next = { state: "ready", info: body as AgentInfo };
        } else if (response.status === 404 && body?.detail?.code === "agent_not_found") {
          next = { state: "unavailable" };
        } else {
          next = { state: "fallback" };
        }
      } catch {
        next = { state: "fallback" }; // network error or timeout
      } finally {
        window.clearTimeout(timer);
      }
      if (!unmounted) setStatus(next);
    };
    load();

    return () => {
      unmounted = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const version = status.state === "ready" ? status.info.latest?.version : undefined;

  return (
    <div className={styles.wrap}>
      <div className={styles.group} role="group" aria-label={`Download ${AGENT_NAME}`}>
        <span className={styles.caption}>Agent{version && <span className={styles.version}> v{version}</span>}</span>

        {PLATFORMS.map(({ os, label, Icon }) => {
          const ariaLabel = `Download ${AGENT_NAME} for ${label}`;
          let href: string | null = fallbackHref(os);
          let title = `Download the latest ${AGENT_NAME} for ${label}`;
          let file: string | null = null;

          if (status.state === "unavailable") {
            href = null;
          } else if (status.state === "ready") {
            const pkg = status.info.latest?.platforms.find((p) => p.os === os && p.arch === ARCH);
            if (pkg) {
              href = `${BASE_URL}${pkg.download_path}`;
              file = pkg.package;
              title = `${AGENT_NAME} ${status.info.latest!.version} for ${label} (${describePackage(pkg)})`;
            } else {
              href = null;
            }
          }

          if (href === null) {
            return (
              <span
                key={os}
                className={`${styles.option} ${styles.disabled}`}
                role="link"
                aria-disabled="true"
                aria-label={`${ariaLabel} (not available yet)`}
                title="Not available yet"
              >
                <Icon />
                <span className={styles.label}>{label}</span>
              </span>
            );
          }

          return (
            <a
              key={os}
              className={styles.option}
              href={href}
              aria-label={ariaLabel}
              title={title}
              rel="nofollow"
              onClick={() => setNotice({ os, file })}
            >
              <Icon />
              <span className={styles.label}>{label}</span>
            </a>
          );
        })}
      </div>
      {notice && (
        <div className={styles.notice} role="status">
          <span>{noticeText(notice)}</span>
          <button type="button" className={styles.close} onClick={() => setNotice(null)} aria-label="Dismiss">
            &times;
          </button>
        </div>
      )}
    </div>
  );
}

function WindowsIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="currentColor">
      <rect x="1" y="1" width="6.5" height="6.5" rx="0.6" />
      <rect x="8.5" y="1" width="6.5" height="6.5" rx="0.6" />
      <rect x="1" y="8.5" width="6.5" height="6.5" rx="0.6" />
      <rect x="8.5" y="8.5" width="6.5" height="6.5" rx="0.6" />
    </svg>
  );
}

function LinuxIcon() {
  // Simple penguin silhouette.
  return (
    <svg className={styles.icon} viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none">
      <path
        d="M8 1.2c-1.9 0-3 1.5-3 3.6 0 1-.3 1.7-.9 2.6C3.3 8.6 2.6 10 2.6 11.4c0 .5.1 1 .4 1.4h10c.3-.4.4-.9.4-1.4 0-1.4-.7-2.8-1.5-4-.6-.9-.9-1.6-.9-2.6 0-2.1-1.1-3.6-3-3.6Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M6.3 8.6c.4 2.2 3 2.2 3.4 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M4 12.8 3.2 14.8h3.3L6 12.8M12 12.8l.8 2H9.5l.5-2" fill="currentColor" />
      <circle cx="7" cy="4.6" r="0.75" fill="currentColor" />
      <circle cx="9" cy="4.6" r="0.75" fill="currentColor" />
    </svg>
  );
}
