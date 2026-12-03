import type { ChibiProject } from '../types/studio';

const DB_NAME = 'aveslution_chibi_studio_db';
const STORE_NAME = 'kv';
const KEY_NAME = 'projects_v43';

function openStudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

/**
 * Loads full project array (including 45 scenes, 36 cast sprites, and uploaded VO audio)
 * from IndexedDB. Returns null if unavailable or empty.
 */
export async function loadProjectsFromIdb(): Promise<ChibiProject[] | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openStudioDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(KEY_NAME);
      req.onsuccess = () => {
        const val = req.result;
        resolve(Array.isArray(val) && val.length > 0 ? (val as ChibiProject[]) : null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
      tx.oncomplete = () => db.close();
      tx.onabort = () => {
        db.close();
        reject(tx.error || new Error('IndexedDB read aborted'));
      };
    });
  } catch {
    return null;
  }
}

/**
 * Persists full project array into IndexedDB cleanly so large scene batches (up to 45)
 * and cast sprites (up to 36) never exceed localStorage's ~5MB quota.
 */
export async function saveProjectsToIdb(projects: ChibiProject[]): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openStudioDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(projects, KEY_NAME);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error || new Error('IndexedDB write aborted'));
      };
    });
  } catch {
    // Gracefully ignore storage write errors in restricted browsing contexts
  }
}
