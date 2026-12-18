"use client";

// Location: src/components/annotations/PlaybackBar.tsx
//
// The playback controls under the review player: play / pause, restart, speed
// and loop. Shared by the review workspace (AnnotationReviewModal) and the
// Validator's workspace (components/validation/ValidationWorkspace), so both
// players behave the same. The parent owns the <video> element(s) and the
// rate / loop state; this only renders the buttons.

import styles from "./AnnotationReviewModal.module.css";

export const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.5];

export default function PlaybackBar({
  rate,
  loop,
  playLabel = "Play / pause",
  onTogglePlay,
  onRestart,
  onRateChange,
  onLoopChange,
}: {
  rate: number;
  loop: boolean;
  playLabel?: string;
  onTogglePlay: () => void;
  onRestart: () => void;
  onRateChange: (rate: number) => void;
  onLoopChange: (loop: boolean) => void;
}) {
  return (
    <div className={styles.playbackBar}>
      <button type="button" className={styles.playButton} onClick={onTogglePlay} title="Play / pause (Space)">
        ⏯ {playLabel}
      </button>
      <button type="button" className={styles.rateButton} onClick={onRestart}>
        ↺ Restart
      </button>
      <span className={styles.barDivider} />
      <span className={styles.barLabel}>Speed</span>
      {PLAYBACK_RATES.map((r) => (
        <button
          key={r}
          type="button"
          className={`${styles.rateButton} ${rate === r ? styles.rateButtonActive : ""}`}
          onClick={() => onRateChange(r)}
        >
          {r}×
        </button>
      ))}
      <span className={styles.barDivider} />
      <button
        type="button"
        className={`${styles.rateButton} ${loop ? styles.rateButtonActive : ""}`}
        aria-pressed={loop}
        onClick={() => onLoopChange(!loop)}
      >
        ⟳ Loop
      </button>
    </div>
  );
}
