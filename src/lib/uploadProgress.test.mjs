// Rules behind the upload progress display (lib/uploadProgress.ts).
// Run:  npm test      (Node's built-in test runner; no extra packages)

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  displayState,
  formatBytes,
  mergeUploads,
  summarizeUploads,
  uploadsSettled,
} from "./uploadProgress.ts";

const MB = 1024 * 1024;

function server(over = {}) {
  return {
    upload_id: "u1",
    transcription_id: "t1",
    transcription_text: "Hello there",
    row_number: 3,
    take_key: "t1:abc",
    angle: "FRONT",
    is_valid: true,
    filename: "GX010001.MP4",
    status: "UPLOADING",
    error: null,
    total_bytes: 500 * MB,
    received_bytes: 100 * MB,
    take_id: null,
    video_id: null,
    created_at: "2026-01-01T00:00:00Z",
    last_activity_at: "2026-01-01T00:00:00Z",
    completed_at: null,
    ...over,
  };
}

function agent(over = {}) {
  return {
    id: "a1",
    uploadId: "u1",
    sessionId: "s1",
    transcriptionId: "t1",
    takeId: "t1",
    cameraId: "C111",
    filename: "GX010001.MP4",
    angle: "FRONT",
    isValid: true,
    status: "uploading",
    error: null,
    totalBytes: 500 * MB,
    sentBytes: 180 * MB,
    retries: 0,
    totalRetries: 0,
    createdAt: 1,
    updatedAt: 2,
    ...over,
  };
}

test("every state the user can see is distinguished", () => {
  const cases = [
    [server({ status: "PENDING" }), agent({ status: "queued" }), "pending"],
    [server({ status: "PENDING" }), agent({ status: "waiting" }), "pending"],
    [server({ status: "PENDING" }), agent({ status: "hashing" }), "pending"],
    [server(), agent({ status: "uploading" }), "uploading"],
    [server(), agent({ status: "paused" }), "paused"],
    [server(), agent({ status: "retrying", retries: 4, error: "no connection" }), "interrupted"],
    [server(), agent({ status: "failed", error: "nope" }), "failed"],
    [server({ status: "VERIFYING" }), agent({ status: "verifying" }), "verifying"],
    [server({ status: "COMPLETED" }), agent({ status: "completed" }), "completed"],
  ];
  for (const [s, a, expected] of cases) {
    assert.equal(displayState(s, a, true).state, expected, `${s.status} + ${a.status}`);
  }
  assert.equal(new Set(cases.map((c) => c[2])).size, 7);
});

test("only the backend can say a video is completed", () => {
  // The agent thinks it is done but the backend has not confirmed it yet.
  assert.equal(displayState(server(), agent({ status: "completed" }), true).state, "verifying");
  // The backend says completed: that wins over anything the agent reports.
  assert.equal(displayState(server({ status: "COMPLETED" }), agent({ status: "failed" }), true).state, "completed");
  assert.equal(displayState(server({ status: "COMPLETED" }), null, false).state, "completed");
});

test("an unfinished upload nobody is working on is shown as interrupted, with the reason", () => {
  const noAgent = displayState(server(), null, false);
  assert.equal(noAgent.state, "interrupted");
  assert.match(noAgent.detail, /GoPro Agent is not running/);
  const otherPc = displayState(server(), null, true);
  assert.equal(otherPc.state, "interrupted");
  assert.match(otherPc.detail, /computer it was recorded on/);
  const retrying = displayState(server(), agent({ status: "retrying", retries: 3, error: "no connection to the server" }), true);
  assert.match(retrying.detail, /no connection to the server/);
  assert.match(retrying.detail, /attempt 3/);
  assert.equal(displayState(server({ status: "FAILED", error: "SHA-256 mismatch" }), null, true).detail, "SHA-256 mismatch");
});

test("rows: progress prefers the agent's live byte count, actions follow the state", () => {
  const [row] = mergeUploads([server()], [agent()]);
  assert.equal(row.doneBytes, 180 * MB);
  assert.equal(Math.round(row.percent), 36);
  assert.deepEqual([row.canPause, row.canResume, row.canCancel], [true, false, true]);
  assert.equal(row.agentId, "a1");

  const [paused] = mergeUploads([server()], [agent({ status: "paused", sentBytes: 0 })]);
  assert.equal(paused.doneBytes, 100 * MB); // falls back to what the backend has
  assert.deepEqual([paused.canPause, paused.canResume, paused.canCancel], [false, true, true]);

  const [done] = mergeUploads([server({ status: "COMPLETED" })], [agent({ status: "completed" })]);
  assert.equal(done.percent, 100);
  assert.deepEqual([done.canPause, done.canResume, done.canCancel], [false, false, false]);

  const [verifying] = mergeUploads([server({ status: "VERIFYING" })], [agent({ status: "verifying" })]);
  assert.deepEqual([verifying.canPause, verifying.canCancel], [false, false]);

  // Without an agent only the backend's cancel is possible.
  const [remote] = mergeUploads([server()], null);
  assert.deepEqual([remote.state, remote.agentId, remote.canPause, remote.canResume, remote.canCancel],
    ["interrupted", null, false, false, true]);

  // Never more than 100%, even if the two counts disagree for a moment.
  const [over] = mergeUploads([server()], [agent({ sentBytes: 900 * MB })]);
  assert.equal(over.percent, 100);
});

test("rows: uploads the agent has queued but not registered yet are listed too", () => {
  const rows = mergeUploads(
    [server()],
    [agent(), agent({ id: "a2", uploadId: null, status: "waiting", angle: "LEFT", totalBytes: 0, sentBytes: 0 }),
     agent({ id: "a3", uploadId: null, status: "cancelled" })]
  );
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[1].key, rows[1].state, rows[1].angle, rows[1].uploadId], ["agent:a2", "pending", "LEFT", null]);
  assert.match(rows[1].detail, /copied off the camera/);
  // Cancelled uploads disappear from the list.
  assert.equal(mergeUploads([server({ status: "CANCELLED" })], []).length, 0);
});

test("session summary adds up several takes and camera angles", () => {
  const rows = mergeUploads(
    [
      server({ upload_id: "u1", status: "COMPLETED", received_bytes: 500 * MB }),
      server({ upload_id: "u2", angle: "LEFT", received_bytes: 250 * MB }),
      server({ upload_id: "u3", angle: "RIGHT", status: "FAILED", received_bytes: 0 }),
      server({ upload_id: "u4", transcription_id: "t2", status: "PENDING", received_bytes: 0 }),
    ],
    []
  );
  const summary = summarizeUploads(rows);
  assert.deepEqual([summary.total, summary.completed, summary.failed, summary.active], [4, 1, 1, 2]);
  assert.equal(summary.totalBytes, 2000 * MB);
  assert.equal(summary.doneBytes, 750 * MB);
  assert.equal(summary.percent, 37.5);
  assert.equal(uploadsSettled(summary), false);

  const allDone = summarizeUploads(mergeUploads([server({ status: "COMPLETED" })], null));
  assert.deepEqual([allDone.percent, allDone.active], [100, 0]);
  assert.equal(uploadsSettled(allDone), true);
  assert.deepEqual(summarizeUploads([]), { total: 0, completed: 0, failed: 0, active: 0, totalBytes: 0, doneBytes: 0, percent: 0 });
});

test("sizes are readable for both 400 MB and multi-GB files", () => {
  assert.equal(formatBytes(0), "0 MB");
  assert.equal(formatBytes(5.5 * MB), "5.5 MB");
  assert.equal(formatBytes(432 * MB), "432 MB");
  assert.equal(formatBytes(3.25 * 1024 * MB), "3.25 GB");
});
