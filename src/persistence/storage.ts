import type { QualityPreset } from '../types/game'

export interface PersistedProgress {
  visited: number[]
  postcards: number[]
  quality?: QualityPreset
}

let cachedDb: IDBDatabase | null = null

function openDb(cb: (db: IDBDatabase) => void): void {
  if (typeof indexedDB === 'undefined') return
  if (cachedDb) {
    cb(cachedDb)
    return
  }
  try {
    const req = indexedDB.open('delhi-ride-v1', 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('state')) {
        req.result.createObjectStore('state')
      }
    }
    req.onsuccess = () => {
      cachedDb = req.result
      cb(cachedDb)
    }
  } catch {
    // Ignore storage errors in sandboxed/private tabs.
  }
}

export function saveProgress(data: PersistedProgress): void {
  openDb((db) => {
    try {
      const tx = db.transaction('state', 'readwrite')
      tx.objectStore('state').put(data, 'save')
    } catch {
      // Ignore write failures
    }
  })
}

export function loadProgress(cb: (data: PersistedProgress | null) => void): void {
  openDb((db) => {
    try {
      const req = db.transaction('state').objectStore('state').get('save')
      req.onsuccess = () => cb((req.result as PersistedProgress | undefined) ?? null)
    } catch {
      cb(null)
    }
  })
}
