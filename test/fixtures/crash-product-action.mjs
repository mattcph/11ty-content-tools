import { loadConfig } from '../../src/core/config.mjs';
import { readRecord } from '../../src/core/records.mjs';
import { addManufacturer, archiveProduct } from '../../src/core/product-actions.mjs';

const settings = await loadConfig(process.argv[2], 'products');
const interrupt = { onStep: index => { if (index === Number(process.argv[4])) process.exit(67); } };
if (process.argv[3] === 'manufacturer') await addManufacturer(settings, { key: 'interrupted', name: 'Interrupted maker' }, interrupt);
else {
  const record = await readRecord(settings, 'recover-me');
  await archiveProduct(settings, { slug: record.slug, etag: record.etag }, interrupt);
}
