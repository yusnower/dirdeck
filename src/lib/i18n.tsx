import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import en from './locales/en.json';
import zhCN from './locales/zh-CN.json';
import zhTW from './locales/zh-TW.json';
import ja from './locales/ja.json';
import de from './locales/de.json';
import fr from './locales/fr.json';
import es from './locales/es.json';
import ko from './locales/ko.json';
import ptBR from './locales/pt-BR.json';

export const LOCALES = ['en', 'zh-CN', 'zh-TW', 'ja', 'de', 'fr', 'es', 'ko', 'pt-BR'] as const;
export type Locale = (typeof LOCALES)[number];
export type MessageId = keyof typeof en;
export type MessageValues = Record<string, string | number>;

export const LOCALE_STORAGE_KEY = 'dirdeck.locale';
export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  ja: '日本語',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  ko: '한국어',
  'pt-BR': 'Português (BR)',
};

const catalogs: Record<Locale, Record<MessageId, string>> = {
  en,
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  ja,
  de,
  fr,
  es,
  ko,
  'pt-BR': ptBR,
};

export function isLocale(value: string | null): value is Locale {
  return value !== null && Object.hasOwn(catalogs, value);
}

function matchLocale(tag: string): Locale | undefined {
  try {
    const { language, script, region } = new Intl.Locale(tag);
    if (language === 'zh') {
      if (script === 'Hant') return 'zh-TW';
      if (script === 'Hans') return 'zh-CN';
      return region === 'TW' || region === 'HK' || region === 'MO' ? 'zh-TW' : 'zh-CN';
    }
    if (language === 'pt') return 'pt-BR';
    if (isLocale(language)) return language;
  } catch {
    // Ignore invalid language tags and try the next system preference.
  }
}

function detectLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch {
    // Language detection still works when storage is unavailable.
  }

  if (typeof navigator !== 'undefined') {
    const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const language of languages) {
      const locale = matchLocale(language);
      if (locale) return locale;
    }
  }
  return 'en';
}

let currentLocale: Locale = 'en';

export function getLocale(): Locale {
  return currentLocale;
}

export function translate(locale: Locale, message: MessageId, values?: MessageValues): string {
  const template = catalogs[locale][message];
  if (!values) return template;
  return template.replace(/\{([^{}]+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  );
}

export function t(message: MessageId, values?: MessageValues): string {
  return translate(currentLocale, message, values);
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (message: MessageId, values?: MessageValues) => string;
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

/** Render a localized sentence containing formatted placeholders in any order. */
export function Trans({ id, values }: { id: MessageId; values: Record<string, ReactNode> }) {
  const { t } = useI18n();

  return t(id)
    .split(/(\{[^{}]+\})/g)
    .map((part, index) => {
      if (index % 2 === 0) return part;
      const name = part.slice(1, -1);
      return <Fragment key={index}>{Object.hasOwn(values, name) ? values[name] : part}</Fragment>;
    });
}
