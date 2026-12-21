import { z } from 'zod';

const email = z
  .string('Enter your email')
  .trim()
  .toLowerCase()
  .min(1, 'Enter your email')
  .max(254, 'That email is too long')
  .pipe(z.email('Enter a valid email address'));

export const SignupRequest = z.object({
  email,
  password: z
    .string('Enter a password')
    .min(10, 'Use at least 10 characters')
    .max(128, 'Use at most 128 characters'),
});

/** Does not repeat the sign-up password rules, so they can change without locking anyone out. */
export const LoginRequest = z.object({
  email,
  password: z
    .string('Enter your password')
    .min(1, 'Enter your password')
    .max(128, 'Use at most 128 characters'),
});

export const User = z.object({
  id: z.uuid(),
  email: z.string(),
});

export type SignupRequest = z.infer<typeof SignupRequest>;
export type LoginRequest = z.infer<typeof LoginRequest>;
export type User = z.infer<typeof User>;
