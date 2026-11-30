import { beforeAll, describe, expect, it } from 'vitest';
import { TERMINAL_FONT_FAMILY, terminalTheme } from '@/features/terminal/terminal-theme';
import { IS_WINDOWS } from '@/lib/fonts';
import { shippedTheme } from '@/themes/__tests__/fixture';
import type { CodeTheme } from '@/themes/types';

describe('terminalTheme', () => {
  let dark: CodeTheme;
  let light: CodeTheme;

  beforeAll(async () => {
    dark = (await shippedTheme('dark-plus', 'Dark+', 'dark_plus.json')).code;
    light = (await shippedTheme('light-plus', 'Light+', 'light_plus.json')).code;
  });

  it('takes the colours of the code theme', () => {
    const theme = terminalTheme(dark);
    expect(theme.background).toBe(dark.viewer.bg);
    expect(theme.foreground).toBe(dark.viewer.text);
    expect(theme.red).toBeTruthy();
  });

  it('follows a light code theme as well', () => {
    const theme = terminalTheme(light);
    expect(theme.background).toBe(light.viewer.bg);
    expect(theme.foreground).toBe(light.viewer.text);
    expect(theme.blue).toBeTruthy();
  });

  it('uses a monospace stack with common fallbacks', () => {
    expect(TERMINAL_FONT_FAMILY).toContain(IS_WINDOWS ? 'Consolas' : 'Menlo');
    expect(TERMINAL_FONT_FAMILY).toContain('monospace');
  });
});
