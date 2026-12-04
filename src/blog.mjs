import { metadataFields, textFields, configureFields, normalizeContent } from './core/content.mjs';
import { InputError } from './core/files.mjs';
import { isDiscoverable } from './core/dates.mjs';

export const blogFields = [
  ...metadataFields,
  { key: 'categories', label: 'Categories (comma separated)', type: 'tags', section: 'details' },
  { key: 'authorProfile', label: 'Author profile URL', type: 'url', section: 'details' },
  { key: 'authorBio', label: 'Author biography', type: 'textarea', section: 'details' },
  { key: 'relatedPosts', label: 'Show related posts', type: 'checkbox', section: 'details', help: 'Find published posts with matching topics or categories.' },
  ...textFields
];
export const fieldsFor = overrides => configureFields(blogFields, overrides);
export function normalizeBlog(raw, body, settings, choices = {}) {
  const data = normalizeContent(raw, body, { ...settings, collection: 'blog', contentType: 'blog' }, choices);
  if ((data.authorProfile || data.authorBio) && !data.author) throw new InputError('Add an author name when using an author profile or biography.');
  return data;
}
export function readingMinutes(content, wordsPerMinute = 225) {
  const words = String(content).replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, ' ').replace(/<[^>]*>/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || [];
  return Math.max(1, Math.ceil(words.length / wordsPerMinute));
}
const topicKeys = (tags = [], categories = []) => new Set([
  ...(Array.isArray(tags) ? tags : [tags]).filter(tag => !['events','news','blog','basic-news'].includes(tag)).map(tag => `tag:${tag}`),
  ...(Array.isArray(categories) ? categories : [categories]).map(category => `category:${category}`)
]);
export function relatedPosts(items, url, tags = [], categories = [], limit = 3, now = Date.now()) {
  const topics = topicKeys(tags, categories);
  return items.filter(item => item.url !== url && isDiscoverable(item.data, now)).map(item => ({
    item, score: [...topicKeys(item.data.tags, item.data.categories)].filter(topic => topics.has(topic)).length
  })).filter(item => item.score > 0).sort((a,b) => b.score - a.score || Date.parse(b.item.data.date) - Date.parse(a.item.data.date) || a.item.url.localeCompare(b.item.url)).slice(0,limit).map(entry => entry.item);
}
