export type Source = 'picker' | 'drop' | 'paste' | 'demo' | 'history'
export type HistoryEntry = {
  id: number
  name: string
  size: number
  saved: number
  opened: number
}
export type SaveState =
  | 'saving'
  | 'saved'
  | 'disabled'
  | 'large'
  | 'quota'
  | 'failed'
  | 'cancelled'
  | 'unavailable'
  | 'blocked'
  | 'temporary'
  | 'history'
  | 'touchFailed'
  | 'readFailed'
export const preferenceKey = 'jsonl-reviewer.autoSave'
export const maxFiles = 10
export const maxBytes = 2 ** 30
export const recentFirst = (a: HistoryEntry, b: HistoryEntry) => b.opened - a.opened || b.id - a.id

// Keep a contiguous prefix of most recently opened versions.
export function evictions(entries: HistoryEntry[], incoming: number) {
  if (incoming > maxBytes) return []
  const sorted = [...entries].sort(recentFirst)
  let bytes = incoming
  for (const [index, entry] of sorted.entries()) {
    bytes += entry.size
    if (index + 1 >= maxFiles || bytes > maxBytes) return sorted.slice(index).map((item) => item.id)
  }
  return []
}

const databaseName = 'jsonl-reviewer-history'

function connect(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new DOMException('History upgrade blocked', 'BlockedError'))
    }
    request.onupgradeneeded = () => {
      request.result.createObjectStore('entries', { keyPath: 'id', autoIncrement: true })
      request.result.createObjectStore('contents')
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      if (blocked) return db.close()
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// The callback may await IDB requests only. A successful request alone does
// not guarantee that the browser committed the Blob (notably under quota).
async function transaction<T>(
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted()
  const db = await connect()
  try {
    signal?.throwIfAborted()
    const tx = db.transaction(stores, mode)
    const abort = () => {
      try {
        tx.abort()
      } catch {
        /* already committed or aborted */
      }
    }
    signal?.addEventListener('abort', abort)
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new DOMException('Write aborted', 'AbortError'))
    })
    try {
      const [result] = await Promise.all([work(tx), done])
      return result
    } catch (error) {
      abort()
      throw error
    } finally {
      signal?.removeEventListener('abort', abort)
    }
  } finally {
    db.close()
  }
}

export function listHistory() {
  return transaction(['entries'], 'readonly', async (tx) => {
    const entries: HistoryEntry[] = await read(tx.objectStore('entries').getAll())
    return entries.sort(recentFirst)
  })
}

export async function loadHistory(entry: HistoryEntry) {
  const blob: Blob = await transaction(['contents'], 'readonly', (tx) =>
    read(tx.objectStore('contents').get(entry.id)),
  )
  if (!(blob instanceof Blob) || blob.size !== entry.size)
    throw new Error('Missing history content')
  return new File([blob], entry.name)
}

export function touchHistory(id: number, signal: AbortSignal) {
  return transaction(
    ['entries'],
    'readwrite',
    async (tx) => {
      const entries = tx.objectStore('entries')
      const row: HistoryEntry | undefined = await read(entries.get(id))
      if (row) entries.put({ ...row, opened: Date.now() })
    },
    signal,
  )
}

export async function saveHistory(
  file: File,
  signal: AbortSignal,
  opened = Date.now(),
): Promise<SaveState> {
  if (file.size > maxBytes) return 'large'
  let copy: Blob
  try {
    // A sliced File may still refer to the original path, especially in a
    // private browser context. Consume the bytes before starting the write.
    signal.throwIfAborted()
    const stream = file.stream().pipeThrough(new TransformStream(), { signal })
    copy = await new Response(stream).blob()
    if (copy.size !== file.size) return 'readFailed'
  } catch {
    return signal.aborted ? 'cancelled' : 'readFailed'
  }
  try {
    await transaction(
      ['entries', 'contents'],
      'readwrite',
      async (tx) => {
        const entries = tx.objectStore('entries')
        const contents = tx.objectStore('contents')
        const current = await read(entries.getAll())
        for (const id of evictions(current, file.size)) {
          entries.delete(id)
          contents.delete(id)
        }
        const id = await read(
          entries.add({
            name: file.name,
            size: file.size,
            saved: Date.now(),
            opened,
          }),
        )
        contents.add(copy, id)
      },
      signal,
    )
    return 'saved'
  } catch (error) {
    if (signal.aborted) return 'cancelled'
    if (error instanceof DOMException && error.name === 'QuotaExceededError') return 'quota'
    return storageFailure(error)
  }
}

export function removeHistory(id?: number) {
  return transaction(['entries', 'contents'], 'readwrite', async (tx) => {
    for (const name of ['entries', 'contents']) {
      const store = tx.objectStore(name)
      if (id === undefined) store.clear()
      else store.delete(id)
    }
  })
}

export function storageFailure(error: unknown): 'failed' | 'blocked' | 'unavailable' {
  if (error instanceof DOMException && error.name === 'BlockedError') return 'blocked'
  if (
    (error instanceof DOMException && error.name === 'SecurityError') ||
    !('indexedDB' in globalThis)
  )
    return 'unavailable'
  return 'failed'
}
