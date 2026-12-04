import { metadataFields, textFields, configureFields, normalizeContent } from './core/content.mjs';

export const newsFields = [...metadataFields, ...textFields];
export const fieldsFor = overrides => configureFields(newsFields, overrides);
export function normalizeNews(raw, body, settings, choices = {}) {
  return normalizeContent(raw, body, { ...settings, collection: 'news', contentType: 'basic-news' }, choices);
}
