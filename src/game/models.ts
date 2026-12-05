/**
 * 3D model files (GLB, e.g. made with Tripo) for characters.
 * A character's `model` is either a URL (relative to the site, e.g. "models/akis.glb") or
 * "idb:<key>" for a file chosen on this computer and kept in the browser's IndexedDB.
 */

const DB = "itennis-models";
const STORE = "files";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putModelFile(key: string, file: Blob) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(file, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getModelFile(key: string): Promise<Blob | null> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as Blob) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteModelFile(key: string) {
  const db = await open();
  db.transaction(STORE, "readwrite").objectStore(STORE).delete(key);
}

const urls = new Map<string, Promise<string | null>>();

/** A URL the GLTF loader can fetch for this model, or null if the file isn't on this computer. */
export function modelUrl(model: string): Promise<string | null> {
  if (!model.startsWith("idb:")) return Promise.resolve(new URL(model, new URL("../", location.href)).toString());
  let p = urls.get(model);
  if (!p) {
    p = getModelFile(model.slice(4))
      .then((b) => (b ? URL.createObjectURL(b) : null))
      .catch(() => null);
    urls.set(model, p);
  }
  return p;
}

/** Forget a cached object URL (after the file was replaced). */
export function forgetModelUrl(model: string) {
  urls.delete(model);
}
