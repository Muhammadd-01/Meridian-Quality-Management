/**
 * The signed-in user's OWN connected email (Settings → Email), shared by every
 * email button so it is fetched once. Cleared and fetched again when a
 * different person signs in, so nobody sees another person's account.
 */
import { useEffect, useState } from 'react';
import { api } from './api';
import { getSession, subscribeSession } from './session';

let account = null; // { connected, email?, displayName?, provider?, ... } | { connected: false, unavailable: true }
let accountUserId = null;
let loading = null;
const listeners = new Set();
const currentUserId = () => getSession()?.user?.id ?? null;

function set(next, userId = currentUserId()) {
  if (userId !== currentUserId()) return;
  account = next;
  accountUserId = userId;
  listeners.forEach(fn => fn(account));
}

export function refreshEmailAccount() {
  const userId = currentUserId();
  if (!userId) return Promise.resolve();
  loading ??= api.get('/email/account')
    .then(a => set(a || { connected: false }, userId))
    .catch(err => set({ connected: false, unavailable: true, message: err?.message }, userId))
    .finally(() => { loading = null; });
  return loading;
}

export const setEmailAccount = (next) => set(next);

subscribeSession((session) => {
  const userId = session?.user?.id ?? null;
  if (userId === accountUserId) return;
  account = null;
  accountUserId = null;
  loading = null;
  listeners.forEach(fn => fn(null));
  if (userId && listeners.size) refreshEmailAccount();
});

export function useEmailAccount() {
  const userId = currentUserId();
  const [value, setValue] = useState(accountUserId === userId ? account : null);
  useEffect(() => {
    listeners.add(setValue);
    if (!account || accountUserId !== currentUserId()) {
      setValue(null);
      refreshEmailAccount();
    } else {
      setValue(account);
    }
    return () => listeners.delete(setValue);
  }, [userId]);
  return accountUserId === userId ? value : null;
}

/** Provider presets shown in Settings (the server applies the real settings). */
export const EMAIL_PROVIDERS = [
  { id: 'gmail', label: 'Gmail', domains: ['gmail.com', 'googlemail.com'], help: 'Google Account → Security → 2-Step Verification → App passwords.', helpUrl: 'https://myaccount.google.com/apppasswords' },
  { id: 'outlook', label: 'Outlook / Hotmail', domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com'], help: 'Microsoft no longer accepts passwords for sending from personal accounts, so this usually fails. Use Connect with Microsoft; if you don’t see it, ask your administrator to set it up.' },
  { id: 'office365', label: 'Microsoft 365 (work)', domains: [], help: 'Works only if your IT admin allows “SMTP AUTH” for your mailbox. Connect with Microsoft is easier, where it is offered.' },
  { id: 'yahoo', label: 'Yahoo Mail', domains: ['yahoo.com', 'ymail.com'], help: 'Yahoo Account security → Generate app password.', helpUrl: 'https://login.yahoo.com/account/security' },
  { id: 'zoho', label: 'Zoho Mail', domains: ['zoho.com', 'zohomail.com'], help: 'Zoho Mail → Settings → Security → App passwords.' },
  { id: 'custom', label: 'Other (company mail server)', domains: [], help: 'Ask your IT team or hosting provider for the SMTP server, port and security.' },
];

/**
 * A link that opens a ready-written message in the user's webmail (a new browser
 * tab). Unlike mailto:, it works on computers with no email app set up.
 */
export function webmailCompose(userEmail, { to = [], cc = [], subject = '', body = '' }) {
  const query = (params) => Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  if (guessProvider(userEmail) === 'outlook') {
    return { label: 'Outlook', url: `https://outlook.live.com/mail/0/deeplink/compose?${query({ to: to.join(','), cc: cc.join(','), subject, body })}` };
  }
  return { label: 'Gmail', url: `https://mail.google.com/mail/?${query({ view: 'cm', fs: '1', to: to.join(','), cc: cc.join(','), su: subject, body })}` };
}

/** Mailboxes that connect with one click, when the company has set them up (the API says which). */
export const ONE_CLICK = {
  google: { id: 'google', name: 'Google' },
  microsoft: { id: 'microsoft', name: 'Microsoft' },
};
const HOST_OF_PROVIDER = { gmail: 'google', outlook: 'microsoft', office365: 'microsoft', yahoo: 'yahoo', zoho: 'zoho' };
const PROVIDER_OF_HOST = { google: 'gmail', microsoft: 'office365', yahoo: 'yahoo', zoho: 'zoho' };
const hosts = new Map(); // domain → answer, so typing doesn't ask twice

/** The one-click ways this account may use. */
export const oneClickFor = (account) => [account?.googleAvailable && ONE_CLICK.google, account?.microsoftAvailable && ONE_CLICK.microsoft].filter(Boolean);

/**
 * Who hosts an address: known at once for gmail.com, outlook.com…; for company
 * addresses the API looks it up (Google Workspace, Microsoft 365, Yahoo, Zoho).
 * @returns {{ host: 'google'|'microsoft'|'yahoo'|'zoho'|null, provider: string|null, checking: boolean }}
 */
export function useMailHost(email) {
  const address = String(email || '').trim().toLowerCase();
  const domain = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address) ? address.split('@')[1] : '';
  const guess = guessProvider(address);
  const known = !domain || guess !== 'custom' || hosts.has(domain);
  const [, refresh] = useState(0);

  useEffect(() => {
    if (known) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      api.get(`/email/host?email=${encodeURIComponent(`x@${domain}`)}`) // only the domain matters
        .then(r => r?.host || null, () => null)
        .then((host) => { hosts.set(domain, host); if (live) refresh(n => n + 1); });
    }, 400);
    return () => { live = false; clearTimeout(timer); };
  }, [domain, known]);

  if (!domain) return { host: null, provider: null, checking: false }; // still typing
  if (guess !== 'custom') return { host: HOST_OF_PROVIDER[guess], provider: guess, checking: false };
  const host = hosts.get(domain) || null;
  return { host, provider: PROVIDER_OF_HOST[host] || 'custom', checking: !known };
}

/** Picks the provider from the address alone (company domains → "custom"; see useMailHost). */
export function guessProvider(email) {
  const domain = String(email || '').split('@')[1]?.toLowerCase();
  return EMAIL_PROVIDERS.find(p => p.domains.includes(domain))?.id || (domain ? 'custom' : 'gmail');
}
