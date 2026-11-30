/**
 * Output pipeline helpers for the integrated terminal.
 *
 * The backend pty reader emits base64 chunks on `terminal://output`. Bulk
 * output arrives as 64 KiB reads, but interactive programs emit many small
 * chunks per frame; paying one xterm parse cycle per chunk is what makes the
 * terminal jank and delays keystrokes. The writer below coalesces everything
 * queued within one scheduling window into a single ordered `term.write`.
 */

/**
 * Batches this large (or larger) flush immediately instead of waiting for the
 * next scheduled frame. Matches the backend read size, so bulk output keeps
 * its throughput and acknowledgement timing.
 */
export const OUTPUT_FLUSH_HIGH_WATER_BYTES = 64 * 1024;

/** Decode one base64 payload from the backend pty reader into raw bytes. */
export function decodeBase64Chunk(data: string): Uint8Array | null {
  try {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * The byte length `atob(data)` would yield, best-effort. Only used when a
 * payload failed to decode: acknowledging the estimate keeps the backend
 * flow-control window balanced so one corrupt chunk cannot stall the session.
 * Well-formed base64 lengths estimate exactly.
 */
export function estimateDecodedByteLength(data: string): number {
  const length = data.length;
  if (length === 0 || length % 4 !== 0) return 0;
  let padding = 0;
  if (data.endsWith('==')) padding = 2;
  else if (data.endsWith('=')) padding = 1;
  return (length / 4) * 3 - padding;
}

export interface OutputWriter {
  /** Queue decoded bytes; they reach the sink in arrival order, batched. */
  push(bytes: Uint8Array): void;
  /** Hand every queued byte to the sink now, without waiting for the schedule. */
  flush(): void;
  /** Drop the queue and cancel the scheduled flush. */
  dispose(): void;
  /** Bytes queued but not yet handed to the sink. */
  readonly pendingBytes: number;
}

/**
 * Coalesce queued chunks into one write per scheduled flush. `requestFlush`
 * is given the flush callback and returns its cancellation; the TerminalView
 * schedules an animation frame with a timer fallback so output keeps flowing
 * while rAF is starved (occluded window, hidden tab).
 */
export function createOutputWriter(options: {
  write: (bytes: Uint8Array) => void;
  requestFlush: (flush: () => void) => () => void;
}): OutputWriter {
  const { write, requestFlush } = options;
  let queue: Uint8Array[] = [];
  let queuedBytes = 0;
  let cancelScheduled: (() => void) | undefined;
  let disposed = false;

  const flush = () => {
    if (cancelScheduled) {
      cancelScheduled();
      cancelScheduled = undefined;
    }
    if (disposed || queuedBytes === 0) {
      queue = [];
      queuedBytes = 0;
      return;
    }
    const parts = queue;
    queue = [];
    const total = queuedBytes;
    queuedBytes = 0;
    let merged: Uint8Array;
    if (parts.length === 1) {
      merged = parts[0];
    } else {
      merged = new Uint8Array(total);
      let offset = 0;
      for (const part of parts) {
        merged.set(part, offset);
        offset += part.byteLength;
      }
    }
    // A throwing sink must not wedge the pipeline; the sink accounts for the
    // bytes even when it cannot take them, so the session continues.
    try {
      write(merged);
    } catch {
      // Nothing displayable remains for this batch.
    }
  };

  const scheduleFlush = () => {
    let cancelled = false;
    const cancel = requestFlush(() => {
      if (cancelled) return;
      cancelled = true;
      cancelScheduled = undefined;
      flush();
    });
    cancelScheduled = () => {
      if (cancelled) return;
      cancelled = true;
      cancel();
    };
  };

  return {
    push(bytes: Uint8Array) {
      if (disposed || bytes.byteLength === 0) return;
      queue.push(bytes);
      queuedBytes += bytes.byteLength;
      if (queuedBytes >= OUTPUT_FLUSH_HIGH_WATER_BYTES) {
        flush();
      } else if (!cancelScheduled) {
        scheduleFlush();
      }
    },
    flush,
    dispose() {
      disposed = true;
      queue = [];
      queuedBytes = 0;
      if (cancelScheduled) {
        cancelScheduled();
        cancelScheduled = undefined;
      }
    },
    get pendingBytes() {
      return queuedBytes;
    },
  };
}
