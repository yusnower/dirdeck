import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTerminalInput } from '../terminal-input';
afterEach(() => vi.useRealTimers());

/** Deterministic PRNG so stress runs are reproducible. */
function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomPiece(rng: () => number): string {
  const roll = rng();
  if (roll < 0.45) {
    // Fast typing: 1-6 lowercase letters per keystroke burst.
    const length = 1 + Math.floor(rng() * 6);
    let text = '';
    for (let i = 0; i < length; i += 1) text += String.fromCharCode(97 + Math.floor(rng() * 26));
    return text;
  }
  if (roll < 0.55) return '\r';
  if (roll < 0.6) return '\x03';
  if (roll < 0.66) return '\x1b';
  if (roll < 0.72) return '\x1b[' + 'ABCD'[Math.floor(rng() * 4)];
  if (roll < 0.8) {
    // IME-composed CJK text arrives as committed glyph runs.
    const glyphs = '你好世界中文输入目录文件提交快捷键粘贴终端';
    const length = 1 + Math.floor(rng() * 4);
    let text = '';
    for (let i = 0; i < length; i += 1) text += glyphs[Math.floor(rng() * glyphs.length)];
    return text;
  }
  if (roll < 0.86) return '😀🎉🚀';
  if (roll < 0.95) return 'copy-'.repeat(20 + Math.floor(rng() * 120));
  // A large paste crossing the 16 KiB chunk cut, with an emoji parked right on
  // the boundary so a naive length-based split would tear a surrogate pair.
  return (
    'x'.repeat(16380 + Math.floor(rng() * 8)) + '😀' + 'y'.repeat(100 + Math.floor(rng() * 400))
  );
}

function expectWellFormedChunks(chunks: string[]) {
  for (const chunk of chunks) {
    expect(chunk.length).toBeLessThanOrEqual(16384);
    // A torn surrogate pair would fail this round trip (lone halves encode to U+FFFD).
    expect(new TextDecoder().decode(new TextEncoder().encode(chunk))).toBe(chunk);
  }
}

async function drainWriteChain(inflight: () => number) {
  // The pump's promise chain is entirely microtask-driven, so a single
  // macrotask yield guarantees it ran to completion before we assert.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(inflight()).toBe(0);
}
describe('ordered terminal input', () => {
  it('buffers startup input and keeps one IPC write in flight', async () => {
    let finish!: () => void;
    const send = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(undefined);
    const input = createTerminalInput(send);
    input.write('first\r');
    expect(send).not.toHaveBeenCalled();
    input.start();
    input.write('second\r');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith('first\r');
    finish();
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send).toHaveBeenLastCalledWith('second\r');
    input.dispose();
  });
  it('batches typing but sends control keys immediately', async () => {
    vi.useFakeTimers();
    const send = vi.fn().mockResolvedValue(undefined);
    const input = createTerminalInput(send);
    input.start();
    input.write('l');
    input.write('s');
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(4);
    expect(send).toHaveBeenLastCalledWith('ls');
    input.write('\x03');
    expect(send).toHaveBeenLastCalledWith('\x03');
    input.dispose();
  });
  it('chunks large pastes without corrupting Unicode', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const input = createTerminalInput(send);
    const paste = 'x'.repeat(16383) + '😀'.repeat(20000);
    input.start();
    input.write(paste);
    await vi.waitFor(() => expect(send.mock.calls.map(([chunk]) => chunk).join('')).toBe(paste));
    for (const [chunk] of send.mock.calls) {
      expect(chunk.length).toBeLessThanOrEqual(16384);
      expect(new TextDecoder().decode(new TextEncoder().encode(chunk))).toBe(chunk);
    }
    input.dispose();
  });
  it('drops unsent input on close', () => {
    vi.useFakeTimers();
    const send = vi.fn().mockResolvedValue(undefined);
    const input = createTerminalInput(send);
    input.start();
    input.write('pending');
    input.dispose();
    vi.runAllTimers();
    expect(send).not.toHaveBeenCalled();
  });
  it('retries a transient write failure without dropping or reordering input typed during the outage', async () => {
    vi.useFakeTimers();
    const send = vi.fn().mockRejectedValueOnce(new Error('ipc busy')).mockResolvedValue(undefined);
    const input = createTerminalInput(send);
    input.start();
    input.write('abc\r'); // \r forces an immediate flush, which fails
    await vi.advanceTimersByTimeAsync(0); // let the rejection settle
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith('abc\r');

    // Typing continues while the write path is down; every character must
    // survive and stay behind the failed chunk.
    input.write('def');
    input.write('ghi');
    expect(send).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000); // first retry after the backoff delay
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith('abc\rdefghi');
    input.dispose();
  });
  it('backs off between retries instead of hot-looping while writes keep failing', async () => {
    vi.useFakeTimers();
    const send = vi.fn().mockRejectedValue(new Error('ipc down'));
    const input = createTerminalInput(send);
    input.start();
    input.write('a\r');
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(1);

    // First retry lands ~20ms later, not instantly.
    await vi.advanceTimersByTimeAsync(19);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);

    // The next retry waits ~40ms: retry gaps keep growing.
    await vi.advanceTimersByTimeAsync(39);
    expect(send).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(79);
    expect(send).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(4);

    // The same failed chunk is re-queued intact every time.
    expect(send).toHaveBeenLastCalledWith('a\r');
    input.dispose();
  });
  it('stops scheduling retries once disposed', async () => {
    vi.useFakeTimers();
    const send = vi.fn().mockRejectedValue(new Error('ipc down'));
    const input = createTerminalInput(send);
    input.start();
    input.write('a\r');
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(send.mock.calls.length).toBeGreaterThan(1); // it did retry while alive

    const attempts = send.mock.calls.length;
    input.dispose();
    await vi.advanceTimersByTimeAsync(100000);
    expect(send).toHaveBeenCalledTimes(attempts);
  });
  it('re-chunks a failed paste safely after recovery', async () => {
    vi.useFakeTimers();
    const paste = 'x'.repeat(16383) + '😀'.repeat(20000);
    const send = vi.fn().mockRejectedValueOnce(new Error('ipc busy')).mockResolvedValue(undefined);
    const input = createTerminalInput(send);
    input.start();
    input.write(paste); // large enough to force chunking
    await vi.advanceTimersByTimeAsync(0); // first chunk attempt fails
    expect(send).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000); // retry and drain the rest
    const delivered = send.mock.calls.slice(1); // skip the failed first attempt
    expect(delivered.map(([chunk]) => chunk).join('')).toBe(paste);
    for (const [chunk] of delivered) {
      expect(chunk.length).toBeLessThanOrEqual(16384);
      expect(new TextDecoder().decode(new TextEncoder().encode(chunk))).toBe(chunk);
    }
    input.dispose();
  });
});

describe('terminal input stress', () => {
  it('delivers a synchronous burst of mixed typing, control keys and pastes exactly once and in order', async () => {
    const rng = mulberry32(0x5eed);
    const pieces: string[] = [];
    for (let i = 0; i < 800; i += 1) pieces.push(randomPiece(rng));
    pieces.push('\r'); // flush the tail without waiting for the batch timer
    const expected = pieces.join('');

    let inflight = 0;
    const send = vi.fn((_chunk: string): Promise<void> => {
      inflight += 1;
      let ticks = Math.floor(rng() * 4);
      return new Promise<void>((resolve) => {
        const settle = () => {
          if (ticks > 0) {
            ticks -= 1;
            queueMicrotask(settle);
          } else {
            inflight -= 1;
            resolve();
          }
        };
        queueMicrotask(settle);
      });
    });

    const input = createTerminalInput(send);
    input.start();
    for (const piece of pieces) input.write(piece);

    await drainWriteChain(() => inflight);
    const chunks = send.mock.calls.map(([chunk]) => chunk);
    expect(chunks.join('')).toBe(expected);
    expectWellFormedChunks(chunks);
    input.dispose();
  });

  it('keeps the byte stream exact when IPC latency varies randomly between writes', async () => {
    const rng = mulberry32(0xc0ffee);
    const pieces: string[] = [];
    let inflight = 0;
    const send = vi.fn((_chunk: string): Promise<void> => {
      inflight += 1;
      let ticks = Math.floor(rng() * 8);
      return new Promise<void>((resolve) => {
        const settle = () => {
          if (ticks > 0) {
            ticks -= 1;
            queueMicrotask(settle);
          } else {
            inflight -= 1;
            resolve();
          }
        };
        queueMicrotask(settle);
      });
    });

    const input = createTerminalInput(send);
    input.start();
    // Feed the queue in waves and let in-flight writes settle at random depths
    // between waves, mirroring a fast typist outpacing jittery IPC latency.
    for (let wave = 0; wave < 40; wave += 1) {
      for (let i = 0; i < 20; i += 1) {
        const piece = randomPiece(rng);
        pieces.push(piece);
        input.write(piece);
      }
      const depth = Math.floor(rng() * 6);
      for (let i = 0; i < depth; i += 1) await Promise.resolve();
    }
    pieces.push('\r');
    input.write('\r');
    const expected = pieces.join('');

    await drainWriteChain(() => inflight);
    const chunks = send.mock.calls.map(([chunk]) => chunk);
    expect(chunks.join('')).toBe(expected);
    expectWellFormedChunks(chunks);
    input.dispose();
  });

  it('survives random write failures with backoff timers while typing continues mid-outage', async () => {
    vi.useFakeTimers();
    const rng = mulberry32(0xbeef);
    const failedAttempts = new Set([2, 7, 13, 21, 34, 55, 89]); // bounded → guaranteed recovery
    let attempt = 0;
    let inflight = 0;
    const send = vi.fn((_chunk: string): Promise<void> => {
      const a = attempt++;
      if (failedAttempts.has(a)) return Promise.reject(new Error('ipc burst'));
      inflight += 1;
      return Promise.resolve().then(() => {
        inflight -= 1;
      });
    });

    const pieces: string[] = [];
    const input = createTerminalInput(send);
    const feed = (count: number) => {
      for (let i = 0; i < count; i += 1) {
        const piece = randomPiece(rng);
        pieces.push(piece);
        input.write(piece);
      }
    };
    input.start();
    feed(120);

    // Keep typing while retry backoff timers run; control keys in the stream
    // force immediate flushes that interleave with the pending retries.
    let fed = 120;
    const total = 240;
    let idle = false;
    for (let step = 0; step < 400 && !idle; step += 1) {
      if (fed < total) {
        feed(4);
        fed += 4;
      }
      await vi.advanceTimersByTimeAsync(50);
      idle = fed >= total && inflight === 0 && vi.getTimerCount() === 0;
    }
    expect(idle).toBe(true);
    const chunks = send.mock.calls
      .map(([chunk]) => chunk)
      .filter((_chunk, i) => !failedAttempts.has(i));
    expect(chunks.join('')).toBe(pieces.join(''));
    expectWellFormedChunks(chunks);
    input.dispose();
  });

  it('orders control keys and batched typing behind the in-flight write', async () => {
    vi.useFakeTimers();
    let resolveFirst!: () => void;
    const send = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValue(undefined);
    const input = createTerminalInput(send);
    input.start();
    input.write('pwd\r'); // sent immediately, stays in flight
    input.write('l');
    input.write('s'); // coalesced behind the in-flight write
    input.write('\x1b[A'); // flush cancels the batch timer; pump is a no-op while busy
    input.write('-');
    input.write('l');
    input.write('\x03'); // another immediate flush, still behind the in-flight write
    expect(send).toHaveBeenCalledTimes(1);
    resolveFirst();
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(1, 'pwd\r');
    expect(send).toHaveBeenNthCalledWith(2, 'ls\x1b[A-l\x03');
    input.dispose();
  });

  it('alternates pastes and keystrokes without tearing multibyte characters', async () => {
    const rng = mulberry32(987654321);
    const pieces: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const paste = 'x'.repeat(16380 + i) + '😀' + 'y'.repeat(200 + i * 37);
      pieces.push(paste);
      for (let k = 0; k < 5; k += 1) {
        pieces.push(k === 4 ? '\r' : String.fromCharCode(97 + Math.floor(rng() * 26)));
      }
    }
    const expected = pieces.join('');

    let inflight = 0;
    const send = vi.fn((_chunk: string): Promise<void> => {
      inflight += 1;
      return new Promise<void>((resolve) => {
        queueMicrotask(() => {
          inflight -= 1;
          resolve();
        });
      });
    });

    const input = createTerminalInput(send);
    input.start();
    for (const piece of pieces) input.write(piece);

    await drainWriteChain(() => inflight);
    const chunks = send.mock.calls.map(([chunk]) => chunk);
    expect(chunks.join('')).toBe(expected);
    expectWellFormedChunks(chunks);
    input.dispose();
  });

  it('treats a synchronously throwing send like a rejected write and still delivers everything', async () => {
    vi.useFakeTimers();
    const failedAttempts = new Set<number>();
    let attempt = 0;
    const send = vi.fn((_chunk: string): Promise<void> => {
      const a = attempt++;
      if (a < 3) {
        failedAttempts.add(a);
        throw new Error('ipc handler missing'); // sync throw, not a rejected promise
      }
      return Promise.resolve();
    });

    const input = createTerminalInput(send);
    input.start();
    // A throwing send must not escape the onData callback and must not wedge
    // the writer with the failed chunk already sliced off the buffer.
    expect(() => input.write('hello\r')).not.toThrow();
    input.write('world');
    await vi.advanceTimersByTimeAsync(10_000);
    const chunks = send.mock.calls
      .map(([chunk]) => chunk)
      .filter((_chunk, i) => !failedAttempts.has(i));
    expect(chunks.join('')).toBe('hello\rworld');
    input.dispose();
  });

  it('stays ordered when a send implementation writes again synchronously', async () => {
    const holder: { input?: ReturnType<typeof createTerminalInput> } = {};
    let reentered = false;
    let inflight = 0;
    const send = vi.fn((_chunk: string): Promise<void> => {
      if (!reentered) {
        reentered = true;
        holder.input!.write('inner');
      }
      inflight += 1;
      return Promise.resolve().then(() => {
        inflight -= 1;
      });
    });

    holder.input = createTerminalInput(send);
    holder.input.start();
    holder.input.write('outer\r');

    await drainWriteChain(() => inflight);
    expect(send.mock.calls.map(([chunk]) => chunk).join('')).toBe('outer\rinner');
    holder.input.dispose();
  });
});
