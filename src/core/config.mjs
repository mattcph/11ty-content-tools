import { realpath } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { exists, InputError, isObject, readText, sitePath } from './files.mjs';
import { presetFor, presets } from '../presets.mjs';
import { productConfig } from './product-registries.mjs';
import { memberConfig } from './member-registries.mjs';
import { dateFormats, validZone } from './dates.mjs';

export async function loadConfig(folder, collection = 'events') {
  const root = await realpath(folder), file = 'content-tools.config.json';
  const config = await exists(join(root, file)) ? JSON.parse(await readText(root, file, 256 * 1024)) : {};
  if (!isObject(config) || (config.schema !== undefined && config.schema !== 1)) throw new InputError('Unsupported content-tools.config.json schema.');
  const preset = presetFor(collection), type = config.collections?.[preset.key] || {};
  const settings = { root, collection: preset.key, contentType: preset.contentType, label: type.label || preset.label, singular: preset.singular, publicCollection: preset.publicCollection, sortField: preset.sortField, feed: preset.feed !== false,
    sources: type.sources || `content-sources/${preset.key}`, allowDateOnly: type.allowDateOnly === true, legacyReviewSlugs: type.legacyReviewSlugs || [], sample: config.samples?.[preset.key] || {}, landingUrl: type.landingUrl || type.urlPrefix || `/${preset.key}/`, source: config.source || 'src', timezone: config.timezone || 'UTC', siteUrl: config.siteUrl || '', siteName: config.siteName || 'Content tools', previewUrl: config.previewUrl || '', normalize: preset.normalize,
    language: config.language || 'en', dateFormat: config.dateFormat ?? 'long', feedDescription: type.feedDescription || `Published ${preset.key}`,
    folder: type.folder || preset.key, originals: type.originals || `content-originals/${preset.key}`, media: type.media || `assets/images/${preset.key}`, mediaUrl: type.mediaUrl || `/assets/images/${preset.key}/`,
    urlPrefix: type.urlPrefix || `/${preset.key}/`, urlPrefixSet: typeof type.urlPrefix === 'string' && type.urlPrefix !== '', layout: type.layout || `layouts/${preset.contentType === 'event' ? 'event' : preset.key}.njk`, maxImages: type.maxImages ?? 16, allowSvg: preset.allowSvg === true, logo: preset.logo === true, fields: preset.fieldsFor(type.fields) };
  if (!Array.isArray(settings.legacyReviewSlugs) || settings.legacyReviewSlugs.some(slug => typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) throw new InputError('legacyReviewSlugs must contain explicit record slugs.');
  if (!isObject(settings.sample)) throw new InputError('Sample configuration must be an object.');
  validZone(settings.timezone);
  if (!dateFormats.includes(settings.dateFormat)) throw new InputError(`dateFormat must be one of: ${dateFormats.join(', ')}.`);
  if (!Number.isInteger(settings.maxImages) || settings.maxImages < 1 || settings.maxImages > 30) throw new InputError('maxImages must be between 1 and 30.');
  for (const key of ['urlPrefix', 'mediaUrl']) if (!/^\/(?!\/)[a-zA-Z0-9/_-]*\/$/.test(settings[key]) || settings[key].includes('..')) throw new InputError(`Invalid ${key}.`);
  for (const path of [settings.source, settings.originals, settings.sources, join(settings.source, settings.folder), join(settings.source, settings.media)]) await sitePath(root, path);
  const sourcePath = await sitePath(root, settings.source), sourcesPath = await sitePath(root, settings.sources), sourceRelative = relative(sourcePath, sourcesPath);
  if (!sourceRelative || (sourceRelative !== '..' && !sourceRelative.startsWith('..' + sep))) throw new InputError('Source reports must be stored outside the public source folder.');
  for (const key of ['siteUrl', 'previewUrl']) if (settings[key]) { const u = new URL(settings[key]); if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new InputError(`Invalid ${key}.`); }
  return preset.key === 'products' ? productConfig(settings, type) : preset.key === 'members' ? memberConfig(settings, type) : settings;
}
export const loadConfigs = (folder, collections = presets.map(preset => preset.key)) => Promise.all(collections.map(collection => loadConfig(folder, collection)));
