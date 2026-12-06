import { stageImages } from './media.mjs';
import { productImageFields } from './product-images.mjs';

function keepsLegacyGallery(previous, payload) {
  if (!previous?.legacyImage || !Array.isArray(payload.images)) return false;
  if (previous.images.length !== payload.images.length) return false;
  if (payload.heroImage && payload.heroImage !== previous.images[0]?.id) return false;
  return payload.images.every((image, index) => image.source === 'existing' && image.id === previous.images[index].id
    && ['alt', 'caption', 'credit'].every(key => String(image[key] || '') === String(previous.images[index][key] || '')));
}

export async function stageRecordMedia(settings, previous, payload, storage, stage, validateOnly) {
  if (keepsLegacyGallery(previous, payload)) return { kind: 'keep-legacy', images: [], heroImage: '' };
  return { kind: 'replace', ...await stageImages(settings, previous, payload, storage, stage, { validateOnly }) };
}

export function applyRecordMedia(settings, data, previous, media) {
  data.images = media.images;
  data.heroImage = media.heroImage;
  const hero = data.images.find(image => image.id === data.heroImage);
  if (hero) { data.image = hero.src; data.imageAlt = hero.alt; }
  else if (previous?.legacyImage) { delete data.images; delete data.heroImage; }
  else { delete data.image; delete data.imageAlt; }
  if (settings.collection === 'products') productImageFields(data, previous);
}
