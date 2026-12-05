import { exists, InputError, sitePath } from './files.mjs';
import { listRecords } from './record-reader.mjs';

export async function validateProductSave(settings, data, payload, previous) {
  if (data.relatedProducts?.length) {
    const ids = new Set((await listRecords(settings)).map(item => item.id));
    if (data.relatedProducts.some(id => id === data.id || !ids.has(id))) throw new InputError('Choose existing related products other than this record.');
  }
  for (const document of data.documents || []) {
    if (document.url.startsWith('/assets/') && !await exists(await sitePath(settings.root, `${settings.source}${document.url}`))) {
      throw new InputError('A linked local document does not exist.');
    }
  }
  if (!payload.images?.length && !previous?.legacyImage) throw new InputError('Add at least one product image.');
}
