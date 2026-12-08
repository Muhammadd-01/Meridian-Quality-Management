/**
 * Notices when a new version of the app is published while this tab is open.
 *
 * vite.config.js writes the version into index.html (what this tab is running)
 * and into version.json (what is live now). In development there is no version,
 * so nothing is checked.
 */
import { useSyncExternalStore } from 'react';
import { whenSaved } from './pendingSaves';

const CHECK_EVERY_MS = 2 * 60_000;
const MIN_GAP_MS = 10_000; // switching windows back and forth doesn't check every time
const UPDATED_KEY = 'mqm.updated-to';

const currentVersion = document.querySelector('meta[name="app-version"]')?.content;

/** available: the live version when it isn't this one. phase: 'idle' | 'saving' | 'updating' (after the Update click). */
let state = { available: null, phase: 'idle' };
let lastCheck = 0;
const listeners = new Set();

function setState(changes) {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useAppUpdate = () => useSyncExternalStore(subscribe, () => state);

/** Resolves to true when a different version is live. */
export async function checkForUpdate() {
  if (!currentVersion) return false;
  lastCheck = Date.now();
  try {
    const response = await fetch('/version.json', { cache: 'no-store' });
    const { version } = await response.json();
    const available = version && version !== currentVersion ? version : null;
    if (available !== state.available) setState({ available });
  } catch {
    // Offline, or the host has no version.json: keep what we know and try again later.
  }
  return !!state.available;
}

/** Checks now, every couple of minutes, and whenever the person comes back to the tab. Returns a stop function. */
export function watchForUpdates() {
  if (!currentVersion) return undefined;
  const check = () => {
    if (!document.hidden && Date.now() - lastCheck > MIN_GAP_MS) checkForUpdate();
  };
  check();
  const timer = setInterval(check, CHECK_EVERY_MS);
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', check);
  // A page's files are gone: most likely they were replaced by a new version.
  window.addEventListener('vite:preloadError', checkForUpdate);
  return () => {
    clearInterval(timer);
    window.removeEventListener('focus', check);
    window.removeEventListener('online', check);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('vite:preloadError', checkForUpdate);
  };
}

/** The Update button: lets changes still being saved finish, then loads the new version. */
export async function applyUpdate() {
  if (state.phase !== 'idle') return;
  setState({ phase: 'saving' });
  if (!(await whenSaved())) {
    setState({ phase: 'idle' }); // something wasn't saved: stay, so its message can be read
    return;
  }
  setState({ phase: 'updating' });
  try {
    if (state.available) sessionStorage.setItem(UPDATED_KEY, state.available);
  } catch {
    // storage unavailable: only the "Update complete" message is skipped
  }
  window.location.reload();
}

/** True once, right after the Update button loaded this version. */
export function justUpdated() {
  try {
    const updatedTo = sessionStorage.getItem(UPDATED_KEY);
    sessionStorage.removeItem(UPDATED_KEY);
    return !!updatedTo && updatedTo === currentVersion;
  } catch {
    return false;
  }
}
