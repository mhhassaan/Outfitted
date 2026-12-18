import { z } from 'zod';

/** Mirrors ChangePasswordBody / ResetPasswordBody of the API: at least 10 characters. The API also checks the common-password list and name/email. */
export const newPasswordSchema = z.string().min(10, 'Use at least 10 characters').max(128, 'Use at most 128 characters');

export function passwordStrength(pw: string): { score: 0 | 1 | 2 | 3; label: string } {
  if (!pw) return { score: 0, label: '' };
  let score = 0;
  if (pw.length >= 10) score++;
  if (pw.length >= 14) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  return { score: score as 0 | 1 | 2 | 3, label: ['Too short', 'Acceptable', 'Good', 'Strong'][score] };
}
