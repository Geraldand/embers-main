// src/components/StoryManager/storyIdb.ts
const DB_NAME = "eu.armindo.embers.story-db";
const DB_VERSION = 1;
const STORE_NAME = "kv";
const IDB_SYNC_CHANNEL = "eu.armindo.embers/story-idb-sync";
const IDB_PING_PREFIX = "eu.armindo.embers/story-idb-ping/";

let dbPromise: Promise<IDBDatabase> | null = null;
const instanceId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function openStoryDb(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
            reject(new Error("IndexedDB unavailable"));
            return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
            dbPromise = null;
            reject(request.error);
        };
    });
    return dbPromise;
}

export async function idbGet<T = any>(key: string): Promise<T | null> {
    try {
        const db = await openStoryDb();
        return await new Promise<T | null>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readonly");
            const req = tx.objectStore(STORE_NAME).get(key);
            req.onsuccess = () => resolve((req.result as T) ?? null);
            req.onerror = () => reject(req.error);
        });
    } catch {
        // Graceful fallback if IndexedDB is blocked in strict private mode
        try {
            const raw = localStorage.getItem(key);
            return raw ? (JSON.parse(raw) as T) : null;
        } catch {
            return null;
        }
    }
}

export async function idbSet(key: string, value: any): Promise<void> {
    try {
        const db = await openStoryDb();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite");
            tx.objectStore(STORE_NAME).put(value, key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } catch (err) {
        console.warn("IndexedDB write failed, falling back to localStorage:", err);
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            // Ignore quota error in fallback mode
        }
    }
}

// One-time transparent migration from legacy localStorage into IndexedDB
export async function loadWithLegacyMigration<T = any>(storageKey: string): Promise<T | null> {
    const existing = await idbGet<T>(storageKey);
    if (existing !== null) {
        try {
            if (localStorage.getItem(storageKey) !== null) {
                localStorage.removeItem(storageKey);
            }
        } catch {
            // Ignore cleanup failure
        }
        return existing;
    }

    try {
        const legacyRaw = localStorage.getItem(storageKey);
        if (!legacyRaw) return null;
        const parsed = JSON.parse(legacyRaw) as T;
        await idbSet(storageKey, parsed);
        localStorage.removeItem(storageKey);
        return parsed;
    } catch {
        return null;
    }
}

// Notify sibling iframes such as ShopModal and LootModal that IndexedDB was updated
export function notifyStoryIdbChanged(storageKey: string, version: number): void {
    try {
        if (typeof BroadcastChannel !== "undefined") {
            const bc = new BroadcastChannel(IDB_SYNC_CHANNEL);
            bc.postMessage({ sender: instanceId, storageKey, version });
            bc.close();
        }
    } catch {
        // Ignore BroadcastChannel unavailability
    }

    try {
        localStorage.setItem(`${IDB_PING_PREFIX}${storageKey}`, `${version}:${instanceId}`);
    } catch {
        // Ignore localStorage ping failure
    }
}

// Subscribe to sibling iframe updates over BroadcastChannel and localStorage ping
export function subscribeStoryIdbChanges(
    expectedKey: string,
    onExternalUpdate: () => void
): () => void {
    let bc: BroadcastChannel | null = null;
    const pingKey = `${IDB_PING_PREFIX}${expectedKey}`;

    try {
        if (typeof BroadcastChannel !== "undefined") {
            bc = new BroadcastChannel(IDB_SYNC_CHANNEL);
            bc.onmessage = (event) => {
                const msg = event.data;
                if (msg && msg.sender !== instanceId && msg.storageKey === expectedKey) {
                    onExternalUpdate();
                }
            };
        }
    } catch {
        bc = null;
    }

    const onStorage = (event: StorageEvent) => {
        if (event.key !== pingKey || !event.newValue) return;
        if (event.newValue.endsWith(`:${instanceId}`)) return;
        onExternalUpdate();
    };
    window.addEventListener("storage", onStorage);

    return () => {
        window.removeEventListener("storage", onStorage);
        if (bc) bc.close();
    };
}