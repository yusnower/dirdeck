import { describe, expect, it } from 'vitest';
import {
  codeFontSizePx,
  codeFontSizeValue,
  codeLineHeight,
  DEFAULT_CODE_FONT_SIZE,
  diffLineHeight,
  MAX_CODE_FONT_SIZE,
  MIN_CODE_FONT_SIZE,
  monoFontStack,
  uiFontStack,
  uiScaleFromSize,
} from '@/lib/fonts';

/**
 * The size of the code.
 *
 * The code is read for hours, so it has a size of its own. The window is
 * zoomed by the size of the interface, so the size of the code is divided by
 * that zoom: what the reader sees is the size they picked.
 */

describe('codeFontSizeValue', () => {
  it('keeps a size that can be read', () => {
    expect(codeFontSizeValue(15)).toBe(15);
    expect(codeFontSizeValue(2)).toBe(MIN_CODE_FONT_SIZE);
    expect(codeFontSizeValue(99)).toBe(MAX_CODE_FONT_SIZE);
  });

  it('falls back to the default', () => {
    expect(codeFontSizeValue(undefined)).toBe(DEFAULT_CODE_FONT_SIZE);
    expect(codeFontSizeValue(null)).toBe(DEFAULT_CODE_FONT_SIZE);
    expect(codeFontSizeValue(Number.NaN)).toBe(DEFAULT_CODE_FONT_SIZE);
  });
});

describe('codeFontSizePx', () => {
  it('is the size the reader asked for', () => {
    // The interface is at its own size, so nothing is divided.
    expect(codeFontSizePx(14, 13)).toBe(14);
  });

  it('does not change with the size of the interface', () => {
    const small = codeFontSizePx(14, 13) * uiScaleFromSize(13);
    const large = codeFontSizePx(14, 20) * uiScaleFromSize(20);
    expect(small).toBeCloseTo(14);
    expect(large).toBeCloseTo(14);
  });
});

describe('the height of a line', () => {
  it('follows the size of the code', () => {
    expect(codeLineHeight(13, 13)).toBe(Math.round(13 * 1.6));
    expect(diffLineHeight(13, 13)).toBe(Math.round(13 * 1.8));
  });

  it('grows with the size', () => {
    expect(codeLineHeight(20, 13)).toBeGreaterThan(codeLineHeight(13, 13));
  });
});

describe('Windows system fonts', () => {
  it('uses Windows fonts and includes a Simplified Chinese fallback', () => {
    expect(uiFontStack('system', true)).toMatch(/^"Segoe UI Variable".*"Microsoft YaHei UI"/);
    expect(monoFontStack(undefined, true)).toMatch(/^"Cascadia Mono", Consolas/);
  });

  it('honors explicit font choices', () => {
    expect(uiFontStack('verdana', true)).toBe(uiFontStack('verdana', false));
    expect(monoFontStack('courier', true)).toBe(monoFontStack('courier', false));
  });
});
