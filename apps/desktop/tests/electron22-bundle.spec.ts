import { describe, expect, it } from 'vitest'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'
import { ELECTRON22_MAIN, ELECTRON22_WORKER, electron22BundleOptions } from '../scripts/desktop-electron22-bundles.mjs'

describe('Electron 22 bundles', () => {
  it('builds the CommonJS bundles the Linux package maps into the application', () => {
    const options = electron22BundleOptions()
    expect(options.format).toEqual(['cjs'])
    expect(options.target).toBe('node16')
    expect(options.outExtensions()).toEqual({ js: '.js' })
    const linux = createElectronBuilderConfig({ DSH_DESKTOP_APP_ID: 'com.example.installer' }, 'linux', 'x64')
    expect(linux.files).toContainEqual({
      from: options.outDir,
      to: 'lib',
      filter: [ELECTRON22_MAIN.name, ELECTRON22_WORKER.name],
    })
    expect(linux.extraMetadata).toHaveProperty('type', 'commonjs')
  })
})
