// Mirrors RoleOption from the backend (GET /change-role/roles).
export interface RoleOption {
  role_id: string;
  name: string;
  description?: string | null;
}

// Mirrors ChangeRoleUserOut. `role_locked` is true for SuperAdmin users,
// whose role can't be changed.
export interface ChangeRoleUser {
  user_id: string;
  name: string;
  username: string;
  email?: string | null;
  is_active: boolean;
  created_at: string; // ISO date
  updated_at: string; // ISO date
  role: RoleOption;
  role_locked: boolean;
}

// Mirrors ChangeRoleUserList (GET /change-role/users).
export interface ChangeRoleUserList {
  items: ChangeRoleUser[];
  total: number;
  limit: number;
  offset: number;
}

// Mirrors UserRoleUpdate (PATCH /change-role/users/{user_id}/role).
export interface UpdateUserRolePayload {
  role_id: string;
}

// Mirrors UserStatusUpdate (PATCH /change-role/users/{user_id}/status).
export interface UpdateUserStatusPayload {
  is_active: boolean;
}