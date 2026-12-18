import type { Role } from "../admins/types";

// Mirrors AnnotatorOut from the backend for annotator accounts (role is always "Annotator").
export interface Annotator {
  user_id: string;
  name: string;
  username: string;
  email?: string | null;
  is_active: boolean;
  created_at: string; // ISO date
  role?: Role | null;
}

// Mirrors AnnotatorCreate — role is NOT sent, the backend always
// creates the account under the "Annotator" role.
export interface CreateAnnotatorPayload {
  name: string;
  username: string;
  password: string;
  email?: string;
}

// Mirrors AnnotatorUpdate — all fields optional, only changed ones need sending.
export interface UpdateAnnotatorPayload {
  name?: string;
  username?: string;
  email?: string;
}

// Mirrors AnnotatorPasswordReset — used by the reset-password endpoint.
export interface ResetPasswordPayload {
  new_password: string;
}

// Which kind of account these screens manage. Annotator and Validator accounts
// have the same shape and the same CRUD endpoints under different paths
// (routers/annotators.py, routers/validators.py), so one set of components
// serves both. Defaults to Annotator everywhere.
export interface AccountKind {
  /** API collection path, e.g. "/annotators". */
  basePath: string;
  /** Lower-case labels used in the UI text. */
  singular: string;
  plural: string;
  /** The role the backend gives new accounts. */
  roleName: string;
}

export const ANNOTATOR_KIND: AccountKind = {
  basePath: "/annotators",
  singular: "annotator",
  plural: "annotators",
  roleName: "Annotator",
};

export const VALIDATOR_KIND: AccountKind = {
  basePath: "/validators",
  singular: "validator",
  plural: "validators",
  roleName: "Validator",
};
