import { useCallback, useEffect, useRef, useState } from 'react'
import {
  listHistory,
  preferenceKey,
  removeHistory,
  saveHistory,
  storageFailure,
  touchHistory,
  type HistoryEntry,
  type SaveState,
  type Source,
} from './history'

function preference() {
  try {
    const value = localStorage.getItem(preferenceKey)
    return { enabled: value === null || value === 'on', warning: false }
  } catch {
    return { enabled: false, warning: true }
  }
}

export function useFileHistory() {
  const [setting, setSetting] = useState(preference)
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  const [failure, setFailure] = useState<ReturnType<typeof storageFailure>>()
  const [status, setStatus] = useState<SaveState>()
  const [pending, setPending] = useState(0)
  const sequence = useRef(0)
  const active = useRef(0)
  const writes = useRef(new AbortController())
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const refresh = useCallback(async () => {
    const request = ++sequence.current
    try {
      const rows = await listHistory()
      if (request === sequence.current) {
        setEntries(rows)
        setFailure(undefined)
      }
    } catch (error) {
      if (request === sequence.current) setFailure(storageFailure(error))
    }
  }, [])

  const cancelWrites = useCallback(() => {
    writes.current.abort()
    writes.current = new AbortController()
  }, [])

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== null && event.key !== preferenceKey) return
      const next = preference()
      if (!next.enabled) cancelWrites()
      setSetting(next)
    }
    void refresh()
    window.addEventListener('storage', sync)
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [refresh, cancelWrites])

  function toggle() {
    const enabled = !setting.enabled
    if (!enabled) cancelWrites()
    try {
      localStorage.setItem(preferenceKey, enabled ? 'on' : 'off')
      setSetting({ enabled, warning: false })
    } catch {
      setSetting({ enabled: false, warning: true })
    }
  }

  // Capture permission before the asynchronous file probe. Turning the
  // switch back on must not retroactively save an earlier selection.
  function begin() {
    return setting.enabled ? writes.current.signal : undefined
  }

  async function opened(file: File, source: Source, signal?: AbortSignal, entry?: HistoryEntry) {
    const request = ++active.current
    if (entry) {
      setStatus('history')
      if (signal && !signal.aborted) {
        try {
          await touchHistory(entry.id, signal)
          void refresh()
        } catch {
          if (request === active.current && !signal.aborted) setStatus('touchFailed')
        }
      }
      return
    }
    if (source !== 'picker' && source !== 'drop') return setStatus('temporary')
    if (!signal || signal.aborted) return setStatus('disabled')
    setStatus('saving')
    setPending((n) => n + 1)
    // Serialize imports to bound peak memory and retain selection order.
    const time = Date.now()
    const task = queue.current.then(() => saveHistory(file, signal, time))
    queue.current = task
    const result = await task
    setPending((n) => n - 1)
    if (request === active.current) setStatus(result)
    if (result === 'saved') void refresh()
  }

  async function remove(entry?: HistoryEntry) {
    if (!entry) cancelWrites()
    await removeHistory(entry?.id)
    setStatus(undefined)
    await refresh()
  }

  return { ...setting, toggle, begin, opened, entries, pending, failure, status, refresh, remove }
}
export type FileHistory = ReturnType<typeof useFileHistory>
