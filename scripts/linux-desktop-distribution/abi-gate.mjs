/** ELF ABI floor enforcement for the Linux x86_64 desktop payload. */

import { execFile } from 'node:child_process'
import { closeSync, openSync, readSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)

/**
 * Symbol-version dumps of an Electron or Node binary far exceed the 1 MiB
 * `execFile` default; truncating them would hide real floor violations.
 */
const EXEC_MAX_BUFFER = 256 * 1024 * 1024

/** Maximum symbol versions accepted by UOS 20 1070 (Debian 10 / glibc 2.28 / GCC 8.3). */
export const GLIBC_FLOOR = [2, 28]
export const GLIBCXX_FLOOR = [3, 4, 25]
export const CXXABI_FLOOR = [1, 3, 11]

/**
 * Compare a dotted symbol version against a floor.
 * @param {string} value Dotted version such as 2.34.
 * @param {number[]} floor Maximum accepted version.
 * @returns {boolean} True when the value exceeds the floor.
 */
export function newer(value, floor) {
  const parts = value.split('.').map(Number)
  for (let index = 0; index < Math.max(parts.length, floor.length); index++) {
    const left = parts[index] ?? 0
    const right = floor[index] ?? 0
    if (left !== right) return left > right
  }
  return false
}

/**
 * Extract out-of-floor symbol versions from `readelf --version-info` output.
 * @param {string} stdout Output of one ELF inspection.
 * @returns {string[]} Rejected symbol requirements.
 */
export function symbolViolations(stdout) {
  /** @type {string[]} */
  const found = []
  for (const [, prefix, value] of stdout.matchAll(/\b(GLIBC_|GLIBCXX_|CXXABI_)([\d.]+)/gu)) {
    const floor = prefix === 'GLIBC_' ? GLIBC_FLOOR : prefix === 'GLIBCXX_' ? GLIBCXX_FLOOR : CXXABI_FLOOR
    if (newer(value, floor)) found.push(`${prefix}${value} exceeds ${floor.join('.')}`)
  }
  return found
}

/**
 * List every ELF file under a directory without following symbolic links.
 * @param {string} root Directory to scan.
 * @returns {string[]} Absolute ELF paths.
 */
export function elfFiles(root) {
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
 * Optional native modules ship a lower-baseline fallback, so findings are
 * reported rather than fatal; `--strict-abi` makes them fatal.
 * @param {string} payload Unpacked Electron application tree.
 * @returns {Promise<{ files: string[], violations: string[] }>} Inspected paths and findings.
 */
export async function abiGate(payload) {
  const files = elfFiles(payload)
  if (files.length === 0) throw new Error('linux desktop: no ELF files found; the application tree is incomplete')
  /** @type {string[]} */
  const violations = []
  for (const path of files) {
    const name = relative(payload, path)
    let header
    let versions
    try {
      header = await execute('readelf', ['--file-header', path], { timeout: 60_000, maxBuffer: EXEC_MAX_BUFFER })
      versions = await execute('readelf', ['--version-info', path], { timeout: 60_000, maxBuffer: EXEC_MAX_BUFFER })
    }
    catch (error) {
      violations.push(`${name}: readelf failed: ${(error instanceof Error ? error.message : String(error)).slice(-300)}`)
      continue
    }
    if (!/Machine:\s+Advanced Micro Devices X86-64/u.test(header.stdout)) {
      violations.push(`${name}: ELF architecture differs from linux-x64`)
      continue
    }
    for (const finding of symbolViolations(versions.stdout)) violations.push(`${name}: ${finding}`)
    try {
      await execute('ldd', ['-r', path], { timeout: 60_000, maxBuffer: EXEC_MAX_BUFFER })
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
