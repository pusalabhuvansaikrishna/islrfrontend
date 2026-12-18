// What each role sees in the video views (lib/roles.ts).
// Run:  npm test      (Node's built-in test runner; no extra packages)

import assert from "node:assert/strict";
import { test } from "node:test";

import { interfaceProfile, isSimplifiedRole, videoDetailVisibility } from "./roles.ts";

const DETAILED_ROLES = ["SuperAdmin", "Admin", "RecorderAdmin", "Researcher"];

test("admin and research roles keep the detailed interface", () => {
  for (const role of DETAILED_ROLES) {
    assert.equal(interfaceProfile(role), "detailed", role);
    assert.equal(isSimplifiedRole(role), false, role);
    const v = videoDetailVisibility(role);
    for (const [flag, shown] of Object.entries(v)) assert.equal(shown, true, `${role}.${flag}`);
  }
});

test("roles not named in the change keep today's (detailed) interface", () => {
  for (const role of ["Recorder", "User", "SomeCustomRole", "", null, undefined]) {
    assert.equal(interfaceProfile(role), "detailed", String(role));
    assert.equal(videoDetailVisibility(role).takeValidity, true, String(role));
  }
});

test("role names are matched exactly (no accidental simplification)", () => {
  assert.equal(interfaceProfile("annotator"), "detailed");
  assert.equal(interfaceProfile("ValidatorAdmin"), "detailed");
});

test("Annotator: video, transcription and the annotation workspace only", () => {
  const v = videoDetailVisibility("Annotator");
  assert.equal(interfaceProfile("Annotator"), "annotator");
  assert.equal(v.annotationWorkspace, true);
  for (const flag of [
    "takeValidity", "sessionBadge", "internalIds", "signer",
    "technicalMeta", "detailCards", "adminInfo", "otherTakesAndAngles",
  ]) {
    assert.equal(v[flag], false, flag);
  }
});

test("Validator: no annotation workspace and no technical details", () => {
  const v = videoDetailVisibility("Validator");
  assert.equal(interfaceProfile("Validator"), "validator");
  for (const [flag, shown] of Object.entries(v)) assert.equal(shown, false, flag);
});

test("Valid/Invalid take badges: visible to admin/research roles, hidden from Annotator and Validator", () => {
  const expected = {
    SuperAdmin: true, Admin: true, RecorderAdmin: true, Researcher: true,
    Annotator: false, Validator: false,
  };
  for (const [role, visible] of Object.entries(expected)) {
    assert.equal(videoDetailVisibility(role).takeValidity, visible, role);
  }
});

test("callers get their own copy (mutating it can't leak into other roles)", () => {
  const a = videoDetailVisibility("Annotator");
  a.takeValidity = true;
  assert.equal(videoDetailVisibility("Annotator").takeValidity, false);
  assert.equal(videoDetailVisibility("Validator").takeValidity, false);
});
