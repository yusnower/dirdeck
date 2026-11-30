import { describe, expect, it } from 'vitest';
import {
  OUTPUT_FLUSH_HIGH_WATER_BYTES,
  createOutputWriter,
  decodeBase64Chunk,
  estimateDecodedByteLength,
} from '../terminal-output';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

function concat(writes: Uint8Array[]): Uint8Array {
  const total = writes.reduce((sum, part) => sum + part.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of writes) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return merged;
}

/**
 * A writer with a manually controlled scheduler: the scheduled flush is
 * captured and only runs when the test fires it.
 */
function createHarness(options: { write?: (bytes: Uint8Array) => void } = {}) {
  const writes: Uint8Array[] = [];
  let trigger: (() => void) | null = null;
  const writer = createOutputWriter({
    write: options.write ?? ((bytes) => writes.push(bytes)),
    requestFlush: (flush) => {
      trigger = () => {
        trigger = null;
        flush();
      };
      return () => {
        trigger = null;
      };
    },
  });
  return {
    writer,
    writes,
    hasPendingFlush: () => trigger !== null,
    fire: () => {
      const run = trigger;
      expect(run, 'a flush should be scheduled').toBeTruthy();
      run?.();
    },
  };
}

describe('decodeBase64Chunk', () => {
  it('decodes ascii payloads byte-exactly', () => {
    const decoded = decodeBase64Chunk(btoa('hello'));
    expect(decoded).not.toBeNull();
    expect(new TextDecoder().decode(decoded!)).toBe('hello');
  });

  it('decodes multi-byte UTF-8 payloads byte-exactly', () => {
    const original = new TextEncoder().encode('你好，世界 🌍 — café');
    const decoded = decodeBase64Chunk(bytesToBase64(original));
    expect(decoded).not.toBeNull();
    expect(Array.from(decoded!)).toEqual(Array.from(original));
  });

  it('returns an empty array for an empty payload', () => {
    const decoded = decodeBase64Chunk('');
    expect(decoded).not.toBeNull();
    expect(decoded!.byteLength).toBe(0);
  });

  it('returns null for malformed payloads instead of throwing', () => {
    expect(decodeBase64Chunk('!!!!')).toBeNull();
    expect(decodeBase64Chunk('a')).toBeNull();
    expect(decodeBase64Chunk('aGk= trailing')).toBeNull();
  });
});

describe('estimateDecodedByteLength', () => {
  it('estimates padded payloads exactly', () => {
    expect(estimateDecodedByteLength('aGVsbG8=')).toBe(5);
    expect(estimateDecodedByteLength('aGk=')).toBe(2);
    expect(estimateDecodedByteLength('AA==')).toBe(1);
  });

  it('estimates unpadded payloads of well-formed length exactly', () => {
    expect(estimateDecodedByteLength('AAAA')).toBe(3);
    expect(estimateDecodedByteLength('AAAABBBBCCCC')).toBe(9);
  });

  it('gives up conservatively on malformed lengths', () => {
    expect(estimateDecodedByteLength('')).toBe(0);
    expect(estimateDecodedByteLength('a')).toBe(0);
    expect(estimateDecodedByteLength('abc')).toBe(0);
  });
});

describe('createOutputWriter', () => {
  it('coalesces every chunk queued before the flush into one ordered write', () => {
    const { writer, writes, fire, hasPendingFlush } = createHarness();

    writer.push(new TextEncoder().encode('he'));
    writer.push(new TextEncoder().encode('llo'));
    writer.push(new TextEncoder().encode('!'));
    expect(writes).toHaveLength(0);
    expect(writer.pendingBytes).toBe(6);
    expect(hasPendingFlush()).toBe(true);

    fire();

    expect(writes).toHaveLength(1);
    expect(new TextDecoder().decode(concat(writes))).toBe('hello!');
    expect(writer.pendingBytes).toBe(0);
    expect(hasPendingFlush()).toBe(false);
  });

  it('rejoins UTF-8 sequences split across chunk boundaries', () => {
    const { writer, writes, fire } = createHarness();
    const original = new TextEncoder().encode('你好x');

    writer.push(original.slice(0, 2));
    writer.push(original.slice(2, 5));
    writer.push(original.slice(5));
    fire();

    expect(writes).toHaveLength(1);
    expect(new TextDecoder().decode(concat(writes))).toBe('你好x');
  });

  it('flushes large batches immediately without waiting for the schedule', () => {
    const { writer, writes, hasPendingFlush } = createHarness();

    writer.push(new Uint8Array(OUTPUT_FLUSH_HIGH_WATER_BYTES));

    expect(writes).toHaveLength(1);
    expect(writes[0].byteLength).toBe(OUTPUT_FLUSH_HIGH_WATER_BYTES);
    expect(writer.pendingBytes).toBe(0);
    expect(hasPendingFlush()).toBe(false);
  });

  it('flushes as soon as the queue crosses the high-water mark', () => {
    const { writer, writes, hasPendingFlush } = createHarness();
    const chunk = new Uint8Array(40 * 1024);

    writer.push(chunk);
    expect(writes).toHaveLength(0);
    expect(hasPendingFlush()).toBe(true);

    writer.push(chunk);
    expect(writes).toHaveLength(1);
    expect(writes[0].byteLength).toBe(80 * 1024);
    expect(hasPendingFlush()).toBe(false);
  });

  it('flush() writes the queue now and cancels the pending frame', () => {
    const { writer, writes, hasPendingFlush } = createHarness();

    writer.push(new TextEncoder().encode('queued'));
    expect(hasPendingFlush()).toBe(true);
    writer.flush();

    expect(writes).toHaveLength(1);
    expect(hasPendingFlush()).toBe(false);
    expect(writer.pendingBytes).toBe(0);
    writer.flush();
    expect(writes).toHaveLength(1);
  });

  it('dispose drops the queue, cancels the frame, and ignores later pushes', () => {
    const { writer, writes, hasPendingFlush } = createHarness();

    writer.push(new TextEncoder().encode('orphan'));
    writer.dispose();

    expect(writes).toHaveLength(0);
    expect(hasPendingFlush()).toBe(false);
    expect(writer.pendingBytes).toBe(0);

    writer.push(new TextEncoder().encode('after dispose'));
    expect(writes).toHaveLength(0);
  });

  it('ignores empty pushes', () => {
    const { writer, writes, hasPendingFlush } = createHarness();
    writer.push(new Uint8Array(0));
    expect(writes).toHaveLength(0);
    expect(hasPendingFlush()).toBe(false);
  });

  it('survives a throwing sink and keeps writing later batches', () => {
    let calls = 0;
    const { writer, writes, fire } = createHarness({
      write: (bytes) => {
        calls += 1;
        if (calls === 1) throw new Error('xterm rejected the write');
        writes.push(bytes);
      },
    });

    writer.push(new TextEncoder().encode('lost'));
    fire();
    writer.push(new TextEncoder().encode('kept'));
    fire();

    expect(writes).toHaveLength(1);
    expect(new TextDecoder().decode(writes[0])).toBe('kept');
  });

  it('handles a push that arrives from inside the sink', () => {
    const writes: Uint8Array[] = [];
    let reentrant = false;
    const triggers: Array<() => void> = [];
    const writer = createOutputWriter({
      write: (bytes) => {
        writes.push(bytes);
        if (!reentrant) {
          reentrant = true;
          writer.push(new TextEncoder().encode('second'));
        }
      },
      requestFlush: (flush) => {
        triggers.push(flush);
        return () => {
          triggers.length = 0;
        };
      },
    });

    writer.push(new TextEncoder().encode('first'));
    expect(triggers).toHaveLength(1);
    triggers.shift()?.();
    expect(writes.map((part) => new TextDecoder().decode(part))).toEqual(['first']);
    expect(triggers).toHaveLength(1);
    triggers.shift()?.();
    expect(writes.map((part) => new TextDecoder().decode(part))).toEqual(['first', 'second']);
  });

  it('preserves order and total bytes across a high-load burst', () => {
    const { writer, writes, fire } = createHarness();
    const expectedParts: Uint8Array[] = [];
    for (let index = 0; index < 500; index += 1) {
      const size = (index % 7) + 1;
      const part = new Uint8Array(size).fill(index % 256);
      expectedParts.push(part);
      writer.push(part);
    }

    fire();

    expect(writes).toHaveLength(1);
    expect(concat(writes)).toEqual(concat(expectedParts));
  });

  it('preserves order across many alternating push and flush rounds', () => {
    const { writer, writes, fire } = createHarness();
    const encoder = new TextEncoder();
    const expectedParts: Uint8Array[] = [];
    for (let round = 0; round < 200; round += 1) {
      const part = encoder.encode(`round-${round};`);
      expectedParts.push(part);
      writer.push(part);
      fire();
    }

    expect(writes).toHaveLength(200);
    expect(concat(writes)).toEqual(concat(expectedParts));
  });
});
