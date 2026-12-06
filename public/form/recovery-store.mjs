import { getDraft, putDraft, deleteDraft } from './drafts.mjs';

// Images travel separately, so a complete gallery does not have to fit in one
// request. The stored form remains JSON, including the original record revision.
export function createRecoveryStore({ request, supported }) {
  const writer = crypto.randomUUID(), offered = new Map(), restored = new Map(), restoredLegacy = new Set(), uploaded = new Map();
  const identity = key => `${key.siteKey}/${key.collection}/${key.entry}`;
  const path = (key, asset) => `/api/recovery?collection=${encodeURIComponent(key.collection)}&entry=${encodeURIComponent(key.entry)}&siteKey=${encodeURIComponent(key.siteKey)}${asset ? `&asset=${asset}` : ''}`;
  const send = (key, body) => request(path(key), { ...body, writer, entry: key.entry, siteKey: key.siteKey });
  async function legacy(key) {
    const direct = await getDraft(identity(key)).catch(() => null);
    if (direct) return direct;
    const previous = await getDraft(`${key.siteKey}/${key.collection}`).catch(() => null);
    return (previous?.record?.slug || '@new') === key.entry ? previous : null;
  }
  return {
    async get(key) {
      if (!key) return null;
      if (!supported()) { offered.delete(identity(key)); return legacy(key); }
      const copy = await request(path(key));
      if (!copy) { offered.delete(identity(key)); return legacy(key); }
      offered.set(identity(key), copy.writer);
      const snapshot = copy.snapshot;
      for (const image of snapshot.images || []) {
        if (!image.recoveryAsset) continue;
        const answer = await request(path(key, image.recoveryAsset));
        image.data = answer.data;
        delete image.recoveryAsset;
      }
      return snapshot;
    },
    restore(key) {
      if (!key) return;
      const selected = offered.get(identity(key));
      if (selected) restored.set(identity(key), selected);
      else restoredLegacy.add(identity(key));
    },
    async put(key, snapshot) {
      if (!key) return;
      if (!supported()) return putDraft(identity(key), snapshot);
      const images = [];
      for (const image of snapshot.images) {
        if (image.source !== 'new' || typeof image.data !== 'string') { images.push(image); continue; }
        const cacheKey = `${identity(key)}/${image.clientId}`;
        let asset = uploaded.get(cacheKey);
        if (!asset || asset.data !== image.data) {
          const answer = await send(key, { action: 'asset', data: image.data });
          asset = { data: image.data, id: answer.asset };
          uploaded.set(cacheKey, asset);
        }
        const { data, ...fields } = image;
        images.push({ ...fields, recoveryAsset: asset.id });
      }
      await send(key, { action: 'save', snapshot: { ...snapshot, images } });
      // Only remove an older browser copy after the private copy is durable.
      if (restoredLegacy.has(identity(key))) {
        await deleteDraft(identity(key)).catch(() => {});
        const previous = await legacy(key);
        if (previous) await deleteDraft(`${key.siteKey}/${key.collection}`).catch(() => {});
      }
    },
    async remove(key, { includeOffered = false } = {}) {
      if (!key) return;
      if (supported()) await send(key, { action: 'discard', restored: restored.get(identity(key)) || (includeOffered ? offered.get(identity(key)) : undefined) });
      const removeLegacy = !supported() || includeOffered || restoredLegacy.has(identity(key));
      restored.delete(identity(key));
      restoredLegacy.delete(identity(key));
      if (removeLegacy) {
        await deleteDraft(identity(key)).catch(() => {});
        const previous = await legacy(key);
        if (previous) await deleteDraft(`${key.siteKey}/${key.collection}`).catch(() => {});
      }
    }
  };
}
