/** Changes still on their way to the server, so updating the app never cuts one off. */
const saving = new Set();

/** Remembers a save until it finishes. Use the returned promise in place of the original. */
export function trackSave(promise) {
  const tracked = promise.finally(() => saving.delete(tracked));
  saving.add(tracked);
  return tracked;
}

/** Waits for every save still on its way. Resolves to false if any of them failed. */
export async function whenSaved() {
  let ok = true;
  while (saving.size) {
    const results = await Promise.allSettled([...saving]); // eslint-disable-line no-await-in-loop
    ok = ok && results.every((r) => r.status === 'fulfilled');
  }
  return ok;
}
