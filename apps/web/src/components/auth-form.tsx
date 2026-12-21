'use client';

import { fieldErrors, LoginRequest, SignupRequest } from '@doculens/shared';
import Link from 'next/link';
import { useRef, useState, useSyncExternalStore, type SubmitEvent } from 'react';
import { ApiRequestError, apiPost } from '@/lib/api';
import { loadPage } from '@/lib/load-page';
import { primaryButton } from './button';
import { TextField } from './text-field';

const copy = {
  signup: {
    title: 'Create your account',
    submit: 'Create account',
    pending: 'Creating account…',
    switchText: 'Already have an account?',
    switchLink: 'Log in',
    switchHref: '/login',
  },
  login: {
    title: 'Log in',
    submit: 'Log in',
    pending: 'Logging in…',
    switchText: 'New to DocuLens?',
    switchLink: 'Create an account',
    switchHref: '/signup',
  },
};

const subscribe = () => () => {};

export function AuthForm({ mode }: { mode: 'signup' | 'login' }) {
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Until React takes over, submitting would reload the page with the password in the address.
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const text = copy[mode];

  function showFieldErrors(fields: Record<string, string>) {
    setErrors(fields);
    const first = ['email', 'password'].find((name) => fields[name]);
    if (first) form.current?.querySelector<HTMLInputElement>(`[name=${first}]`)?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setFailure('');

    const schema = mode === 'signup' ? SignupRequest : LoginRequest;
    const input = schema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!input.success) {
      showFieldErrors(fieldErrors(input.error));
      return;
    }

    setErrors({});
    setPending(true);
    try {
      await apiPost(`/auth/${mode}`, input.data);
      loadPage('/app');
    } catch (err) {
      const fields = err instanceof ApiRequestError ? err.fields : {};
      if (Object.keys(fields).length > 0) showFieldErrors(fields);
      else setFailure(err instanceof Error ? err.message : 'Something went wrong. Try again.');
      setPending(false);
    }
  }

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{text.title}</h1>

      <form ref={form} onSubmit={handleSubmit} noValidate className="mt-8 space-y-5">
        <div role="alert">
          {failure && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800">
              {failure}
            </p>
          )}
        </div>

        <TextField
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          required
          error={errors.email}
        />
        <TextField
          name="password"
          label="Password"
          type={showPassword ? 'text' : 'password'}
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          required
          hint={mode === 'signup' ? 'At least 10 characters' : undefined}
          error={errors.password}
          action={
            <button
              type="button"
              onClick={() => setShowPassword((shown) => !shown)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 rounded-r-lg px-3 text-sm text-stone-600 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-stone-900"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          }
        />

        <button type="submit" disabled={!ready || pending} className={`${primaryButton} w-full`}>
          {pending ? text.pending : text.submit}
        </button>
      </form>

      <p className="mt-6 text-sm text-stone-600">
        {text.switchText}{' '}
        <Link
          href={text.switchHref}
          className="font-medium text-stone-900 underline underline-offset-4"
        >
          {text.switchLink}
        </Link>
      </p>
    </>
  );
}
