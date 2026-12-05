/** Resolve the Linux desktop packaging version and write the GitHub Actions step summary. */

import { appendFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { desktopCiVersion } from './desktop-ci-version.mjs'
import { LINUX_ELECTRON_VERSION } from './linux-electron-version.mjs'

const appRoot = resolve(import.meta.dirname, '..')
const product = JSON.parse(readFileSync(resolve(appRoot, 'package.json'), 'utf8'))
const version = desktopCiVersion(process.env, product.version)
const portableInput = process.env.PACKAGE_LINUX_PORTABLE ?? 'true'
if (!['true', 'false'].includes(portableInput)) throw new Error('Select true or false for portable packaging')
const portable = portableInput === 'true'
const compression = process.env.PACKAGE_LINUX_COMPRESSION_LEVEL ?? '3'
if (!/^[0-9]$/u.test(compression)) throw new Error('Linux compression level must be an integer from 0 to 9')

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nportable=${portable}\ncompression=${compression}\n`)
}
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `Linux x64 Electron 22 desktop\n\nVersion: ${version}\nPortable: ${portable}\nCompression: ${compression}\nElectron: ${LINUX_ELECTRON_VERSION}\nHost runtime: independent Node 24\n`)
}
process.stdout.write(`linux desktop: packaging ${version} (portable=${portable}, compression=${compression})\n`)
