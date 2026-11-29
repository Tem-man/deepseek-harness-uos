#!/usr/bin/env node
/** Resolve the Linux Web distribution version for one manual workflow run. */

import { appendFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { desktopCiVersion } from '../../apps/desktop/scripts/desktop-ci-version.mjs'

const root = resolve(import.meta.dirname, '..', '..')
const productVersion = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version
const version = desktopCiVersion(process.env, productVersion)
process.stdout.write(`linux-web: publishing ${version}\n`)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`)
