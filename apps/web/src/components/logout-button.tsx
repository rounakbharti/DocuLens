'use client';

import { useState } from 'react';
import { apiRequest } from '@/lib/api';
import { loadPage } from '@/lib/load-page';
import { secondaryButton } from './button';

export function LogoutButton() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function logOut() {
    setPending(true);
    setFailed(false);
    try {
      await apiRequest('POST', '/auth/logout');
      loadPage('/login');
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <>
      <span role="alert" className="text-sm text-red-700 empty:hidden">
        {failed && 'Could not log out. Try again.'}
      </span>
      <button type="button" onClick={logOut} disabled={pending} className={secondaryButton}>
        {pending ? 'Logging out…' : 'Log out'}
      </button>
    </>
  );
}
