/** The Linux desktop packaging workflow has its own dispatch form and source validation. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { expect, it } from 'vitest'

it('registers the Linux desktop form and validates its selected source', () => {
  const workflow = yaml.load(readFileSync(resolve(import.meta.dirname, '../.github/workflows/linux-desktop-package.yml'), 'utf8')) as {
    on: { workflow_dispatch: { inputs: Record<string, unknown> } }
    jobs: { package: { steps: Array<{ name?: string; run?: string }> } }
  }
  expect(Object.keys(workflow.on.workflow_dispatch.inputs)).toEqual([
    'source_ref', 'preset', 'version_mode', 'build_version', 'compression_level', 'portable',
  ])
  const validation = workflow.jobs.package.steps.find(step => step.name === 'Validate selected source')
  expect(validation?.run).toContain('Unknown packaging preset')
  expect(validation?.run).toContain('Production source must be master or dsh-v*')
  expect(workflow.jobs.package.steps.some(step => step.run?.includes('linux-desktop-distribution/build.mjs'))).toBe(true)
})
