/** Custom-protocol registration for Electron releases with and without `protocol.handle`. */

import { net, protocol, type ProtocolRequest, type UploadData } from 'electron'
import { readFileSync } from 'node:fs'
import { PassThrough, type Readable } from 'node:stream'
import { PLUGIN_BUNDLE_PATH, WITHHELD_RESPONSE_HEADERS } from './web-document.ts'

/** A request in the shape both protocol APIs can supply. */
export interface LegacyProtocolRequest {
  readonly url: string
  readonly method: string
  readonly headers: Record<string, string>
  readonly body: Buffer | null
}

/** A response in the shape both protocol APIs can deliver. */
export interface LegacyProtocolResult {
  readonly status: number
  readonly headers: Record<string, string>
  readonly body: Buffer | Readable | null
}

/** Fetch API handler for Electron 25+, where `protocol.handle` exists. */
export type ModernProtocolHandler = (request: Request) => Response | Promise<Response>

/** Stream handler for Electron 22, which exposes only `registerStreamProtocol`. */
export type LegacyProtocolHandler = (request: LegacyProtocolRequest) => Promise<LegacyProtocolResult>

/**
 * Register one privileged custom protocol on either Electron generation.
 * @param scheme - Scheme registered with `registerSchemesAsPrivileged` before app ready.
 * @param modern - Fetch API handler for Electron 25+.
 * @param legacy - Stream handler for Electron 22.
 */
export function installDesktopProtocol(
  scheme: string,
  modern: ModernProtocolHandler,
  legacy: LegacyProtocolHandler,
): void {
  if (typeof protocol.handle === 'function') {
    protocol.handle(scheme, modern)
    return
  }
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- Electron 22 has no protocol.handle.
  const registered = protocol.registerStreamProtocol(scheme, (request, callback) => {
    void legacy(legacyRequest(request)).then(
      (result) => {
        callback({
          statusCode: result.status,
          headers: result.headers,
          ...(result.body === null ? {} : { data: result.body }),
        })
      },
      () => { callback({ statusCode: 502, headers: {} }) },
    )
  })
  if (!registered) throw new Error(`desktop protocol: failed to register ${scheme}`)
}

/**
 * Convert an Electron 22 protocol request into the shared request shape.
 * @param request - Request supplied by `registerStreamProtocol`.
 * @returns Method, headers and buffered upload bytes.
 */
function legacyRequest(request: ProtocolRequest): LegacyProtocolRequest {
  return {
    url: request.url,
    method: request.method,
    headers: { ...request.headers },
    body: uploadDataBytes(request.uploadData),
  }
}

/**
 * Collect the upload body of one protocol request.
 * @param entries - Upload data entries supplied by Chromium.
 * @returns Concatenated bytes, or null when the request has no body.
 */
function uploadDataBytes(entries: readonly UploadData[] | undefined): Buffer | null {
  if (entries === undefined || entries.length === 0) return null
  return Buffer.concat(entries.map(entry => entry.file === undefined ? entry.bytes : readFileSync(entry.file)))
}

/** Request headers tied to the application origin or to the Node connection. */
const WITHHELD_REQUEST_HEADERS = new Set(['host', 'origin', 'cookie', 'sec-fetch-site', 'content-length'])

/**
 * Forward one application request to the authenticated Host with `net.request`.
 * Electron 22's main process has no Fetch API globals, so the response is streamed
 * through a PassThrough instead of a Fetch `Response`.
 * @param request - Request from the application origin.
 * @param host - Owned Host URL.
 * @param cookie - Desktop-private credential carried in the Cookie header.
 * @returns Host response without connection-level headers.
 */
export async function forwardLegacyWebRequest(
  request: LegacyProtocolRequest,
  host: string,
  cookie: string,
): Promise<LegacyProtocolResult> {
  const source = new URL(request.url)
  const target = new URL(host)
  target.pathname = source.pathname
  target.search = source.search
  const origin = request.headers.origin
  if (origin !== undefined && origin !== '' && origin !== 'dsh-app://app') {
    return { status: 403, headers: {}, body: null }
  }
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(request.headers)) {
    if (!WITHHELD_REQUEST_HEADERS.has(name.toLowerCase())) headers[name] = value
  }
  headers.cookie = cookie
  return new Promise<LegacyProtocolResult>((resolvePromise, reject) => {
    const outgoing = new PassThrough()
    const client = net.request({ method: request.method, url: target.href, headers })
    client.on('response', (response) => {
      const responseHeaders: Record<string, string> = {}
      for (const [name, value] of Object.entries(response.headers)) {
        if (WITHHELD_RESPONSE_HEADERS.includes(name.toLowerCase())) continue
        if (Array.isArray(value)) responseHeaders[name] = value.join(', ')
        else responseHeaders[name] = value
      }
      if (PLUGIN_BUNDLE_PATH.test(source.pathname)) responseHeaders['cache-control'] = 'no-store'
      resolvePromise({ status: response.statusCode, headers: responseHeaders, body: outgoing })
      response.on('data', (chunk: Buffer) => { outgoing.write(chunk) })
      response.on('end', () => { outgoing.end() })
      response.on('error', () => { outgoing.destroy() })
    })
    client.on('error', (error: Error) => { reject(error) })
    if (request.body !== null && request.body.length > 0) client.write(request.body)
    client.end()
  })
}
