import { HISTORICAL_CONCURRENCY } from '../utils/constants'

const API_BASE = '/api'

export class ApiError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export interface FetchJsonOptions {
  signal?: AbortSignal
  headers?: HeadersInit
}

interface InFlightEntry<T> {
  promise: Promise<T>
  controller: AbortController
  consumerCount: number
}

const inFlightMap = new Map<string, InFlightEntry<unknown>>()

export async function fetchJson<T>(
  path: string,
  options?: FetchJsonOptions | AbortSignal,
): Promise<T> {
  const signal = options instanceof AbortSignal ? options : options?.signal
  const extraHeaders = options instanceof AbortSignal ? undefined : options?.headers

  if (signal?.aborted) {
    throw new DOMException('The user aborted a request.', 'AbortError')
  }

  const url = `${API_BASE}${path}`
  const mergedHeaders = new Headers(extraHeaders)
  mergedHeaders.set('Accept', 'application/json')
  const headerFingerprint = extraHeaders
    ? Array.from(mergedHeaders.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}:${v}`)
        .join('|')
    : ''
  const flightKey = headerFingerprint ? `${url}::${headerFingerprint}` : url

  let entry = inFlightMap.get(flightKey) as InFlightEntry<T> | undefined
  if (entry && entry.controller.signal.aborted) {
    inFlightMap.delete(flightKey)
    entry = undefined
  }

  if (!entry) {
    const controller = new AbortController()
    let createdEntry: InFlightEntry<T> | undefined
    const promise = (async () => {
      try {
        const res = await fetch(url, {
          headers: mergedHeaders,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        })

        if (!res.ok) {
          if (res.status === 503) {
            throw new ApiError(
              'El servicio del Ministerio no está disponible temporalmente (503). Inténtalo más tarde.',
              503,
            )
          }
          if (res.status === 500) {
            throw new ApiError(
              'Error interno en el servidor del Ministerio (500). Inténtalo más tarde.',
              500,
            )
          }
          throw new ApiError(
            `La API respondió con estado ${res.status} para ${path}`,
            res.status,
          )
        }

        try {
          return (await res.json()) as T
        } catch {
          throw new ApiError(`Respuesta no válida (JSON) para ${path}`)
        }
      } finally {
        if (inFlightMap.get(flightKey) === createdEntry) {
          inFlightMap.delete(flightKey)
        }
      }
    })()

    createdEntry = {
      promise,
      controller,
      consumerCount: 0,
    }
    entry = createdEntry
    inFlightMap.set(flightKey, createdEntry as InFlightEntry<unknown>)
  }

  entry.consumerCount += 1
  const currentEntry = entry

  if (!signal) {
    return currentEntry.promise.finally(() => {
      currentEntry.consumerCount -= 1
    })
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false

    const onAbort = () => {
      if (settled) return
      settled = true
      currentEntry.consumerCount -= 1
      if (currentEntry.consumerCount <= 0) {
        if (inFlightMap.get(flightKey) === currentEntry) {
          inFlightMap.delete(flightKey)
        }
        currentEntry.controller.abort()
      }
      reject(new DOMException('The user aborted a request.', 'AbortError'))
    }

    signal.addEventListener('abort', onAbort, { once: true })

    currentEntry.promise.then(
      (value) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        currentEntry.consumerCount -= 1
        resolve(value)
      },
      (err) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        currentEntry.consumerCount -= 1
        reject(err)
      },
    )
  })
}

export interface RetryOptions {
  retries?: number
  delayMs?: number
  signal?: AbortSignal
}

export async function fetchJsonWithRetry<T>(
  path: string,
  options: RetryOptions = {},
): Promise<T> {
  const { retries = 1, delayMs = 2000, signal } = options
  let lastError: unknown

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('The user aborted a request.', 'AbortError')
    }
    try {
      return await fetchJson<T>(path, { signal })
    } catch (err) {
      lastError = err
      if (err instanceof Error && err.name === 'AbortError') {
        throw err
      }
      if (signal?.aborted) {
        throw new DOMException('The user aborted a request.', 'AbortError')
      }
      if (attempt < retries) {
        await new Promise<void>((resolve, reject) => {
          const onAbort = () => {
            clearTimeout(timer)
            reject(new DOMException('The user aborted a request.', 'AbortError'))
          }
          const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort)
            resolve()
          }, delayMs)
          if (signal) {
            signal.addEventListener('abort', onAbort, { once: true })
          }
        })
      }
    }
  }

  throw lastError
}

// Resuelve un array de tareas con un límite de concurrencia (pool) y soporte de cancelación.
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  if (items.length === 0) return []
  if (signal?.aborted) {
    throw new DOMException('The user aborted a request.', 'AbortError')
  }

  const results = new Array<R>(items.length)
  let cursor = 0
  let abortError: unknown = null

  const worker = async (): Promise<void> => {
    while (cursor < items.length) {
      if (signal?.aborted || abortError) {
        break
      }
      const index = cursor
      cursor += 1
      try {
        results[index] = await mapper(items[index], index)
      } catch (err) {
        if (!abortError) {
          abortError = err
        }
        break
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => worker(),
  )
  await Promise.all(workers)

  if (signal?.aborted) {
    throw new DOMException('The user aborted a request.', 'AbortError')
  }
  if (abortError) {
    throw abortError
  }

  return results
}

export const CONCURRENCY_LIMIT = HISTORICAL_CONCURRENCY
