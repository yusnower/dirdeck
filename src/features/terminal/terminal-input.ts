const BATCH_MS = 4;
const CHUNK_LENGTH = 16 * 1024;
const RETRY_BASE_MS = 20;
const RETRY_MAX_MS = 1000;

function chunkEnd(buffer: string): number {
  let end = Math.min(buffer.length, CHUNK_LENGTH);
  // Never split a UTF-16 surrogate pair into separate IPC strings.
  if (end < buffer.length && /[\uD800-\uDBFF]/.test(buffer[end - 1])) end -= 1;
  return end;
}

/** Keep a single write in flight: blocking PTY writes must preserve paste/key order. */
export function createTerminalInput(send: (data: string) => Promise<unknown>) {
  let buffer = '';
  let ready = false;
  let disposed = false;
  let writing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = RETRY_BASE_MS;

  const pump = () => {
    if (!ready || disposed || writing || !buffer) return;
    const end = chunkEnd(buffer);
    const chunk = buffer.slice(0, end);
    buffer = buffer.slice(end);
    writing = true;
    const fail = () => {
      // Re-queue the failed chunk ahead of anything typed while it was in
      // flight so a transient IPC error never drops or reorders input.
      buffer = chunk + buffer;
      writing = false;
      if (disposed) return;
      timer = setTimeout(() => {
        timer = undefined;
        pump();
      }, retryDelay);
      retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
    };
    let sent: Promise<unknown>;
    try {
      // The chunk is already off the buffer and `writing` is set: a send that
      // throws synchronously (or returns a non-thenable) must go through the
      // same re-queue path as a rejected promise, or the writer would stay
      // wedged and swallow everything typed after the throw.
      sent = Promise.resolve(send(chunk));
    } catch {
      fail();
      return;
    }
    void sent.then(() => {
      retryDelay = RETRY_BASE_MS;
      writing = false;
      pump();
    }, fail);
  };

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    pump();
  };

  return {
    write(data: string) {
      if (disposed) return;
      buffer += data;
      if (buffer.length >= 2048 || ['\r', '\x03', '\x1b'].some((key) => data.includes(key)))
        flush();
      else if (timer === undefined) timer = setTimeout(flush, BATCH_MS);
    },
    start() {
      ready = true;
      flush();
    },
    dispose() {
      disposed = true;
      buffer = '';
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
