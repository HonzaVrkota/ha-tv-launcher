import { createPrivateJsonStore } from './private-json-store.mjs';

export function validPhotoCaption(value) {
  return typeof value === 'string' && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value);
}

export function validPhotoOrder(value) {
  return Array.isArray(value) && value.length <= 1000 && new Set(value).size === value.length && value.every(id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id));
}

/** Captions keyed by opaque photo id, plus the gallery order under "order". Photo files themselves are never modified. */
export async function createPhotoCaptions({ storePath } = {}) {
  let disk = await createPrivateJsonStore(storePath), captions = {}, order = [], queue = Promise.resolve(), raw = null;
  try { raw = await disk.read(); }
  catch (error) {
    if (error.code !== 'TV_STATE_INVALID') throw error;
    // Like client settings: keep the damaged file untouched and do not take the TV offline.
    disk = await createPrivateJsonStore();
  }
  if (raw && typeof raw === 'object') captions = Object.fromEntries(Object.entries(raw).filter(([id, text]) => /^[a-f0-9]{24}$/.test(id) && text && validPhotoCaption(text)));
  if (validPhotoOrder(raw?.order)) order = raw.order;
  const save = change => {
    const operation = queue.then(async () => {
      const next = change();
      await disk.write({ ...next.captions, order: next.order }); ({ captions, order } = next);
    });
    queue = operation.catch(() => {}); return operation;
  };
  return {
    get: id => captions[id] || '',
    /** An empty caption removes the entry. */
    set: (id, text) => save(() => {
      const next = { ...captions }; if (text) next[id] = text; else delete next[id];
      return { captions: next, order };
    }),
    remove: id => save(() => {
      const next = { ...captions }; delete next[id];
      return { captions: next, order: order.filter(item => item !== id) };
    }),
    reorder: ids => save(() => ({ captions, order: ids })),
    /** Photos without a saved position, such as new uploads, stay last. */
    sort(photos) {
      const position = new Map(order.map((id, index) => [id, index]));
      return [...photos].sort((a, b) => (position.get(a.id) ?? order.length) - (position.get(b.id) ?? order.length));
    },
  };
}
