import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { grammarFor, initTextMate, setTextMateTheme, tokenizeLine } from '@/lib/textmate';
import { darkPlus } from '@/themes/__tests__/fixture';

/**
 * The syntax colours of a theme.
 *
 * The engine of TextMate resolves the colours, so the test loads the real
 * grammar of VS Code and the real rules of the Dark+ theme and checks that
 * the colours come out the way VS Code shows them.
 */

const root = process.cwd();

function wasmBytes(): ArrayBuffer {
  const file = readFileSync(resolvePath(root, 'node_modules/vscode-oniguruma/release/onig.wasm'));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
}

/**
 * The files of the engine are served from disk.
 *
 * The window has no server, so the requests of the engine are answered here:
 * the regular expression engine and the grammar of every scope.
 */
function serveFromDisk(url: string): Response {
  if (url.includes('onig.wasm')) {
    return new Response(wasmBytes());
  }
  const file = /grammars\/(.+)\.json$/.exec(url)?.[1];
  if (file) {
    const body = readFileSync(resolvePath(root, `public/grammars/${file}.json`), 'utf8');
    return new Response(body);
  }
  return new Response('not found', { status: 404 });
}

beforeAll(async () => {
  vi.stubGlobal('fetch', (input: string | URL) => Promise.resolve(serveFromDisk(String(input))));
  await initTextMate();
  const theme = await darkPlus();
  await setTextMateTheme(theme.code.id, theme.code.tokenColors, theme.code.viewer.text);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

async function colorsOf(line: string, scope = 'source.ts') {
  const grammar = await grammarFor(scope);
  const result = tokenizeLine(line, grammar, null);
  return result.tokens.map((token) => ({ text: token.text, color: token.color }));
}

describe('the TextMate engine', () => {
  it('colours a keyword the way VS Code does', async () => {
    const tokens = await colorsOf('const answer = 42;');
    const keyword = tokens.find((token) => token.text === 'const');
    expect(keyword?.color).toBe('#569CD6');
  });

  it('colours a number and a comment', async () => {
    const tokens = await colorsOf('const answer = 42; // note');
    const number = tokens.find((token) => token.text === '42');
    const comment = tokens.find((token) => token.text.includes('note'));
    expect(number?.color).toBe('#B5CEA8');
    expect(comment?.color).toBe('#6A9955');
  });

  it('uses the foreground of the theme for plain text', async () => {
    const tokens = await colorsOf('const answer = 42;');
    const plain = tokens.find((token) => token.text.includes('='));
    expect(plain?.color).toBe('#D4D4D4');
  });

  it('marks a keyword of another grammar with the same rules', async () => {
    const tokens = await colorsOf('{ "a": true }', 'source.json.comments');
    const keyword = tokens.find((token) => token.text === 'true');
    expect(keyword?.color).toBe('#569CD6');
  });
});
