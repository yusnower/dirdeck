import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type Locale = 'en' | 'zh-CN';

export interface LocalizedMessage {
  en: string;
  'zh-CN': string;
}

export type MessageValues = Record<string, string | number>;

export const LOCALE_STORAGE_KEY = 'dirdeck.locale';
export const LOCALES: Locale[] = ['en', 'zh-CN'];
export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  'zh-CN': '简体中文',
};

let currentLocale: Locale = 'en';

function translate(locale: Locale, message: LocalizedMessage, values?: MessageValues): string {
  const template = message[locale];
  if (!values) return template;
  return template.replace(/\{([^{}]+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  );
}

function detectLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'en' || stored === 'zh-CN') return stored;
  } catch {
    // Language detection still works when storage is unavailable.
  }

  if (typeof navigator !== 'undefined') {
    const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
    if (languages.some((language) => language.toLowerCase().startsWith('zh'))) return 'zh-CN';
  }
  return 'en';
}

export function getLocale(): Locale {
  return currentLocale;
}

export function t(message: LocalizedMessage, values?: MessageValues): string {
  return translate(currentLocale, message, values);
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (message: LocalizedMessage, values?: MessageValues) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => undefined,
  t: (message, values) => translate('en', message, values),
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectLocale);

  const setLocale = useCallback((next: Locale) => {
    currentLocale = next;
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // The selected language still applies for this session.
    }
    setLocaleState(next);
  }, []);

  useEffect(() => {
    currentLocale = locale;
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (message, values) => translate(locale, message, values),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
