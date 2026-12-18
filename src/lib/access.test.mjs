// Which sidebar pages each user sees / may open (lib/access.ts).
// Run:  npm test      (Node's built-in test runner; no extra packages)

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ANNOTATOR_HOME,
  NAV_GROUPS,
  VALIDATOR_HOME,
  canAccess,
  homeRedirect,
  meetsRequirement,
  taskFocus,
  visibleNav,
} from "./access.ts";

// The permissions the backend seeds (islrproject/initial_setup.py, ROLE_PERMISSION_MAP).
const ALL_PERMISSIONS = [
  "ModifyDirectoryPath", "CreateAdmin", "ModifyAdmin", "CreateUser", "ModifyUser",
  "ReadDashboard", "CreateDataset", "ReadDataset", "CreateSigner", "EditSigner", "ReadSigner",
  "ReadRequests", "ApproveRequests", "RejectRequests", "RequestJob", "ReadJobRequests",
  "ApproveJobRequests", "RejectJobRequests", "ManageResearchers", "AssignSessions",
  "AnnotateVideo", "SubmitforAnnotation", "ApproveAnnotations", "ListAnnotators",
  "CreateAnnotator", "ModifyAnnotator", "EmailReports", "SubmitforValidation",
  "ApproveValidations", "ListValidators", "CreateValidator", "ModifyValidator", "ValidateVideo",
  "DeleteJob", "ChangeRole", "ManageRecorderAdmins", "ReadAllSessions",
];
const RECORDER = ["ReadDashboard", "CreateDataset", "ReadDataset", "CreateSigner", "EditSigner", "ReadSigner"];
const SEEDED = {
  SuperAdmin: ALL_PERMISSIONS,
  Admin: ALL_PERMISSIONS.filter((p) => p !== "CreateAdmin"),
  User: ["ReadDashboard", "ReadDataset", "ReadAllSessions"],
  Recorder: RECORDER,
  RecorderAdmin: [
    ...RECORDER, "RequestJob", "AssignSessions", "SubmitforAnnotation", "ApproveAnnotations",
    "ListAnnotators", "CreateAnnotator", "ModifyAnnotator", "EmailReports", "SubmitforValidation",
    "ApproveValidations", "ListValidators", "CreateValidator", "ModifyValidator",
  ],
  Annotator: ["ReadDashboard", "CreateDataset", "ReadDataset", "AnnotateVideo"],
  Validator: ["ReadDashboard", "CreateDataset", "ReadDataset", "AnnotateVideo", "ValidateVideo"],
  Researcher: [],
};
const seeded = (role) => ({ role, permissions: SEEDED[role] });

/** The menu as "Group: Item" strings ("-" for the unlabelled first group). */
function menu(user) {
  return visibleNav(user).flatMap((g) => g.items.map((i) => `${g.label ?? "-"}: ${i.label}`));
}

const GENERAL = ["-: Dashboard", "-: Assigned Sessions", "-: Settings"];
const EVERYTHING = NAV_GROUPS.flatMap((g) => g.items.map((i) => `${g.label ?? "-"}: ${i.label}`));

// What the sidebar showed before this change, by role name. Kept to check that
// nothing that worked disappears.
const MENU_BEFORE = {
  SuperAdmin: EVERYTHING.filter((i) => !["Annotations: Assigned", "Validations: My Validations"].includes(i)),
  Admin: EVERYTHING.filter(
    (i) => !["Annotations: Assigned", "Validations: My Validations", "Recorder Sections: Jobs", "Recorder Sections: Recorders"].includes(i),
  ),
  RecorderAdmin: [
    ...GENERAL, "Annotations: Submitted", "Annotation Management: All Annotation Jobs",
    "Validation Management: Submitted Validations", "Validation Management: Validators",
    "Recorder Sections: Jobs", "Recorder Sections: Recorders", "Videos: Videos",
  ],
  Recorder: GENERAL,
  User: GENERAL,
  Researcher: [...GENERAL, "Annotations: Submitted", "Videos: Videos"],
  Annotator: ["Annotations: Assigned"],
  Validator: ["Validations: My Validations"],
};
// ...except these, which answered 403 for the seeded permissions.
const MENU_BEFORE_THAT_403D = {
  Researcher: ["Annotations: Submitted", "Videos: Videos"], // Researcher is seeded with no permissions
};

test("built-in roles keep every page they could use before", () => {
  for (const [role, before] of Object.entries(MENU_BEFORE)) {
    const now = menu(seeded(role));
    const dropped = before.filter((item) => !now.includes(item));
    assert.deepEqual(dropped, MENU_BEFORE_THAT_403D[role] ?? [], role);
  }
});

test("built-in roles: exact menus with the seeded permissions", () => {
  assert.deepEqual(menu(seeded("SuperAdmin")), EVERYTHING);
  assert.deepEqual(menu(seeded("Admin")), EVERYTHING);
  assert.deepEqual(menu(seeded("RecorderAdmin")), [
    ...GENERAL,
    "Annotations: Submitted",
    "Annotation Management: All Annotation Jobs",
    "Validation Management: Submitted Validations",
    "Validation Management: Validators",
    "Recorder Sections: Jobs",
    "Recorder Sections: Recorders",
    "Videos: Videos",
    "SuperAdmin Sections: Signer",
  ]);
  assert.deepEqual(menu(seeded("Recorder")), [
    ...GENERAL, "Recorder Sections: Jobs", "Videos: Videos", "SuperAdmin Sections: Signer",
  ]);
  assert.deepEqual(menu(seeded("User")), [...GENERAL, "Recorder Sections: Jobs", "Videos: Videos"]);
  assert.deepEqual(menu(seeded("Researcher")), GENERAL);
  assert.deepEqual(menu(seeded("Annotator")), ["Annotations: Assigned"]);
  assert.deepEqual(menu(seeded("Validator")), ["Validations: My Validations"]);
});

test("Annotator and Validator land on their own list; everyone else on the dashboard", () => {
  assert.equal(homeRedirect(seeded("Annotator")), ANNOTATOR_HOME);
  assert.equal(homeRedirect(seeded("Validator")), VALIDATOR_HOME);
  for (const role of ["SuperAdmin", "Admin", "RecorderAdmin", "Recorder", "User", "Researcher"]) {
    assert.equal(homeRedirect(seeded(role)), null, role);
  }
});

test("task focus is decided by permissions, not the role name", () => {
  // A custom role with the Annotator's permissions behaves like an Annotator.
  assert.equal(taskFocus({ role: "Linguist", permissions: SEEDED.Annotator }), "annotator");
  assert.deepEqual(menu({ role: "Linguist", permissions: SEEDED.Annotator }), ["Annotations: Assigned"]);
  // An Annotator role that was granted more gets the normal, permission-driven menu.
  const annotatorPlus = { role: "Annotator", permissions: [...SEEDED.Annotator, "SubmitforAnnotation"] };
  assert.equal(taskFocus(annotatorPlus), null);
  assert.deepEqual(menu(annotatorPlus), [
    ...GENERAL, "Annotations: Submitted", "Annotations: Assigned", "Recorder Sections: Jobs", "Videos: Videos",
  ]);
  // No work permission at all: not focused.
  assert.equal(taskFocus({ role: "X", permissions: ["ReadDataset"] }), null);
  assert.equal(taskFocus({ role: "X", permissions: [] }), null);
});

test("custom role with ReadDataset + SubmitforAnnotation sees Videos and Submitted annotations", () => {
  const user = { role: "DataReviewer", permissions: ["ReadDataset", "SubmitforAnnotation"] };
  const m = menu(user);
  assert.ok(m.includes("Videos: Videos"), m.join(", "));
  assert.ok(m.includes("Annotations: Submitted"), m.join(", "));
  assert.ok(canAccess(user, "/dashboard/videos"));
  assert.ok(canAccess(user, "/dashboard/annotations/submitted"));
  // ...but not pages the backend still gates by role name.
  assert.equal(canAccess(user, "/dashboard/annotations/all"), false);
});

test("custom roles get permission-gated admin pages, not role-name-gated ones", () => {
  const user = {
    role: "Coordinator",
    permissions: ["ChangeRole", "ManageRecorderAdmins", "ManageResearchers", "ReadRequests", "ReadJobRequests", "ReadSigner",
      "ApproveAnnotations", "ApproveValidations", "ListValidators"],
  };
  assert.deepEqual(menu(user), [
    ...GENERAL,
    "SuperAdmin Sections: Recorder Admins",
    "SuperAdmin Sections: Researchers",
    "SuperAdmin Sections: Requests",
    "SuperAdmin Sections: Job Requests",
    "SuperAdmin Sections: Change Role",
    "SuperAdmin Sections: Signer",
  ]);
  for (const href of ["/dashboard/admins", "/dashboard/users", "/dashboard/annotators", "/dashboard/roles-permissions",
    "/dashboard/recorders", "/dashboard/annotations/all", "/dashboard/validations/submitted", "/dashboard/validators"]) {
    assert.equal(canAccess(user, href), false, href);
  }
});

test("role name AND permission: an admin-role name without the permission is not enough", () => {
  const recorderAdminWithout = { role: "RecorderAdmin", permissions: ["ReadDataset"] };
  assert.equal(canAccess(recorderAdminWithout, "/dashboard/annotations/all"), false);
  assert.equal(canAccess(recorderAdminWithout, "/dashboard/validators"), false);
  // Role-name-only routers: the name is enough.
  assert.equal(canAccess(recorderAdminWithout, "/dashboard/recorders"), true);
  assert.equal(canAccess({ role: "Admin", permissions: [] }, "/dashboard/users"), true);
  assert.equal(canAccess({ role: "RecorderAdmin", permissions: ALL_PERMISSIONS }, "/dashboard/users"), false);
});

test("Change Role and Recorder Admins follow their permissions, not SuperAdmin/Admin", () => {
  assert.equal(canAccess({ role: "Admin", permissions: [] }, "/dashboard/change-role"), false);
  assert.equal(canAccess({ role: "Admin", permissions: [] }, "/dashboard/recorder-admins"), false);
  assert.equal(canAccess(seeded("Admin"), "/dashboard/change-role"), true);
  assert.equal(canAccess(seeded("Admin"), "/dashboard/recorder-admins"), true);
});

test("group headings appear only when the group has a visible item", () => {
  for (const role of Object.keys(SEEDED)) {
    for (const group of visibleNav(seeded(role))) assert.ok(group.items.length > 0, `${role}: ${group.label}`);
  }
  const labels = visibleNav(seeded("User")).map((g) => g.label);
  assert.deepEqual(labels, [null, "Recorder Sections", "Videos"]);
});

test("pages outside the table are allowed for any logged-in user; nobody without a user", () => {
  assert.equal(canAccess({ role: "X", permissions: [] }, "/dashboard/jobs/123"), true);
  assert.equal(canAccess(null, "/dashboard"), false);
  assert.deepEqual(visibleNav(null), []);
  assert.equal(meetsRequirement(undefined, {}), false);
});

test("missing or null permissions are treated as none", () => {
  assert.deepEqual(menu({ role: "X" }), GENERAL);
  assert.deepEqual(menu({ role: "X", permissions: null }), GENERAL);
});

test("every sidebar href is listed once", () => {
  const hrefs = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href));
  assert.equal(new Set(hrefs).size, hrefs.length);
});
