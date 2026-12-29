import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useToast } from '../ui/Toast';
import { useAuth } from '../../lib/auth';
import { friendlyMessage } from '../../lib/errors';
import { oneClickFor, useMailHost } from '../../lib/emailAccount';
import { connectMailbox } from '../../lib/mailSignIn';

/**
 * One click to send from your own address, with no app password: "Connect with
 * Google" and "Connect with Microsoft", whichever the company has set up. The one
 * that matches the address comes first; `only` shows just that one.
 *
 * @param {{ account: object, email?: string, only?: string, again?: boolean, onConnected?: (saved: object) => void }} props
 */
export default function MailConnectButtons({ account, email, only, again, onConnected }) {
  const { user } = useAuth();
  const addToast = useToast();
  const { host } = useMailHost(email || account?.email || user?.email);
  const [waiting, setWaiting] = useState('');
  const [error, setError] = useState('');
  const attempt = useRef(null);

  useEffect(() => () => attempt.current?.abort(), []);

  const providers = oneClickFor(account)
    .filter(p => !only || p.id === only)
    .sort((a, b) => (b.id === host) - (a.id === host));

  const connect = async (provider) => {
    const mine = new AbortController();
    attempt.current = mine;
    setError('');
    setWaiting(provider.name);
    try {
      const saved = await connectMailbox(provider, { displayName: user?.fullName, signal: mine.signal });
      if (!saved) return;
      addToast({ title: 'Email connected', message: `Emails will be sent from ${saved.email}.` }, 'success');
      onConnected?.(saved);
    } catch (err) {
      if (!mine.signal.aborted) setError(err?.status ? friendlyMessage(err, 'Couldn’t connect. Please try again.') : err.message);
    } finally {
      if (attempt.current === mine) setWaiting('');
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {waiting ? (
          <>
            <span role="status" className="inline-flex items-center gap-2 text-sm text-gray-600 py-2"><Loader2 size={15} className="animate-spin" aria-hidden="true" /> Waiting for {waiting}…</span>
            <button type="button" className="btn-ghost" onClick={() => attempt.current?.abort()}>Cancel</button>
          </>
        ) : providers.map(p => (
          <button key={p.id} type="button" className="btn-secondary" onClick={() => connect(p)}>
            {LOGOS[p.id]} Connect with {p.name}{again ? ' again' : ''}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="form-error mt-2">{error}</p>}
    </div>
  );
}

const LOGOS = {
  google: (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.7 7.2l7.6 5.9C44.4 38 47 31.8 47 24.6z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-7.9-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.2C6.5 42.6 14.6 48 24 48z" />
    </svg>
  ),
  microsoft: (
    <svg width="16" height="16" viewBox="0 0 21 21" aria-hidden="true">
      <path fill="#F25022" d="M0 0h10v10H0z" /><path fill="#7FBA00" d="M11 0h10v10H11z" />
      <path fill="#00A4EF" d="M0 11h10v10H0z" /><path fill="#FFB900" d="M11 11h10v10H11z" />
    </svg>
  ),
};
