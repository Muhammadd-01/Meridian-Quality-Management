/**
 * "Connect with Google / Microsoft": the user allows the CRM, once, to send email
 * from their own address. The provider opens in its own window, so an email being
 * written stays open.
 *
 * That window comes back to /email/google or /email/microsoft, which passes the
 * one-time code to this tab over a BroadcastChannel (same site only). The code is
 * useless without the company's secret, which only the API has.
 */
import { api } from './api';
import { setEmailAccount } from './emailAccount';

const CHANNEL = 'mqm.mail-sign-in';
const LIMIT_MS = 15 * 60_000; // as long as the API accepts the answer

/**
 * Call directly from a click, or the browser blocks the window.
 * @param {{ id: 'google'|'microsoft', name: string }} provider
 * @returns {Promise<object|null>} the connected account, or null when cancelled
 */
export async function connectMailbox({ id, name }, { displayName, signal }) {
  const popup = window.open('', 'mqm-mail', 'popup,width=520,height=700');
  if (!popup) throw new Error(`Your browser blocked the ${name} window. Allow pop-ups for this site, then try again.`);

  let url;
  try {
    ({ url } = await api.post(`/email/${id}/start`, {}));
  } catch (err) {
    popup.close();
    throw err;
  }
  if (signal?.aborted) { popup.close(); return null; }

  const answer = waitForAnswer(new URL(url).searchParams.get('state'), signal);
  popup.location.href = url;
  const { code, state, error } = (await answer) || {};
  if (error === 'access_denied') throw new Error('You didn’t allow the CRM to send email. Try again and choose Allow.');
  if (error) throw new Error(`${name} couldn’t complete the sign-in. Please try again.`);
  if (!code) { popup.close(); return null; }

  const saved = await api.post(`/email/${id}/connect`, { code, state, displayName: displayName || undefined });
  setEmailAccount(saved);
  return saved;
}

function waitForAnswer(state, signal) {
  return new Promise((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const finish = (value) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      channel.close();
      resolve(value);
    };
    const cancel = () => finish(null);
    const timer = setTimeout(cancel, LIMIT_MS);
    signal?.addEventListener('abort', cancel);
    channel.onmessage = ({ data }) => {
      if (data?.type !== 'answer' || data.state !== state) return; // another tab's sign-in
      channel.postMessage({ type: 'received', state });
      finish(data);
    };
  });
}

/** Runs in the provider's window. Resolves true once the CRM tab has the answer. */
export function returnFromSignIn() {
  const params = new URLSearchParams(window.location.search);
  const state = params.get('state');
  const answer = { type: 'answer', state, code: params.get('code'), error: params.get('error') };
  if (!state || (!answer.code && !answer.error)) return Promise.resolve(false);

  return new Promise((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const finish = (received) => {
      clearTimeout(timer);
      channel.close();
      window.history.replaceState(null, '', window.location.pathname); // don't leave the code in the address
      resolve(received);
    };
    const timer = setTimeout(() => finish(false), 5000);
    channel.onmessage = ({ data }) => {
      if (data?.type === 'received' && data.state === state) finish(true);
    };
    channel.postMessage(answer);
  });
}
