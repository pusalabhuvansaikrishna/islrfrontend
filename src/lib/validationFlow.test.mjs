// Validator workspace rules (lib/validationFlow.ts).
// Run:  npm test

import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_REASON_LENGTH, decisionNotice, normalizeReason, pickNextPending, reasonError } from "./validationFlow.ts";

test("NOT VALID needs a real reason", () => {
  assert.equal(reasonError(""), "Please explain why this video is not valid.");
  assert.equal(reasonError("   \n\t "), "Please explain why this video is not valid.");
  assert.equal(reasonError("Signer leaves the frame"), null);
  assert.equal(reasonError("x".repeat(MAX_REASON_LENGTH)), null);
  assert.match(reasonError("x".repeat(MAX_REASON_LENGTH + 1)), /under 2000/);
});

test("the reason is sent trimmed, and blank becomes nothing", () => {
  assert.equal(normalizeReason("  Hand out of frame \n"), "Hand out of frame");
  assert.equal(normalizeReason("   "), null);
  // Surrounding spaces don't count toward the limit.
  assert.equal(reasonError(`  ${"x".repeat(MAX_REASON_LENGTH)}  `), null);
});

const task = (task_id, status = "ASSIGNED") => ({ task_id, status });

test("next video: the first pending task that isn't the one just decided", () => {
  assert.equal(pickNextPending([task("a"), task("b")], "a").task_id, "b");
  assert.equal(pickNextPending([task("b"), task("c")], "a").task_id, "b");
  assert.equal(pickNextPending([task("a", "VALIDATED"), task("b", "REJECTED"), task("c")], null).task_id, "c");
});

test("next video: nothing left -> null (completion screen)", () => {
  assert.equal(pickNextPending([], "a"), null);
  assert.equal(pickNextPending([task("a")], "a"), null);
  assert.equal(pickNextPending([task("b", "VALIDATED")], "a"), null);
});

test("confirmation text", () => {
  assert.equal(decisionNotice("VALID", true), "Marked as valid. Here is the next video.");
  assert.equal(decisionNotice("INVALID", false), "Marked as not valid.");
});
