import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { isLegacyOriginal } from './product-images.mjs';
import { exists, hash, InputError, sitePath } from './files.mjs';
import { checkSvg, looksLikeSvg } from './svg.mjs';

const formats = new Set(['jpeg', 'png', 'webp', 'gif']);
export const limits = { imageBytes: 10 * 1024 * 1024, pixels: 40_000_000, requestBytes: 64 * 1024 * 1024 };

async function imageSource(settings, record, item, storage, previous) {
  if (item.source === 'existing') {
    const old = previous.get(item.id);
    if (!old || !old.original) throw new InputError('An existing image could not be found. Reload the content.');
    const original = old.original;
    if (!original.startsWith(`${settings.originals}/${storage}/`) && !isLegacyOriginal(settings, record, old)) {
      throw new InputError('An image original is outside this record’s folder.');
    }
    return { id: old.id, original, old, bytes: await readFile(await sitePath(settings.root, original)) };
  }
  const id = randomUUID();
  if (typeof item.data !== 'string' || item.data.length > limits.imageBytes * 1.4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.data)) {
    throw new InputError('An image upload is missing or too large.');
  }
  return { id, bytes: Buffer.from(item.data, 'base64') };
}

async function inspectImage(settings, item, source) {
  const { bytes } = source;
  if (!bytes.length || bytes.length > limits.imageBytes) throw new InputError('Images must be at most 10 MB each.');
  const alt = String(item.alt || '').trim();
  if (!alt) throw new InputError('Add alt text to every image.');
  const svg = looksLikeSvg(bytes);
  let meta;
  if (svg) {
    if (!settings.allowSvg) throw new InputError('Use JPEG, PNG, WebP or GIF images.');
    meta = await checkSvg(bytes);
  } else {
    try { meta = await sharp(bytes, { limitInputPixels: limits.pixels }).metadata(); }
    catch { throw new InputError('An image could not be decoded or exceeds 40 megapixels.'); }
    if (!formats.has(meta.format)) throw new InputError(settings.allowSvg ? 'Use JPEG, PNG, WebP, GIF or SVG images.' : 'Use JPEG, PNG, WebP or GIF images.');
  }
  return { ...source, alt, svg, meta };
}

function imageMetadata(settings, item, source, original, storage) {
  const { id, bytes, old, alt, svg, meta } = source;
  const digest = hash(bytes);
  return {
    id, name: basename(String(item.name || old?.name || 'Image')).slice(0, 200),
    src: `${settings.mediaUrl}${storage}/${id}.${svg ? 'svg' : 'webp'}`,
    card: `${settings.mediaUrl}${storage}/${id}${svg ? '.svg' : '-card.webp'}`,
    alt, caption: String(item.caption || '').trim(), credit: String(item.credit || '').trim(),
    original, hash: digest, width: meta.autoOrient?.width || meta.width, height: meta.autoOrient?.height || meta.height
  };
}

async function renderImage(settings, source, image, output) {
  const { rendered, storage, validateOnly } = output;
  const { id, bytes, old, svg } = source;
  const publicFolder = `${settings.source}/${settings.media}/${storage}`;
  const sizes = svg ? [] : [[`${id}.webp`, 1600], [`${id}-card.webp`, 640]];
  if (svg && !validateOnly) await writeFile(join(rendered, `${id}.svg`), bytes);
  for (const [file, width] of validateOnly ? [] : sizes) {
    const oldFile = await sitePath(settings.root, `${publicFolder}/${file}`);
    if (old?.hash === image.hash && await exists(oldFile)) await copyFile(oldFile, join(rendered, file));
    else await sharp(bytes, { limitInputPixels: limits.pixels }).rotate().resize({ width, height: width, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toFile(join(rendered, file));
  }
}

async function renderedDimensions(source, image, output) {
  if (source.svg) return { width: image.width, height: image.height };
  if (output.validateOnly) {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    return { width: Math.round(image.width * scale), height: Math.round(image.height * scale) };
  }
  return sharp(join(output.rendered, `${source.id}.webp`)).metadata();
}

async function stageImage(settings, record, item, source, output) {
  const { storage, originals, validateOnly } = output;
  const legacy = source.old && isLegacyOriginal(settings, record, source.old);
  const extension = source.svg ? 'svg' : source.meta.format === 'jpeg' ? 'jpg' : source.meta.format;
  const original = (!legacy && source.original) || `${settings.originals}/${storage}/${source.id}.${extension}`;
  if (!validateOnly) await writeFile(join(originals, original.split('/').at(-1)), source.bytes);
  const image = imageMetadata(settings, item, source, original, storage);
  await renderImage(settings, source, image, output);
  const dimensions = await renderedDimensions(source, image, output);
  image.width = dimensions.width;
  image.height = dimensions.height;
  return image;
}

function galleryHero(settings, images, payload) {
  const requested = payload.heroImage;
  const hero = images.find(image => image.id === requested) || images.find((image, index) => payload.images[index].clientId === requested) || (!requested ? images[0] : null);
  if (images.length && !hero) throw new InputError(settings.logo ? 'Select the logo from the images.' : 'Select a default image from the gallery.');
  if (images.some(image => image !== hero && image.src.endsWith('.svg'))) throw new InputError('An SVG can only be the logo.');
  return hero?.id || '';
}

export async function stageImages(settings, record, payload, storage, staged, { validateOnly = false } = {}) {
  if (!Array.isArray(payload.images) || payload.images.length > settings.maxImages) throw new InputError(`Choose at most ${settings.maxImages} images.`);
  const originals = validateOnly ? null : join(staged, 'originals'), rendered = validateOnly ? null : join(staged, 'rendered');
  if (!validateOnly) await Promise.all([mkdir(originals, { recursive: true }), mkdir(rendered, { recursive: true })]);
  const output = { storage, originals, rendered, validateOnly };
  const previous = new Map((record?.images || []).map(image => [image.id, image]));
  const images = [], ids = new Set();
  for (const item of payload.images) {
    const source = await imageSource(settings, record, item, storage, previous);
    if (ids.has(source.id)) throw new InputError('The same image was added twice.');
    ids.add(source.id);
    const inspected = await inspectImage(settings, item, source);
    images.push(await stageImage(settings, record, item, inspected, output));
    item.assignedId = source.id;
  }
  return { images, heroImage: galleryHero(settings, images, payload), originals, rendered };
}
