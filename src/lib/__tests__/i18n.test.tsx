import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let i18n: typeof import('@/lib/i18n');

function Probe() {
  const { locale, setLocale, t } = i18n.useI18n();
  return (
    <div>
      <output data-testid="locale">{locale}</output>
      <output data-testid="text">{t('actions.openInFailed', { name: 'Kimi' })}</output>
      <button type="button" onClick={() => setLocale('zh-CN')}>
        switch-zh
      </button>
      <button type="button" onClick={() => setLocale('en')}>
        switch-en
      </button>
    </div>
  );
}

function mockNavigatorLanguages(languages: string[]) {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(languages[0] ?? 'en-US');
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
}

beforeEach(async () => {
  localStorage.clear();
  document.documentElement.removeAttribute('lang');
  vi.resetModules();
  i18n = await import('@/lib/i18n');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('standalone t (non-React modules)', () => {
  it('resolves to English without a provider', () => {
    expect(i18n.t('appHeader.settings')).toBe('Settings');
    expect(i18n.getLocale()).toBe('en');
  });

  it('interpolates {placeholder} values', () => {
    expect(i18n.t('actions.openInFailed', { name: 'Kimi' })).toBe('Could not open in Kimi');
  });

  it('stringifies numeric values', () => {
    expect(i18n.t('app.lastScan', { count: 3 })).toBe('Last scan 3 directories');
  });

  it('leaves unknown placeholders untouched', () => {
    expect(i18n.t('actions.openInFailed', {})).toBe('Could not open in {name}');
  });

  it('returns the raw template when no values are given', () => {
    expect(i18n.t('actions.openInFailed')).toBe('Could not open in {name}');
  });
});

describe('locale detection', () => {
  it('defaults to English on an English system', () => {
    render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );
    expect(screen.getByTestId('locale')).toHaveTextContent('en');
    expect(screen.getByTestId('text')).toHaveTextContent('Could not open in Kimi');
  });

  it('starts in Simplified Chinese when the system language is Chinese', () => {
    mockNavigatorLanguages(['zh-CN', 'zh', 'en']);
    render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );
    expect(screen.getByTestId('locale')).toHaveTextContent('zh-CN');
    expect(screen.getByTestId('text')).toHaveTextContent('无法使用 Kimi 打开');
    expect(document.documentElement.lang).toBe('zh-CN');
  });

  it.each([
    [['zh-Hant', 'zh'], 'zh-TW'],
    [['zh-HK'], 'zh-TW'],
    [['zh-MO'], 'zh-TW'],
    [['zh-Hans-HK'], 'zh-CN'],
    [['en-GB', 'zh-CN'], 'en'],
    [['it-IT', 'ja-JP'], 'ja'],
    [['de-AT'], 'de'],
    [['fr-CA'], 'fr'],
    [['es-MX'], 'es'],
    [['ko-KR'], 'ko'],
    [['pt-PT'], 'pt-BR'],
    [['nl-NL', 'bad_tag'], 'en'],
  ])('chooses the first supported locale from %j', (languages, expected) => {
    mockNavigatorLanguages(languages);
    render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );
    expect(screen.getByTestId('locale').textContent).toBe(expected);
    expect(document.documentElement.lang).toBe(expected);
  });

  it('prefers the stored locale over the system language', () => {
    mockNavigatorLanguages(['ja-JP']);
    localStorage.setItem('dirdeck.locale', 'pt-BR');
    render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );
    expect(screen.getByTestId('locale')).toHaveTextContent('pt-BR');
  });

  it('keeps a stored English locale on a Chinese system', () => {
    mockNavigatorLanguages(['zh-CN']);
    localStorage.setItem('dirdeck.locale', 'en');
    render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );
    expect(screen.getByTestId('locale')).toHaveTextContent('en');
  });

  it('ignores an unrecognized stored value and falls back to the system language', () => {
    localStorage.setItem('dirdeck.locale', 'ru');
    render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );
    expect(screen.getByTestId('locale')).toHaveTextContent('en');
  });
});

describe('locale switching', () => {
  it('updates text, html lang, module state, and persistence', () => {
    render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'switch-zh' }));
    expect(screen.getByTestId('text')).toHaveTextContent('无法使用 Kimi 打开');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(i18n.getLocale()).toBe('zh-CN');
    expect(localStorage.getItem('dirdeck.locale')).toBe('zh-CN');

    fireEvent.click(screen.getByRole('button', { name: 'switch-en' }));
    expect(screen.getByTestId('text')).toHaveTextContent('Could not open in Kimi');
    expect(document.documentElement.lang).toBe('en');
    expect(i18n.getLocale()).toBe('en');
    expect(localStorage.getItem('dirdeck.locale')).toBe('en');
  });

  it('updates the standalone t used by non-React modules after switching', () => {
    render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'switch-zh' }));
    expect(i18n.t('appHeader.settings')).toBe('设置');
    expect(i18n.getLocale()).toBe('zh-CN');
  });

  it('restores the stored locale across remounts', () => {
    const first = render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'switch-zh' }));
    first.unmount();

    render(
      <i18n.I18nProvider>
        <Probe />
      </i18n.I18nProvider>,
    );
    expect(screen.getByTestId('locale')).toHaveTextContent('zh-CN');
    expect(screen.getByTestId('text')).toHaveTextContent('无法使用 Kimi 打开');
  });
});

it('supports formatted placeholders in the translated word order', () => {
  localStorage.setItem('dirdeck.locale', 'de');
  render(
    <i18n.I18nProvider>
      <p data-testid="trash-prompt">
        <i18n.Trans
          id="deleteEntryDialog.moveToTrashPrompt"
          values={{ name: <strong>example.txt</strong> }}
        />
      </p>
    </i18n.I18nProvider>,
  );
  const prompt = screen.getByTestId('trash-prompt');
  expect(prompt).toHaveTextContent(
    'example.txt löschen? Wenn möglich, wird der Systempapierkorb verwendet.',
  );
  expect(prompt.querySelector('strong')).toHaveTextContent('example.txt');
});

describe('without a provider', () => {
  it('useI18n falls back to English output', () => {
    render(<Probe />);
    expect(screen.getByTestId('locale')).toHaveTextContent('en');
    expect(screen.getByTestId('text')).toHaveTextContent('Could not open in Kimi');
  });
});
