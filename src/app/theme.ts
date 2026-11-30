import {
  createTheme as createMantineTheme,
  type MantineColorsTuple,
  type MantineTheme,
  type MantineThemeOverride,
} from '@mantine/core';
import { IS_WINDOWS, monoFontStack, uiFontStack } from '@/lib/fonts';
import { colorPalette } from '@/lib/color';
import type { UiPalette, UiTheme } from '@/themes/types';

/**
 * The application theme.
 *
 * The fonts follow the preferences and the colours follow the interface
 * theme, so the theme is built from them instead of being a constant.
 */

/** The colours used before a theme has been chosen. */
export const DEFAULT_PALETTE: UiPalette = {
  body: '#ffffff',
  surface: '#f8f9fa',
  text: '#1a1b1e',
  dimmed: '#5c5f66',
  border: '#dee2e6',
  hover: '#f1f3f5',
  selection: '#e9ecef',
  accent: '#339af0',
};

/** The name of the Mantine colour that carries the accent of the theme. */
export const ACCENT_COLOR = 'dd-accent';

/** The Mantine variables that follow the palette of the interface theme. */
function paletteVariables(palette: UiPalette): Record<string, string> {
  return {
    '--mantine-color-body': palette.body,
    '--mantine-color-text': palette.text,
    '--mantine-color-dimmed': palette.dimmed,
    '--mantine-color-placeholder': palette.dimmed,
    '--mantine-color-default-color': palette.text,
    '--mantine-color-default-hover': palette.hover,
    '--mantine-color-default-border': palette.border,
    '--mantine-color-default-placeholder': palette.dimmed,
    '--dd-bg-canvas': palette.body,
    '--dd-bg-chrome': palette.surface,
    '--dd-selection-bg': palette.selection,
    '--dd-accent': palette.accent,
  };
}

/**
 * The Mantine variables that follow the palette of the interface theme.
 *
 * The palette replaces the surfaces of Mantine, so the window looks like the
 * theme and not like the default of the library.
 */
export function buildCssVariablesResolver(): (theme: MantineTheme) => {
  variables: Record<string, string>;
  light: Record<string, string>;
  dark: Record<string, string>;
} {
  return (theme: MantineTheme) => {
    const palette = theme.other?.ddPalette as { dark: UiPalette; light: UiPalette } | undefined;
    if (!palette) return { variables: {}, light: {}, dark: {} };
    return {
      variables: {},
      light: paletteVariables(palette.light),
      dark: paletteVariables(palette.dark),
    };
  };
}

export function buildTheme(prefs?: {
  uiFont?: string | null;
  monoFont?: string | null;
  uiTheme?: UiTheme | null;
}): MantineThemeOverride {
  const uiTheme = prefs?.uiTheme ?? null;
  const accent = uiTheme?.accent ?? DEFAULT_PALETTE.accent;
  const dark = uiTheme?.palette.dark ?? DEFAULT_PALETTE;
  const light = uiTheme?.palette.light ?? DEFAULT_PALETTE;

  return createMantineTheme({
    primaryColor: ACCENT_COLOR,
    primaryShade: { light: 6, dark: 7 },
    defaultRadius: 'sm',
    radius: {
      xs: '3px',
      sm: '5px',
      md: '7px',
      lg: '9px',
      xl: '12px',
    },
    fontFamily: uiFontStack(prefs?.uiFont),
    fontFamilyMonospace: monoFontStack(prefs?.monoFont),
    fontSizes: {
      xs: IS_WINDOWS ? '12px' : '11px',
      sm: IS_WINDOWS ? '13px' : '12.5px',
      md: IS_WINDOWS ? '14px' : '13.5px',
      lg: '15px',
      xl: '18px',
    },
    headings: {
      fontFamily: uiFontStack(prefs?.uiFont),
      // Mantine expects an object per size; a plain string is ignored.
      sizes: {
        h1: { fontSize: '22px', lineHeight: '1.3' },
        h2: { fontSize: '18px', lineHeight: '1.35' },
        h3: { fontSize: '15px', lineHeight: '1.4' },
      },
    },
    colors: {
      [ACCENT_COLOR]: colorPalette(accent) as unknown as MantineColorsTuple,
    },
    other: {
      ddPalette: { dark, light },
    },
    components: {
      Badge: {
        defaultProps: {
          radius: 'xs',
        },
      },
      Button: {
        defaultProps: {
          radius: 'sm',
        },
      },
      ActionIcon: {
        defaultProps: {
          variant: 'subtle',
          color: 'gray',
          radius: 'sm',
        },
      },
      Menu: {
        defaultProps: {
          withArrow: false,
          offset: 4,
          middlewares: { flip: { padding: 8 }, shift: { padding: 8, crossAxis: true } },
          transitionProps: { duration: 100 },
        },
      },
      Popover: {
        defaultProps: {
          withArrow: false,
          offset: 4,
          middlewares: { flip: { padding: 8 }, shift: { padding: 8, crossAxis: true } },
        },
      },
      Tooltip: {
        defaultProps: {
          openDelay: 450,
          withArrow: false,
          offset: 6,
          zIndex: 500,
          middlewares: { flip: { padding: 8 }, shift: { padding: 8 } },
          transitionProps: { duration: 100 },
        },
      },
    },
  });
}
