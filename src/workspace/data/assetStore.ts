/**
 * Binary storage for uploaded assets.
 *
 * `Asset` metadata (fileName, mimeType, dimensions, contentHash…) lives in the
 * Zustand-persisted workspace state, same as everything else — but the bytes
 * themselves never do. localStorage has roughly a 5MB budget for the whole
 * workspace blob (impact report §9.2); a handful of site photos would blow
 * through that immediately. IndexedDB has no such ceiling in practice, so
 * blobs live there, keyed by asset id, and the workspace only ever carries a
 * reference.
 *
 * Every asset is stored under its own id; a generated thumbnail (commit 5,
 * brief §4.1: "generate a thumbnail for DATA rendering") lives alongside it
 * under `${assetId}::thumb`.
 */

const DB_NAME = 'fluxdoc-assets';
const DB_VERSION = 1;
const STORE_NAME = 'blobs';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open the asset database.'));
  });
  return dbPromise;
}

export const THUMBNAIL_SUFFIX = '::thumb';

export async function putAssetBlob(key: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to store the asset.'));
  });
}

export async function getAssetBlob(key: string): Promise<Blob | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(request.result as Blob | undefined);
    request.onerror = () => reject(request.error ?? new Error('Failed to read the asset.'));
  });
}

export async function deleteAssetBlob(key: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete the asset.'));
  });
}

/** Test/dev seam — a fresh connection is opened lazily on next use. */
export function resetAssetDbConnection(): void {
  dbPromise = null;
}
