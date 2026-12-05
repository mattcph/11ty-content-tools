import * as events from './events.mjs';
import * as news from './news.mjs';
import * as blog from './blog.mjs';
import * as products from './products.mjs';
import * as members from './members.mjs';
import { InputError } from './core/files.mjs';

export const presets = [
  { key: 'events', label: 'Events', singular: 'event', contentType: 'event', publicCollection: 'publicEvents', fieldsFor: events.fieldsFor, normalize: events.normalizeEvent, sortField: 'starts' },
  { key: 'news', label: 'Basic News', singular: 'news item', contentType: 'basic-news', publicCollection: 'publicNews', fieldsFor: news.fieldsFor, normalize: news.normalizeNews, sortField: 'date' },
  { key: 'blog', label: 'Blog', singular: 'blog post', contentType: 'blog', publicCollection: 'publicBlog', fieldsFor: blog.fieldsFor, normalize: blog.normalizeBlog, sortField: 'date' },
  { key: 'products', label: 'Products', singular: 'product', contentType: 'product', publicCollection: 'publicProducts', fieldsFor: products.fieldsFor, normalize: products.normalizeProduct, sortField: 'title', feed: false },
  { key: 'members', label: 'Members', singular: 'member', contentType: 'member', publicCollection: 'publicMembers', fieldsFor: members.fieldsFor, normalize: members.normalizeMember, sortField: 'title', feed: false, allowSvg: true, logo: true }
];
const descriptions = {
  events: 'Create events with dates, venue information, registration links and an image gallery.',
  news: 'Write news updates with an introduction, content and images.',
  blog: 'Write blog posts with categories, author details, reading time and related posts.',
  products: 'Manage product descriptions, manufacturers, lifecycle details and image galleries.',
  members: 'Manage members: a logo, a membership level, a short description, and a page with a long description and an image gallery.'
};
export function toolCatalog(settings) {
  return settings.map(item => ({ key: item.collection, label: item.label, description: descriptions[item.collection], available: true, href: `/?collection=${encodeURIComponent(item.collection)}` }));
}
export function presetFor(key = 'events') {
  const preset = presets.find(preset => preset.key === (key === 'basic-news' ? 'news' : key));
  if (!preset) throw new InputError('Choose events, basic-news, blog, products or members.');
  return preset;
}
