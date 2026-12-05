/** Type declarations for the Linux desktop ABI gate. */

export const GLIBC_FLOOR: number[]
export const GLIBCXX_FLOOR: number[]
export const CXXABI_FLOOR: number[]

export function newer(value: string, floor: readonly number[]): boolean
export function symbolViolations(stdout: string): string[]
export function elfFiles(root: string): string[]
export function abiGate(payload: string): Promise<{ files: string[], violations: string[] }>
