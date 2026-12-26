import { useEffect, useState } from 'react';
import { api } from '../lib/api';

// One shared request per page load: every form that lists CRM users reuses it.
let cached = null;
let pending = null;

const load = () => {
  if (cached) return Promise.resolve(cached);
  if (!pending) {
    pending = api.get('/chat/directory')
      .then(list => { cached = Array.isArray(list) ? list.filter(u => String(u.fullName || '').trim()) : []; return cached; })
      .catch(() => { pending = null; return []; });
  }
  return pending;
};

/**
 * Active CRM users: { id, fullName, jobTitle, appRole }. Any signed-in user can read
 * this list (names, titles and roles only), from the same source the chat uses.
 */
export default function useCrmUsers() {
  const [users, setUsers] = useState(() => cached || []);
  useEffect(() => {
    let live = true;
    load().then(list => { if (live) setUsers(list); });
    return () => { live = false; };
  }, []);
  return users;
}

/** Signed-out: forget the list so the next person loads their own. */
export const clearCrmUsers = () => { cached = null; pending = null; };
