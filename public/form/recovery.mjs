import { getDraft, putDraft, deleteDraft } from './drafts.mjs';

// Keeps the existing per-site/collection recovery key, payload, and 400 ms pause.
// Keys and snapshots are read when the timer runs, just as they are for the form.
export function createRecovery({ key, snapshot, show, unavailable }) {
  let timer, copy;
  return {
    get copy() { return copy; },
    schedule() {
      clearTimeout(timer);
      timer = setTimeout(() => { putDraft(key(), snapshot()).catch(unavailable); }, 400);
    },
    discard() {
      clearTimeout(timer);
      show(false);
      const current = key();
      if (current !== null) deleteDraft(current).catch(() => {});
    },
    async suggest() {
      copy = await getDraft(key()).catch(() => null);
      show(Boolean(copy));
    },
    forget() { copy = null; }
  };
}
