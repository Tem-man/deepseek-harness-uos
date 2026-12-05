/** Prefetch the pinned Electron 22 Linux runtime into the target-owned download cache. */

import { downloadArtifact } from '@electron/get'
import { desktopTargetBuildPaths } from './desktop-build-paths.mjs'
import { LINUX_ELECTRON_VERSION } from './linux-electron-version.mjs'

const cacheRoot = desktopTargetBuildPaths('linux-x64').downloads
const archive = await downloadArtifact({
  version: LINUX_ELECTRON_VERSION, platform: 'linux', arch: 'x64', artifactName: 'electron', cacheRoot,
})
process.stdout.write(`linux desktop: Electron 22 (${LINUX_ELECTRON_VERSION}) archive ${archive}\n`)
