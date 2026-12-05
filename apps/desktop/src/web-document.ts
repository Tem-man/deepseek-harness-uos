/** Local Web document and authenticated HTTP forwarding for the application window. */
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon',
}
/** Boot-readiness deferred, written with syntax supported by Chromium 108 (Electron 22). */
const BOOT_DEFERRED = '(() => { let resolve, reject; '
  + 'const promise = new Promise((res, rej) => { resolve = res; reject = rej }); '
  + 'return { promise, resolve, reject } })()'
/** Runtime API polyfills for Chromium 108; each is a no-op on newer Chromium. */
const RENDERER_POLYFILL = '<script>(()=>{'
  + 'if(!Promise.withResolvers)Promise.withResolvers=function(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject}};'
  + 'if(!URL.canParse)URL.canParse=function(v,b){try{new URL(v,b);return true}catch{return false}};'
  + 'if(!AbortSignal.any)AbortSignal.any=function(s){const c=new AbortController();for(const x of s){if(x.aborted){c.abort(x.reason);break}x.addEventListener("abort",()=>c.abort(x.reason),{once:true})}return c.signal};'
  + 'if(!AbortSignal.timeout)AbortSignal.timeout=function(ms){const c=new AbortController();setTimeout(()=>c.abort(new Error("TimeoutError")),ms);return c.signal};'
  + 'if(!Array.prototype.toSorted)Object.defineProperty(Array.prototype,"toSorted",{value:function(f){return[...this].sort(f)},configurable:true,writable:true});'
  + 'if(!Array.prototype.with)Object.defineProperty(Array.prototype,"with",{value:function(i,v){const a=[...this];a[i<0?a.length+i:i]=v;return a},configurable:true,writable:true});'
  + 'if(!Object.groupBy)Object.defineProperty(Object,"groupBy",{value:function(items,fn){const r={};for(const x of items){const k=String(fn(x));(r[k]??=[]).push(x)}return r},configurable:true,writable:true});'
  + '})()</script>'
const BOOT = `${RENDERER_POLYFILL}<script>globalThis.__DSH_BOOT_READY__ = ${BOOT_DEFERRED}</script>`

/** A protocol response independent of the Electron release's Fetch API. */
export interface WebDocumentResult {
  readonly status: number
  readonly headers: Record<string, string>
  readonly body: Buffer | null
}

/**
 * Resolve one application-owned static asset; the index waits for asynchronous Host injections.
 * Electron 22 has no `protocol.handle` or Fetch API globals, so both protocol implementations
 * share this filesystem-only resolver.
 * @param url - Local application request URL.
 * @param method - HTTP method; HEAD responses omit the body.
 * @param root - Packaged Web dist directory.
 * @returns Status, headers and body for either protocol implementation.
 */
export async function resolveWebDocument(url: URL, method: string, root: string): Promise<WebDocumentResult> {
  if (!['GET', 'HEAD'].includes(method)) return { status: 405, headers: {}, body: null }
  let pathname: string
  try { pathname = decodeURIComponent(url.pathname) } catch { return { status: 400, headers: {}, body: null } }
  const target = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
  const directory = resolve(root)
  if (!target.startsWith(directory + sep)) return { status: 403, headers: {}, body: null }
  let body: Buffer
  try { body = await readFile(target) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { status: 404, headers: {}, body: null }
    throw error
  }
  const content = pathname === '/' || pathname === '/index.html'
    ? Buffer.from(body.toString().replace('<head>', '<head>' + BOOT)) : body
  return {
    status: 200,
    headers: { 'content-type': MIME[extname(target)] ?? 'application/octet-stream' },
    body: method === 'HEAD' ? null : content,
  }
}

/**
 * Read an application-owned static asset using the Fetch API available on Electron 25+.
 * @param request - Local application request.
 * @param root - Packaged Web dist directory.
 * @returns Static response, or a missing/invalid path response.
 */
export async function serveWebDocument(request: Request, root: string): Promise<Response> {
  const result = await resolveWebDocument(new URL(request.url), request.method, root)
  return new Response(result.body === null ? null : new Uint8Array(result.body),
    { status: result.status, headers: result.headers })
}

/** Cookie store operations used to remove legacy Host authentication cookies. */
export interface HostCookieStore {
  get(filter: { url: string }): Promise<readonly { readonly name: string }[]>
  remove(url: string, name: string): Promise<void>
}

/**
 * Remove every `dsh-auth-*` cookie that earlier releases left in a cookie store for the Host's hostname.
 * Cookies ignore ports, so cookies from earlier random-port Hosts would otherwise travel with every
 * request to that hostname until they expire.
 * @param cookies - Electron session cookie store.
 * @param url - Host URL; cookies for its hostname on every port are removed.
 */
export async function removeLegacyHostCookies(cookies: HostCookieStore, url: string): Promise<void> {
  const origin = new URL(url).origin
  for (const { name } of await cookies.get({ url: origin })) {
    if (name.startsWith('dsh-auth-')) await cookies.remove(origin, name)
  }
}

/**
 * Response headers not relayed to the renderer. `set-cookie` would hand the
 * Host's authentication cookie to the page's cookie jar, which the shell owns
 * instead; the rest describe the Node `fetch` connection (its encoding, length,
 * and hop-by-hop transport), which Chromium never sees.
 */
export const WITHHELD_RESPONSE_HEADERS = [
  'set-cookie',
  'content-encoding', 'content-length',
  'transfer-encoding', 'connection', 'keep-alive', 'te', 'trailer', 'upgrade', 'proxy-authenticate', 'proxy-authorization',
]

/** Host routes whose responses carry immutable cache headers keyed by a per-process revision. */
export const PLUGIN_BUNDLE_PATH = /^\/plugins\//u

/**
 * Forward local application requests to its authenticated Host, preserving streaming and cancellation.
 * Plugin bundle responses lose their `cache-control` for `no-store`: the Host marks them immutable
 * under a revision that changes every launch, so Chromium's disk cache would only accumulate bundles
 * no later launch can reuse.
 * @param request - Request from the application origin.
 * @param host - Owned Host URL.
 * @param cookie - Desktop-private credential carried in the Cookie header for the owned Host.
 * @returns Host response without connection-level headers.
 */
export async function forwardWebRequest(request: Request, host: string, cookie: string): Promise<Response> {
  const source = new URL(request.url)
  const origin = request.headers.get('origin')
  if (origin !== null && origin !== 'dsh-app://app') return new Response(null, { status: 403 })
  const target = new URL(host)
  target.pathname = source.pathname
  target.search = source.search
  const headers = new Headers(request.headers)
  for (const name of ['host', 'origin', 'cookie', 'sec-fetch-site']) headers.delete(name)
  headers.set('cookie', cookie)
  const init = { method: request.method, headers, body: request.body, signal: request.signal, duplex: 'half', redirect: 'manual' as const }
  const response = await fetch(target, init)
  const outgoing = new Headers(response.headers)
  for (const name of WITHHELD_RESPONSE_HEADERS) outgoing.delete(name)
  if (PLUGIN_BUNDLE_PATH.test(source.pathname)) outgoing.set('cache-control', 'no-store')
  return new Response(response.body, { status: response.status, headers: outgoing })
}
