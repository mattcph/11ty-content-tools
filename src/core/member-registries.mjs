import { exists, InputError, isObject, readText, sitePath, slugOf } from './files.mjs';

// The membership levels a site has, from its own data file (`src/_data/memberLevels.json`, or where the settings say): { key: { label, showLogo, logoSize,
// order } }. `showLogo: false` is a level whose members have no logo on their card (observers); `logoSize` names the size of the logo for the site's styles
// (`large` or `small` unless the site says another); `order` is the place of the level in the groups (a number; the order of the file when there is none).
export async function memberLookups(settings) {
  const text = await exists(await sitePath(settings.root, settings.levels)) ? JSON.parse(await readText(settings.root, settings.levels, 256 * 1024)) : {};
  if (!isObject(text)) throw new InputError('Membership levels must be a registry object.');
  const levels = {};
  Object.entries(text).forEach(([key, value], index) => {
    slugOf(key);
    if (!isObject(value) || typeof value.label !== 'string' || !value.label.trim()) throw new InputError(`levels: ${key} needs a label.`);
    if (value.showLogo !== undefined && typeof value.showLogo !== 'boolean') throw new InputError(`levels: ${key} showLogo must be true or false.`);
    if (value.logoSize !== undefined && !/^[a-z][a-z0-9-]*$/.test(String(value.logoSize))) throw new InputError(`levels: ${key} logoSize must be a lowercase name such as large or small.`);
    if (value.order !== undefined && !Number.isFinite(value.order)) throw new InputError(`levels: ${key} order must be a number.`);
    levels[key] = { label: value.label.trim(), showLogo: value.showLogo !== false, logoSize: value.logoSize || 'large', order: value.order ?? index + 1 };
  });
  const order = Object.keys(levels).sort((a, b) => levels[a].order - levels[b].order);
  return { levels, levelOrder: order };
}

export async function refreshMemberSettings(settings) {
  if (settings.collection !== 'members') return settings;
  const lookups = await memberLookups(settings);
  return { ...settings, lookups, fields: settings.fields.map(field => field.key === 'level'
    ? { ...field, options: lookups.levelOrder, optionLabels: Object.fromEntries(lookups.levelOrder.map(key => [key, lookups.levels[key].label])) } : field) };
}
export async function memberConfig(settings, type) {
  settings.levels = type.levels || `${settings.source}/_data/memberLevels.json`;
  await sitePath(settings.root, settings.levels);
  return refreshMemberSettings(settings);
}
