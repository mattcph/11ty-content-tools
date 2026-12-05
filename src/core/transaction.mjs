import { lstat, mkdir, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { exists, hash, InputError, parent, sitePath } from './files.mjs';
import { loadConfig } from './config.mjs';

const pathFrom = (root, path) => relative(root, path).split(sep).join('/');
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
const relativePath = value => typeof value === 'string' && value.split('/').every(part => part && !['.', '..'].includes(part) && !part.includes('\\'));
const validFingerprint = value => value === null || (typeof value === 'string' && /^(file|directory):[a-f0-9]{64}$/.test(value));
async function writeJournal(stage, journal) {
  const file = join(stage, 'journal.new');
  const handle = await open(file, 'w');
  try { await handle.writeFile(JSON.stringify(journal)); await handle.sync(); } finally { await handle.close(); }
  await rename(file, join(stage, 'journal.json'));
}
async function fingerprint(file) {
  let info;
  try { info = await lstat(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (info.isFile()) return `file:${hash(await readFile(file))}`;
  if (!info.isDirectory()) throw new InputError('Recovery paths must be regular files or directories, without symbolic links.', 409);
  const children = [];
  for (const name of (await readdir(file)).sort()) {
    const content = await fingerprint(join(file, name));
    if (content === null) throw new InputError('A recovery path changed while it was being checked.', 409);
    children.push([name, content]);
  }
  return `directory:${hash(JSON.stringify(children))}`;
}

async function rollback(root, journal) {
  const kept = [];
  for (const step of [...journal.steps].reverse()) {
    const to = await sitePath(root, step.to), previous = await sitePath(root, step.previous);
    // A staged source that has not moved, with no backup, has not been installed by this transaction.
    if (step.from && await exists(await sitePath(root, step.from)) && !await exists(previous)) continue;
    const current = await fingerprint(to);
    if (current === step.before) continue;
    if (current !== step.after) { kept.push(step.to); continue; }
    if (step.before === null) { await rm(to, { recursive: true, force: true }); continue; }
    if (await fingerprint(previous) !== step.before) { kept.push(step.to); continue; }
    await rm(to, { recursive: true, force: true });
    await parent(to);
    await rename(previous, to);
  }
  if (kept.length) throw new InputError(`Recovery preserved newer or uncertain files: ${kept.join(', ')}. The journal and original backups need manual recovery.`, 409);
}
export async function commit(settings, steps, stage, { failAfter = Infinity, onStep } = {}) {
  const journal = { version: 2, collection: settings.collection, complete: false, steps: [] };
  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    const before = await fingerprint(step.to), after = step.from ? await fingerprint(step.from) : null;
    journal.steps.push({ to: pathFrom(settings.root, step.to), from: step.from ? pathFrom(settings.root, step.from) : null, previous: pathFrom(settings.root, join(stage, `backup-${index}`)), hadPrevious: before !== null, before, after });
  }
  await writeJournal(stage, journal);
  try {
    for (let index = 0; index < journal.steps.length; index++) {
      const step = journal.steps[index], to = await sitePath(settings.root, step.to);
      if (await fingerprint(to) !== step.before) throw new InputError('A file changed during this save. Reload before saving.', 409);
      await parent(to);
      if (step.hadPrevious) await rename(to, await sitePath(settings.root, step.previous));
      if (step.from) await rename(await sitePath(settings.root, step.from), to);
      if (onStep) await onStep(index);
      if (index >= failAfter) throw new Error('Simulated commit interruption.');
    }
    journal.complete = true; await writeJournal(stage, journal);
  } catch (error) {
    try { await rollback(settings.root, journal); }
    catch (recovery) {
      throw Object.assign(new InputError(`Save recovery could not finish. ${recovery.message} Original files and the journal were preserved.`, 409), { keepRecovery: true, cause: error });
    }
    throw error;
  }
}
async function recoverStages(settings) {
  const staging = await sitePath(settings.root, '.content-tools/staging');
  if (!await exists(staging)) return;
  for (const entry of await readdir(staging, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/.test(entry.name)) continue;
    const prefix = `.content-tools/staging/${entry.name}/`, stage = await sitePath(settings.root, prefix.slice(0,-1));
    const file = await sitePath(settings.root, prefix + 'journal.json');
    if (await exists(file)) {
      const journal = JSON.parse(await readFile(file, 'utf8'));
      if (!journal || ![1, 2].includes(journal.version) || !Array.isArray(journal.steps) || typeof journal.complete !== 'boolean') throw new InputError('The interrupted save journal needs manual recovery. Its files were preserved.', 409);
      // v1 did not record installed-content fingerprints, so it cannot distinguish its output from a later edit.
      if (journal.version === 1 && !journal.complete) throw new InputError('The interrupted save uses an older journal. Its files were preserved for manual recovery.', 409);
      const scope = await loadConfig(settings.root, journal.collection || 'events');
      for (const step of journal.steps) {
        const stagedPath = value => relativePath(value) && value.startsWith(prefix);
        if (!step || !relativePath(step.to) || !stagedPath(step.previous) || (step.from !== null && !stagedPath(step.from))
          || (journal.version === 2 && (!validFingerprint(step.before) || !validFingerprint(step.after)))) throw new InputError('The interrupted save journal needs manual recovery. Its files were preserved.', 409);
        const record = step.to.startsWith(`${scope.source}/${scope.folder}/`) && /^[a-z0-9-]+\.md$/.test(step.to.split('/').at(-1));
        const image = [scope.originals, `${scope.source}/${scope.media}`].some(base => new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}/[a-f0-9]{24}$`).test(step.to));
        const product = scope.collection === 'products' && (step.to === scope.manufacturers || (step.to.startsWith(`${scope.archive}/`) && /^[a-f0-9-]{36}$/.test(step.to.slice(scope.archive.length + 1))) || [scope.legacyOriginals, `${scope.source}/${scope.media}`].filter(Boolean).some(base => step.to.startsWith(`${base}/`) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(step.to.slice(base.length + 1))));
        const sources = step.to === `${scope.sources}/${step.to.split('/').at(-1)}` && /^[a-f0-9]{24}\.json$/.test(step.to.split('/').at(-1));
        if ((!record && !image && !product && !sources) || !step.previous.startsWith(prefix) || (step.from && !step.from.startsWith(prefix))) throw new InputError('The interrupted save journal has an unexpected path. Its files were preserved.', 409);
      }
      if (!journal.complete) await rollback(settings.root, journal);
    }
    await rm(stage, { recursive: true, force: true });
  }
}
export async function recoverInterruptedSave(settings) {
  const state = await sitePath(settings.root, '.content-tools'); await mkdir(state, { recursive: true });
  const file = await sitePath(settings.root, '.content-tools/write.lock');
  if (!await exists(file)) return;
  let owner;
  try { owner = JSON.parse(await readFile(file, 'utf8')); } catch { throw new InputError('An unknown write lock needs manual recovery. No files were changed.', 409); }
  if (!Number.isInteger(owner.pid) || owner.pid < 1 || alive(owner.pid)) throw new InputError('Another utility is writing this site. Try again when it finishes.', 409);
  const claimPath = await sitePath(settings.root, '.content-tools/recovery.lock');
  let claim;
  try { claim = await open(claimPath, 'wx'); } catch (e) { if (e.code === 'EEXIST') throw new InputError('Save recovery is already in progress. Its files were preserved.', 409); throw e; }
  try { await recoverStages(settings); await rm(file); }
  finally { try { await claim.close(); } finally { await rm(claimPath, { force: true }); } }
}
export async function acquireWriteLock(settings) {
  await recoverInterruptedSave(settings);
  const state = await sitePath(settings.root, '.content-tools'); await mkdir(state, { recursive: true });
  const file = await sitePath(settings.root, '.content-tools/write.lock');
  const recovery = await sitePath(settings.root, '.content-tools/recovery.lock');
  if (await exists(recovery)) throw new InputError('Save recovery is in progress. Try again when it finishes.', 409);
  let lock;
  try { lock = await open(file, 'wx'); } catch (e) { if (e.code === 'EEXIST') throw new InputError('Another save is in progress. Try again when it finishes.', 409); throw e; }
  try {
    if (await exists(recovery)) throw new InputError('Save recovery is in progress. Try again when it finishes.', 409);
    await lock.writeFile(JSON.stringify({ pid: process.pid })); await lock.sync();
  } catch (e) { try { await lock.close(); } finally { await rm(file, { force: true }); } throw e; }
  return async preserve => { try { await lock.close(); } finally { if (!preserve) await rm(file, { force: true }); } };
}

// ---- planning: the files a change would write, for a host that commits them itself ----
// A save, an archive or a restore is worked out in a stage folder and then committed as steps: a staged file or folder put at its place (`from` to `to`), or a
// place emptied (`from` null). A host that has its own way of writing the site (SCMS has a journal, a draft check and an undo) asks for the plan instead:
// `options.plan` is an object, and it gets `writes`, the files as they would be after, each with what it holds now. No lock is taken and nothing in the site is
// changed. A file that is text is a string, and any other file (an image) is bytes. `after` is null for a file that goes.
const textFile = /\.(md|json|txt|ya?ml|njk|html|css|m?js|svg)$/i;
async function filesUnder(path) {
  let info;
  try { info = await lstat(path); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  if (info.isSymbolicLink()) throw new InputError('Content paths must not follow symbolic links.');
  if (!info.isDirectory()) return [{ file: path, rest: '' }];
  const found = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    for (const item of await filesUnder(join(path, entry.name))) found.push({ file: item.file, rest: item.rest ? `${entry.name}/${item.rest}` : entry.name });
  }
  return found;
}
async function contentOf(file, path) {
  const bytes = await readFile(file);
  return textFile.test(path) ? bytes.toString('utf8') : new Uint8Array(bytes);
}
const sameContent = (left, right) => left === right || (typeof left !== 'string' && typeof right !== 'string' && left !== null && right !== null && Buffer.from(left).equals(Buffer.from(right)));
export async function planSteps(settings, steps) {
  const changes = new Map();
  const at = file => pathFrom(settings.root, file);
  for (const step of steps) {
    // What is at the place now goes (a folder put in its place replaces the folder), and what comes is put there.
    for (const old of await filesUnder(step.to)) {
      const path = at(old.file);
      changes.set(path, { path, before: await contentOf(old.file, path), after: null });
    }
    if (!step.from) continue;
    for (const staged of await filesUnder(step.from)) {
      const path = staged.rest ? `${at(step.to)}/${staged.rest}` : at(step.to);
      const was = changes.get(path);
      changes.set(path, { path, before: was?.before ?? null, after: await contentOf(staged.file, path) });
    }
  }
  return [...changes.values()].filter(change => !sameContent(change.before, change.after)).sort((left, right) => left.path.localeCompare(right.path));
}
// Commits the steps, or, when the caller asked for a plan, works out the files and leaves the site as it is.
export async function commitOrPlan(settings, steps, stage, options = {}) {
  if (options.plan) { options.plan.writes = await planSteps(settings, steps); return; }
  return commit(settings, steps, stage, options);
}
// The write lock of a change that is committed here; a plan takes none (the host that commits it makes its changes one at a time).
export async function lockFor(settings, options = {}) {
  return options.plan ? async () => {} : acquireWriteLock(settings);
}

/** Validation must neither take a lock nor recover an interrupted writer. */
export async function assertNoPendingWrite(settings) {
  for (const name of ['write.lock', 'recovery.lock']) {
    if (await exists(await sitePath(settings.root, `.content-tools/${name}`))) {
      throw new InputError('Finish or recover the pending save before validation. No files were changed.', 409);
    }
  }
}

/** Own the lock and scratch folder together, including failures before staging or during cleanup. */
export async function withWriteStage(settings, work, options = {}) {
  const release = await lockFor(settings, options);
  let stage, preserve = false;
  try {
    stage = await sitePath(settings.root, `.content-tools/staging/${randomUUID()}`);
    await mkdir(stage, { recursive: true });
    return await work(stage);
  } catch (error) {
    preserve = Boolean(error.keepRecovery);
    throw error;
  } finally {
    try { if (stage && !preserve) await rm(stage, { recursive: true, force: true }); }
    finally { await release(preserve); }
  }
}
