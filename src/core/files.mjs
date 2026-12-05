import { cp, lstat, mkdir, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import yaml from 'js-yaml';

export class InputError extends Error {
  constructor(message, status = 400, fields = {}) { super(message); this.status = status; this.fields = fields; }
}
export const hash = value => createHash('sha256').update(value).digest('hex');
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function slugOf(value) {
  if (typeof value !== 'string' || !slugPattern.test(value) || value.length > 120) throw new InputError('Use a slug with lowercase letters, numbers and single hyphens.');
  return value;
}
export async function exists(file) {
  try { await lstat(file); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}
// Every authoring path is scoped to the chosen site. Refuse links in any child component, including dangling links.
export async function sitePath(root, path) {
  if (typeof path !== 'string' || isAbsolute(path) || path.includes('\\')) throw new InputError('The path must be relative to the site.');
  const base = await realpath(root), target = resolve(base, path), tail = relative(base, target);
  if (!tail || tail === '..' || tail.startsWith('..' + sep) || isAbsolute(tail)) throw new InputError('The path must stay inside the site.');
  let at = base;
  for (const part of tail.split(sep)) {
    at = resolve(at, part);
    try { if ((await lstat(at)).isSymbolicLink()) throw new InputError('Content paths must not follow symbolic links.'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  return target;
}
export async function readText(root, path, limit = 2 * 1024 * 1024) {
  const file = await sitePath(root, path), info = await lstat(file);
  if (!info.isFile() || info.size > limit) throw new InputError('The content file is missing, too large or not a regular file.');
  return readFile(file, 'utf8');
}
export function parseMarkdown(text) {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) return { data: {}, body: text };
  const data = yaml.load(match[1], { schema: yaml.JSON_SCHEMA });
  if (data !== undefined && !isObject(data)) throw new InputError('Front matter must be an object.');
  return { data: data || {}, body: text.slice(match[0].length).replace(/^\r?\n/, '') };
}
export function markdown(data, body) {
  return `---\n${yaml.dump(data, { schema: yaml.JSON_SCHEMA, noRefs: true, lineWidth: 100, sortKeys: false })}---\n\n${body.trimEnd()}\n`;
}
export async function parent(file) { await mkdir(dirname(file), { recursive: true }); }

// Every copied child is checked before it is read; an archive must not carry a symbolic link outside the site.
export async function copySiteTree(root, from, to) {
  return cp(from, to, { recursive: true, filter: async source => {
    await sitePath(root, source.slice(root.length + 1));
    return true;
  } });
}
