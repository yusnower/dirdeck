/**
 * In-memory diagnostic ring for the integrated terminal input path.
 *
 * The fast-typing drop investigation needs the raw event stream (DOM keyboard
 * / IME events, xterm onData payloads, ipc writes, pty echo) with enough
 * timing to correlate what the engine dispatched against what reached the
 * backend. This module keeps that stream in a bounded in-memory ring so a
 * user can enable diagnostics, reproduce the problem quickly, and hand back a
 * report — nothing is written to disk and nothing is persisted.
 *
 * Privacy: the recorded payloads are the literal text of what was typed and
 * what the shell echoed, so the report can contain passwords and other
 * sensitive content. The export UI must warn about that, and the snapshot
 * must only leave the app when the user explicitly copies the report.
 *
 * Overhead: the ring is disabled by default and every probe checks `enabled()`
 * before doing any work, so the disabled cost is a boolean test per event.
 * While enabled, events accumulate in memory only — never one IPC call per
 * event; the export path takes the frontend snapshot and the backend log in
 * one batch.
 */

import type { TerminalDiagnosticEvent } from '@/lib/types';
export type { TerminalDiagnosticEvent } from '@/lib/types';

/** Hard bound on retained events; the oldest entry is dropped past this. */
const MAX_EVENTS = 6000;
/** Long payloads are kept as a prefix of this many UTF-16 code units. */
const MAX_DATA_LENGTH = 512;

const KEY_EVENT_TYPES = ['keydown', 'keypress', 'keyup'] as const;
const TEXT_EDIT_EVENT_TYPES = ['beforeinput', 'input'] as const;
const COMPOSITION_EVENT_TYPES = [
  'compositionstart',
  'compositionupdate',
  'compositionend',
] as const;
const FOCUS_EVENT_TYPES = ['focus', 'blur'] as const;

let enabled = false;
let nextSequence = 1;
const ring: Array<TerminalDiagnosticEvent | undefined> = new Array(MAX_EVENTS);
let ringStart = 0;
let ringCount = 0;

function monotonicNow(): number | null {
  if (typeof performance === 'undefined' || typeof performance.now !== 'function') return null;
  return performance.now();
}

function pushRing(event: TerminalDiagnosticEvent): void {
  if (ringCount === MAX_EVENTS) {
    ring[ringStart] = event;
    ringStart = (ringStart + 1) % MAX_EVENTS;
    return;
  }
  ring[(ringStart + ringCount) % MAX_EVENTS] = event;
  ringCount += 1;
}

function record(
  sessionId: string,
  stage: string,
  data?: string | null,
  details?: Record<string, unknown> | null,
): void {
  if (!enabled) return;
  let storedData = data ?? null;
  let storedDetails = details ?? null;
  if (storedData !== null && storedData.length > MAX_DATA_LENGTH) {
    // Long payloads (pastes, bulk pty output) keep only a prefix; the
    // original length stays in `details` so the report can say how much
    // was dropped.
    storedDetails = { ...storedDetails, dataLength: storedData.length, truncated: true };
    storedData = storedData.slice(0, MAX_DATA_LENGTH);
  }
  pushRing({
    sequence: nextSequence,
    timestampMs: Date.now(),
    monotonicMs: monotonicNow(),
    sessionId,
    stage,
    data: storedData,
    details: storedDetails,
  });
  nextSequence += 1;
}

function snapshot(): TerminalDiagnosticEvent[] {
  const events: TerminalDiagnosticEvent[] = [];
  for (let index = 0; index < ringCount; index += 1) {
    const event = ring[(ringStart + index) % MAX_EVENTS];
    if (event) events.push({ ...event });
  }
  return events;
}

function clear(): void {
  ringStart = 0;
  ringCount = 0;
}

export const terminalDiagnostics = {
  enabled(): boolean {
    return enabled;
  },
  /** Enabling clears stale records so a reproduction starts from a clean ring. */
  setEnabled(value: boolean): void {
    if (value) clear();
    enabled = value;
  },
  record,
  snapshot,
  clear,
};

function describeTarget(target: EventTarget | null): string {
  if (target instanceof HTMLTextAreaElement) return 'textarea';
  if (target instanceof HTMLElement) return target.tagName.toLowerCase();
  if (typeof Document !== 'undefined' && target instanceof Document) return 'document';
  if (typeof Window !== 'undefined' && target instanceof Window) return 'window';
  return target === null ? 'none' : 'unknown';
}

function keyDetails(event: KeyboardEvent): Record<string, unknown> {
  return {
    target: describeTarget(event.target),
    key: event.key,
    code: event.code,
    keyCode: event.keyCode,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    metaKey: event.metaKey,
    repeat: event.repeat,
    defaultPrevented: event.defaultPrevented,
    timeStamp: event.timeStamp,
  };
}

function textEditDetails(event: InputEvent): Record<string, unknown> {
  return {
    target: describeTarget(event.target),
    inputType: event.inputType,
    isComposing: event.isComposing,
    // WKWebView's keyCode-229 path flags these events composed=true even when
    // isComposing is false; the composition guard clears the flag before the
    // event reaches xterm, so the raw value is recorded here instead.
    composed: event.composed,
    defaultPrevented: event.defaultPrevented,
    timeStamp: event.timeStamp,
  };
}

function compositionDetails(event: CompositionEvent): Record<string, unknown> {
  return {
    target: describeTarget(event.target),
    defaultPrevented: event.defaultPrevented,
    timeStamp: event.timeStamp,
  };
}

export interface TerminalDomDiagnostics {
  dispose(): void;
}

/**
 * Capture-phase probe for the raw DOM event stream of one terminal session.
 *
 * Installed on the terminal host before the composition commit guard so every
 * event is recorded exactly as the engine dispatched it — including the
 * redundant trailing `input` the guard swallows. The probe never calls
 * `preventDefault` or `stopPropagation`, so event delivery and the guard's
 * behavior are untouched.
 */
export function installTerminalDomDiagnostics(
  host: HTMLElement,
  sessionId: string,
): TerminalDomDiagnostics {
  const onKeyEvent = (event: Event) => {
    if (!terminalDiagnostics.enabled()) return;
    terminalDiagnostics.record(
      sessionId,
      `dom.${event.type}`,
      null,
      keyDetails(event as KeyboardEvent),
    );
  };
  const onTextEdit = (event: Event) => {
    if (!terminalDiagnostics.enabled()) return;
    const input = event as InputEvent;
    terminalDiagnostics.record(
      sessionId,
      `dom.${event.type}`,
      input.data ?? null,
      textEditDetails(input),
    );
  };
  const onComposition = (event: Event) => {
    if (!terminalDiagnostics.enabled()) return;
    const composition = event as CompositionEvent;
    terminalDiagnostics.record(
      sessionId,
      `dom.${event.type}`,
      composition.data ?? null,
      compositionDetails(composition),
    );
  };
  const onFocusChange = (event: Event) => {
    if (!terminalDiagnostics.enabled()) return;
    terminalDiagnostics.record(sessionId, `dom.${event.type}`, null, {
      target: describeTarget(event.target),
      timeStamp: event.timeStamp,
    });
  };

  const listeners: Array<[string, EventListener]> = [
    ...KEY_EVENT_TYPES.map((type): [string, EventListener] => [type, onKeyEvent]),
    ...TEXT_EDIT_EVENT_TYPES.map((type): [string, EventListener] => [type, onTextEdit]),
    ...COMPOSITION_EVENT_TYPES.map((type): [string, EventListener] => [type, onComposition]),
    ...FOCUS_EVENT_TYPES.map((type): [string, EventListener] => [type, onFocusChange]),
  ];
  for (const [type, listener] of listeners) host.addEventListener(type, listener, true);

  return {
    dispose() {
      for (const [type, listener] of listeners) host.removeEventListener(type, listener, true);
    },
  };
}
