import type { ChildProcess } from 'node:child_process'

export function runInterruptCleanup<Process>(
  processes: Iterable<Process>,
  cleanup: () => void | Promise<void>,
  stop: (process: Process) => void | Promise<void>
): Promise<void>
export function runInterruptCleanup(processes: Iterable<ChildProcess>, cleanup: () => void | Promise<void>): Promise<void>
