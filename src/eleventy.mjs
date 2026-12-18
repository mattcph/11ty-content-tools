import { rssPlugin } from '@11ty/eleventy-plugin-rss';
import { isPublic, isDiscoverable, publicationTime, isLegacyReview, formatDate } from './core/dates.mjs';
export { isPublic, isDiscoverable };
export { loadConfig, loadConfigs } from './core/config.mjs';
import { loadConfig } from './core/config.mjs';
import { readingMinutes, relatedPosts } from './blog.mjs';
import { groupMembers, sortMembers } from './members.mjs';
import { eventsView } from './events.mjs';
import { listedPages, listPageUrls } from './core/list-pages.mjs';

const xml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
export function publicEntries(items, { baseUrl, now = Date.now(), preview = false } = {}) {
  if (preview) return [];
  const entries = new Map();
  for (const item of items) {
    const data = item.data || {};
    if (!item.url || !isPublic(data, now) || data.sitemap === false || data.noindex || /\bnoindex\b/i.test(String(data.robots || ''))) continue;
    const base = baseUrl || data.site?.url;
    if (!base) throw new Error('Provide siteUrl in content-tools.config.json or site.url in Eleventy data.');
    const url = new URL(data.canonical || item.url, base), canonical = new URL(base);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== canonical.origin || url.search || url.hash || !/(?:\/|\.html?)$/.test(url.pathname)) continue;
    const changed = data.updated || data.lastModified;
    const time = publicationTime(changed);
    const entry = { url: url.href, ...(Number.isFinite(time) ? { lastmod: new Date(time).toISOString() } : {}) };
    const previous = entries.get(url.href);
    if (!previous || (entry.lastmod && entry.lastmod > (previous.lastmod || ''))) entries.set(url.href, entry);
  }
  return [...entries.values()].sort((a, b) => a.url.localeCompare(b.url));
}
const sitemapLine = item => `  <url><loc>${xml(item.url)}</loc>${item.lastmod ? `<lastmod>${xml(item.lastmod)}</lastmod>` : ''}</url>`;
export function sitemapXml(entries) {
  if (entries.length > 50_000) throw new Error('This sitemap needs an index: it exceeds 50,000 URLs.');
  const result = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map(sitemapLine).join('\n')}\n</urlset>\n`;
  if (Buffer.byteLength(result) > 50 * 1024 * 1024) throw new Error('This sitemap needs an index: it exceeds 50 MB.');
  return result;
}
// A sitemap the site makes itself, with the entries of the tools put right. Entries it does not list are added; an address in `leftOut` (a tool's entry that is marked
// noindex or sitemap: false, which a sitemap must not list) is taken out. Every other line of the site's is kept as it is. A sitemap with no address in it is a site
// that publishes none (a staging build, say), and gets none. Not a sitemap at all (no closing urlset) is returned unchanged.
const unxml = value => value.replace(/&(lt|gt|quot|apos|amp);/g, (_, name) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[name]));
const locOf = block => { const found = /<loc>\s*([^<]*?)\s*<\/loc>/.exec(block); return found && unxml(found[1]); };
export function mergeSitemap(content, entries, leftOut = []) {
  if (content.lastIndexOf('</urlset>') < 0 || !/<loc>/.test(content)) return content;
  const drop = new Set(leftOut);
  const kept = drop.size ? content.replace(/[ \t]*<url>[\s\S]*?<\/url>[ \t]*\n?/g, block => drop.has(locOf(block)) ? '' : block) : content;
  const listed = new Set([...kept.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].map(match => unxml(match[1])));
  const missing = entries.filter(item => !listed.has(item.url));
  if (!missing.length) return kept;
  const at = kept.lastIndexOf('</urlset>');
  return `${kept.slice(0, at)}${/\n\s*$/.test(kept.slice(0, at)) ? '' : '\n'}${missing.map(sitemapLine).join('\n')}\n${kept.slice(at)}`;
}
// What a page says about an entry (a site's layout puts it in the page's description, and a build can require one). The entry's own description wins; then
// the short description (products and members) or the introduction; then something made from what the entry has, so no page is left without one.
export function entryDescription(collection, data) {
  const own = [data.description, data.shortDescription, data.introduction].map(value => String(value ?? '').trim()).find(Boolean);
  if (own) return own;
  const title = String(data.title ?? '').trim();
  if (collection === 'members') {
    const level = data.contentToolsMemberLevels?.[data.level]?.label;
    return level ? `${title}, ${level}` : title;
  }
  return title;
}
function collectionData(collection, contentType, defaults, options = {}) {
  const { urlPrefix = defaults.urlPrefix, layout = defaults.layout, showTitle = true, showIntro = true } = options;
  // The entry's own tick (introOnPage) decides whether its introduction is printed on its page; an entry with none follows the site default given here.
  // titleShown is the one flag heading.njk reads: the collection's showTitle sets it for its entries, and a list page sets it in its own front matter.
  return { tags: [collection], contentType, layout, eleventyComputed: {
    titleShown: () => showTitle,
    introShown: data => typeof data.introOnPage === 'boolean' ? data.introOnPage : showIntro,
    permalink: data => data.permalink || `${urlPrefix}${data.slug || data.page.fileSlug}/`,
    description: data => entryDescription(collection, data)
  } };
}
export const eventData = options => collectionData('events', 'event', { urlPrefix: '/events/', layout: 'layouts/event.njk' }, options);
export const newsData = options => collectionData('news', 'basic-news', { urlPrefix: '/news/', layout: 'layouts/news.njk' }, options);
export const productData = options => collectionData('products', 'product', { urlPrefix: '/products/', layout: 'layouts/products.njk' }, options);
export const blogData = options => collectionData('blog', 'blog', { urlPrefix: '/blog/', layout: 'layouts/blog.njk' }, options);
export const memberData = options => collectionData('members', 'member', { urlPrefix: '/members/', layout: 'layouts/member.njk' }, options);
export { groupMembers, sortMembers };
const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
<title>{{ contentToolsFeed.title | escape }}</title><link>{{ contentToolsFeed.siteUrl | escape }}</link><description>{{ contentToolsFeed.description | escape }}</description><language>{{ contentToolsFeed.language | escape }}</language>
<atom:link href="{{ contentToolsFeed.path | contentToolsAbsolute | escape }}" rel="self" type="application/rss+xml"/>
{% for post in collections[contentToolsFeed.collection] | reverse %}<item><title>{{ post.data.title | escape }}</title><link>{{ post.url | contentToolsAbsolute | escape }}</link><guid isPermaLink="false">{% if post.data.id %}{{ post.data.id | escape }}{% else %}{{ post.url | contentToolsAbsolute | escape }}{% endif %}</guid><pubDate>{{ post.date | dateToRfc822 }}</pubDate>{% if post.data.author %}<dc:creator>{{ post.data.author | escape }}</dc:creator>{% endif %}<description>{{ (post.data.introduction or post.data.description) | escape }}</description></item>{% endfor %}
</channel></rss>`;

const installations = new WeakMap();
const tagsOf = data => Array.isArray(data.tags) ? data.tags : [data.tags];
const belongs = (settings, data) => data.contentType ? data.contentType === settings.contentType : tagsOf(data).includes(settings.collection);

// One build layer for all presets. No authoring server, image processor, desktop API or SCMS code is imported here.
export function contentPlugin(config, { settings, preview = false, sitemap = false, feeds = true, collections = true, now = () => Date.now() } = {}) {
  const selected = Array.isArray(settings) ? settings : [settings];
  if (!selected.length || selected.some(item => !item?.collection)) throw new Error('Provide settings from loadConfig or loadConfigs.');
  if (selected.some(item => !item.siteUrl && item.feed !== false) && feeds) throw new Error('Set siteUrl in content-tools.config.json to build feeds.');
  let state = installations.get(config);
  if (!state) {
    state = { settings: [], preview, now, sitemap: false, rss: false, feedSettings: [] }; installations.set(config, state);
    config.addPreprocessor('contentToolsPublication', 'md,njk', (data, content) => {
      const type = state.settings.find(item => belongs(item, data));
      if (!type) return;
      if (!['product', 'member'].includes(type.contentType) && !Number.isFinite(publicationTime(data.date))) throw new Error(`${type.label}: ${data.page?.inputPath || data.title} needs an explicit publication date.`);
      const legacyReview = isLegacyReview(type, data, data.page?.fileSlug);
      if (!state.preview && !isPublic(data, state.now()) && !legacyReview) return false;
      if (legacyReview) data.noindex = true;
      if (type.contentType === 'event' && !Number.isFinite(publicationTime(data.starts))) throw new Error(`Event ${data.page?.inputPath || data.title} needs starts with a timezone offset.`);
      const input = { ...data, slug: data.slug || data.page?.fileSlug, timezone: data.timezone || type.timezone };
      for (const field of type.fields.filter(field => field.type === 'datetime')) if (input[field.key] instanceof Date) input[field.key] = input[field.key].toISOString();
      const normalized = type.normalize(input, content, type);
      for (const field of type.fields.filter(field => ['tags', 'lines'].includes(field.type))) data[field.key] = normalized[field.key];
      if (type.contentType === 'blog') data.readingMinutes = readingMinutes(content);
    });
    // The settings are read again before every build, so a draft that keeps running sees a tool's new address (the page that lists it was moved) and the levels or
    // manufacturers that changed; without this, the section links and feed links of the draft keep the old address until it is started again.
    config.on('eleventy.before', async () => {
      for (const type of state.settings) if (type.root) Object.assign(type, await loadConfig(type.root, type.collection));
    });
    config.addGlobalData('contentToolsPreview', preview);
    config.addGlobalData('contentToolsProducts', () => state.settings.find(item => item.collection === 'products')?.lookups || {});
    config.addGlobalData('contentToolsMemberLevels', () => state.settings.find(item => item.collection === 'members')?.lookups?.levels || {});
    config.addFilter('contentToolsFacet', (items, field) => {
      const lookups = state.settings.find(item => item.collection === 'products')?.lookups;
      return [...new Set(items.map(item => item.data[field]))].map(key => ({ key, label: field === 'manufacturer' ? lookups?.manufacturers[key]?.name || key : lookups?.productTypes[key] || key })).sort((a,b) => a.label.localeCompare(b.label));
    });
    config.addGlobalData('contentTools', () => {
      const first = state.settings[0];
      return { siteUrl: first.siteUrl, siteName: first.siteName, language: first.language, productCatalog: `${state.settings.find(item => item.collection === 'products')?.urlPrefix || '/products/'}catalog.json`, sections: state.settings.map(item => ({ key: item.collection, label: item.label, path: item.landingUrl || item.urlPrefix })), feedPath: `${first.urlPrefix}feed.xml`, feeds: state.feedSettings.map(item => ({ label: item.label, path: `${item.urlPrefix}feed.xml` })) };
    });
    config.addFilter('contentToolsAbsolute', value => {
      const url = new URL(value, state.settings[0].siteUrl);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Public URLs must use http or https.');
      return url.href;
    });
    config.addFilter('contentToolsDate', (value, zone = state.settings[0].timezone) => formatDate(value, zone, state.settings[0].dateFormat));
    config.addFilter('contentToolsEventsView', (items, view) => eventsView(items, view, state.now()));
    config.addFilter('contentToolsRelatedPosts', (items, url, tags, categories, limit) => relatedPosts(items || [], url, tags, categories, limit, state.now()));
  } else if (state.preview !== preview) throw new Error('All content types must use the same preview mode.');
  for (const type of selected) {
    if (state.settings.some(item => item.collection === type.collection)) throw new Error(`${type.label} is already registered. Register each collection once.`);
    if (state.settings.length && state.settings[0].siteUrl !== type.siteUrl) throw new Error('Collections in one site must share siteUrl.');
    state.settings.push(type);
    if (collections && type.collection === 'members') {
      const shown = api => api.getFilteredByTag('members').filter(item => belongs(type, item.data) && (preview || isDiscoverable(item.data, state.now())));
      // The members by name, and the same members in groups, one for each level in the order the levels give.
      config.addCollection('members', api => sortMembers(shown(api)));
      config.addCollection('memberGroups', api => groupMembers(shown(api), type.lookups.levels, type.lookups.levelOrder));
    } else if (collections) config.addCollection(type.collection, api => api.getFilteredByTag(type.collection).filter(item => belongs(type, item.data) && (preview || isDiscoverable(item.data, state.now()))).sort((a,b) => type.sortField === 'title' ? a.data.title.localeCompare(b.data.title) : type.sortField === 'starts' ? Date.parse(a.data.starts) - Date.parse(b.data.starts) : b.date - a.date));
    if (collections) config.addCollection(type.publicCollection, api => preview ? [] : api.getFilteredByTag(type.collection).filter(item => belongs(type, item.data) && isDiscoverable(item.data, state.now())).sort((a,b) => a.date - b.date));
    if (feeds && type.feed !== false) {
      if (!state.rss) { config.addPlugin(rssPlugin); state.rss = true; }
      state.feedSettings.push(type);
      // Computed, so a feed follows the tool's address when the settings change while a draft is running.
      config.addTemplate(`content-tools/${type.collection}-feed.njk`, feed, { layout: false, eleventyExcludeFromCollections: true,
        eleventyComputed: { permalink: () => `${type.urlPrefix}feed.xml`,
          contentToolsFeed: () => ({ title: `${type.siteName} — ${type.label}`, description: type.feedDescription, language: type.language, siteUrl: type.siteUrl, path: `${type.urlPrefix}feed.xml`, collection: type.publicCollection }) },
        eleventyImport: { collections: [type.publicCollection] } });
    }
  }
  if (sitemap && !state.sitemap) {
    state.sitemap = true;
    // The entries of a sitemap: every public page, or with `merge` only the pages of the tools, and the pages that list the tools, which no collection holds.
    // With `merge`, the tools' entries that are left out (noindex, sitemap: false) are listed too, so the site's own lines for them can be taken out.
    config.addCollection('contentToolsSitemap', api => {
      const base = state.settings[0].siteUrl, now = state.now(), merging = sitemap === 'merge';
      const all = api.getAll(), ours = item => state.settings.some(type => belongs(type, item.data || {}));
      const entries = new Map(publicEntries(merging ? all.filter(ours) : all, { baseUrl: base, now, preview }).map(entry => [entry.url, entry]));
      if (!preview) for (const url of listPageUrls(state.settings, { baseUrl: base, now, extra: listedPages(config) })) if (!entries.has(url)) entries.set(url, { url });
      state.sitemapEntries = [...entries.values()].sort((a, b) => a.url.localeCompare(b.url));
      state.sitemapLeftOut = merging && !preview ? all.filter(item => item.url && ours(item)).map(item => new URL(item.url, base).href).filter(url => !entries.has(url)) : [];
      return state.sitemapEntries;
    });
    // `sitemap: 'merge'` is for a site that makes /sitemap.xml itself: its file is not changed, and the entries of these tools that it does not list are added to what it builds.
    if (sitemap === 'merge') config.addTransform('contentToolsSitemapMerge', function (content) {
      return this.page?.url === '/sitemap.xml' ? mergeSitemap(content, state.sitemapEntries || [], state.sitemapLeftOut || []) : content;
    });
    else config.addTemplate('content-tools/sitemap.11ty.js', ({ collections }) => sitemapXml(collections.contentToolsSitemap), { permalink: '/sitemap.xml', layout: false, eleventyExcludeFromCollections: true, eleventyImport: { collections: ['contentToolsSitemap'] } });
  }
}
export const eventsPlugin = (config, options) => contentPlugin(config, options);
export const newsPlugin = (config, options) => contentPlugin(config, options);
export const blogPlugin = (config, options) => contentPlugin(config, options);

export const productsPlugin = (config, options) => contentPlugin(config, options);
