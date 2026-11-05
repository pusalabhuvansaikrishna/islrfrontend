// Mirrors the backend rule: 12+ chars, upper, lower, digit, special character.
export const PASSWORD_HINT =
  "12+ characters with upper & lower case, a digit, and a special character.";

export function validatePassword(password: string): string | null {
  if (
    password.length < 12 ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/\d/.test(password) ||
    !/[!@#$%^&*(),.?":{}|<>]/.test(password)
  ) {
    return `Password needs ${PASSWORD_HINT}`;
  }
  return null;
}