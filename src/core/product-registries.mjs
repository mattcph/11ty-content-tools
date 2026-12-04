import { join, relative } from 'node:path';
import { exists, InputError, isObject, readText, sitePath, slugOf } from './files.mjs';

export async function productLookups(settings) {
  const read = async path => await exists(await sitePath(settings.root, path)) ? JSON.parse(await readText(settings.root, path, 256 * 1024)) : {};
  const manufacturers = await read(settings.manufacturers), taxonomy = await read(settings.taxonomy);
  if (!isObject(taxonomy)) throw new InputError('Taxonomy must be a registry object.');
  const lookups = { manufacturers, productTypes: taxonomy.productTypes ?? {}, statuses: taxonomy.statuses ?? {} };
  for (const [name, registry] of Object.entries(lookups)) {
    if (!isObject(registry)) throw new InputError(`${name} must be a registry object.`);
    for (const [key, value] of Object.entries(registry)) {
      slugOf(key);
      const label = name === 'manufacturers' ? value?.name : value;
      if (typeof label !== 'string' || !label.trim()) throw new InputError(`${name}: ${key} needs a label.`);
    }
  }
  return lookups;
}
export async function refreshProductSettings(settings) {
  if (settings.collection !== 'products') return settings;
  const lookups = await productLookups(settings);
  return { ...settings, lookups, fields: settings.fields.map(field => {
    const registry = ({ manufacturer: 'manufacturers', productType: 'productTypes', status: 'statuses' })[field.key];
    return registry ? { ...field, options: Object.keys(lookups[registry]), optionLabels: Object.fromEntries(Object.entries(lookups[registry]).map(([key, value]) => [key, registry === 'manufacturers' ? value.name : value])) } : field;
  }) };
}
export async function productConfig(settings, type) {
  for (const [key, fallback] of Object.entries({ manufacturers: join(settings.source, '_data/manufacturers.json'), taxonomy: join(settings.source, '_data/taxonomy.json'), archive: 'content-archive/products' })) {
    settings[key] = type[key] || fallback;
    await sitePath(settings.root, settings[key]);
  }
  const source = await sitePath(settings.root, settings.source), archive = await sitePath(settings.root, settings.archive);
  const nested = (base, child) => child === base || (relative(base, child) !== '..' && !relative(base, child).startsWith('../'));
  if (nested(source, archive) || nested(archive, source)) throw new InputError('Product archive must be outside the site source folder.');
  settings.legacyOriginals = type.legacyOriginals || '';
  if (settings.legacyOriginals) await sitePath(settings.root, settings.legacyOriginals);
  return refreshProductSettings(settings);
}
