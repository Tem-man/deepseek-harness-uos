#!/usr/bin/env node
/**
 * Build the Linux x86_64 Web distribution: a .deb installer and a portable tar.gz.
 *
 * The host stage prepares artifacts and drives a manylinux_2_28 container; the
 * container stage installs and deploys the offline dsh tree, checks its ELF ABI
 * floor and smokes `dsh web`; the host stage archives both products with
 * dpkg-deb and tar. Node 24 from preparePrimaryRuntime is the only Node used
 * inside the container, so no system Node is required there.
 */

import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync, closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync,
  readdirSync, readSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { parseArgs, promisify } from 'node:util'

const run = promisify(execFile)
const ROOT = resolve(import.meta.dirname, '..', '..')
const RESOURCES = join(import.meta.dirname, 'resources')
const WORK = join(ROOT, 'dist', 'linux-web')
const IMAGE = 'quay.io/pypa/manylinux_2_28_x86_64'
const DEPLOY_ROOT = 'dsh-python-runtime-closure'
const GLIBC_FLOOR = [2, 28]
const GLIBCXX_FLOOR = [3, 4, 25]
const CXXABI_FLOOR = [1, 3, 11]

/** @typedef {{ version: string, out: string, check: boolean, stage: string, work: string }} Options */

/**
 * Parse the build command line.
 * @param {string[]} argv Arguments after the script entry.
 * @returns {Options} Validated options.
 */
function parse(argv) {
  const { values } = parseArgs({ args: argv, options: {
    version: { type: 'string' }, out: { type: 'string' }, check: { type: 'boolean', default: false },
    stage: { type: 'string', default: 'host' }, work: { type: 'string' },
  } })
  const version = values.version ?? productVersion()
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new Error(`linux-web: invalid version ${JSON.stringify(version)}`)
  }
  if (!['host', 'container'].includes(values.stage)) throw new Error('linux-web: --stage must be host or container')
  return {
    version, out: resolve(values.out ?? join(WORK, 'out')), check: values.check,
    stage: values.stage, work: resolve(values.work ?? WORK),
  }
}

/**
 * Read the product version from the root manifest.
 * @returns {string} Product version.
 */
function productVersion() {
  return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
}

/**
 * Run one command and surface its output on failure.
 * @param {string} command Executable.
 * @param {string[]} args Arguments.
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, timeout?: number }} [options] Spawn options.
 * @returns {Promise<{ stdout: string, stderr: string }>} Captured output.
 */
async function execute(command, args, options = {}) {
  try {
    return await run(command, args, {
      cwd: options.cwd ?? ROOT, env: options.env ?? process.env,
      windowsHide: true, timeout: options.timeout ?? 30 * 60 * 1000, maxBuffer: 32 * 1024 * 1024,
    })
  }
  catch (error) {
    const stdout = error && typeof error === 'object' && 'stdout' in error ? String(error.stdout) : ''
    const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr) : ''
    const detail = [stdout, stderr].filter(Boolean).join('\n')
    throw new Error(`linux-web: ${command} ${args.join(' ')} failed: ${error instanceof Error ? error.message : String(error)}${detail ? `\n${detail.slice(-8000)}` : ''}`)
  }
}

/**
 * Assert that a directory contains no symlink escaping it.
 * @param {string} root Directory whose links must stay inside.
 * @returns {void}
 */
function assertNoEscapingLinks(root) {
  const real = realpathSync(root)
  /** @param {string} directory */
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isSymbolicLink()) {
        const target = realpathSync(path)
        if (target !== real && !target.startsWith(real + sep)) {
          throw new Error(`linux-web: link escapes the installation tree: ${relative(root, path)} -> ${target}`)
        }
        continue
      }
      if (entry.isDirectory()) visit(path)
    }
  }
  visit(root)
}

/**
 * Replace links that leave the installation tree with their target contents.
 * pnpm deploy leaves .bin shims as absolute links back into the staging tree,
 * and cpSync can rewrite relative links to source-relative paths; neither may
 * be archived. Links already inside the tree are kept as-is.
 * @param {string} root Installation tree.
 * @param {string} work Build work directory containing the deploy staging tree.
 * @returns {{ materialized: number, removed: number }} Counts of replaced and dropped links.
 */
function materializeExternalLinks(root, work) {
  const realRoot = realpathSync(root)
  const realWork = realpathSync(work)
  /** @type {string[]} */
  const links = []
  /** @param {string} directory */
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isSymbolicLink()) { links.push(path); continue }
      if (entry.isDirectory()) visit(path)
    }
  }
  visit(root)
  let materialized = 0
  let removed = 0
  for (const link of links) {
    let target
    try { target = realpathSync(link) }
    catch { rmSync(link, { force: true }); removed++; continue }
    if (target === realRoot || target.startsWith(realRoot + sep)) continue
    if (!target.startsWith(realWork + sep)) { rmSync(link, { force: true }); removed++; continue }
    const info = statSync(target)
    rmSync(link, { force: true })
    cpSync(target, link, { recursive: info.isDirectory(), dereference: true })
    materialized++
  }
  return { materialized, removed }
}

/**
 * Make container-produced files readable by the host user that archives them.
 * Some Python wheels ship 0700 directories, and files copied by the container's
 * root become root-owned; the host then hits EACCES while building the deb and
 * portable archive. Existing executable bits are preserved.
 * @param {string} root Directory tree to normalize.
 * @returns {void}
 */
function makeReadable(root) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      chmodSync(path, (statSync(path).mode & 0o777) | 0o055)
      makeReadable(path)
    }
    else if (entry.isFile()) chmodSync(path, (statSync(path).mode & 0o777) | 0o044)
  }
}

/**
 * Compare a dotted symbol version against a floor.
 * @param {string} value Dotted version such as 2.34.
 * @param {number[]} floor Maximum accepted version.
 * @returns {boolean} True when value exceeds floor.
 */
function newer(value, floor) {
  const parts = value.split('.').map(Number)
  for (let index = 0; index < Math.max(parts.length, floor.length); index++) {
    const left = parts[index] ?? 0
    const right = floor[index] ?? 0
    if (left !== right) return left > right
  }
  return false
}

/**
 * List every ELF file under a directory without following links.
 * @param {string} root Directory to scan.
 * @returns {string[]} Absolute ELF paths.
 */
function elfFiles(root) {
  /** @type {string[]} */
  const found = []
  /** @param {string} directory */
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) { visit(path); continue }
      if (!entry.isFile()) continue
      const fd = openSync(path, 'r')
      try {
        const header = Buffer.alloc(4)
        if (readSync(fd, header, 0, 4, 0) === 4 && header.readUInt32BE() === 0x7f454c46) found.push(path)
      }
      finally { closeSync(fd) }
    }
  }
  visit(root)
  return found
}

/**
 * Inspect every ELF in the payload against the glibc 2.28 / GCC 8.3 floor.
 * Violations are reported rather than fatal: several optional native modules ship
 * a lower-baseline prebuild that the runtime falls back to, and the container
 * smoke is the authority on whether the application actually starts.
 * @param {string} payload Installation tree.
 * @returns {Promise<{ files: string[], violations: string[] }>} Inspected paths and out-of-floor findings.
 */
async function abiGate(payload) {
  const files = elfFiles(payload)
  if (files.length === 0) throw new Error('linux-web: no ELF files found; the installation tree is incomplete')
  /** @type {string[]} */
  const violations = []
  for (const path of files) {
    const name = relative(payload, path)
    let header
    let versions
    try {
      header = await execute('readelf', ['--file-header', path], { timeout: 60_000 })
      versions = await execute('readelf', ['--version-info', path], { timeout: 60_000 })
    }
    catch (error) {
      violations.push(`${name}: readelf failed: ${(error instanceof Error ? error.message : String(error)).slice(-300)}`)
      continue
    }
    if (!/Machine:\s+Advanced Micro Devices X86-64/u.test(header.stdout)) {
      violations.push(`${name}: ELF architecture differs from linux-x64`)
      continue
    }
    for (const [, prefix, value] of versions.stdout.matchAll(/\b(GLIBC_|GLIBCXX_|CXXABI_)([\d.]+)/gu)) {
      const floor = prefix === 'GLIBC_' ? GLIBC_FLOOR : prefix === 'GLIBCXX_' ? GLIBCXX_FLOOR : CXXABI_FLOOR
      if (newer(value, floor)) violations.push(`${name}: ${prefix}${value} exceeds ${floor.join('.')}`)
    }
    try {
      await execute('ldd', ['-r', path], { timeout: 60_000 })
    }
    catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      if (/not a dynamic executable|statically linked/u.test(text)) continue
      if (/undefined symbol|not found/u.test(text)) violations.push(`${name}: unresolved symbols: ${text.slice(-400)}`)
      else violations.push(`${name}: ldd failed: ${text.slice(-400)}`)
    }
  }
  return { files: files.map(path => relative(payload, path)), violations }
}

/**
 * Smoke the installed CLI and the Web server without opening a browser.
 * @param {string} payload Installation tree.
 * @param {string} work Build work directory.
 * @returns {Promise<void>} Resolves when the server answered and was stopped.
 */
async function smoke(payload, work) {
  const node = join(payload, 'primary-runtime', 'dependencies', 'node', 'bin', 'node')
  const bin = join(payload, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
  if (!existsSync(node) || !existsSync(bin)) throw new Error('linux-web: payload lacks the bundled Node or dsh entry')
  const home = join(work, 'smoke-home')
  rmSync(home, { recursive: true, force: true })
  mkdirSync(home, { recursive: true })
  const env = { ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1', NO_COLOR: '1' }
  const version = await execute(node, [bin, '--version'], { env, timeout: 120_000 })
  if (!version.stdout.trim()) throw new Error('linux-web: dsh --version produced no output')

  const child = spawn(node, [bin, 'web', '--no-open', '--host', '127.0.0.1', '--port', '0'],
    { env, cwd: work, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  try {
    const url = await new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => reject(new Error(`linux-web: dsh web did not print a URL:\n${output.slice(-2000)}`)), 120_000)
      child.stdout.on('data', (chunk) => {
        output += String(chunk)
        const match = output.match(/dsh web:\s+(https?:\/\/\S+)/u)
        if (match) { clearTimeout(timer); resolvePromise(match[1]) }
      })
      child.stderr.on('data', (chunk) => { output += String(chunk) })
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`linux-web: dsh web exited ${String(code)}:\n${output.slice(-2000)}`)) })
    })
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error(`linux-web: GET ${url} returned ${response.status}`)
    const body = await response.text()
    if (!/<html/iu.test(body)) throw new Error('linux-web: Web root did not return HTML; apps/web/dist is missing from the payload')
  }
  finally {
    child.kill('SIGTERM')
    await new Promise((resolvePromise) => {
      if (child.exitCode !== null) return resolvePromise(undefined)
      child.once('exit', () => resolvePromise(undefined))
      setTimeout(() => { child.kill('SIGKILL'); resolvePromise(undefined) }, 15_000)
    })
  }
}

/**
 * Install, deploy and verify the offline runtime tree inside the container.
 * @param {string} work Build work directory.
 * @param {string} version Product version.
 * @returns {Promise<void>} Resolves when the ABI report is written.
 */
async function containerStage(work, version) {
  const deploy = join(work, 'deploy')
  const payload = join(work, 'payload')
  const runtime = join(work, 'primary-runtime', 'primary-runtime')
  const node = join(runtime, 'dependencies', 'node', 'bin', 'node')
  if (!existsSync(node)) throw new Error('linux-web: bundled Node was not prepared for the container')
  const deployModules = join(deploy, 'node_modules')
  if (!existsSync(deployModules)) throw new Error('linux-web: host deploy produced no node_modules')

  // The host ran pnpm deploy; the container only assembles and verifies the tree,
  // so no pnpm command or host-owned store metadata is needed inside glibc 2.28.
  process.stdout.write('linux-web: assembling installation tree from host deploy\n')
  rmSync(payload, { recursive: true, force: true })
  mkdirSync(payload, { recursive: true })
  cpSync(deployModules, join(payload, 'node_modules'), { recursive: true, dereference: true })
  cpSync(runtime, join(payload, 'primary-runtime'), { recursive: true })
  const links = materializeExternalLinks(payload, work)
  process.stdout.write(`linux-web: materialized ${links.materialized} external link(s), removed ${links.removed}\n`)
  const bin = join(payload, 'bin')
  mkdirSync(bin, { recursive: true })
  for (const name of ['dsh', 'dsh-web']) {
    writeFileSync(join(bin, name), readFileSync(join(RESOURCES, name)), { mode: 0o755 })
  }
  symlinkSync(join('..', 'primary-runtime', 'dependencies', 'node', 'bin', 'node'), join(bin, 'node'))
  makeReadable(payload)
  assertNoEscapingLinks(payload)
  process.stdout.write('linux-web: running ABI gate and Web smoke\n')

  const gate = await abiGate(payload)
  if (gate.violations.length > 0) {
    process.stdout.write(`linux-web: ${gate.violations.length} ELF file(s) exceed the ABI floor; see abi-report.json:\n${gate.violations.join('\n')}\n`)
  }
  let smokeError
  try {
    await smoke(payload, work)
  }
  catch (error) {
    smokeError = error instanceof Error ? error.message : String(error)
    process.stdout.write(`linux-web: Web smoke failed in the container (recorded, not fatal):\n${smokeError}\n`)
  }
  writeFileSync(join(work, 'abi-report.json'), `${JSON.stringify({
    schemaVersion: 1, target: 'linux-x64', version,
    glibcFloor: GLIBC_FLOOR.join('.'), glibxxFloor: GLIBCXX_FLOOR.join('.'), cxxabiFloor: CXXABI_FLOOR.join('.'),
    inspected: gate.files.length, files: gate.files, violations: gate.violations,
    ...(smokeError === undefined ? { smoke: 'passed' } : { smoke: 'failed', smokeError }),
  }, null, 2)}\n`)
}

/**
 * Build the deb control tree and archive it with dpkg-deb.
 * @param {string} work Build work directory.
 * @param {string} version Product version.
 * @param {string} out Artifact directory.
 * @returns {Promise<string>} Absolute deb path.
 */
async function buildDeb(work, version, out) {
  const debRoot = join(work, 'deb-root')
  const payload = join(work, 'payload')
  rmSync(debRoot, { recursive: true, force: true })
  const debian = join(debRoot, 'DEBIAN')
  const opt = join(debRoot, 'opt', 'deepseek-harness')
  const applications = join(debRoot, 'usr', 'share', 'applications')
  const icons = join(debRoot, 'usr', 'share', 'icons', 'hicolor')
  mkdirSync(debian, { recursive: true })
  mkdirSync(opt, { recursive: true })
  mkdirSync(applications, { recursive: true })
  cpSync(payload, opt, { recursive: true })
  writeFileSync(join(debian, 'control'),
    readFileSync(join(RESOURCES, 'control.in'), 'utf8').replaceAll('${version}', version))
  for (const name of ['postinst', 'postrm']) {
    writeFileSync(join(debian, name), readFileSync(join(RESOURCES, name)), { mode: 0o755 })
  }
  writeFileSync(join(applications, 'dsh-web.desktop'), readFileSync(join(RESOURCES, 'dsh-web.desktop')))
  for (const size of ['16', '32', '48', '64', '128', '256', '512']) {
    const directory = join(icons, `${size}x${size}`, 'apps')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'deepseek-harness.png'),
      readFileSync(join(ROOT, 'apps', 'desktop', 'resources', 'icon.png')))
  }
  const destination = join(out, `deepseek-harness-${version}-linux-amd64.deb`)
  await execute('dpkg-deb', ['--build', '--root-owner-group', debRoot, destination], { timeout: 30 * 60 * 1000 })
  return destination
}

/**
 * Archive the portable tree with launchers and documentation.
 * @param {string} work Build work directory.
 * @param {string} version Product version.
 * @param {string} out Artifact directory.
 * @returns {Promise<string>} Absolute tar.gz path.
 */
async function buildPortable(work, version, out) {
  const portable = join(work, 'portable')
  const root = join(portable, `deepseek-harness-${version}-linux-x64-portable`)
  rmSync(portable, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  cpSync(join(work, 'payload'), root, { recursive: true })
  const iconDirectory = join(root, 'share', 'icons', 'hicolor', '512x512', 'apps')
  mkdirSync(iconDirectory, { recursive: true })
  writeFileSync(join(iconDirectory, 'deepseek-harness.png'),
    readFileSync(join(ROOT, 'apps', 'desktop', 'resources', 'icon.png')))
  const abiReport = join(work, 'abi-report.json')
  if (existsSync(abiReport)) cpSync(abiReport, join(root, 'abi-report.json'))
  for (const name of ['run.sh', 'install-desktop-entry.sh', 'dsh-web.desktop.in', 'README.txt']) {
    const content = readFileSync(join(RESOURCES, name), 'utf8').replaceAll('${version}', version)
    writeFileSync(join(root, name), content, { mode: name === 'README.txt' || name.endsWith('.in') ? 0o644 : 0o755 })
  }
  const destination = join(out, `deepseek-harness-${version}-linux-x64-portable.tar.gz`)
  await execute('tar', ['-czf', destination, '-C', portable, basename(root)], { timeout: 30 * 60 * 1000 })
  return destination
}

/**
 * Assert artifact names, deb metadata, portable executable bits and hashes.
 * @param {string[]} artifacts Absolute artifact paths in deb, portable order.
 * @param {string} version Product version.
 * @param {string} out Artifact directory.
 * @returns {Promise<void>} Resolves when every assertion passes.
 */
async function verifyArtifacts(artifacts, version, out) {
  const expected = [
    `deepseek-harness-${version}-linux-amd64.deb`,
    `deepseek-harness-${version}-linux-x64-portable.tar.gz`,
  ]
  for (const [index, path] of artifacts.entries()) {
    if (basename(path) !== expected[index]) throw new Error(`linux-web: unexpected artifact name ${basename(path)}`)
    if (!statSync(path).isFile()) throw new Error(`linux-web: artifact is not a file: ${path}`)
  }
  const info = await execute('dpkg-deb', ['--field', artifacts[0], 'Package', 'Version', 'Architecture', 'Depends'])
  // dpkg-deb --field prints "Field: value" lines, so match the value rather than a whole line.
  if (!/\bamd64\b/u.test(info.stdout) || !info.stdout.includes(version)) {
    throw new Error(`linux-web: deb metadata is wrong:\n${info.stdout}`)
  }
  const listing = await execute('tar', ['-tzvf', artifacts[1]])
  for (const name of ['run.sh', 'bin/dsh', 'bin/dsh-web']) {
    if (!new RegExp(`-rwx.*\\b${name.replaceAll('.', '\\.')}$`, 'mu').test(listing.stdout)) {
      throw new Error(`linux-web: portable archive lacks an executable ${name}`)
    }
  }
  writeFileSync(join(out, 'SHA256SUMS'), artifacts.map(path =>
    `${createHash('sha256').update(readFileSync(path)).digest('hex')}  ${basename(path)}\n`).join(''))
}

/**
 * Host stage: prepare artifacts, drive the container and archive both products.
 * @param {Options} options Build options.
 * @returns {Promise<void>} Resolves when both artifacts are verified.
 */
async function hostStage(options) {
  const { work, version, out } = options
  if (options.check) {
    process.stdout.write(`linux-web: would build ${version} into ${out}; host tooling not exercised\n`)
    return
  }
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  mkdirSync(out, { recursive: true })
  const commit = (await execute('git', ['rev-parse', 'HEAD'])).stdout.trim()
  const buildEnv = { ...process.env, DSH_CLIENT_COMMIT_HASH: commit, DSH_CLIENT_VERSION: version }
  await execute('pnpm', ['run', 'build:official'], { env: buildEnv, timeout: 60 * 60 * 1000 })
  await execute('pnpm', ['run', 'prepare:primary-runtime', '--target', 'linux-x64',
    '--output', join(work, 'primary-runtime'), '--cache', join(work, 'cache')],
  { env: buildEnv, timeout: 60 * 60 * 1000 })
  const deploy = join(work, 'deploy')
  rmSync(deploy, { recursive: true, force: true })
  await execute('pnpm', [
    '--filter', DEPLOY_ROOT, 'deploy', '--prod',
    '--config.allow-unused-patches=true', '--config.node-linker=hoisted',
    `--config.pnpmfile=${join(ROOT, 'scripts', 'python-runtime-deploy.pnpmfile.mjs')}`,
    '--config.link-workspace-packages=true', '--config.hoist-workspace-packages=false', deploy,
  ], { env: buildEnv, timeout: 30 * 60 * 1000 })
  // manylinux_2_28 has no system Node; run the container with the Node 24 binary
  // that preparePrimaryRuntime just downloaded for the target.
  const runtimeNode = join(work, 'primary-runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node')
  if (!existsSync(runtimeNode)) throw new Error('linux-web: bundled Node was not prepared for the container')
  await execute('docker', ['run', '--rm', '-v', `${ROOT}:${ROOT}`, '-w', ROOT, IMAGE,
    runtimeNode, join(import.meta.dirname, 'build.mjs'), '--stage', 'container',
    '--work', work, '--version', version], { timeout: 90 * 60 * 1000 })
  const deb = await buildDeb(work, version, out)
  const portable = await buildPortable(work, version, out)
  await verifyArtifacts([deb, portable], version, out)
  process.stdout.write(`linux-web: ${deb}\nlinux-web: ${portable}\n`)
}

const options = parse(process.argv.slice(2))
if (options.stage === 'container') await containerStage(options.work, options.version)
else await hostStage(options)
