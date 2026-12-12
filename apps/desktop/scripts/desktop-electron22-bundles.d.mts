/** One Electron 22 bundle: the file name it takes inside the package and the entry it is built from. */
export interface Electron22Bundle {
  /** File name the packaged application maps this bundle to under `lib`. */
  readonly name: string
  /** Entry the bundle is built from, relative to the application package. */
  readonly entry: string
}

/** Directory every Electron 22 bundle is written to, relative to the application package. */
export declare const ELECTRON22_OUT_DIR: string

/** Electron 22 main bundle: the application entry Electron starts with `require()`. */
export declare const ELECTRON22_MAIN: Electron22Bundle

/** Electron 22 copy of the diagnostic Worker, which the main bundle starts in a Worker thread. */
export declare const ELECTRON22_WORKER: Electron22Bundle

/**
 * Options every Electron 22 bundle shares.
 * @returns tsdown options of one Electron 22 bundle.
 */
export declare function electron22BundleOptions(): {
  outDir: string
  outExtensions: () => { js: string }
  format: string[]
  platform: string
  target: string
  fixedExtension: boolean
  dts: boolean
  clean: boolean
  codeSplitting: boolean
}
