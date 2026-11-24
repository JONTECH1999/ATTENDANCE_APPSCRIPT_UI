(() => {
  const databaseName = "ascoville-youth-data";
  const storeName = "snapshots";
  const cacheMaxAge = 30 * 24 * 60 * 60 * 1000;
  let databasePromise;

  function openDatabase() {
    if (!window.indexedDB) return Promise.reject(new Error("IndexedDB is unavailable."));
    if (!databasePromise) {
      databasePromise = new Promise((resolve, reject) => {
        const request = window.indexedDB.open(databaseName, 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(storeName)) {
            request.result.createObjectStore(storeName, { keyPath: "key" });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Unable to open the local data cache."));
        request.onblocked = () => reject(new Error("The local data cache is blocked by another tab."));
      });
    }
    return databasePromise;
  }

  async function readSnapshot(key) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, "readonly");
      const request = transaction.objectStore(storeName).get(key);
      let snapshot = null;
      request.onsuccess = () => { snapshot = request.result || null; };
      request.onerror = () => reject(request.error || new Error("Unable to read the local data cache."));
      transaction.oncomplete = () => resolve(snapshot);
      transaction.onerror = () => reject(transaction.error || new Error("Unable to read the local data cache."));
      transaction.onabort = () => reject(transaction.error || new Error("The local data cache read was interrupted."));
    });
  }

  async function writeSnapshot(snapshot) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).put(snapshot);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("Unable to save the local data cache."));
      transaction.onabort = () => reject(transaction.error || new Error("The local data cache write was interrupted."));
    });
  }

  async function deleteSnapshot(key) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).delete(key);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("Unable to clear the local data cache."));
      transaction.onabort = () => reject(transaction.error || new Error("The local data cache delete was interrupted."));
    });
  }

  function valuesEqual(first, second) {
    return JSON.stringify(first) === JSON.stringify(second);
  }

  async function save(key, value, options = {}) {
    if (options.privateData && options.authorized !== true) return false;
    try {
      await writeSnapshot({
        key,
        value,
        privateData: Boolean(options.privateData),
        savedAt: Date.now()
      });
      return true;
    } catch (error) {
      console.warn("Unable to save Youth app data on this device:", error);
      return false;
    }
  }

  async function load(key, fetcher, callbacks = {}, options = {}) {
    const privateData = options.privateData === true;
    const authorized = options.authorized === true;
    let cached = null;

    if (!privateData || authorized) {
      try {
        cached = await readSnapshot(key);
        if (cached && Date.now() - cached.savedAt > cacheMaxAge) {
          await deleteSnapshot(key);
          cached = null;
        }
        if (cached?.privateData && !authorized) cached = null;
      } catch (error) {
        console.warn("Unable to read Youth app data from this device:", error);
        cached = null;
      }
    }

    if (cached) callbacks.onData?.(cached.value, { fromCache: true });

    let fresh;
    try {
      fresh = await fetcher();
    } catch (error) {
      if (!cached) throw error;
      console.warn("Unable to refresh cached Youth app data:", error);
      callbacks.onRefreshError?.(error);
      return cached.value;
    }

    const shouldCache = typeof options.cacheIf === "function" ? options.cacheIf(fresh) : true;
    if (shouldCache && (!privateData || authorized)) {
      await save(key, fresh, { privateData, authorized });
    } else if (privateData && authorized && !shouldCache) {
      try {
        await deleteSnapshot(key);
      } catch (error) {
        console.warn("Unable to clear unauthorized Youth attendance cache:", error);
      }
    }

    const changed = !cached || !valuesEqual(cached.value, fresh);
    if (changed) callbacks.onData?.(fresh, { fromCache: false });
    callbacks.onFresh?.(fresh, { changed });
    return fresh;
  }

  window.YouthDeviceCache = Object.freeze({ load, save });
})();
