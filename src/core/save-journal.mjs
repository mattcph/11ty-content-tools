import { open, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from './config.mjs';
import { InputError } from './files.mjs';

const manualRecovery = () => new InputError('The interrupted save journal needs manual recovery. Its files were preserved.', 409);
const relativePath = value => typeof value === 'string' && value.split('/').every(part => part && !['.', '..'].includes(part) && !part.includes('\\'));
const fingerprint = value => value === null || (typeof value === 'string' && /^(file|directory):[a-f0-9]{64}$/.test(value));
const childMatches = (path, base, pattern) => path.startsWith(`${base}/`) && pattern.test(path.slice(base.length + 1));

function requireJournal(journal) {
  if (!journal || ![1, 2].includes(journal.version) || !Array.isArray(journal.steps) || typeof journal.complete !== 'boolean') throw manualRecovery();
  // v1 cannot distinguish its output from a later edit. Its completed journals can still be cleaned up.
  if (journal.version === 1 && !journal.complete) throw new InputError('The interrupted save uses an older journal. Its files were preserved for manual recovery.', 409);
}

function productTarget(scope, path) {
  if (scope.collection !== 'products') return false;
  if (path === scope.manufacturers) return true;
  if (childMatches(path, scope.archive, /^[a-f0-9-]{36}$/)) return true;
  return [scope.legacyOriginals, `${scope.source}/${scope.media}`].filter(Boolean)
    .some(base => childMatches(path, base, /^[a-z0-9]+(?:-[a-z0-9]+)*$/));
}

function allowedTarget(scope, path) {
  if (path.startsWith(`${scope.source}/${scope.folder}/`) && /^[a-z0-9-]+\.md$/.test(path.split('/').at(-1))) return true;
  if ([scope.originals, `${scope.source}/${scope.media}`].some(base => childMatches(path, base, /^[a-f0-9]{24}$/))) return true;
  if (childMatches(path, scope.sources, /^[a-f0-9]{24}\.json$/)) return true;
  return productTarget(scope, path);
}

function requireStep(scope, step, prefix, version) {
  const stagedPath = value => relativePath(value) && value.startsWith(prefix);
  if (!step || !relativePath(step.to) || !stagedPath(step.previous) || (step.from !== null && !stagedPath(step.from))
    || (version === 2 && (!fingerprint(step.before) || !fingerprint(step.after)))) throw manualRecovery();
  if (!allowedTarget(scope, step.to)) throw new InputError('The interrupted save journal has an unexpected path. Its files were preserved.', 409);
}

export async function readJournal(settings, prefix, file) {
  const journal = JSON.parse(await readFile(file, 'utf8'));
  requireJournal(journal);
  const scope = await loadConfig(settings.root, journal.collection || 'events');
  for (const step of journal.steps) requireStep(scope, step, prefix, journal.version);
  return journal;
}

export async function writeJournal(stage, journal) {
  const file = join(stage, 'journal.new');
  const handle = await open(file, 'w');
  try { await handle.writeFile(JSON.stringify(journal)); await handle.sync(); } finally { await handle.close(); }
  await rename(file, join(stage, 'journal.json'));
}
