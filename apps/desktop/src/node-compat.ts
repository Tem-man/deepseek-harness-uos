/** Runtime API polyfills for Electron 22's Node 16 main process. */

import { net } from 'electron'

/** Minimal headers surface used by the Desktop main process. */
class CompatHeaders {
  private readonly entries = new Map<string, string>()

  /** @param initial - Electron response headers. */
  constructor(initial: Record<string, string | string[]> = {}) {
    for (const [name, value] of Object.entries(initial)) {
      if (Array.isArray(value)) this.entries.set(name.toLowerCase(), value.join(', '))
      else this.entries.set(name.toLowerCase(), value)
    }
  }

  /** @param name - Header name. @returns The last value, or null. */
  get(name: string): string | null { return this.entries.get(name.toLowerCase()) ?? null }
}

/** A buffered response whose body reader matches the Fetch API used by file actions. */
class CompatResponse {
  readonly ok: boolean
  readonly headers: CompatHeaders

  /** @param status - HTTP status. @param headers - Response headers. @param chunks - Complete response body. */
  constructor(readonly status: number, headers: CompatHeaders, private readonly chunks: Uint8Array[]) {
    this.ok = status >= 200 && status < 300
    this.headers = headers
  }

  /** @returns A reader over the buffered body. */
  get body(): {
    getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void>; releaseLock(): void }
    cancel(): Promise<void>
  } {
    let index = 0
    const chunks = this.chunks
    return {
      getReader: () => ({
        read: (): Promise<{ done: boolean; value?: Uint8Array }> => {
          if (index >= chunks.length) return Promise.resolve({ done: true })
          const value = chunks[index++]
          return Promise.resolve(value === undefined ? { done: true } : { done: false, value })
        },
        cancel: () => { index = chunks.length; return Promise.resolve() },
        releaseLock: () => {},
      }),
      cancel: () => { index = chunks.length; return Promise.resolve() },
    }
  }

  /** @returns Parsed JSON body. */
  json(): Promise<unknown> {
    const parsed: unknown = JSON.parse(Buffer.concat(this.chunks).toString('utf8'))
    return Promise.resolve(parsed)
  }
}

/** Fetch API surface used by the Desktop main process. */
interface CompatFetchInit {
  readonly method?: string
  readonly headers?: Record<string, string>
  readonly body?: Uint8Array | string | undefined
  readonly signal?: AbortSignal | undefined
  readonly redirect?: string
}

/**
 * Fetch one URL with Electron's `net.request`, buffering the response for the
 * small set of Desktop main-process callers that need it.
 * @param input - URL to request.
 * @param init - Method, headers, body and cancellation.
 * @returns A Fetch-like response.
 */
function compatFetch(input: string | URL, init: CompatFetchInit = {}): Promise<CompatResponse> {
  const url = typeof input === 'string' ? input : input.href
  if (init.signal?.aborted) return Promise.reject(new Error('desktop compat: request aborted'))
  return new Promise<CompatResponse>((resolvePromise, reject) => {
    const chunks: Uint8Array[] = []
    let client: Electron.ClientRequest
    try {
      client = net.request({ method: init.method ?? 'GET', url, headers: init.headers ?? {} })
    }
    catch (error) { reject(error instanceof Error ? error : new Error(String(error))); return }
    const abort = (): void => { client.abort(); reject(new Error('desktop compat: request aborted')) }
    init.signal?.addEventListener('abort', abort, { once: true })
    // Handling the event without followRedirect() gives redirect:'manual' semantics.
    if (init.redirect === 'manual') client.on('redirect', () => {})
    client.on('response', (response) => {
      const headers = new CompatHeaders(response.headers)
      const complete = (): void => { resolvePromise(new CompatResponse(response.statusCode, headers, chunks)) }
      response.on('data', (chunk: Buffer) => { chunks.push(new Uint8Array(chunk)) })
      response.on('end', complete)
      response.on('error', complete)
    })
    client.on('error', (error: Error) => { reject(error) })
    if (init.body !== undefined) {
      client.write(typeof init.body === 'string' ? init.body : Buffer.from(init.body))
    }
    client.end()
  })
}

/**
 * Install the runtime APIs that Electron 44 inherits from Node 24 and Chromium 152.
 * Every installation is a no-op when the API already exists, so macOS and Windows
 * builds keep their native implementations.
 * @returns Nothing.
 */
export function installDesktopNodeCompat(): void {
  const promise = Promise as typeof Promise & {
    withResolvers?: <T>() => { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void }
  }
  if (typeof promise.withResolvers !== 'function') {
    Object.defineProperty(Promise, 'withResolvers', {
      configurable: true, writable: true,
      value: <T>() => {
        let resolve!: (value: T) => void
        let reject!: (reason: unknown) => void
        const pending = new Promise<T>((res, rej) => { resolve = res; reject = rej })
        return { promise: pending, resolve, reject }
      },
    })
  }
  const urlConstructor = URL as typeof URL & { canParse?: (value: string, base?: string) => boolean }
  if (typeof urlConstructor.canParse !== 'function') {
    Object.defineProperty(URL, 'canParse', {
      configurable: true, writable: true,
      value: (value: string, base?: string) => {
        try { new URL(value, base); return true }
        catch { return false }
      },
    })
  }
  const signalConstructor = AbortSignal as typeof AbortSignal & {
    any?: (signals: AbortSignal[]) => AbortSignal
    timeout?: (milliseconds: number) => AbortSignal
  }
  if (typeof signalConstructor.timeout !== 'function') {
    Object.defineProperty(AbortSignal, 'timeout', {
      configurable: true, writable: true,
      value: (milliseconds: number) => {
        const controller = new AbortController()
        setTimeout(() => {
          controller.abort(new Error('TimeoutError'))
        }, milliseconds)
        return controller.signal
      },
    })
  }
  if (typeof signalConstructor.any !== 'function') {
    Object.defineProperty(AbortSignal, 'any', {
      configurable: true, writable: true,
      value: (signals: AbortSignal[]) => {
        const controller = new AbortController()
        for (const signal of signals) {
          if (signal.aborted) { controller.abort(signal.reason); break }
          signal.addEventListener('abort', () => {
            controller.abort(signal.reason)
          }, { once: true })
        }
        return controller.signal
      },
    })
  }
  if (typeof globalThis.fetch !== 'function') {
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: compatFetch })
  }
}
