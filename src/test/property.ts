import { cleanup } from '@testing-library/react'
import * as fc from 'fast-check'

export const propertyOptions = {
  plugins: [fc.afterEach(cleanup)],
  seed: Number(process.env.FC_SEED ?? 471),
  numRuns: Number(process.env.FC_NUM_RUNS ?? 32)
}

// Larger local runs need more time without changing the timeout for unrelated tests.
export const propertyTestOptions = { timeout: Math.max(5000, propertyOptions.numRuns * 100) }
