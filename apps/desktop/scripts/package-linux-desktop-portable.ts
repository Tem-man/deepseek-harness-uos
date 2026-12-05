/** Package the Linux x64 Electron 22 portable archive from an electron-builder `--dir` build. */

import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { desktopTargetBuildPaths } from './desktop-build-paths.mjs'

const APP_ROOT = resolve(import.meta.dirname, '..')
const REPOSITORY_ROOT = resolve(APP_ROOT, '..', '..')
const BUILDER = resolve(REPOSITORY_ROOT, 'scripts', 'linux-desktop-distribution', 'build.mjs')

/** @returns Version declared by the Desktop package manifest. */
function productVersion(): string {
  const manifest = JSON.parse(readFileSync(resolve(APP_ROOT, 'package.json'), 'utf8')) as { version: string }
  return manifest.version
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter(argument => argument !== '--'),
    options: {
      'build-version': { type: 'string' }, out: { type: 'string' }, artifacts: { type: 'string' },
      check: { type: 'boolean', default: false }, deb: { type: 'boolean', default: false },
      'strict-abi': { type: 'boolean', default: false },
    },
  })
  const version = values['build-version'] ?? productVersion()
  const paths = desktopTargetBuildPaths('linux-x64', process.env)
  const args = [
    BUILDER, '--version', version,
    '--artifacts', resolve(values.artifacts ?? resolve(paths.artifacts, 'linux-unpacked')),
    ...(values.out === undefined ? [] : ['--out', resolve(values.out)]),
    ...(values.check ? ['--check'] : []),
    ...(values.deb ? ['--deb'] : []),
    ...(values['strict-abi'] ? ['--strict-abi'] : []),
  ]
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(process.execPath, args, { cwd: REPOSITORY_ROOT, stdio: 'inherit' })
    child.once('error', reject)
    child.once('close', (code, signal) => {
      if (code === 0) resolvePromise()
      else reject(new Error(`linux desktop: portable builder exited with ${String(code ?? signal)}`))
    })
  })
}

await main()
