import type {
  ChatSession,
  SavedAppItem,
  SavedHomeworkItem,
  SavedMediaItem,
  SavedSongItem,
} from "../types/stimai";

const DB_NAME = "stimai_vault_v1";
const DB_VERSION = 3;
const CHATS_STORE = "chats";
const MEDIA_STORE = "media";
const APPS_STORE = "apps";
const HOMEWORK_STORE = "homework";
const SONGS_STORE = "songs";

function openVault(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CHATS_STORE)) {
        db.createObjectStore(CHATS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(APPS_STORE)) {
        db.createObjectStore(APPS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(HOMEWORK_STORE)) {
        db.createObjectStore(HOMEWORK_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(SONGS_STORE)) {
        db.createObjectStore(SONGS_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getAllChats(): Promise<ChatSession[]> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CHATS_STORE, "readonly");
    const req = tx.objectStore(CHATS_STORE).getAll();
    req.onsuccess = () => {
      const list = (req.result as ChatSession[]) || [];
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveChat(chat: ChatSession): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CHATS_STORE, "readwrite");
    tx.objectStore(CHATS_STORE).put(chat);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteChatById(id: string): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CHATS_STORE, "readwrite");
    tx.objectStore(CHATS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllChats(): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CHATS_STORE, "readwrite");
    tx.objectStore(CHATS_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllMedia(): Promise<SavedMediaItem[]> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, "readonly");
    const req = tx.objectStore(MEDIA_STORE).getAll();
    req.onsuccess = () => {
      const list = (req.result as SavedMediaItem[]) || [];
      list.sort((a, b) => b.createdAt - a.createdAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveMediaItem(item: SavedMediaItem): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, "readwrite");
    tx.objectStore(MEDIA_STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteMediaItemById(id: string): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, "readwrite");
    tx.objectStore(MEDIA_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearMediaByKind(kind: "image" | "video" | "pdf"): Promise<void> {
  const all = await getAllMedia();
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, "readwrite");
    const store = tx.objectStore(MEDIA_STORE);
    for (const item of all) {
      if (item.kind === kind) {
        store.delete(item.id);
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllApps(): Promise<SavedAppItem[]> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(APPS_STORE, "readonly");
    const req = tx.objectStore(APPS_STORE).getAll();
    req.onsuccess = () => {
      const list = (req.result as SavedAppItem[]) || [];
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveAppItem(item: SavedAppItem): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(APPS_STORE, "readwrite");
    tx.objectStore(APPS_STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteAppById(id: string): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(APPS_STORE, "readwrite");
    tx.objectStore(APPS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllApps(): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(APPS_STORE, "readwrite");
    tx.objectStore(APPS_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllHomework(): Promise<SavedHomeworkItem[]> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HOMEWORK_STORE, "readonly");
    const req = tx.objectStore(HOMEWORK_STORE).getAll();
    req.onsuccess = () => {
      const list = (req.result as SavedHomeworkItem[]) || [];
      list.sort((a, b) => b.createdAt - a.createdAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveHomeworkItem(item: SavedHomeworkItem): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HOMEWORK_STORE, "readwrite");
    tx.objectStore(HOMEWORK_STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteHomeworkById(id: string): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HOMEWORK_STORE, "readwrite");
    tx.objectStore(HOMEWORK_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllHomework(): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HOMEWORK_STORE, "readwrite");
    tx.objectStore(HOMEWORK_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllSongs(): Promise<SavedSongItem[]> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SONGS_STORE, "readonly");
    const req = tx.objectStore(SONGS_STORE).getAll();
    req.onsuccess = () => {
      const list = (req.result as SavedSongItem[]) || [];
      list.sort((a, b) => b.createdAt - a.createdAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveSongItem(item: SavedSongItem): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SONGS_STORE, "readwrite");
    tx.objectStore(SONGS_STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteSongById(id: string): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SONGS_STORE, "readwrite");
    tx.objectStore(SONGS_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllSongs(): Promise<void> {
  const db = await openVault();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SONGS_STORE, "readwrite");
    tx.objectStore(SONGS_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

