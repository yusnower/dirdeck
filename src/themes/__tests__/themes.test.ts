import { describe, expect, it } from 'vitest';
import { DEFAULT_CODE_THEME_ID, DEFAULT_UI_THEME_ID, themeOptions } from '@/themes';
import { colorPalette, hexToHsl, hslToHex } from '@/lib/color';
import { deriveTheme } from '@/themes/parse';

describe('the scheme of the window', () => {
  it('is the one of the interface theme', () => {
    // A theme is either a light one or a dark one, so the theme decides and
    // there is nothing to choose.
    const dark = deriveTheme('dark-modern', 'Dark Modern', {
      colors: {},
      tokenColors: [],
    }).ui;
    const light = deriveTheme('light-modern', 'Light Modern', {
      colors: { 'editor.background': '#FFFFFF' },
      tokenColors: [],
    }).ui;
    expect(dark.type).toBe('dark');
    expect(light.type).toBe('light');
  });
});

describe('the defaults', () => {
  it('name the themes that ship with the app', () => {
    expect(DEFAULT_UI_THEME_ID).toBe('dark-modern');
    expect(DEFAULT_CODE_THEME_ID).toBe('dark-plus');
  });
});

describe('themeOptions', () => {
  it('turns the themes into the options of a picker', () => {
    expect(themeOptions([{ id: 'a', name: 'A' }])).toEqual([{ value: 'a', label: 'A' }]);
  });
});

describe('the colour helpers', () => {
  it('reads and writes a colour', () => {
    const hsl = hexToHsl('#007fd4');
    expect(hslToHex(hsl)).toBe('#007fd4');
  });

  it('builds ten shades with the accent as the sixth one', () => {
    const palette = colorPalette('#007fd4');
    expect(palette).toHaveLength(10);
    expect(palette[6]).toBe('#007fd4');
  });

  it('makes the shades lighter towards the front', () => {
    const palette = colorPalette('#007fd4');
    expect(hexToHsl(palette[0]).l).toBeGreaterThan(hexToHsl(palette[6]).l);
    expect(hexToHsl(palette[9]).l).toBeLessThan(hexToHsl(palette[6]).l);
  });
});
