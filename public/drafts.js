const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('content-tools-drafts', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('drafts');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
database.catch(() => {});
async function operation(mode, work) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('drafts', mode), request = work(transaction.objectStore('drafts'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}
export const getDraft = key => operation('readonly', store => store.get(key));
export const putDraft = (key, value) => operation('readwrite', store => store.put(value, key));
export const deleteDraft = key => operation('readwrite', store => store.delete(key));
