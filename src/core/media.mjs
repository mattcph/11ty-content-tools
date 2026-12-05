import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { isLegacyOriginal } from './product-images.mjs';
import { exists, hash, InputError, sitePath } from './files.mjs';
import { checkSvg, looksLikeSvg } from './svg.mjs';

const formats = new Set(['jpeg', 'png', 'webp', 'gif']);
export const limits = { imageBytes: 10 * 1024 * 1024, pixels: 40_000_000, requestBytes: 64 * 1024 * 1024 };
export async function stageImages(settings, record, payload, storage, staged, { validateOnly = false } = {}) {
  if (!Array.isArray(payload.images) || payload.images.length > settings.maxImages) throw new InputError(`Choose at most ${settings.maxImages} images.`);
  const originals = validateOnly ? null : join(staged, 'originals'), rendered = validateOnly ? null : join(staged, 'rendered');
  if (!validateOnly) await Promise.all([mkdir(originals, { recursive: true }), mkdir(rendered, { recursive: true })]);
  const previous = new Map((record?.images || []).map(image => [image.id, image]));
  const images = [], ids = new Set();
  for (const item of payload.images) {
    let id, bytes, original, old;
    if (item.source === 'existing') {
      old = previous.get(item.id);
      if (!old || !old.original) throw new InputError('An existing image could not be found. Reload the content.');
      id = old.id; original = old.original;
      const expected = `${settings.originals}/${storage}/`;
      if (!original.startsWith(expected) && !isLegacyOriginal(settings, record, old)) throw new InputError('An image original is outside this record’s folder.');
      bytes = await readFile(await sitePath(settings.root, original));
    } else {
      id = randomUUID();
      if (typeof item.data !== 'string' || item.data.length > limits.imageBytes * 1.4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.data)) throw new InputError('An image upload is missing or too large.');
      bytes = Buffer.from(item.data, 'base64');
    }
    if (ids.has(id)) throw new InputError('The same image was added twice.'); ids.add(id);
    if (!bytes.length || bytes.length > limits.imageBytes) throw new InputError('Images must be at most 10 MB each.');
    const alt = String(item.alt || '').trim();
    if (!alt) throw new InputError('Add alt text to every image.');
    // An SVG is only taken where the tool says so (a member's logo), and is kept as the file it is.
    const svg = looksLikeSvg(bytes);
    let meta;
    if (svg) {
      if (!settings.allowSvg) throw new InputError('Use JPEG, PNG, WebP or GIF images.');
      meta = await checkSvg(bytes);
    } else {
      try { meta = await sharp(bytes, { limitInputPixels: limits.pixels }).metadata(); } catch { throw new InputError('An image could not be decoded or exceeds 40 megapixels.'); }
      if (!formats.has(meta.format)) throw new InputError(settings.allowSvg ? 'Use JPEG, PNG, WebP, GIF or SVG images.' : 'Use JPEG, PNG, WebP or GIF images.');
    }
    if (old && isLegacyOriginal(settings, record, old)) original = '';
    original ||= `${settings.originals}/${storage}/${id}.${svg ? 'svg' : meta.format === 'jpeg' ? 'jpg' : meta.format}`;
    if (!validateOnly) await writeFile(join(originals, original.split('/').at(-1)), bytes);
    const digest = hash(bytes), publicFolder = `${settings.source}/${settings.media}/${storage}`;
    const image = { id, name: basename(String(item.name || old?.name || 'Image')).slice(0,200), src: `${settings.mediaUrl}${storage}/${id}.${svg ? 'svg' : 'webp'}`, card: `${settings.mediaUrl}${storage}/${id}${svg ? '.svg' : '-card.webp'}`, alt, caption: String(item.caption || '').trim(), credit: String(item.credit || '').trim(), original, hash: digest, width: meta.autoOrient?.width || meta.width, height: meta.autoOrient?.height || meta.height };
    const outputs = svg ? [] : [[`${id}.webp`, 1600], [`${id}-card.webp`, 640]];
    if (svg && !validateOnly) await writeFile(join(rendered, `${id}.svg`), bytes);
    for (const [file, width] of validateOnly ? [] : outputs) {
      const oldFile = await sitePath(settings.root, `${publicFolder}/${file}`);
      if (old?.hash === digest && await exists(oldFile)) await copyFile(oldFile, join(rendered, file));
      else await sharp(bytes, { limitInputPixels: limits.pixels }).rotate().resize({ width, height: width, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toFile(join(rendered, file));
    }
    // Keep an existing default by ID; upload order and gallery order do not decide its identity.
    const dimensions = svg ? { width: image.width, height: image.height } : validateOnly ? { width: Math.round(image.width * Math.min(1, 1600 / Math.max(image.width, image.height))), height: Math.round(image.height * Math.min(1, 1600 / Math.max(image.width, image.height))) } : await sharp(join(rendered, `${id}.webp`)).metadata();
    image.width = dimensions.width; image.height = dimensions.height;
    images.push(image);
    item.assignedId = id;
  }
  const requested = payload.heroImage;
  const hero = images.find(image => image.id === requested) || images.find((image, index) => payload.images[index].clientId === requested) || (!requested ? images[0] : null);
  if (images.length && !hero) throw new InputError(settings.logo ? 'Select the logo from the images.' : 'Select a default image from the gallery.');
  if (images.some(image => image !== hero && image.src.endsWith('.svg'))) throw new InputError('An SVG can only be the logo.');
  return { images, heroImage: hero?.id || '', originals, rendered };
}
