import { readdir, copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './core/config.mjs';
import { exists, sitePath } from './core/files.mjs';

// Copies optional starting templates. Existing site-owned files are never replaced.
export async function installFrontend(site, { dryRun = false } = {}) {
  const settings = await loadConfig(site), folder = fileURLToPath(new URL('../frontend/', import.meta.url));
  const created = [], kept = [];
  for (const [source, target] of [['templates', `${settings.source}/_includes/content-tools`], ['assets', `${settings.source}/assets/content-tools`]]) {
    for (const name of await readdir(join(folder, source))) {
      const path = `${target}/${name}`, to = await sitePath(settings.root, path);
      if (await exists(to)) { kept.push(path); continue; }
      if (!dryRun) { await mkdir(dirname(to), { recursive: true }); await copyFile(join(folder, source, name), to); }
      created.push(path);
    }
  }
  return { created, kept };
}
export function productCatalog(items, lookups) {
  return items.map(({ data: p, url }) => {
    const hero = p.images?.find(image => image.id === p.heroImage);
    return { id: p.id, name: p.title, manufacturer: p.manufacturer, manufacturerName: lookups.manufacturers[p.manufacturer]?.name || p.manufacturer,
      type: p.productType, typeName: lookups.productTypes[p.productType] || p.productType, status: p.status, statusLabel: lookups.statuses[p.status] || p.status,
      description: p.shortDescription, url, cardImage: p.cardImage || hero?.card || p.image, cardImageAlt: p.imageAlt || hero?.alt || '' };
  });
}
export function frontendPlugin(config, { settings } = {}) {
  const types = Array.isArray(settings) ? settings : [settings], products = types.find(type => type.collection === 'products');
  if (products) config.addTemplate('content-tools/catalog.11ty.js', ({ collections }) => JSON.stringify(productCatalog(collections.products || [], products.lookups)), {
    permalink: `${products.urlPrefix}catalog.json`, layout: false, eleventyExcludeFromCollections: true, eleventyImport: { collections: ['products'] }
  });
}
