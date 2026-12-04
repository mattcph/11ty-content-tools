import { loadConfig } from '../../src/core/config.mjs';
import { readRecord, saveRecord } from '../../src/core/records.mjs';

const settings = await loadConfig(process.argv[2]);
const record = await readRecord(settings, 'test-event');
await saveRecord(settings, { originalSlug: record.slug, etag: record.etag, data: record.data, images: record.images, heroImage: record.data.heroImage, body: 'Interrupted replacement.' }, { onStep: index => { if (index === 1) process.exit(67); } });
