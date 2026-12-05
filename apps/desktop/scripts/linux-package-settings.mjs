/** Resolve Linux-only packaging settings; the Linux line carries no signing or notarization. */

/**
 * Validate Linux packaging worker limits and archive compression.
 * @param {NodeJS.ProcessEnv} environment Loaded packaging settings and inherited build environment.
 * @returns {{ packConcurrency: number, compressionLevel: number }} Validated settings.
 */
export function resolveLinuxPackageSettings(environment = process.env) {
  const pack = environment.DSH_DESKTOP_LINUX_PACK_CONCURRENCY ?? '4'
  if (!/^[1-9]\d*$/u.test(pack) || !Number.isSafeInteger(Number(pack))) {
    throw new Error('desktop package: DSH_DESKTOP_LINUX_PACK_CONCURRENCY must be a positive integer')
  }
  const compression = environment.DSH_DESKTOP_LINUX_COMPRESSION_LEVEL ?? environment.ELECTRON_BUILDER_COMPRESSION_LEVEL ?? '3'
  if (!/^[0-9]$/u.test(compression)) {
    throw new Error('desktop package: DSH_DESKTOP_LINUX_COMPRESSION_LEVEL must be an integer from 0 to 9')
  }
  return { packConcurrency: Number(pack), compressionLevel: Number(compression) }
}
