import { createPrivateJsonStore } from './private-json-store.mjs';

export function validPhotoCaption(value) {
  return typeof value === 'string' && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value);
}

/** Captions keyed by opaque photo id. Photo files themselves are never modified. */
export async function createPhotoCaptions({ storePath } = {}) {
  let disk = await createPrivateJsonStore(storePath), captions = {}, queue = Promise.resolve(), raw = null;
  try { raw = await disk.read(); }
  catch (error) {
    if (error.code !== 'TV_STATE_INVALID') throw error;
    // Like client settings: keep the damaged file untouched and do not take the TV offline.
    disk = await createPrivateJsonStore();
  }
  if (raw && typeof raw === 'object') captions = Object.fromEntries(Object.entries(raw).filter(([id, text]) => /^[a-f0-9]{24}$/.test(id) && text && validPhotoCaption(text)));
  return {
    get: id => captions[id] || '',
    /** An empty caption removes the entry. */
    set(id, text) {
      const operation = queue.then(async () => {
        const next = { ...captions }; if (text) next[id] = text; else delete next[id];
        if (next[id] === captions[id]) return;
        await disk.write(next); captions = next;
      });
      queue = operation.catch(() => {}); return operation;
    },
  };
}
