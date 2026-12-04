import { readdir } from 'node:fs/promises';
import { exists, hash, sitePath } from './files.mjs';

// Opt-in adapter for the source wizard's numbered originals. Read only until a save.
export async function legacyProductImages(settings, slug, data) {
  if (settings.collection !== 'products' || !settings.legacyOriginals || Array.isArray(data.images)) return [];
  const folder = `${settings.legacyOriginals}/${slug}`;
  if (!await exists(await sitePath(settings.root, folder))) return [];
  const files = (await readdir(await sitePath(settings.root, folder), { withFileTypes: true })).filter(file => file.isFile() && /\.(jpe?g|png|webp|gif)$/i.test(file.name)).map(file => file.name).sort();
  return files.map((name, index) => ({ id: hash(`${slug}/${name}`).slice(0, 32), name, original: `${folder}/${name}`, alt: (index === 0 ? data.imageAlt : data.gallery?.[index - 1]?.alt) || data.title || slug, source: 'existing' }));
}
export const isLegacyOriginal = (settings, record, image) => settings.collection === 'products' && settings.legacyOriginals && !Array.isArray(record.data.images) && image.original === `${settings.legacyOriginals}/${record.slug}/${image.name}`;

export function productImageFields(data, previous) {
  const hero = data.images?.find(image => image.id === data.heroImage);
  if (hero) {
    data.cardImage = hero.card;
    data.gallery = data.images.filter(image => image.id !== hero.id).map(image => ({ image: image.src, alt: image.alt }));
  } else if (!previous?.legacyImage) {
    delete data.cardImage; delete data.gallery;
  }
}
