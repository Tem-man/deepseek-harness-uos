#!/usr/bin/env node
/**
 * Package the Linux x86_64 Electron 22 desktop application into a portable
 * tar.gz and, when requested, a .deb built with dpkg-deb. The input is the
 * `linux-unpacked/` tree produced by electron-builder `--dir`.
 */

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { abiGate } from './abi-gate.mjs'

const execute = promisify(execFile)

/** A verbose listing of the packaged tree exceeds the 1 MiB `execFile` default. */
const EXEC_MAX_BUFFER = 256 * 1024 * 1024
const ROOT = resolve(import.meta.dirname, '..', '..')
const RESOURCES = join(import.meta.dirname, 'resources')
const APP_ROOT = join(ROOT, 'apps', 'desktop')
const DEFAULT_ARTIFACTS = join(APP_ROOT, '.desktop-build', 'targets', 'linux-x64', 'artifacts', 'linux-unpacked')
const DEFAULT_WORK = join(ROOT, 'dist', 'linux-desktop')
const DEFAULT_OUT = join(DEFAULT_WORK, 'out')
const ICON = join(APP_ROOT, 'resources', 'icon.png')
const DEB_APP_DIR = join('opt', 'DeepSeek Harness')

/**
 * Parse the build command line.
 * @param {string[]} argv Arguments after the script entry.
 * @returns {{ version: string, out: string, artifacts: string, work: string, check: boolean, deb: boolean, strictAbi: boolean }} Validated options.
 */
function parse(argv) {
  const { values } = parseArgs({ args: argv, options: {
    version: { type: 'string' }, out: { type: 'string' }, artifacts: { type: 'string' },
    work: { type: 'string' }, check: { type: 'boolean', default: false },
    deb: { type: 'boolean', default: false }, 'strict-abi': { type: 'boolean', default: false },
  } })
  const version = values.version ?? JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new Error(`linux desktop: invalid version ${JSON.stringify(version)}`)
  }
  return {
    version, out: resolve(values.out ?? DEFAULT_OUT), artifacts: resolve(values.artifacts ?? DEFAULT_ARTIFACTS),
    work: resolve(values.work ?? DEFAULT_WORK), check: values.check, deb: values.deb,
    strictAbi: values['strict-abi'],
  }
}

/**
 * Validate the unpacked Electron tree and every bundled launcher resource.
 * @param {{ artifacts: string, check: boolean }} options Build options.
 * @returns {void}
 */
function validate(options) {
  for (const name of ['run.sh', 'dsh', 'install-desktop-entry.sh', 'deepseek-harness.desktop.in',
    'deepseek-harness.desktop', 'README.txt', 'control.in', 'postinst', 'postrm']) {
    if (!existsSync(join(RESOURCES, name))) throw new Error(`linux desktop: missing resource ${name}`)
  }
  if (!existsSync(ICON)) throw new Error('linux desktop: missing apps/desktop/resources/icon.png')
  if (options.check) return
  const executable = join(options.artifacts, 'deepseek-harness')
  if (!existsSync(executable)) throw new Error(`linux desktop: ${executable} is missing; run package:desktop:linux:x64:dir first`)
  if (!existsSync(join(options.artifacts, 'resources', 'app.asar'))) throw new Error('linux desktop: resources/app.asar is missing')
  if (!existsSync(join(options.artifacts, 'resources', 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node'))) {
    throw new Error('linux desktop: bundled independent Node 24 runtime is missing')
  }
}

/**
 * Copy the unpacked Electron application and run the ABI gate over its ELF files.
 * @param {{ work: string, artifacts: string, version: string, strictAbi: boolean }} options Build options.
 * @returns {Promise<string>} Absolute path of the staged payload.
 */
async function stage(options) {
  const payload = join(options.work, 'payload')
  rmSync(payload, { recursive: true, force: true })
  mkdirSync(payload, { recursive: true })
  process.stdout.write('linux desktop: staging the unpacked Electron application\n')
  cpSync(options.artifacts, payload, { recursive: true, dereference: true })
  const gate = await abiGate(payload)
  const report = {
    schemaVersion: 1, target: 'linux-x64', version: options.version,
    glibcFloor: '2.28', glibxxFloor: '3.4.25', cxxabiFloor: '1.3.11',
    inspected: gate.files.length, files: gate.files, violations: gate.violations,
  }
  writeFileSync(join(options.work, 'abi-report.json'), `${JSON.stringify(report, null, 2)}\n`)
  if (gate.violations.length > 0) {
    process.stdout.write(`linux desktop: ${gate.violations.length} ABI finding(s); see abi-report.json\n${gate.violations.join('\n')}\n`)
  }
  if (options.strictAbi && gate.violations.length > 0) {
    throw new Error('linux desktop: strict ABI gate rejected out-of-floor ELF symbols')
  }
  return payload
}

/**
 * Add hicolor icons, launchers and documentation, then archive the portable tree.
 * @param {string} payload Staged Electron application.
 * @param {{ work: string, out: string, version: string }} options Build options.
 * @returns {Promise<string>} Absolute tar.gz path.
 */
async function buildPortable(payload, options) {
  const portable = join(options.work, 'portable')
  const name = `deepseek-harness-${options.version}-linux-x64-portable`
  const root = join(portable, name)
  rmSync(portable, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  cpSync(payload, root, { recursive: true })
  const iconSizes = ['16', '32', '48', '64', '128', '256', '512']
  let iconDirectory = join(root, 'share', 'icons', 'hicolor', '512x512', 'apps')
  for (const size of iconSizes) {
    iconDirectory = join(root, 'share', 'icons', 'hicolor', `${size}x${size}`, 'apps')
    mkdirSync(iconDirectory, { recursive: true })
    cpSync(ICON, join(iconDirectory, 'deepseek-harness.png'))
  }
  cpSync(join(options.work, 'abi-report.json'), join(root, 'abi-report.json'))
  for (const source of ['run.sh', 'install-desktop-entry.sh', 'deepseek-harness.desktop.in', 'README.txt']) {
    const content = readFileSync(join(RESOURCES, source), 'utf8').replaceAll('${version}', options.version)
    writeFileSync(join(root, source), content, { mode: source === 'README.txt' || source.endsWith('.in') ? 0o644 : 0o755 })
  }
  mkdirSync(join(root, 'bin'), { recursive: true })
  writeFileSync(join(root, 'bin', 'dsh'), readFileSync(join(RESOURCES, 'dsh')), { mode: 0o755 })
  for (const script of ['run.sh', 'install-desktop-entry.sh', 'bin/dsh']) {
    chmodSync(join(root, script), 0o755)
  }
  const destination = join(options.out, `${name}.tar.gz`)
  await execute('tar', ['-czf', destination, '-C', portable, name], { timeout: 30 * 60 * 1000 })
  return destination
}

/**
 * Build a .deb with dpkg-deb when electron-builder's deb target is unavailable.
 * @param {string} payload Staged Electron application.
 * @param {{ work: string, out: string, version: string }} options Build options.
 * @returns {Promise<string>} Absolute deb path.
 */
async function buildDeb(payload, options) {
  const debRoot = join(options.work, 'deb-root')
  rmSync(debRoot, { recursive: true, force: true })
  const debian = join(debRoot, 'DEBIAN')
  const opt = join(debRoot, DEB_APP_DIR)
  const applications = join(debRoot, 'usr', 'share', 'applications')
  const icons = join(debRoot, 'usr', 'share', 'icons', 'hicolor')
  for (const directory of [debian, opt, applications]) mkdirSync(directory, { recursive: true })
  cpSync(payload, opt, { recursive: true })
  writeFileSync(join(debian, 'control'),
    readFileSync(join(RESOURCES, 'control.in'), 'utf8').replaceAll('${version}', options.version))
  for (const name of ['postinst', 'postrm']) {
    writeFileSync(join(debian, name), readFileSync(join(RESOURCES, name)), { mode: 0o755 })
  }
  cpSync(join(RESOURCES, 'deepseek-harness.desktop'), join(applications, 'deepseek-harness.desktop'))
  for (const size of ['16', '32', '48', '64', '128', '256', '512']) {
    const directory = join(icons, `${size}x${size}`, 'apps')
    mkdirSync(directory, { recursive: true })
    cpSync(ICON, join(directory, 'deepseek-harness.png'))
  }
  const destination = join(options.out, `deepseek-harness-${options.version}-linux-amd64.deb`)
  await execute('dpkg-deb', ['--build', '--root-owner-group', debRoot, destination], { timeout: 30 * 60 * 1000 })
  return destination
}

/**
 * Assert artifact names, deb metadata, portable executable bits and write SHA256SUMS.
 * @param {string[]} artifacts Absolute artifact paths.
 * @param {{ out: string, version: string, deb: boolean }} options Build options.
 * @returns {Promise<void>} Resolves when every assertion passes.
 */
async function verifyArtifacts(artifacts, options) {
  const portableName = `deepseek-harness-${options.version}-linux-x64-portable.tar.gz`
  const debName = `deepseek-harness-${options.version}-linux-amd64.deb`
  const expected = options.deb ? [debName, portableName] : [portableName]
  const names = artifacts.map(path => basename(path))
  if (JSON.stringify(names) !== JSON.stringify(expected)) {
    throw new Error(`linux desktop: unexpected artifact names ${JSON.stringify(names)}; expected ${JSON.stringify(expected)}`)
  }
  for (const path of artifacts) {
    if (!statSync(path).isFile()) throw new Error(`linux desktop: artifact is not a file: ${path}`)
  }
  if (options.deb) {
    const info = await execute('dpkg-deb', ['--field', artifacts[0], 'Package', 'Version', 'Architecture', 'Depends'])
    if (!/\bamd64\b/u.test(info.stdout) || !info.stdout.includes(options.version)) {
      throw new Error(`linux desktop: deb metadata is wrong:\n${info.stdout}`)
    }
  }
  const portable = artifacts.at(-1)
  const listing = await execute('tar', ['-tzvf', portable], { maxBuffer: EXEC_MAX_BUFFER })
  for (const name of ['run.sh', 'bin/dsh', 'install-desktop-entry.sh']) {
    if (!new RegExp(`-rwx.*\\b${name.replaceAll('.', '\\.')}$`, 'mu').test(listing.stdout)) {
      throw new Error(`linux desktop: portable archive lacks an executable ${name}`)
    }
  }
  writeFileSync(join(options.out, 'SHA256SUMS'), artifacts.map(path =>
    `${createHash('sha256').update(readFileSync(path)).digest('hex')}  ${basename(path)}\n`).join(''))
}

async function main() {
  const options = parse(process.argv.slice(2))
  validate(options)
  if (options.check) {
    process.stdout.write(`linux desktop: would package ${options.version} from ${options.artifacts} into ${options.out}\n`)
    return
  }
  mkdirSync(options.out, { recursive: true })
  mkdirSync(options.work, { recursive: true })
  const payload = await stage(options)
  const portable = await buildPortable(payload, options)
  const artifacts = options.deb ? [await buildDeb(payload, options), portable] : [portable]
  await verifyArtifacts(artifacts, options)
  for (const path of artifacts) process.stdout.write(`linux desktop: ${path}\n`)
}

await main()
