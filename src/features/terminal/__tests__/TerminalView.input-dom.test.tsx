import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import type { RegisterTerminal, TerminalHandlers } from '../TerminalView';
import { terminalDiagnostics, type TerminalDiagnosticEvent } from '../terminal-diagnostics';

/**
 * DOM-level input regression tests.
 *
 * Unlike TerminalView.test.tsx (which mocks xterm and therefore cannot
 * exercise the browser keyboard/IME handling), these tests run the REAL
 * @xterm/xterm 5.5.0 inside jsdom and dispatch real DOM key/composition
 * events at it through the full TerminalView wiring:
 *
 *   DOM events → xterm (evaluateKeyboardEvent / CompositionHelper)
 *     → term.onData → createTerminalInput → ipc.writeTerminal
 *
 * The driver mirrors what the embedding engine (WKWebView on macOS) does
 * around the events it dispatches:
 *
 * - keydown is dispatched first; if a listener preventDefault()s it, the
 *   browser generates NO keypress, NO text insertion and NO input event.
 * - WebKit reports keys the IME consumes as keydown with keyCode 229 and
 *   does NOT cancel them; the IME then inserts or updates the marked text
 *   in the textarea, firing input(insertCompositionText) events.
 * - Committing a composition REPLACES the marked range with the final text,
 *   and WebKit dispatches compositionend BEFORE the keydown/keyup of the
 *   key that committed it (when the IME consumed that key, no key events
 *   fire at all, e.g. a mouse click on the candidate window).
 * - WebKit then fires one input event with inputType "insertText" carrying
 *   the committed text. That trailing event is what used to duplicate every
 *   committed character on its way to the pty.
 * - Numeric-keypad keys on macOS WKWebView arrive the same way (keyCode 229,
 *   uncanceled), but the IME passes the digit straight through: no
 *   composition events at all, just insertText beforeinput/input pairs with
 *   isComposing false. Typing fast coalesces the keyups behind the pending
 *   keydowns, and xterm 5.5 drops those inputs because both `composed` and
 *   its internal keyDownSeen flag are set — the exact sequence the reports
 *   below replay.
 */

const { ipcMock, registered } = vi.hoisted(() => ({
  registered: new Map<string, TerminalHandlers>(),
  ipcMock: {
    openTerminal: vi.fn(),
    writeTerminal: vi.fn(),
    resizeTerminal: vi.fn(),
    closeTerminal: vi.fn(),
    ackTerminal: vi.fn(),
  },
}));

vi.mock('@/lib/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ipc')>();
  return { ...actual, ipc: ipcMock };
});

vi.mock('@xterm/addon-fit', () => {
  class MockFitAddon {
    static measured: { cols: number; rows: number } | null = { cols: 120, rows: 24 };

    proposeDimensions = vi.fn(() => MockFitAddon.measured ?? undefined);

    fit = vi.fn(() => {});

    activate = vi.fn();

    dispose = vi.fn();
  }
  return { FitAddon: MockFitAddon };
});

const { TerminalView } = await import('../TerminalView');

function renderView() {
  const register: RegisterTerminal = (sessionId, handlers) => {
    registered.set(sessionId, handlers);
    return () => registered.delete(sessionId);
  };
  return render(
    <MantineProvider>
      <TerminalView id="view-dom" cwd="/projects/dirdeck" active register={register} />
    </MantineProvider>,
  );
}

/** Render, wait for the shell to open, return the real xterm textarea. */
async function startTerminal() {
  const view = renderView();
  await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
  const [sessionId] = ipcMock.openTerminal.mock.calls[0] as [string];
  const handlers = registered.get(sessionId);
  expect(handlers).toBeTruthy();
  const textarea = view.container.querySelector('textarea');
  expect(textarea).toBeTruthy();
  return { view, sessionId, handlers: handlers!, textarea: textarea! };
}

/** Everything the app sent to the backend, in order. */
function written(): string {
  return ipcMock.writeTerminal.mock.calls.map((call) => call[1] as string).join('');
}

/** Let pending composition finalize timers and input batchers run. */
async function settle() {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
}

interface KeyInit {
  key: string;
  /** Physical key code the way browsers report it (letters use the uppercase code). */
  keyCode: number;
}

/** Browser-faithful key press on the xterm textarea. */
function pressKey(textarea: HTMLTextAreaElement, init: KeyInit) {
  const down = new KeyboardEvent('keydown', {
    key: init.key,
    keyCode: init.keyCode,
    which: init.keyCode,
    bubbles: true,
    cancelable: true,
  });
  textarea.dispatchEvent(down);
  // xterm clears the textarea when it forwards Enter (screen reader
  // announcement); the real value changes even though the event is canceled,
  // so the driver must mirror it.
  if (down.defaultPrevented && init.keyCode === 13) {
    textarea.value = '';
  }
  // A canceled keydown means the browser performs no default action: no
  // keypress, no text insertion, no input event.
  if (!down.defaultPrevented && init.key.length === 1) {
    const charCode = init.key.charCodeAt(0);
    const press = new KeyboardEvent('keypress', {
      key: init.key,
      keyCode: init.keyCode,
      which: charCode,
      charCode,
      bubbles: true,
      cancelable: true,
    });
    textarea.dispatchEvent(press);
    if (!press.defaultPrevented) {
      textarea.value += init.key;
      textarea.dispatchEvent(
        new InputEvent('input', {
          data: init.key,
          inputType: 'insertText',
          bubbles: true,
          cancelable: true,
          composed: true,
        }),
      );
    }
  }
  textarea.dispatchEvent(
    new KeyboardEvent('keyup', {
      key: init.key,
      keyCode: init.keyCode,
      which: init.keyCode,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function pressAscii(textarea: HTMLTextAreaElement, text: string) {
  for (const c of text) pressKey(textarea, { key: c, keyCode: c.toUpperCase().charCodeAt(0) });
}

/** The 229 keydown/keyup WebKit reports for keys the IME consumes. */
function imeKeyDown(textarea: HTMLTextAreaElement, key = 'Process', code = '') {
  textarea.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      code,
      keyCode: 229,
      which: 229,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function imeKeyUp(textarea: HTMLTextAreaElement, key = 'Process', code = '') {
  textarea.dispatchEvent(
    new KeyboardEvent('keyup', {
      key,
      code,
      keyCode: 229,
      which: 229,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function numpadKeyDown(textarea: HTMLTextAreaElement, digit: string) {
  imeKeyDown(textarea, digit, `Numpad${digit}`);
}

function numpadKeyUp(textarea: HTMLTextAreaElement, digit: string) {
  imeKeyUp(textarea, digit, `Numpad${digit}`);
}

function compositionStart(textarea: HTMLTextAreaElement) {
  textarea.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true, cancelable: true }),
  );
}

function compositionUpdate(textarea: HTMLTextAreaElement, data: string) {
  textarea.dispatchEvent(
    new CompositionEvent('compositionupdate', { data, bubbles: true, cancelable: true }),
  );
}

function compositionEnd(textarea: HTMLTextAreaElement, data: string) {
  textarea.dispatchEvent(
    new CompositionEvent('compositionend', { data, bubbles: true, cancelable: true }),
  );
}

function inputCompositionText(textarea: HTMLTextAreaElement, data: string) {
  textarea.dispatchEvent(
    new InputEvent('input', {
      data,
      inputType: 'insertCompositionText',
      bubbles: true,
      cancelable: true,
      composed: true,
    }),
  );
}

/** The trailing input event WebKit fires for the committed text. */
function inputInsertText(textarea: HTMLTextAreaElement, data: string) {
  textarea.dispatchEvent(
    new InputEvent('input', {
      data,
      inputType: 'insertText',
      bubbles: true,
      cancelable: true,
      composed: true,
    }),
  );
}

/**
 * The beforeinput/input pair WebKit fires when the IME passes a numeric-
 * keypad digit straight through on macOS: the key arrives as keyCode 229
 * (see imeKeyDown/imeKeyUp) and the digit is inserted without any
 * composition — insertText with isComposing false and composed true. The
 * value mutation mirrors the insertion's default action; xterm's own
 * keyCode-229 value watcher observes it, so the exactly-once assertions in
 * these tests cover both of xterm's delivery paths.
 */
function numpadInsert(textarea: HTMLTextAreaElement, digit: string) {
  textarea.dispatchEvent(
    new InputEvent('beforeinput', {
      data: digit,
      inputType: 'insertText',
      bubbles: true,
      cancelable: true,
      composed: true,
      isComposing: false,
    }),
  );
  textarea.value += digit;
  textarea.dispatchEvent(
    new InputEvent('input', {
      data: digit,
      inputType: 'insertText',
      bubbles: true,
      cancelable: true,
      composed: true,
      isComposing: false,
    }),
  );
}

/**
 * One IME composition the way WebKit drives a phonetic input method: 229
 * keydowns carry the raw input, the marked text accumulates in the
 * textarea, and committing replaces the marked range with the final text.
 * No timers run inside this helper; callers insert `settle()` where a
 * pause between keystrokes is being modelled.
 */
function composeSyllable(textarea: HTMLTextAreaElement, letters: string) {
  imeKeyDown(textarea);
  compositionStart(textarea);
  for (let index = 1; index <= letters.length; index += 1) {
    const marked = letters.slice(0, index);
    compositionUpdate(textarea, marked);
    textarea.value += letters[index - 1];
    inputCompositionText(textarea, marked);
    imeKeyUp(textarea);
    if (index < letters.length) imeKeyDown(textarea);
  }
}

/** Replace the marked range (the last `letters.length` chars) with the committed text. */
function commitMarked(textarea: HTMLTextAreaElement, letters: string, committed: string) {
  textarea.value = textarea.value.slice(0, textarea.value.length - letters.length) + committed;
  compositionEnd(textarea, committed);
}

beforeEach(() => {
  vi.clearAllMocks();
  registered.clear();
  ipcMock.openTerminal.mockResolvedValue(undefined);
  ipcMock.writeTerminal.mockResolvedValue(undefined);
  ipcMock.resizeTerminal.mockResolvedValue(undefined);
  ipcMock.closeTerminal.mockResolvedValue(undefined);
  ipcMock.ackTerminal.mockResolvedValue(undefined);
  // jsdom has no layout; the terminal only starts when the host has a size.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 900,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 400,
  });
});

describe('TerminalView real-xterm input path', () => {
  it('delivers every character of a fast ASCII burst, in order, exactly once', async () => {
    const { textarea } = await startTerminal();
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(9).slice(0, 300);

    act(() => pressAscii(textarea, chars));

    await waitFor(() => expect(written()).toBe(chars));
  });

  it('delivers a fast ASCII burst with interleaved Enter keys', async () => {
    const { textarea } = await startTerminal();
    const words = ['git', 'status', 'log', 'rebase', 'commit', 'push'];

    act(() => {
      for (const word of words) {
        pressAscii(textarea, word);
        pressKey(textarea, { key: 'Enter', keyCode: 13 });
      }
    });

    await waitFor(() => expect(written()).toBe(words.map((w) => `${w}\r`).join('')));
  });

  it('keeps key order when the engine coalesces keyups behind keydowns', async () => {
    const { textarea } = await startTerminal();

    act(() => {
      for (const c of 'abcdef') {
        textarea.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: c,
            keyCode: c.toUpperCase().charCodeAt(0),
            which: c.toUpperCase().charCodeAt(0),
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      for (const c of 'abcdef') {
        textarea.dispatchEvent(
          new KeyboardEvent('keyup', {
            key: c,
            keyCode: c.toUpperCase().charCodeAt(0),
            which: c.toUpperCase().charCodeAt(0),
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    });

    await waitFor(() => expect(written()).toBe('abcdef'));
  });

  it('delivers fast numeric-keypad digits WebKit reports as keyCode 229, with the keyups coalesced behind the keydowns', async () => {
    const { textarea } = await startTerminal();

    act(() => {
      // The engine drains the IME queue before flushing the keyups, so every
      // text event lands while its own keydown (and the previous ones) are
      // still un-released. That is exactly the state in which xterm 5.5
      // drops composed insertText inputs (keyDownSeen still set).
      for (const digit of '123') {
        numpadKeyDown(textarea, digit);
        numpadInsert(textarea, digit);
      }
      for (const digit of '123') numpadKeyUp(textarea, digit);
    });
    await settle();

    await waitFor(() => expect(written()).toBe('123'));
  });

  it('delivers keypad digits in the mixed ordering from the field report: some keyups flush, some lag', async () => {
    const { textarea } = await startTerminal();

    act(() => {
      // First digit completes normally (this one used to arrive); then two
      // keydowns queue up before their keyups, so the 2 and 3 inputs land
      // while keydowns are still pending (these used to vanish).
      numpadKeyDown(textarea, '1');
      numpadInsert(textarea, '1');
      numpadKeyUp(textarea, '1');
      numpadKeyDown(textarea, '2');
      numpadInsert(textarea, '2');
      numpadKeyDown(textarea, '3');
      numpadInsert(textarea, '3');
      numpadKeyUp(textarea, '2');
      numpadKeyUp(textarea, '3');
    });
    await settle();

    await waitFor(() => expect(written()).toBe('123'));
  });

  it('keeps delivering a lone keypad digit whose text lands after its keyup, exactly once', async () => {
    const { textarea } = await startTerminal();

    act(() => {
      // The ordering that always worked (no keydown outstanding when the
      // insertText arrives) must not start double-sending once the dropped
      // orderings above are forwarded too.
      numpadKeyDown(textarea, '7');
      numpadKeyUp(textarea, '7');
      numpadInsert(textarea, '7');
    });
    await settle();

    await waitFor(() => expect(written()).toBe('7'));
  });

  it('delivers CJK committed with the space key exactly once (WebKit trailing input suppressed)', async () => {
    const { textarea } = await startTerminal();

    act(() => composeSyllable(textarea, 'ni'));
    await settle();
    act(() => {
      commitMarked(textarea, 'ni', '你');
      inputInsertText(textarea, '你');
      pressKey(textarea, { key: ' ', keyCode: 32 });
    });
    await settle();

    act(() => composeSyllable(textarea, 'hao'));
    await settle();
    act(() => {
      commitMarked(textarea, 'hao', '好');
      inputInsertText(textarea, '好');
      pressKey(textarea, { key: ' ', keyCode: 32 });
    });
    await settle();

    // Each commit is followed by its own space keypress.
    await waitFor(() => expect(written()).toBe('你 好 '));
  });

  it('delivers CJK committed by Enter exactly once, even when the trailing input lands after the Enter keys', async () => {
    const { textarea } = await startTerminal();

    act(() => composeSyllable(textarea, 'ni'));
    await settle();
    act(() => {
      commitMarked(textarea, 'ni', '你');
      pressKey(textarea, { key: 'Enter', keyCode: 13 });
      // WebKit dispatches the commit's input event after the (unconsumed)
      // key events in this ordering.
      inputInsertText(textarea, '你');
    });
    await settle();

    await waitFor(() => expect(written()).toBe('你\r'));
  });

  it('delivers CJK committed by mouse selection exactly once (no key events at all)', async () => {
    const { textarea } = await startTerminal();

    act(() => composeSyllable(textarea, 'ni'));
    await settle();
    act(() => {
      commitMarked(textarea, 'ni', '你');
      inputInsertText(textarea, '你');
    });
    await settle();

    await waitFor(() => expect(written()).toBe('你'));
  });

  it('delivers two syllables typed back to back without a pause between them', async () => {
    const { textarea } = await startTerminal();

    act(() => composeSyllable(textarea, 'ni'));
    await settle();
    act(() => {
      commitMarked(textarea, 'ni', '你');
      inputInsertText(textarea, '你');
    });
    // The next keystroke is its own task: the previous commit's finalize
    // timer has run, the user never paused — they just typed fast.
    await settle();
    act(() => composeSyllable(textarea, 'hao'));
    await settle();
    act(() => {
      commitMarked(textarea, 'hao', '好');
      inputInsertText(textarea, '好');
      pressKey(textarea, { key: ' ', keyCode: 32 });
    });
    await settle();

    await waitFor(() => expect(written()).toBe('你好 '));
  });

  it('delivers the commit and the following fast ASCII when everything lands in one task', async () => {
    const { textarea } = await startTerminal();

    act(() => composeSyllable(textarea, 'ni'));
    await settle();
    act(() => {
      commitMarked(textarea, 'ni', '你');
      inputInsertText(textarea, '你');
      pressAscii(textarea, 'ls');
      pressKey(textarea, { key: 'Enter', keyCode: 13 });
    });
    await settle();

    await waitFor(() => expect(written()).toBe('你ls\r'));
  });

  it('still delivers IME-style insertText events that never had a composition (emoji path)', async () => {
    const { textarea } = await startTerminal();

    act(() => inputInsertText(textarea, '🎉'));
    await settle();

    await waitFor(() => expect(written()).toBe('🎉'));
  });

  it('does not swallow a standalone insertText that merely repeats a recent commit', async () => {
    const { textarea } = await startTerminal();

    act(() => composeSyllable(textarea, 'ni'));
    await settle();
    act(() => {
      commitMarked(textarea, 'ni', '你');
      inputInsertText(textarea, '你');
    });
    await settle();
    // An identical insertion immediately after the commit is a different
    // event, not another duplicate belonging to that composition.
    act(() => inputInsertText(textarea, '你'));
    await settle();

    await waitFor(() => expect(written()).toBe('你你'));
  });

  it('survives a randomized fast-typing torture mix of ASCII and IME commits', async () => {
    const { textarea } = await startTerminal();
    let seed = 0x5eed;
    const random = () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)];

    const syllables: ReadonlyArray<readonly [string, string]> = [
      ['ni', '你'],
      ['hao', '好'],
      ['ma', '吗'],
      ['de', '的'],
      ['le', '了'],
      ['wo', '我'],
      ['shi', '是'],
      ['ren', '人'],
    ];
    const ascii = 'abcdefghilmnoprstuvz0123456789';

    let expected = '';
    const ops: Array<() => void> = [];
    for (let index = 0; index < 120; index += 1) {
      const roll = random();
      if (roll < 0.35) {
        const text = Array.from({ length: 1 + Math.floor(random() * 6) }, () =>
          pick(ascii.split('')),
        ).join('');
        expected += text;
        ops.push(() => pressAscii(textarea, text));
      } else if (roll < 0.5) {
        expected += '\r';
        ops.push(() => pressKey(textarea, { key: 'Enter', keyCode: 13 }));
      } else {
        const [letters, committed] = pick(syllables);
        const trailing = random() < 0.7;
        const commitKey = pick(['none', 'none', 'space', 'enter'] as const);
        expected += committed;
        if (commitKey === 'space') expected += ' ';
        if (commitKey === 'enter') expected += '\r';
        ops.push(() => composeSyllable(textarea, letters));
        ops.push(() => {
          commitMarked(textarea, letters, committed);
          if (trailing) inputInsertText(textarea, committed);
          if (commitKey === 'space') pressKey(textarea, { key: ' ', keyCode: 32 });
          if (commitKey === 'enter') pressKey(textarea, { key: 'Enter', keyCode: 13 });
        });
      }
    }

    for (const op of ops) {
      // Every keystroke is its own task in the engine; the ticks model the
      // task boundaries without adding any typing latency.
      act(op);
      await settle();
    }
    await settle();

    await waitFor(() => expect(JSON.stringify(written())).toBe(JSON.stringify(expected)));
  });
});

describe('TerminalView terminal input diagnostics', () => {
  const stages = (events: TerminalDiagnosticEvent[]) => events.map((event) => event.stage);
  const byStage = (events: TerminalDiagnosticEvent[], stage: string) =>
    events.filter((event) => event.stage === stage);

  beforeEach(() => {
    terminalDiagnostics.setEnabled(true);
  });

  afterEach(() => {
    terminalDiagnostics.setEnabled(false);
    terminalDiagnostics.clear();
  });

  it('records the DOM → onData → ipc write chain with the exact typed payloads', async () => {
    const { textarea } = await startTerminal();
    // Let the shell-open continuation (focus) settle before the keystrokes so
    // the recorded stream is deterministic.
    await settle();
    terminalDiagnostics.clear();

    act(() => pressAscii(textarea, 'ab'));
    await waitFor(() => expect(written()).toBe('ab'));

    const events = terminalDiagnostics.snapshot();
    expect(stages(events)).toEqual([
      'dom.keydown',
      'xterm.ondata',
      'dom.keyup',
      'dom.keydown',
      'xterm.ondata',
      'dom.keyup',
      'ipc.write.start',
      'ipc.write.success',
    ]);
    const keydowns = byStage(events, 'dom.keydown');
    expect(keydowns.map((event) => event.details?.key)).toEqual(['a', 'b']);
    expect(
      byStage(events, 'xterm.ondata')
        .map((event) => event.data)
        .join(''),
    ).toBe('ab');

    const writeStart = byStage(events, 'ipc.write.start');
    expect(writeStart).toHaveLength(1);
    expect(writeStart[0].data).toBe('ab');
    expect(writeStart[0].details).toMatchObject({ length: 2 });
    expect(byStage(events, 'ipc.write.success')).toHaveLength(1);
  });

  it('traces every keyCode-229 keypad input from DOM to onData to ipc exactly once', async () => {
    const { textarea } = await startTerminal();
    await settle();
    terminalDiagnostics.clear();

    act(() => {
      for (const digit of '123') {
        numpadKeyDown(textarea, digit);
        numpadInsert(textarea, digit);
      }
      for (const digit of '123') numpadKeyUp(textarea, digit);
    });
    await settle();

    // The full burst reaches the pty, each digit exactly once.
    await waitFor(() => expect(written()).toBe('123'));
    const events = terminalDiagnostics.snapshot();
    expect(
      byStage(events, 'xterm.ondata')
        .map((event) => event.data)
        .join(''),
    ).toBe('123');
    // The probe recorded the engine stream faithfully: three 229 keydowns,
    // one beforeinput/input insertText pair per digit (never composing),
    // then the deferred keyups.
    expect(byStage(events, 'dom.keydown')).toHaveLength(3);
    expect(byStage(events, 'dom.keydown').map((event) => event.details?.keyCode)).toEqual([
      229, 229, 229,
    ]);
    expect(
      byStage(events, 'dom.beforeinput')
        .map((event) => event.data)
        .join(''),
    ).toBe('123');
    expect(
      byStage(events, 'dom.input')
        .map((event) => event.data)
        .join(''),
    ).toBe('123');
    expect(byStage(events, 'dom.keyup')).toHaveLength(3);
  });

  it('keeps the composition guard single-send while recording the swallowed trailing input', async () => {
    const { textarea } = await startTerminal();
    await settle();
    terminalDiagnostics.clear();

    act(() => composeSyllable(textarea, 'ni'));
    await settle();
    act(() => {
      commitMarked(textarea, 'ni', '你');
      inputInsertText(textarea, '你');
    });
    await settle();

    // The guard still swallows the redundant trailing event: one send only.
    await waitFor(() => expect(written()).toBe('你'));
    const events = terminalDiagnostics.snapshot();
    expect(byStage(events, 'xterm.ondata').map((event) => event.data)).toEqual(['你']);
    // ...and the diagnostics probe saw every input event anyway, including the
    // composition updates and the swallowed trailing insertText.
    const inputs = byStage(events, 'dom.input');
    expect(inputs.map((event) => event.data)).toEqual(['n', 'ni', '你']);
    expect(inputs.map((event) => event.details?.inputType)).toEqual([
      'insertCompositionText',
      'insertCompositionText',
      'insertText',
    ]);
    expect(byStage(events, 'dom.compositionend').map((event) => event.data)).toEqual(['你']);
  });

  it('records pty output as decoded echo text, including undecodable chunks', async () => {
    const { handlers } = await startTerminal();
    await settle();
    terminalDiagnostics.clear();

    act(() => {
      handlers.output(btoa('typed-echo'));
      handlers.output('!!!!');
    });

    await waitFor(() =>
      expect(byStage(terminalDiagnostics.snapshot(), 'pty.output')).toHaveLength(2),
    );
    const [echo, corrupt] = byStage(terminalDiagnostics.snapshot(), 'pty.output');
    expect(echo.data).toBe('typed-echo');
    expect(echo.details).toMatchObject({ byteLength: 10 });
    expect(corrupt.data).toBeNull();
    expect(corrupt.details).toMatchObject({ decoded: false });
  });

  it('records ipc.write.error and the retry when a write fails', async () => {
    ipcMock.writeTerminal.mockRejectedValueOnce(new Error('ipc down'));
    const { textarea } = await startTerminal();
    await settle();
    terminalDiagnostics.clear();

    act(() => pressAscii(textarea, 'a'));

    // The input writer re-queues the failed chunk and delivers it once; wait
    // for the retried success, not just the first (failed) write call.
    await waitFor(() =>
      expect(byStage(terminalDiagnostics.snapshot(), 'ipc.write.success')).toHaveLength(1),
    );
    // The same chunk went out twice: the failed attempt and the retry.
    expect(written()).toBe('aa');
    const events = terminalDiagnostics.snapshot();
    expect(stages(events)).toEqual([
      'dom.keydown',
      'xterm.ondata',
      'dom.keyup',
      'ipc.write.start',
      'ipc.write.error',
      'ipc.write.start',
      'ipc.write.success',
    ]);
    const error = byStage(events, 'ipc.write.error')[0];
    expect(String(error.details?.error)).toContain('ipc down');
  });

  it('stops recording DOM events after the view unmounts', async () => {
    const { view, textarea } = await startTerminal();
    await settle();
    terminalDiagnostics.clear();

    view.unmount();
    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }),
      );
    });

    expect(terminalDiagnostics.snapshot()).toEqual([]);
  });
});
