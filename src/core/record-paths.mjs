import { hash, slugOf } from './files.mjs';

export const recordPath = (settings, slug) => `${settings.source}/${settings.folder}/${slugOf(slug)}.md`;
export const storageOf = id => hash(id).slice(0, 24);
export const recordUrl = (settings, slug, permalink) => permalink || `${settings.urlPrefix}${slug}/`;

export function recordAssets(settings, id) {
  const storage = storageOf(id);
  return [
    { path: `${settings.originals}/${storage}`, name: 'originals' },
    { path: `${settings.source}/${settings.media}/${storage}`, name: 'media' },
    { path: `${settings.sources}/${storage}.json`, name: 'sources.json' }
  ];
}

export function legacyAssets(settings, slug) {
  if (!settings.legacyOriginals) return [];
  return [
    { path: `${settings.legacyOriginals}/${slug}`, name: 'legacy-originals' },
    { path: `${settings.source}/${settings.media}/${slug}`, name: 'legacy-media' }
  ];
}

export function recordFiles(settings, record) {
  return [
    { path: recordPath(settings, record.slug), name: `${record.slug}.md` },
    ...(record.data.id ? recordAssets(settings, record.data.id) : []),
    ...legacyAssets(settings, record.slug)
  ];
}
