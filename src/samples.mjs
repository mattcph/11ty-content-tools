import { readFile } from 'node:fs/promises';
import { sampleDefinitions } from './sample-definitions.mjs';
import { imageBytes, listRecords, readRecord, saveRecord } from './core/records.mjs';
import { refreshSettings } from './core/registries.mjs';
import { InputError, hash } from './core/files.mjs';

const sampleId = settings => `content-tools/${settings.collection}/v1`;
async function freeSlug(settings, base) {
  const slugs = new Set((await listRecords(settings)).map(item => item.slug));
  for (let index = 1; index < 1000; index++) { const slug = index === 1 ? base : `${base}-${index}`; if (!slugs.has(slug)) return slug; }
  throw new InputError('No sample slug is available.');
}
function editable(data) {
  const copy = { ...data };
  for (const key of ['id','slug','permalink','layout','contentType','date','updated','images','heroImage','image','imageAlt','cardImage','gallery','sampleId','sampleSource','importFingerprint','contentStatus','noindex','robots','example','draft','published','relatedProducts']) delete copy[key];
  return copy;
}
async function cloneImages(settings, record) {
  const images = [];
  for (const [index, image] of record.images.entries()) {
    const bytes = await imageBytes(settings, record.slug, image.id);
    images.push({ source: 'new', clientId: `sample-${index + 1}`, name: image.name, data: bytes.toString('base64'), alt: image.alt, caption: image.caption, credit: image.credit });
  }
  const heroIndex = record.images.findIndex(image => image.id === record.data.heroImage);
  return { images, heroImage: images[Math.max(0,heroIndex)]?.clientId || '' };
}
async function placeholderImages() {
  return Promise.all([1,2].map(async index => ({ source: 'new', clientId: `sample-${index}`, name: `sample-image-${index}.png`, data: (await readFile(new URL(`../samples/image-${index}.png`, import.meta.url))).toString('base64'), alt: `Sample placeholder graphic ${index}, for reviewing layout.` })));
}
export async function createSample(settings, { dryRun = false, from, plan } = {}) {
  settings = await refreshSettings(settings);
  const marker = sampleId(settings), records = await listRecords(settings), existing = records.find(item => item.sampleId === marker);
  if (existing) {
    const result = await readRecord(settings, existing.slug);
    if (dryRun) return { ...(await saveRecord(settings, { originalSlug: result.slug, etag: result.etag, data: result.data, body: result.body, images: result.images, heroImage: result.data.heroImage }, { dryRun: true })), existing: true, dryRun: true };
    return { ...result, url: result.data.permalink || `${settings.urlPrefix}${result.slug}/`, existing: true, dryRun };
  }
  const definition = sampleDefinitions[settings.collection], { body: baseBody, ...fields } = definition;
  let body = baseBody, data = { ...fields }, source, gallery;
  if (settings.collection === 'products') {
    const sourceSlug = from || settings.sample.sourceSlug || records.find(item => !item.sample && !item.draft)?.slug;
    if (sourceSlug) {
      source = await readRecord(settings, sourceSlug);
      if (source.data.sampleId || source.data.example) throw new InputError('Choose a real product as the sample source.');
      data = { ...editable(source.data), title: `Sample copy of ${source.data.title}` }; body = source.body;
      gallery = await cloneImages(settings, source);
    } else if (settings.sample.data) data = { ...data, ...settings.sample.data };
    else {
      // No source product and no configured sample: use the first choices the site's registries have, so a site that has set up one manufacturer can make a sample.
      const { manufacturers = {}, productTypes = {}, statuses = {} } = settings.lookups || {};
      const [manufacturer] = Object.keys(manufacturers), [productType] = Object.keys(productTypes), status = Object.hasOwn(statuses, 'current') ? 'current' : Object.keys(statuses)[0];
      if (!manufacturer || !productType || !status) throw new InputError('Add a manufacturer first (the Products form can add one), or configure samples.products.data with valid manufacturer, productType and status values. No registries were changed.');
      data = { ...data, manufacturer, productType, status };
    }
  }
  if (settings.collection === 'members') {
    data.level = settings.lookups?.levelOrder?.[0];
    if (!data.level) throw new InputError('Add a membership level to the levels file first. No sample was made.');
  }
  const images = gallery?.images.length ? gallery.images : await placeholderImages();
  const now = new Date(), date = now.toISOString();
  data = { ...data, slug: await freeSlug(settings, `sample-${settings.collection}-entry`), date, timezone: settings.timezone, tags: [settings.collection,'sample-topic'], draft: true, example: true, contentStatus: 'example', noindex: true, sampleId: marker };
  if (source) data.sampleSource = { slug: source.slug, id: source.data.id };
  if (settings.collection === 'events') {
    data.starts = new Date(now.getTime() + 86400000).toISOString(); data.ends = new Date(now.getTime() + 90000000).toISOString();
    data.registrationUrl = new URL(settings.landingUrl, settings.siteUrl || 'https://example.invalid').href;
  }
  if (settings.collection === 'blog') data.authorProfile = new URL(settings.landingUrl, settings.siteUrl || 'https://example.invalid').href;
  body += `\n\n[Back to this section](${settings.landingUrl}).\n`;
  try {
    return await saveRecord(settings, { data, body, images, heroImage: gallery?.heroImage || images[0].clientId }, { dryRun, plan, sourceReport: { kind: 'sample', source: source ? { slug: source.slug, id: source.data.id, etag: source.etag } : 'packaged sample', files: images.map(image => ({ name: image.name, hash: hash(Buffer.from(image.data,'base64')) })) } });
  } catch (error) {
    if (!dryRun && error.status === 409) {
      const created = (await listRecords(settings)).find(item => item.sampleId === marker);
      if (created) { const result = await readRecord(settings, created.slug); return { ...result, existing: true, url: `${settings.urlPrefix}${result.slug}/` }; }
    }
    throw error;
  }
}
export async function draftFromSample(settings, slug, { dryRun = false, plan } = {}) {
  const source = await readRecord(settings, slug);
  if (source.data.sampleId !== sampleId(settings)) throw new InputError('Choose a sample created by this tool.');
  const gallery = await cloneImages(settings, source);
  const data = { ...editable(source.data), slug: await freeSlug(settings, `${source.slug}-draft`), date: new Date().toISOString(), draft: true, example: false, contentStatus: settings.fields.find(field => field.key === 'contentStatus')?.default };
  return saveRecord(settings, { data, body: source.body, ...gallery }, { dryRun, plan, sourceReport: { kind: 'draft-from-sample', source: { slug: source.slug, id: source.data.id } } });
}
