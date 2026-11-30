import { beforeEach, describe, expect, it } from 'vitest';
import {
  installTerminalDomDiagnostics,
  terminalDiagnostics,
  type TerminalDiagnosticEvent,
} from '../terminal-diagnostics';

function stages(events: TerminalDiagnosticEvent[]): string[] {
  return events.map((event) => event.stage);
}

beforeEach(() => {
  terminalDiagnostics.setEnabled(false);
  terminalDiagnostics.clear();
});

describe('terminalDiagnostics ring', () => {
  it('is disabled by default and drops records while disabled', () => {
    expect(terminalDiagnostics.enabled()).toBe(false);
    terminalDiagnostics.record('s-1', 'dom.keydown', 'a', { key: 'a' });
    expect(terminalDiagnostics.snapshot()).toEqual([]);
  });

  it('captures the full contract shape once enabled', () => {
    terminalDiagnostics.setEnabled(true);
    const before = Date.now();
    terminalDiagnostics.record('s-1', 'xterm.ondata', 'a', { length: 1 });

    const [event] = terminalDiagnostics.snapshot();
    expect(event.sequence).toBe(1);
    expect(event.timestampMs).toBeGreaterThanOrEqual(before);
    expect(typeof event.monotonicMs).toBe('number');
    expect(event.sessionId).toBe('s-1');
    expect(event.stage).toBe('xterm.ondata');
    expect(event.data).toBe('a');
    expect(event.details).toEqual({ length: 1 });
  });

  it('enabling clears stale records; disabling keeps them', () => {
    terminalDiagnostics.setEnabled(true);
    terminalDiagnostics.record('s-1', 'dom.keydown');
    terminalDiagnostics.setEnabled(false);
    expect(stages(terminalDiagnostics.snapshot())).toEqual(['dom.keydown']);

    terminalDiagnostics.setEnabled(true);
    expect(terminalDiagnostics.snapshot()).toEqual([]);
  });

  it('bounds the ring at 6000 events and drops the oldest', () => {
    terminalDiagnostics.setEnabled(true);
    for (let index = 0; index < 6050; index += 1) {
      terminalDiagnostics.record('s-1', 'dom.keydown', `k${index}`);
    }
    const events = terminalDiagnostics.snapshot();
    expect(events).toHaveLength(6000);
    expect(events[0].data).toBe('k50');
    expect(events.at(-1)?.data).toBe('k6049');
    // Sequences stay strictly increasing with no gaps, never resetting.
    const sequences = events.map((event) => event.sequence);
    for (let index = 1; index < sequences.length; index += 1) {
      expect(sequences[index]).toBe(sequences[index - 1] + 1);
    }
  });

  it('truncates long data to a prefix and records the original length', () => {
    terminalDiagnostics.setEnabled(true);
    const payload = 'x'.repeat(5000);
    terminalDiagnostics.record('s-1', 'ipc.write.start', payload, { length: 5000 });

    const [event] = terminalDiagnostics.snapshot();
    expect(event.data).toBe('x'.repeat(512));
    expect(event.details).toEqual({ length: 5000, dataLength: 5000, truncated: true });
  });

  it('keeps empty string data and null data distinct', () => {
    terminalDiagnostics.setEnabled(true);
    terminalDiagnostics.record('s-1', 'dom.compositionstart', '');
    terminalDiagnostics.record('s-1', 'dom.keydown');

    const [empty, missing] = terminalDiagnostics.snapshot();
    expect(empty.data).toBe('');
    expect(missing.data).toBeNull();
    expect(missing.details).toBeNull();
  });

  it('snapshot returns copies; mutating them does not corrupt the ring', () => {
    terminalDiagnostics.setEnabled(true);
    terminalDiagnostics.record('s-1', 'dom.keydown', 'a');

    const first = terminalDiagnostics.snapshot();
    first.length = 0;
    first[0] = undefined as unknown as TerminalDiagnosticEvent;

    const second = terminalDiagnostics.snapshot();
    expect(second).toHaveLength(1);
    expect(second[0].data).toBe('a');
  });

  it('clear empties the ring without resetting the sequence counter', () => {
    terminalDiagnostics.setEnabled(true);
    terminalDiagnostics.record('s-1', 'dom.keydown');
    const beforeClear = terminalDiagnostics.snapshot()[0].sequence;
    terminalDiagnostics.clear();
    expect(terminalDiagnostics.snapshot()).toEqual([]);

    terminalDiagnostics.record('s-1', 'dom.keydown');
    expect(terminalDiagnostics.snapshot()[0].sequence).toBe(beforeClear + 1);
  });
});

describe('installTerminalDomDiagnostics', () => {
  function setup() {
    const host = document.createElement('div');
    const textarea = document.createElement('textarea');
    host.appendChild(textarea);
    document.body.appendChild(host);
    return { host, textarea };
  }

  it('records keyboard, text-edit, composition and focus events with details', () => {
    terminalDiagnostics.setEnabled(true);
    const { host, textarea } = setup();
    const probe = installTerminalDomDiagnostics(host, 'sess-a');
    try {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'a',
          code: 'KeyA',
          keyCode: 65,
          bubbles: true,
          cancelable: true,
        }),
      );
      textarea.dispatchEvent(
        new InputEvent('beforeinput', {
          data: 'a',
          inputType: 'insertText',
          bubbles: true,
          cancelable: true,
        }),
      );
      textarea.dispatchEvent(
        new InputEvent('input', {
          data: 'a',
          inputType: 'insertText',
          bubbles: true,
          cancelable: true,
        }),
      );
      textarea.dispatchEvent(new CompositionEvent('compositionstart', { data: '', bubbles: true }));
      textarea.dispatchEvent(
        new CompositionEvent('compositionupdate', { data: 'ni', bubbles: true }),
      );
      textarea.dispatchEvent(new CompositionEvent('compositionend', { data: '你', bubbles: true }));
      textarea.dispatchEvent(new FocusEvent('focus'));
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
      textarea.dispatchEvent(new FocusEvent('blur'));

      const events = terminalDiagnostics.snapshot();
      expect(stages(events)).toEqual([
        'dom.keydown',
        'dom.beforeinput',
        'dom.input',
        'dom.compositionstart',
        'dom.compositionupdate',
        'dom.compositionend',
        'dom.focus',
        'dom.keyup',
        'dom.blur',
      ]);
      expect(events[0].data).toBeNull();
      expect(events[0].details).toMatchObject({
        target: 'textarea',
        key: 'a',
        code: 'KeyA',
        keyCode: 65,
        defaultPrevented: false,
      });
      expect(events[1].data).toBe('a');
      expect(events[1].details).toMatchObject({ inputType: 'insertText', isComposing: false });
      expect(events[3].data).toBe('');
      expect(events[4].data).toBe('ni');
      expect(events[5].data).toBe('你');
      expect(events[6].details).toMatchObject({ target: 'textarea' });
    } finally {
      probe.dispose();
      host.remove();
    }
  });

  it('does not prevent default, stop propagation, or hide events from other listeners', () => {
    terminalDiagnostics.setEnabled(true);
    const { host, textarea } = setup();
    const probe = installTerminalDomDiagnostics(host, 'sess-a');
    const received: string[] = [];
    const seenByBubbleListener: string[] = [];
    host.addEventListener('input', (event) =>
      seenByBubbleListener.push((event as InputEvent).data ?? ''),
    );
    textarea.addEventListener('input', (event) => received.push((event as InputEvent).data ?? ''));
    try {
      const event = new InputEvent('input', {
        data: 'a',
        inputType: 'insertText',
        bubbles: true,
        cancelable: true,
      });
      textarea.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
      expect(received).toEqual(['a']);
      expect(seenByBubbleListener).toEqual(['a']);
      expect(stages(terminalDiagnostics.snapshot())).toEqual(['dom.input']);
    } finally {
      probe.dispose();
      host.remove();
    }
  });

  it('is a no-op while disabled and does not record', () => {
    const { host, textarea } = setup();
    const probe = installTerminalDomDiagnostics(host, 'sess-a');
    try {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }),
      );
      expect(terminalDiagnostics.snapshot()).toEqual([]);
    } finally {
      probe.dispose();
      host.remove();
    }
  });

  it('stops recording after dispose', () => {
    terminalDiagnostics.setEnabled(true);
    const { host, textarea } = setup();
    const probe = installTerminalDomDiagnostics(host, 'sess-a');
    probe.dispose();
    try {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }),
      );
      textarea.dispatchEvent(new FocusEvent('focus'));
      expect(terminalDiagnostics.snapshot()).toEqual([]);
    } finally {
      host.remove();
    }
  });

  it('keeps events from different sessions tagged with their own session id', () => {
    terminalDiagnostics.setEnabled(true);
    const first = document.createElement('div');
    const second = document.createElement('div');
    const probeA = installTerminalDomDiagnostics(first, 'sess-a');
    const probeB = installTerminalDomDiagnostics(second, 'sess-b');
    try {
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      second.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
      const events = terminalDiagnostics.snapshot();
      expect(events.map((event) => event.sessionId)).toEqual(['sess-a', 'sess-b']);
    } finally {
      probeA.dispose();
      probeB.dispose();
    }
  });
});
