// Mirrors AdminOut returned by /recorder-admins.
export interface RecorderAdmin {
  user_id: string;
  name: string;
  username: string;
  email?: string | null;
  is_active: boolean;
  created_at: string; // ISO date
  updated_at: string; // ISO date
}

// POST /recorder-admins
export interface CreateRecorderAdminPayload {
  name: string;
  username: string;
  password: string;
  email?: string;
}

// PUT /recorder-admins/{user_id}
export interface UpdateRecorderAdminPayload {
  name?: string;
  username?: string;
  email?: string;
}

// PATCH /recorder-admins/{user_id}/status
export interface UpdateRecorderAdminStatusPayload {
  is_active: boolean;
}

// POST /recorder-admins/{user_id}/reset-password
export interface ResetRecorderAdminPasswordPayload {
  new_password: string;
}