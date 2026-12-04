import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import Eleventy from '@11ty/eleventy';

await rm(new URL('../examples/events/dist/', import.meta.url), { recursive: true, force: true });
const app = new Eleventy(undefined, undefined, { configPath: fileURLToPath(new URL('../examples/events/eleventy.config.mjs', import.meta.url)) });
await app.write();
