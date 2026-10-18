/** Cleanup never waits for readers: busy applications retry on the next tick.
 * A bounded deletion batch exclusively pauses new API/reference operations.
 * Runtime disables cleanup in cluster mode; this gate is process-local.
 */
export class ImageReferenceGate {
  private readers = 0
  private writing = false
  private waiters: Array<() => void> = []

  async enter(): Promise<() => void> {
    if (this.writing) await new Promise<void>(resolve => this.waiters.push(resolve))
    else this.readers++
    let released = false
    return () => { if (!released) { released = true; this.readers-- } }
  }

  tryCleanup(): (() => void) | undefined {
    if (this.readers || this.writing) return
    this.writing = true
    let released = false
    return () => {
      if (released) return
      released = true
      this.writing = false
      const waiting = this.waiters.splice(0)
      // Reserve readers before waking them: the next batch cannot jump ahead.
      this.readers += waiting.length
      for (const wake of waiting) wake()
    }
  }

  async reference<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.enter()
    try { return await fn() } finally { release() }
  }
}

export const imageReferenceGate = new ImageReferenceGate()
