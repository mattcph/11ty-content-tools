import sharp from 'sharp';
import { InputError } from './files.mjs';

// A logo may be an SVG. It is kept as the file it is (no sizes are made from it) and is shown only through an <img>, where a browser runs nothing in it, so what
// is checked here is that it is a plain drawing: well-formed, small, and with nothing that runs, loads or reaches anything but itself.
export const svgBytes = 256 * 1024;

// Is this file an SVG (text with an <svg> element), whatever it is called?
export function looksLikeSvg(bytes) {
  if (!bytes?.length || bytes.length > 4 * 1024 * 1024) return false;
  const head = Buffer.from(bytes.subarray(0, 2048)).toString('utf8').replace(/^﻿/, '').trimStart();
  return head.startsWith('<') && /<svg[\s>]/i.test(Buffer.from(bytes.subarray(0, 4096)).toString('utf8'));
}

// The reasons an SVG is refused, in words, or an empty list.
export function svgProblems(text) {
  const problems = [];
  const refused = [
    [/<!DOCTYPE|<!ENTITY|<!\[CDATA\[\s*<!ENTITY/i, 'it has a DOCTYPE or entities'],
    [/<\s*script\b/i, 'it has a script'],
    [/<\s*(foreignObject|iframe|object|embed|audio|video|image|animate|set)\b/i, 'it has an element that loads or runs something (foreignObject, image, iframe, animate and the like)'],
    [/\son[a-z]+\s*=/i, 'it has an event attribute (onload and the like)'],
    [/javascript\s*:|vbscript\s*:/i, 'it has a script address'],
    [/@import/i, 'it imports a style sheet']
  ];
  for (const [pattern, why] of refused) if (pattern.test(text)) problems.push(why);
  // An address (href, xlink:href, url(...)) may only name a part of the drawing itself: #name.
  for (const found of text.matchAll(/(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gi)) if (!found[2].trim().startsWith('#')) { problems.push('it links to something outside itself (href)'); break; }
  for (const found of text.matchAll(/url\(\s*(["']?)([^)]*?)\1\s*\)/gi)) if (!found[2].trim().startsWith('#')) { problems.push('it loads something outside itself (url())'); break; }
  return problems;
}

// The size of the drawing, when the file may be kept. Throws InputError with the reason when it may not.
export async function checkSvg(bytes) {
  if (bytes.length > svgBytes) throw new InputError('A logo in SVG must be at most 256 KB.');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''); } catch { throw new InputError('The SVG logo is not UTF-8 text.'); }
  const problems = svgProblems(text);
  if (problems.length) throw new InputError(`This SVG can not be used: ${problems.join('; ')}.`);
  let meta;
  try { meta = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata(); } catch { throw new InputError('The SVG logo is not a drawing that can be read.'); }
  if (meta.format !== 'svg') throw new InputError('The SVG logo is not a drawing that can be read.');
  return { width: Math.round(meta.width || 0), height: Math.round(meta.height || 0) };
}
