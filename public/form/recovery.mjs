// Capture the entry and bytes together. A delayed save must never pick up the
// identity of an entry opened later. Serialize discard after any pending save.
export function createRecovery({ key, snapshot, store, show, unavailable }) {
  let timer, copy, generation = 0, queue = Promise.resolve();
  const enqueue = work => { const result = queue.then(work); queue = result.catch(unavailable); return result; };
  return {
    get copy() { return copy; },
    schedule() {
      clearTimeout(timer);
      const current = key(), saved = snapshot();
      timer = setTimeout(() => { enqueue(() => store.put(current, saved)).catch(() => {}); }, 400);
    },
    discard(options) {
      clearTimeout(timer);
      show(false);
      const current = key();
      return enqueue(() => store.remove(current, options));
    },
    async suggest() {
      const current = key();
      const mine = generation;
      await queue;
      const found = await store.get(current).catch(error => { unavailable(error); return null; });
      if (mine !== generation || JSON.stringify(current) !== JSON.stringify(key())) return;
      copy = found;
      show(Boolean(copy));
    },
    restored() { store.restore?.(key()); },
    forget() { generation += 1; copy = null; show(false); }
  };
}
