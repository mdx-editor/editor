import { describe, expect, it, vi } from 'vite-plus/test'
import { runInterruptCleanup } from '../../scripts/package-consumer-utils.mjs'

describe('package consumer interrupt cleanup', () => {
  it('runs resource cleanup after process-stop failures and reports every failure', async () => {
    const stopFailure = new Error('stop failed')
    const cleanupFailure = new Error('cleanup failed')
    const cleanup = vi.fn(() => Promise.reject(cleanupFailure))
    const stop = vi.fn((process: string) => (process === 'failing' ? Promise.reject(stopFailure) : Promise.resolve()))

    await expect(runInterruptCleanup(new Set(['failing', 'stopped']), cleanup, stop)).rejects.toEqual(
      expect.objectContaining({ errors: [stopFailure, cleanupFailure] })
    )
    expect(stop).toHaveBeenCalledTimes(2)
    expect(cleanup).toHaveBeenCalledOnce()
  })
})
