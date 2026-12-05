/** The ABI gate must accept UOS 20 1070 symbols and reject injected higher versions. */
import { describe, expect, it } from 'vitest'
import { CXXABI_FLOOR, GLIBCXX_FLOOR, GLIBC_FLOOR, newer, symbolViolations } from './abi-gate.mjs'

describe('Linux desktop ABI floor', () => {
  it('accepts the glibc 2.28 / GCC 8.3 symbol versions', () => {
    expect(symbolViolations('  0x0010:   Name: GLIBC_2.28  flags: none\n'
      + '  0x0020:   Name: GLIBCXX_3.4.25  flags: none\n'
      + '  0x0030:   Name: CXXABI_1.3.11  flags: none')).toEqual([])
  })

  it('rejects injected higher symbol versions', () => {
    expect(symbolViolations('Name: GLIBC_2.32')).toEqual(['GLIBC_2.32 exceeds 2.28'])
    expect(symbolViolations('Name: GLIBCXX_3.4.30')).toEqual(['GLIBCXX_3.4.30 exceeds 3.4.25'])
    expect(symbolViolations('Name: CXXABI_1.3.13')).toEqual(['CXXABI_1.3.13 exceeds 1.3.11'])
  })

  it('compares dotted versions component-wise', () => {
    expect(newer('2.28', GLIBC_FLOOR)).toBe(false)
    expect(newer('2.29', GLIBC_FLOOR)).toBe(true)
    expect(newer('3.4.25', GLIBCXX_FLOOR)).toBe(false)
    expect(newer('1.3.11', CXXABI_FLOOR)).toBe(false)
    expect(newer('1.3.12', CXXABI_FLOOR)).toBe(true)
  })
})
