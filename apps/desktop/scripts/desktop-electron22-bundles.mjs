/**
 * The CommonJS bundles the Linux Electron 22 line packages in place of the ESM ones.
 *
 * Electron 22 loads the application entry with `require()` and has no ESM loader, so the build
 * writes these bundles under `lib/electron22` and the packaging maps them into `lib` under the
 * names the shell resolves beside itself, inside an application manifest that declares
 * `"type": "commonjs"`.
 */

/** Directory every Electron 22 bundle is written to, relative to the application package. */
export const ELECTRON22_OUT_DIR = 'lib/electron22'

/** Electron 22 main bundle: the application entry Electron starts with `require()`. */
export const ELECTRON22_MAIN = { name: 'main.js', entry: 'lib/types/main.js' }

/** Electron 22 copy of the diagnostic Worker, which the main bundle starts in a Worker thread. */
export const ELECTRON22_WORKER = { name: 'operation-report-worker.js', entry: 'lib/types/operation-report-worker.js' }

/**
 * Options every Electron 22 bundle shares.
 * @returns {{ outDir: string, outExtensions: () => { js: string }, format: string[], platform: string, target: string, fixedExtension: boolean, dts: boolean, clean: boolean, codeSplitting: boolean }} tsdown options of one Electron 22 bundle.
 */
export function electron22BundleOptions() {
  return {
    outDir: ELECTRON22_OUT_DIR,
    // The bundles keep the `.js` names the shell resolves beside itself; the packaged manifest declares them CommonJS.
    outExtensions: () => ({ js: '.js' }),
    format: ['cjs'],
    platform: 'node',
    // Electron 22 embeds Node 16, whose parser accepts less syntax than the Electron 44 platforms.
    target: 'node16',
    fixedExtension: false,
    dts: false,
    clean: false,
    codeSplitting: false,
  }
}
