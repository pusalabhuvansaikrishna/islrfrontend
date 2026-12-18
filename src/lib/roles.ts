// Which interface a role gets, and what the video views show to it.
//
// Pure functions only -- no React, no fetch -- so the rules are unit tested
// (roles.test.mjs, `npm test`). Components read the logged-in user's role from
// useAuth() and ask these functions what to render; nothing here decides what a
// user may DO (the backend enforces that), only what they SEE.
//
//   detailed   - SuperAdmin, Admin, RecorderAdmin, Researcher (and every other
//                role, so nothing changes for roles not listed below)
//   annotator  - Annotator: the video, its transcription and the notes / tags /
//                translations workspace, without technical or admin details
//   validator  - Validator: the video, its transcription and VALID / NOT VALID

export const ANNOTATOR_ROLE = "Annotator";
export const VALIDATOR_ROLE = "Validator";

export type InterfaceProfile = "detailed" | "annotator" | "validator";

export function interfaceProfile(role: string | null | undefined): InterfaceProfile {
  if (role === ANNOTATOR_ROLE) return "annotator";
  if (role === VALIDATOR_ROLE) return "validator";
  return "detailed";
}

/** True for the roles that get the simplified, distraction-free interface. */
export function isSimplifiedRole(role: string | null | undefined): boolean {
  return interfaceProfile(role) !== "detailed";
}

/** What the video review views show. Presentation only: the data is unchanged. */
export type VideoDetailVisibility = {
  /** The take's Valid / Invalid badge (takes.is_valid). */
  takeValidity: boolean;
  /** The SES-xxxx session badge. */
  sessionBadge: boolean;
  /** "Take 3", job ids (JOB-xxxx), sentence row numbers. */
  internalIds: boolean;
  /** Signer name and details. */
  signer: boolean;
  /** Duration, resolution, fps, camera. */
  technicalMeta: boolean;
  /** The Take / Signer / Session / Job cards under the player. */
  detailCards: boolean;
  /** Who raised / assigned a task. */
  adminInfo: boolean;
  /** Stepping through the other takes and angles of the sentence. */
  otherTakesAndAngles: boolean;
  /** The notes / tags / translations tabs. */
  annotationWorkspace: boolean;
};

const DETAILED: VideoDetailVisibility = {
  takeValidity: true,
  sessionBadge: true,
  internalIds: true,
  signer: true,
  technicalMeta: true,
  detailCards: true,
  adminInfo: true,
  otherTakesAndAngles: true,
  annotationWorkspace: true,
};

const SIMPLIFIED: VideoDetailVisibility = {
  takeValidity: false,
  sessionBadge: false,
  internalIds: false,
  signer: false,
  technicalMeta: false,
  detailCards: false,
  adminInfo: false,
  otherTakesAndAngles: false,
  annotationWorkspace: true,
};

export function videoDetailVisibility(role: string | null | undefined): VideoDetailVisibility {
  switch (interfaceProfile(role)) {
    case "annotator":
      return { ...SIMPLIFIED };
    case "validator":
      return { ...SIMPLIFIED, annotationWorkspace: false };
    default:
      return { ...DETAILED };
  }
}
