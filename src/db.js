const DB_NAME = "readly-library";
const STORE = "books";

function openDB(userId) {
  if (!userId) throw new Error("Login required");
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME + ":" + userId, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveBook(userId, book) {
  const db = await openDB(userId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    db.close();
    tx.objectStore(STORE).put(book);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getBooks(userId) {
  const db = await openDB(userId);
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    db.close();
    request.onsuccess = () => resolve(request.result.sort((a,b) => b.addedAt - a.addedAt));
    request.onerror = () => reject(request.error);
  });
}

export async function deleteBook(userId, id) {
  const db = await openDB(userId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    db.close();
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
