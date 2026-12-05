/** Linux-only packaging settings. */

export interface LinuxPackageSettings {
  readonly packConcurrency: number
  readonly compressionLevel: number
}

/**
 * Validate Linux packaging worker limits and archive compression.
 * @param environment Loaded packaging settings and inherited build environment.
 * @returns Validated settings.
 */
export function resolveLinuxPackageSettings(environment?: NodeJS.ProcessEnv): LinuxPackageSettings
