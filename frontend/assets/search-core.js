export function normalize(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('en');
}
export function readState(params) {
  return { q: params.get('q') || '', manufacturer: params.get('manufacturer') || '',
    type: params.get('type') || '', status: params.get('status') || 'current' };
}
export function writeState(state, params = new URLSearchParams()) {
  for (const key of ['q', 'manufacturer', 'type', 'status']) {
    if (state[key] && !(key === 'status' && state[key] === 'current')) params.set(key, state[key]);
    else params.delete(key);
  }
  return params;
}
export function matches(product, state) {
  const text = normalize([product.name, product.manufacturerName, product.typeName, product.description].join(' '));
  return (!state.manufacturer || product.manufacturer === state.manufacturer)
    && (!state.type || product.type === state.type)
    && (state.status === 'all' || product.status === state.status)
    && normalize(state.q).trim().split(/\s+/).every(word => text.includes(word));
}
export function optionHasResults(records, state, key, value) {
  if (!value || value === 'all') return true;
  return records.some(record => matches(record, { ...state, [key]: value }));
}
