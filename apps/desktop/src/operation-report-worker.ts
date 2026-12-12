/** Isolated auxiliary-report I/O; the shell owns termination and observes worker exit. */
import { parentPort, workerData } from 'node:worker_threads'
import { z } from 'zod'
import { appendOperationReport } from './operation-report.ts'

const positive = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const input = z.object({
  reportPath: z.string(),
  directory: z.string(),
  limits: z.object({
    bytes: positive,
    recordBytes: positive,
    records: positive,
    outputBytes: positive,
  }),
  journal: z.object({
    dropped: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    repairedSegments: z.number().int().nonnegative(),
    queuedBytes: z.number().int().nonnegative(),
    disabled: z.boolean(),
  }).nullable(),
}).parse(workerData)

const cancellation = new AbortController()
const cancel = (message: unknown): void => {
  if (message === 'cancel') cancellation.abort()
}
parentPort?.on('message', cancel)
/**
 * Collect the history and answer the parent. The Electron 22 line bundles this Worker as
 * CommonJS, which cannot carry top-level await, so the collection starts from an ordinary call.
 * A rejection stays unhandled, which the Worker reports as an error the way a rejected module
 * evaluation did.
 */
async function collect(): Promise<void> {
  try {
    const appended = await appendOperationReport(input.reportPath, input.directory, input.limits, cancellation.signal, input.journal)
    parentPort?.postMessage(appended)
  } finally {
    parentPort?.off('message', cancel)
    parentPort?.close()
  }
}
void collect()
