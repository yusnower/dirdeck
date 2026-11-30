/**
 * Composition commit guard for the integrated terminal.
 *
 * WebKit (the WKWebView embedding) fires one `input` event with
 * `inputType: 'insertText'` right after `compositionend`, carrying the
 * committed text. xterm.js listens for exactly that event kind to support
 * IMEs that insert text without any composition events (its "emoji IME"
 * path), so on WebKit every IME commit is forwarded to `onData` twice: once
 * by that input-event path and once by CompositionHelper's finalize timer,
 * which reads the committed text out of the textarea.
 *
 * The guard intercepts the redundant event on an ancestor of the xterm
 * textarea in the capture phase — so it runs before xterm's own textarea
 * listeners — and stops it from reaching them whenever its data matches a
 * text that was just committed by a composition. CompositionHelper's
 * finalize timer remains the single sender in that case, so nothing is
 * duplicated and nothing is lost: the timer reads the textarea, which
 * already contains the committed text.
 *
 * Events that must keep working are unaffected:
 * - insertions with no preceding composition (the emoji-IME path the xterm
 *   handler exists for) never match the recent-commit window;
 * - composition updates fire as `insertCompositionText`, which is never
 *   intercepted;
 * - paste arrives as `insertFromPaste` with a null `data`.
 *
 * A match only counts for a short window after its composition ends (the
 * redundant event is dispatched as part of the same editing operation), and
 * starting a new composition clears the window, so an unrelated insertion
 * of the same characters later on is never swallowed. No timers or delays
 * are involved; the guard is pure event ordering.
 *
 * The guard's second duty is a WebKit quirk: macOS WKWebView routes keys
 * through its IME pipeline when they carry keyCode 229 (notably the numeric
 * keypad) and then marks the resulting editing events with `composed: true`
 * even though the insertion itself is not a composition (`isComposing` is
 * false). xterm.js 5.5 forwards `insertText` input only when
 * `!ev.composed || !this._keyDownSeen`, so during a fast run of numpad keys
 * (keydown N+1 arriving before keyup N) every event looks like a composed
 * insertion during a keyDown and is swallowed — the DOM event fires but
 * nothing reaches xterm's onData or the IPC layer. For such legitimate
 * non-composition insertions the guard shadows the composed flag with an own
 * `composed: false` property in this capture-phase listener, which runs
 * before xterm's textarea listener, restoring the forward. If the engine
 * refuses the redefinition the event passes through unchanged (the pre-fix
 * behavior), never worse.
 */

/** How many recent composition commits participate in the match. */
const RECENT_COMMITS = 4;
/** A trailing commit input only counts as redundant within this window. */
const COMMIT_WINDOW_MS = 250;

interface Commit {
  data: string;
  time: number;
}

export interface CompositionGuard {
  dispose(): void;
}

export function installCompositionCommitGuard(host: HTMLElement): CompositionGuard {
  let recentCommits: Commit[] = [];
  let composing = false;

  const rememberCommit = (data: string | null) => {
    if (!data) return;
    recentCommits.push({ data, time: Date.now() });
    if (recentCommits.length > RECENT_COMMITS) recentCommits.shift();
  };

  const onKeyDown = (event: Event) => {
    if (!(event.target instanceof HTMLTextAreaElement) || composing) return;
    const key = event as KeyboardEvent;
    if (key.keyCode !== 229 || !key.code.startsWith('Numpad') || key.isComposing) return;
    // xterm also snapshots the textarea for keyCode 229 and later forwards
    // the diff. The normalized insertText below is the single delivery path
    // for keypad input, so the snapshot watcher must not start.
    event.stopPropagation();
  };

  const onCompositionStart = (event: Event) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    composing = true;
    // The previous commit's trailing input was dispatched as part of that
    // commit's editing operation, long before a new composition began.
    recentCommits = [];
  };

  const onCompositionEnd = (event: Event) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    composing = false;
    rememberCommit((event as CompositionEvent).data ?? null);
  };

  const onInput = (event: Event) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    const input = event as InputEvent;
    // The redundant trailing commit event is always insertText; every other
    // insertion kind (composition updates, paste, drop) is left alone.
    if (input.inputType !== 'insertText' || !input.data) return;
    const now = Date.now();
    const redundantIndex = recentCommits.findIndex(
      (commit) => commit.data === input.data && now - commit.time < COMMIT_WINDOW_MS,
    );
    if (redundantIndex >= 0) {
      // Each composition produces only one redundant event. Consuming the
      // match also lets a legitimate, identical insertion immediately after
      // it pass. CompositionHelper's pending finalize timer sends this text
      // exactly once; swallowing the duplicate here keeps one send per
      // commit, so the composed-flag fix below must not revive it.
      recentCommits.splice(redundantIndex, 1);
      event.stopPropagation();
      return;
    }
    unmarkComposedInsertion(input);
  };

  host.addEventListener('keydown', onKeyDown, true);
  host.addEventListener('compositionstart', onCompositionStart, true);
  host.addEventListener('compositionend', onCompositionEnd, true);
  host.addEventListener('input', onInput, true);

  return {
    dispose() {
      host.removeEventListener('keydown', onKeyDown, true);
      host.removeEventListener('compositionstart', onCompositionStart, true);
      host.removeEventListener('compositionend', onCompositionEnd, true);
      host.removeEventListener('input', onInput, true);
    },
  };
}

/**
 * WKWebView attaches `composed: true` to editing events whose key went
 * through the keyCode-229 IME path (e.g. numpad digits) even when the
 * insertion is not a composition. xterm 5.5 reads `ev.composed` together
 * with its `_keyDownSeen` flag and drops exactly those events. Shadow the
 * flag with an own property so xterm's textarea listener (which runs after
 * this capture-phase one) sees a plain insertion. Events that are part of a
 * real composition (`isComposing`) are left untouched, as are events the
 * engine already dispatches with `composed: false` (plain ASCII, emoji IME,
 * paste). A failed redefinition falls back to passing the event through
 * unchanged, which is the pre-fix behavior.
 */
function unmarkComposedInsertion(input: InputEvent): void {
  if (input.isComposing || !input.composed) return;
  try {
    Object.defineProperty(input, 'composed', { configurable: true, value: false });
  } catch {
    // The engine denied the own property; nothing was changed.
  }
}
