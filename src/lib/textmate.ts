import { INITIAL, Registry, type IGrammar, type StateStack } from 'vscode-textmate';
import { OnigScanner, OnigString, loadWASM } from 'vscode-oniguruma';
import wasmUrl from 'vscode-oniguruma/release/onig.wasm?url';
import type { TokenColorRule } from '@/themes/types';

/**
 * The TextMate engine.
 *
 * The grammars are the ones VS Code ships and the colours are resolved by
 * the theme engine of TextMate itself, so the syntax colours of a code view
 * are the colours of the theme and not an approximation of them.
 */

/** The grammar file of every scope the app can highlight. */
const GRAMMAR_FILES: Record<string, string> = {
  'source.c': 'c',
  'source.cpp': 'cpp',
  'source.cpp.embedded.macro': 'cpp-macro',
  'source.cs': 'csharp',
  'source.css': 'css',
  'source.diff': 'diff',
  'source.dockerfile': 'dockerfile',
  'source.go': 'go',
  'source.ini': 'ini',
  'source.java': 'java',
  'source.js': 'js',
  'source.js.regexp': 'js-regexp',
  'source.json': 'json-core',
  'source.json.comments': 'json',
  'source.makefile': 'makefile',
  'source.php': 'php',
  'source.python': 'python',
  'source.ruby': 'ruby',
  'source.rust': 'rust',
  'source.shell': 'shell',
  'source.sql': 'sql',
  'source.swift': 'swift',
  'source.ts': 'ts',
  'source.tsx': 'tsx',
  'source.yaml': 'yaml',
  'source.yaml.1.2': 'yaml-12',
  'source.yaml.embedded': 'yaml-embedded',
  'text.html.basic': 'html',
  'text.html.markdown': 'markdown',
  'text.xml': 'xml',
};

/**
 * The scopes a grammar includes.
 *
 * TextMate resolves an `include` by asking for the other scope, so the
 * grammars that are pulled in have to be loaded as well. The ones that are
 * not shipped with the app are simply left out; the rules that need them
 * stay unmatched, which is what VS Code does for a missing extension.
 */
const GRAMMAR_DEPENDENCIES: Record<string, string[]> = {
  'source.cpp': ['source.c', 'source.cpp.embedded.macro'],
  'source.js': ['source.js.regexp'],
  'source.json.comments': ['source.json'],
  'source.php': ['text.xml', 'source.json'],
  'source.ruby': ['text.xml'],
  'source.tsx': ['source.ts'],
  'source.yaml': ['source.yaml.1.2', 'source.yaml.embedded'],
  'text.html.markdown': [
    'text.html.basic',
    'source.json',
    'source.tsx',
    'source.js.regexp',
    'source.makefile',
    'text.xml',
  ],
};

/**
 * The bit fields of the token metadata.
 *
 * The engine packs the colour of a token, its font style and its background
 * into one number. The masks are the ones the engine itself uses.
 */
const FOREGROUND_MASK = 0xff8000;
const FONT_STYLE_MASK = 0x7800;

/** The bits of the font style. */
const FONT_ITALIC = 1;
const FONT_BOLD = 2;
const FONT_UNDERLINE = 4;
const FONT_STRIKETHROUGH = 8;

let registry: Registry | null = null;
let pending: Promise<Registry> | null = null;

/** The colours of the active theme, by the id the engine assigns to them. */
let colorMap: string[] = [];

/** The theme the engine holds. */
let activeThemeId: string | null = null;

/** The grammars that failed to load, so the engine does not retry them. */
const failed = new Set<string>();

/**
 * Load the regular expression engine.
 *
 * The WebAssembly module is fetched once; the caller can pass the bytes
 * instead, which keeps the engine testable outside a browser.
 */
export async function initTextMate(
  wasm?: ArrayBuffer,
  loadGrammar?: (scopeName: string) => Promise<unknown | null>,
): Promise<Registry> {
  if (registry) return registry;
  if (pending) return pending;
  pending = (async () => {
    let bytes: ArrayBuffer;
    try {
      bytes = wasm ?? (await fetch(wasmUrl).then((response) => response.arrayBuffer()));
    } catch (error) {
      // Without the regular expression engine the code is shown as plain
      // text, which is still readable.
      console.warn('the TextMate engine could not be loaded', error);
      throw error;
    }
    await loadWASM(bytes as ArrayBuffer);
    registry = new Registry({
      onigLib: Promise.resolve({
        // The scanner of oniguruma is the one the engine expects; the option
        // flags live in two different enums, so the scanner is handed over
        // as it is.
        createOnigScanner: (sources: string[]) => new OnigScanner(sources) as never,
        createOnigString: (source: string) => new OnigString(source) as never,
      }),
      loadGrammar: async (scopeName: string) => {
        if (loadGrammar) return (await loadGrammar(scopeName)) as never;
        const file = GRAMMAR_FILES[scopeName];
        if (!file) return null;
        try {
          const response = await fetch(`${import.meta.env.BASE_URL}grammars/${file}.json`);
          if (!response.ok) return null;
          return (await response.json()) as never;
        } catch {
          return null;
        }
      },
    });
    return registry;
  })();
  try {
    return await pending;
  } finally {
    pending = null;
  }
}

/**
 * Give the engine the theme.
 *
 * The rules are the ones of the VS Code theme. The rule with an empty scope
 * is the default of the theme, the way VS Code uses the foreground colour of
 * the editor for everything the theme does not name.
 *
 * The engine holds one theme at a time, so the theme is switched whenever it
 * changes. Switching it drops the state of the grammars, which is why the
 * lines are tokenised again after a switch.
 */
export function setTextMateTheme(
  themeId: string,
  rules: TokenColorRule[],
  foreground: string,
): boolean {
  if (!registry) return false;
  if (activeThemeId === themeId) return true;
  const settings = [
    { scope: '', settings: { foreground } },
    ...rules
      .filter((rule) => rule.scope)
      .map((rule) => ({ scope: rule.scope, settings: rule.settings })),
  ];
  registry.setTheme({ settings } as never);
  colorMap = registry.getColorMap();
  activeThemeId = themeId;
  return true;
}

/** The theme the engine holds. */
export function currentThemeId(): string | null {
  return activeThemeId;
}

/** The grammar of a scope, or `null` when it is not available. */
export async function grammarFor(scopeName: string): Promise<IGrammar | null> {
  if (!scopeName || failed.has(scopeName)) return null;
  let engine: Registry;
  try {
    engine = await initTextMate();
  } catch {
    // Without the engine there is no grammar; the code stays plain text.
    failed.add(scopeName);
    return null;
  }
  const grammar = await engine.loadGrammar(scopeName);
  if (!grammar) {
    failed.add(scopeName);
    return null;
  }
  return grammar;
}

/** The file of the grammar of a scope. */
export function grammarFileFor(scopeName: string): string | null {
  return GRAMMAR_FILES[scopeName] ?? null;
}

/** The scopes a grammar pulls in. */
export function dependenciesOf(scopeName: string): string[] {
  return GRAMMAR_DEPENDENCIES[scopeName] ?? [];
}

/** A token of a highlighted line. */
export interface HighlightedToken {
  text: string;
  color?: string;
  fontStyle?: string;
}

/** A highlighted line and the grammar state that follows it. */
export interface HighlightedLine {
  tokens: HighlightedToken[];
  ruleStack: StateStack | null;
}

/**
 * Tokenise a line with the state that follows the previous one.
 *
 * The grammar has to be loaded already; the caller keeps the rule stack of
 * the previous line and hands it over.
 */
export function tokenizeLine(
  line: string,
  grammar: IGrammar | null,
  ruleStack: StateStack | null,
): HighlightedLine {
  if (!grammar) {
    return { tokens: [{ text: line }], ruleStack };
  }
  const result = grammar.tokenizeLine2(line, ruleStack ?? INITIAL);
  const metadata = result.tokens;
  const tokens: HighlightedToken[] = [];
  for (let index = 0; index < metadata.length; index += 2) {
    const start = metadata[index];
    const packed = metadata[index + 1];
    const end = index + 2 < metadata.length ? metadata[index + 2] : line.length;
    const text = line.slice(start, end);
    if (!text) continue;
    const token: HighlightedToken = { text };
    const color = colorMap[(packed & FOREGROUND_MASK) >>> 15];
    if (color) token.color = color;
    const style = (packed & FONT_STYLE_MASK) >>> 11;
    if (style) {
      const parts: string[] = [];
      if (style & FONT_ITALIC) parts.push('italic');
      if (style & FONT_BOLD) parts.push('bold');
      if (style & FONT_UNDERLINE) parts.push('underline');
      if (style & FONT_STRIKETHROUGH) parts.push('strikethrough');
      if (parts.length) token.fontStyle = parts.join(' ');
    }
    tokens.push(token);
  }
  return { tokens, ruleStack: result.ruleStack };
}
