import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/lib/i18n';
import english from '@/lib/locales/en.json';

const catalogs = import.meta.glob<Record<string, string>>('../locales/*.json', {
  eager: true,
  import: 'default',
});
const placeholders = (message: string) => (message.match(/\{[^{}]+\}/g) ?? []).sort();

describe('translation catalogs', () => {
  it('has exactly one catalog per supported locale', () => {
    expect(Object.keys(catalogs).sort()).toEqual(
      LOCALES.map((locale) => `../locales/${locale}.json`).sort(),
    );
  });

  it.each(LOCALES)(
    '%s has a non-empty translation for every key with matching placeholders',
    (locale) => {
      const catalog = catalogs[`../locales/${locale}.json`];
      expect(Object.keys(catalog).sort()).toEqual(Object.keys(english).sort());

      const invalid = Object.entries(english).filter(([id, template]) => {
        const translation = catalog[id];
        return (
          !translation.trim() || placeholders(translation).join() !== placeholders(template).join()
        );
      });
      expect(invalid.map(([id]) => id)).toEqual([]);
    },
  );
});
