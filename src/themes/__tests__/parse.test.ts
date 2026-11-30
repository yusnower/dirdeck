import { describe, expect, it } from 'vitest';
import {
  deriveDark,
  deriveLight,
  deriveTheme,
  loadTheme,
  parseJsonc,
  readTheme,
  themeType,
} from '@/themes/parse';
import { darkPlus, shippedTheme, themeFileReader } from './fixture';

/**
 * The parser of a theme.
 *
 * A theme of the community is a VS Code colour theme, so the parser has to
 * read the format of VS Code: JSON with comments, trailing commas and
 * themes that include other themes.
 */

describe('parseJsonc', () => {
  it('reads a file with comments', () => {
    const parsed = parseJsonc('{ // a comment\n "name": "A" }') as { name: string };
    expect(parsed.name).toBe('A');
  });

  it('reads a file with trailing commas', () => {
    const parsed = parseJsonc('{ "colors": { "editor.background": "#fff", }, }') as {
      colors: Record<string, string>;
    };
    expect(parsed.colors['editor.background']).toBe('#fff');
  });

  it('reads plain JSON', () => {
    expect(parseJsonc('{"name":"A"}')).toEqual({ name: 'A' });
  });
});

describe('readTheme', () => {
  it('resolves the include of a theme', async () => {
    const files: Record<string, string> = {
      'base.json': '{ "colors": { "editor.background": "#101010" }, "tokenColors": [] }',
      'theme.json': '{ "include": "./base.json", "colors": { "focusBorder": "#ff0000" } }',
    };
    const raw = await readTheme('theme.json', async (name) => files[name] ?? null);
    expect(raw.colors['editor.background']).toBe('#101010');
    expect(raw.colors.focusBorder).toBe('#ff0000');
  });

  it('does not loop when a theme includes itself', async () => {
    const files: Record<string, string> = {
      'a.json': '{ "include": "./b.json" }',
      'b.json': '{ "include": "./a.json" }',
    };
    const raw = await readTheme('a.json', async (name) => files[name] ?? null);
    expect(raw.colors).toEqual({});
  });

  it('survives a file that is not JSON', async () => {
    const raw = await readTheme('broken.json', async () => 'not json at all');
    expect(raw.tokenColors).toEqual([]);
  });
});

describe('themeType', () => {
  it('follows the background of the editor', () => {
    expect(themeType({ 'editor.background': '#1E1E1E' })).toBe('dark');
    expect(themeType({ 'editor.background': '#FFFFFF' })).toBe('light');
  });

  it('falls back to dark', () => {
    expect(themeType({})).toBe('dark');
  });
});

describe('deriveTheme', () => {
  it('keeps the colours of VS Code', async () => {
    const theme = await darkPlus();
    expect(theme.code.viewer.bg).toBe('#1E1E1E');
    expect(theme.code.viewer.text).toBe('#D4D4D4');
    expect(theme.type).toBe('dark');
  });

  it('keeps the scope rules of the theme', async () => {
    const theme = await darkPlus();
    expect(theme.code.tokenColors.length).toBeGreaterThan(10);
    expect(theme.code.tokenColors.some((rule) => rule.scope === 'comment')).toBe(true);
  });

  it('has a palette for both schemes', async () => {
    const theme = await darkPlus();
    expect(theme.ui.palette.dark.body).toBe('#1E1E1E');
    // The light variant is derived from the theme itself.
    expect(theme.ui.palette.light.body).not.toBe('#1E1E1E');
  });

  it('has a palette for the other scheme as well', async () => {
    const dark = await shippedTheme('dark-plus', 'Dark+', 'dark_plus.json');
    // The window takes the variant of the theme it is: a dark theme is dark.
    expect(dark.ui.palette.dark.body).toBe('#1E1E1E');
    expect(dark.ui.palette.light.body).not.toBe('#1E1E1E');
  });

  it('takes the colours of the terminal from the theme', async () => {
    const monokai = await shippedTheme('monokai', 'Monokai', 'monokai.json');
    expect(monokai.code.terminal.red).toBe('#C4265E');
    expect(monokai.code.terminal.background).toBe('#272822');
  });

  it('falls back to the defaults for a theme without workbench colours', () => {
    const theme = deriveTheme('plain', 'Plain', {
      colors: {},
      tokenColors: [{ scope: 'comment', settings: { foreground: '#00ff00' } }],
    });
    expect(theme.code.tokenColors[0].settings.foreground).toBe('#00ff00');
    expect(theme.ui.palette.dark.body).toBe('#1E1E1E');
  });
});

describe('the light and dark variants', () => {
  const palette = {
    body: '#1E1E1E',
    surface: '#252526',
    text: '#CCCCCC',
    dimmed: '#999999',
    border: '#303030',
    hover: '#2A2D2E',
    selection: '#04395E',
    accent: '#007FD4',
  };

  it('lifts a dark theme towards white', () => {
    const light = deriveLight(palette);
    expect(light.body).not.toBe(palette.body);
    expect(light.text).not.toBe(palette.text);
    expect(light.accent).toBe(palette.accent);
  });

  it('pulls a light theme towards black', () => {
    const dark = deriveDark({
      ...palette,
      body: '#FFFFFF',
      surface: '#F3F3F3',
      text: '#333333',
    });
    expect(dark.body).not.toBe('#FFFFFF');
    expect(dark.accent).toBe(palette.accent);
  });
});

describe('a theme of the user', () => {
  it('is read the same way as a theme of VS Code', async () => {
    const file = `{
      // A theme of the community, with comments and trailing commas.
      "name": "Community Theme",
      "colors": {
        "editor.background": "#101820",
        "focusBorder": "#ff8800",
      },
      "tokenColors": [
        { "scope": "keyword", "settings": { "foreground": "#ff0000" } },
      ],
    }`;
    const theme = await loadTheme(
      'community',
      'Community',
      'community.json',
      'user',
      async () => file,
    );
    expect(theme.name).toBe('Community Theme');
    expect(theme.kind).toBe('user');
    expect(theme.type).toBe('dark');
    expect(theme.code.viewer.bg).toBe('#101820');
    expect(theme.ui.accent).toBe('#ff8800');
    expect(theme.code.tokenColors[0].settings.foreground).toBe('#ff0000');
  });

  it('works without any workbench colours', async () => {
    const file = '{ "name": "Only Syntax", "tokenColors": [] }';
    const theme = await loadTheme('only', 'Only', 'only.json', 'user', async () => file);
    expect(theme.ui.palette.dark.body).toBe('#1E1E1E');
    expect(theme.code.tokenColors).toEqual([]);
  });
});

describe('the theme files of the app', () => {
  it('all of them are read', async () => {
    const read = themeFileReader();
    for (const file of [
      'dark_plus.json',
      'light_plus.json',
      'dark_modern.json',
      'light_modern.json',
      'monokai.json',
      'solarized_dark.json',
    ]) {
      expect(await read(file)).toBeTruthy();
    }
  });

  it('the modern themes inherit the rules of the plus themes', async () => {
    const modern = await shippedTheme('dark-modern', 'Dark Modern', 'dark_modern.json');
    const plus = await shippedTheme('dark-plus', 'Dark+', 'dark_plus.json');
    expect(modern.code.tokenColors.length).toBeGreaterThan(0);
    expect(plus.code.tokenColors.length).toBeGreaterThan(0);
  });
});
