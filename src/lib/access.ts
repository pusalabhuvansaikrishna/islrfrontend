// Which dashboard pages a user may open, and so which sidebar items they see.
//
// One table (NAV_GROUPS) lists every sidebar page with the requirement of the
// BACKEND endpoint that page is built on, so the menu never offers a page that
// would answer 403, and custom roles (Roles and Permissions page) get every
// page their permissions allow. Both the Sidebar and the page guard
// (components/RequireAccess.tsx) read this table.
//
// Pure functions only -- no React, no fetch -- so the rules are unit tested
// (access.test.mjs, `npm test`). The backend stays the authority: this only
// decides what is SHOWN.
//
// Requirement semantics mirror the backend dependencies:
//   anyPermission -> require_permission(P1, P2, ...): the role holds at least one
//   roles         -> require_roles(R1, R2, ...): the role NAME is one of these
// When both are set, both must hold (several routers check the role name AND a
// permission on the same endpoint).

export type AccessUser = {
  role: string | null | undefined;
  /** Permission names, as returned by GET /me. */
  permissions?: readonly string[] | null;
};

export type Requirement = {
  /** At least one of these permissions. Omitted = any logged-in user. */
  anyPermission?: readonly string[];
  /** The role name must be one of these. Omitted = any role. */
  roles?: readonly string[];
};

export type NavItemSpec = {
  label: string;
  href: string;
  requirement: Requirement;
};

export type NavGroupSpec = {
  /** Heading shown above the group; null for the first, unlabelled group. */
  label: string | null;
  items: readonly NavItemSpec[];
};

// Role names the backend still checks by NAME (require_roles).
const SUPERADMIN_ADMIN = ["SuperAdmin", "Admin"] as const;
const ADMIN_TRIO = ["SuperAdmin", "Admin", "RecorderAdmin"] as const;

export const ANNOTATOR_HOME = "/dashboard/annotations/assigned";
export const VALIDATOR_HOME = "/dashboard/validations/assigned";

// The whole sidebar, in display order. Backend endpoint each row mirrors:
export const NAV_GROUPS: readonly NavGroupSpec[] = [
  {
    label: null,
    items: [
      // The page itself calls nothing that 403s: the insights block hides
      // itself without ReadDashboard.
      { label: "Dashboard", href: "/dashboard", requirement: {} },
      // GET /sessions/assigned: any logged-in user (scoped to the caller).
      { label: "Assigned Sessions", href: "/dashboard/assigned-sessions", requirement: {} },
      // Hosts the per-user Theme setting; the folder settings on it
      // (/settings/*, ModifyDirectoryPath) are only shown to holders of
      // that permission -- see SETTINGS_FOLDERS_REQUIREMENT.
      { label: "Settings", href: "/dashboard/settings", requirement: {} },
    ],
  },
  {
    label: "Annotations",
    items: [
      // GET /requested-annotations
      { label: "Submitted", href: "/dashboard/annotations/submitted", requirement: { anyPermission: ["SubmitforAnnotation"] } },
      // GET /assigned-annotations
      { label: "Assigned", href: ANNOTATOR_HOME, requirement: { anyPermission: ["AnnotateVideo"] } },
    ],
  },
  {
    label: "Annotation Management",
    items: [
      // GET /annotation-jobs: role name AND ApproveAnnotations
      { label: "All Annotation Jobs", href: "/dashboard/annotations/all", requirement: { roles: ADMIN_TRIO, anyPermission: ["ApproveAnnotations"] } },
    ],
  },
  {
    label: "Validations",
    items: [
      // GET /validator/tasks
      { label: "My Validations", href: VALIDATOR_HOME, requirement: { anyPermission: ["ValidateVideo"] } },
    ],
  },
  {
    label: "Validation Management",
    items: [
      // GET /validation-tasks: role name AND ApproveValidations
      { label: "Submitted Validations", href: "/dashboard/validations/submitted", requirement: { roles: ADMIN_TRIO, anyPermission: ["ApproveValidations"] } },
      // GET /validators: role name AND ListValidators
      { label: "Validators", href: "/dashboard/validators", requirement: { roles: ADMIN_TRIO, anyPermission: ["ListValidators"] } },
    ],
  },
  {
    label: "Recorder Sections",
    items: [
      // GET /jobs
      { label: "Jobs", href: "/dashboard/jobs", requirement: { anyPermission: ["ReadDataset"] } },
      // /recorders router: role name only
      { label: "Recorders", href: "/dashboard/recorders", requirement: { roles: ADMIN_TRIO } },
    ],
  },
  {
    label: "Videos",
    items: [
      // GET /videos/search
      { label: "Videos", href: "/dashboard/videos", requirement: { anyPermission: ["ReadDataset"] } },
    ],
  },
  {
    label: "SuperAdmin Sections",
    items: [
      // /admins router: role name only
      { label: "Admins", href: "/dashboard/admins", requirement: { roles: SUPERADMIN_ADMIN } },
      // /recorder-admins router
      { label: "Recorder Admins", href: "/dashboard/recorder-admins", requirement: { anyPermission: ["ManageRecorderAdmins"] } },
      // /annotators router: role name only
      { label: "Annotators", href: "/dashboard/annotators", requirement: { roles: SUPERADMIN_ADMIN } },
      // /users router: role name only
      { label: "Users", href: "/dashboard/users", requirement: { roles: SUPERADMIN_ADMIN } },
      // /researchers router
      { label: "Researchers", href: "/dashboard/researchers", requirement: { anyPermission: ["ManageResearchers"] } },
      // GET /account-requests
      { label: "Requests", href: "/dashboard/requests", requirement: { anyPermission: ["ReadRequests"] } },
      // GET /job-requests
      { label: "Job Requests", href: "/dashboard/job-requests", requirement: { anyPermission: ["ReadJobRequests"] } },
      // /rolesandpermissions router: role name only
      { label: "Roles and Permissions", href: "/dashboard/roles-permissions", requirement: { roles: SUPERADMIN_ADMIN } },
      // /change-role router
      { label: "Change Role", href: "/dashboard/change-role", requirement: { anyPermission: ["ChangeRole"] } },
      // GET /signers
      { label: "Signer", href: "/dashboard/signer", requirement: { anyPermission: ["ReadSigner"] } },
    ],
  },
];

/** The folder settings on the Settings page (/settings/* endpoints). */
export const SETTINGS_FOLDERS_REQUIREMENT: Requirement = { anyPermission: ["ModifyDirectoryPath"] };

/** Job deletion (DELETE /jobs/{job_id}). */
export const DELETE_JOB_REQUIREMENT: Requirement = { anyPermission: ["DeleteJob"] };

export function hasPermission(user: AccessUser | null | undefined, permission: string): boolean {
  return !!user?.permissions?.includes(permission);
}

export function meetsRequirement(user: AccessUser | null | undefined, req: Requirement): boolean {
  if (!user) return false;
  if (req.roles && !(user.role && req.roles.includes(user.role))) return false;
  if (req.anyPermission && !req.anyPermission.some((p) => hasPermission(user, p))) return false;
  return true;
}

const ITEMS_BY_HREF: ReadonlyMap<string, NavItemSpec> = new Map(
  NAV_GROUPS.flatMap((g) => g.items.map((item) => [item.href, item] as const)),
);

/** The requirement of a sidebar page, or undefined for a page not in the table. */
export function requirementFor(href: string): Requirement | undefined {
  return ITEMS_BY_HREF.get(href)?.requirement;
}

/**
 * May the user open this sidebar page? Pages that aren't in the table are
 * allowed (the backend still answers 401/403 on every call).
 */
export function canAccess(user: AccessUser | null | undefined, href: string): boolean {
  const req = requirementFor(href);
  return req ? meetsRequirement(user, req) : !!user;
}

// ---------------------------------------------------------------------------
// Task-focused users (the built-in Annotator and Validator roles)
//
// People whose permissions are just "work on what is assigned to me" don't get
// the full dashboard: their menu is their own work list, and /dashboard sends
// them there. Decided by PERMISSIONS: the user holds AnnotateVideo or
// ValidateVideo and nothing beyond the basic worker set below (which is
// exactly what the seeded Annotator and Validator roles hold). Grant such a
// role anything else (e.g. SubmitforAnnotation, ReadSigner) and it gets the
// normal permission-driven menu instead.
// ---------------------------------------------------------------------------

const WORKER_PERMISSIONS: ReadonlySet<string> = new Set([
  "ReadDashboard",
  "CreateDataset",
  "ReadDataset",
  "AnnotateVideo",
  "ValidateVideo",
]);

export type TaskFocus = "annotator" | "validator" | null;

export function taskFocus(user: AccessUser | null | undefined): TaskFocus {
  const perms = user?.permissions ?? [];
  if (!perms.every((p) => WORKER_PERMISSIONS.has(p))) return null;
  if (perms.includes("ValidateVideo")) return "validator";
  if (perms.includes("AnnotateVideo")) return "annotator";
  return null;
}

/** Where /dashboard sends the user, or null to show the normal dashboard. */
export function homeRedirect(user: AccessUser | null | undefined): string | null {
  switch (taskFocus(user)) {
    case "validator":
      return VALIDATOR_HOME;
    case "annotator":
      return ANNOTATOR_HOME;
    default:
      return null;
  }
}

export type VisibleNavGroup = { label: string | null; items: NavItemSpec[] };

/**
 * The sidebar for this user: every group with at least one item they can open,
 * in display order (empty groups, and so their headings, are dropped).
 */
export function visibleNav(user: AccessUser | null | undefined): VisibleNavGroup[] {
  if (!user) return [];
  const focus = taskFocus(user);
  const focusHref = focus === "validator" ? VALIDATOR_HOME : focus === "annotator" ? ANNOTATOR_HOME : null;

  return NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.items.filter(
      (item) => (focusHref === null || item.href === focusHref) && meetsRequirement(user, item.requirement),
    ),
  })).filter((group) => group.items.length > 0);
}
