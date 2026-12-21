'use client';

import { fieldErrors, LoginRequest } from '@doculens/shared';
import { useState, type SubmitEvent } from 'react';
import { dangerButton, secondaryButton } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { TextField } from '@/components/text-field';
import { ApiRequestError, apiRequest, errorMessage } from '@/lib/api';
import { loadPage } from '@/lib/load-page';
import { useHydrated } from '@/lib/use-hydrated';

function DeleteAccountDialog({ email, onCancel }: { email: string; onCancel: () => void }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setFailure('');
    const input = LoginRequest.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!input.success) {
      setErrors(fieldErrors(input.error));
      return;
    }

    setErrors({});
    setPending(true);
    try {
      await apiRequest('DELETE', '/auth/me', input.data);
      loadPage('/');
    } catch (err) {
      const fields = err instanceof ApiRequestError ? err.fields : {};
      if (Object.keys(fields).length > 0) setErrors(fields);
      else setFailure(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <Dialog
      title="Delete your account?"
      onClose={onCancel}
      actions={
        <>
          <button type="submit" form="delete-account" disabled={pending} className={dangerButton}>
            {pending ? 'Deleting…' : 'Delete account permanently'}
          </button>
          <button type="button" onClick={onCancel} disabled={pending} className={secondaryButton}>
            Cancel
          </button>
        </>
      }
    >
      <p>
        All your documents and conversations will be deleted right away. This can’t be undone. To
        confirm, enter <strong className="font-medium text-stone-900">{email}</strong> and your
        password.
      </p>
      <form
        id="delete-account"
        onSubmit={handleSubmit}
        noValidate
        className="mt-5 space-y-4 text-base text-stone-900"
      >
        <TextField
          name="email"
          label="Your email"
          type="email"
          autoComplete="off"
          required
          error={errors.email}
        />
        <TextField
          name="password"
          label="Your password"
          type="password"
          autoComplete="current-password"
          required
          error={errors.password}
        />
      </form>
      {failure && (
        <p role="alert" className="mt-3 text-red-700">
          {failure}
        </p>
      )}
    </Dialog>
  );
}

export function DeleteAccount({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const ready = useHydrated();
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!ready}
        className={dangerButton}
      >
        Delete account
      </button>
      {open && <DeleteAccountDialog email={email} onCancel={() => setOpen(false)} />}
    </>
  );
}
