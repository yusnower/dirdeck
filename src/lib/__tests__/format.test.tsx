import { useEffect } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider, useI18n, type Locale } from '@/lib/i18n';
import {
  fileExtension,
  formatBytes,
  formatDuration,
  formatRelative,
  formatTimestamp,
  kindLabel,
  plural,
  repoNameFromCommon,
  shortHash,
} from '@/lib/format';

function SetLocaleProbe({ locale }: { locale: Locale }) {
  const { setLocale } = useI18n();
  useEffect(() => {
    setLocale(locale);
  }, [locale, setLocale]);
  return null;
}

/** Switch the module-level locale that non-React helpers such as `t` read. */
function setLocale(locale: Locale) {
  render(
    <I18nProvider>
      <SetLocaleProbe locale={locale} />
    </I18nProvider>,
  );
}

describe('repoNameFromCommon', () => {
  it('uses the parent directory for a .git common dir', () => {
    expect(repoNameFromCommon('/home/me/project/.git')).toBe('project');
  });

  it('uses the directory name for a bare repository', () => {
    expect(repoNameFromCommon('/remotes/backend.git')).toBe('backend.git');
  });

  it('returns an empty string for a missing common dir', () => {
    expect(repoNameFromCommon(null)).toBe('');
    expect(repoNameFromCommon(undefined)).toBe('');
  });
});

describe('formatBytes', () => {
  it('formats byte units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
  });

  it('scales to KB/MB/GB', () => {
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.0 GB');
  });

  it('returns a dash for invalid input', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
  });
});

describe('fileExtension', () => {
  it('lower-cases the extension', () => {
    expect(fileExtension('Main.TS')).toBe('ts');
  });

  it('returns an empty string for dotfiles and extensionless names', () => {
    expect(fileExtension('.gitignore')).toBe('');
    expect(fileExtension('Makefile')).toBe('');
    expect(fileExtension('archive.')).toBe('');
  });
});

describe('misc formatting', () => {
  it('pluralizes', () => {
    expect(plural(1, 'file')).toBe('file');
    expect(plural(2, 'file')).toBe('files');
    expect(plural(2, 'worktree', 'worktrees')).toBe('worktrees');
  });

  it('shortens hashes to 7 characters', () => {
    expect(shortHash('0123456789abcdef')).toBe('0123456');
    expect(shortHash(null)).toBe('');
  });

  it('labels node kinds', () => {
    expect(kindLabel('repository')).toBe('Repository');
    expect(kindLabel('worktree')).toBe('Linked worktree');
    expect(kindLabel('directory')).toBe('Directory');
  });

  it('formats durations', () => {
    expect(formatDuration(250)).toBe('250 ms');
    expect(formatDuration(1500)).toBe('1.5 s');
  });

  it('formats relative times', () => {
    const now = Math.floor(Date.now() / 1000);
    expect(formatRelative(now)).toBe('just now');
    expect(formatRelative(now - 120)).toBe('2m ago');
    expect(formatRelative(now - 7200)).toBe('2h ago');
    expect(formatRelative(0)).toBe('—');
  });
});

describe('module isolation', () => {
  it('does not leak state between calls', () => {
    const spy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    expect(formatRelative(999)).toBe('just now');
    spy.mockRestore();
  });
});

describe('Simplified Chinese locale', () => {
  it('labels node kinds in Chinese', () => {
    setLocale('zh-CN');
    expect(kindLabel('repository')).toBe('仓库');
    expect(kindLabel('worktree')).toBe('链接的工作树');
    expect(kindLabel('submodule')).toBe('子模块');
    expect(kindLabel('bare')).toBe('裸仓库');
    expect(kindLabel('broken')).toBe('损坏的 Git 链接');
    expect(kindLabel('file')).toBe('文件');
    expect(kindLabel('directory')).toBe('目录');
    setLocale('en');
  });

  it('formats relative times in Chinese', () => {
    setLocale('zh-CN');
    const now = Math.floor(Date.now() / 1000);
    expect(formatRelative(now)).toBe('刚刚');
    expect(formatRelative(now - 120)).toBe('2 分钟前');
    expect(formatRelative(now - 7200)).toBe('2 小时前');
    expect(formatRelative(now - 86400 * 3)).toBe('3 天前');
    expect(formatRelative(now - 86400 * 60)).toBe('2 个月前');
    expect(formatRelative(now - 86400 * 800)).toBe('2 年前');
    expect(formatRelative(0)).toBe('—');
    setLocale('en');
  });

  it('formats timestamps with the active locale', () => {
    const morning = new Date(2026, 0, 5, 9, 0, 0).getTime() / 1000;
    setLocale('en');
    expect(formatTimestamp(morning)).toContain('AM');
    setLocale('zh-CN');
    expect(formatTimestamp(morning)).not.toContain('AM');
    setLocale('en');
  });
});
