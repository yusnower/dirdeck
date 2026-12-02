import { getLocale, translate, type Locale, type MessageId } from './i18n';
import { basename, dirname } from './paths';
import type { NodeKind } from './types';

const kindMessages: Record<NodeKind, MessageId> = {
  repository: 'format.repository',
  worktree: 'format.worktree',
  submodule: 'format.submodule',
  bare: 'format.bare',
  broken: 'format.broken',
  file: 'format.file',
  directory: 'format.directory',
};

export function kindLabel(kind: NodeKind, locale = getLocale()): string {
  return translate(locale, kindMessages[kind] ?? kindMessages.directory);
}

export function kindColor(kind: NodeKind): string {
  switch (kind) {
    case 'repository':
      return 'indigo';
    case 'worktree':
      return 'violet';
    case 'submodule':
      return 'cyan';
    case 'bare':
      return 'grape';
    case 'broken':
      return 'red';
    case 'file':
      return 'gray';
    default:
      return 'gray';
  }
}

/** Repository display name derived from a common Git dir. */
export function repoNameFromCommon(commonDir?: string | null): string {
  if (!commonDir) return '';
  const name = basename(commonDir);
  if (name === '.git') {
    return basename(dirname(commonDir));
  }
  return name;
}

export function formatTimestamp(seconds: number, locale = getLocale()): string {
  if (!seconds) return '—';
  return new Date(seconds * 1000).toLocaleString(locale);
}

export function formatRelative(seconds: number, locale: Locale = getLocale()): string {
  if (!seconds) return '—';
  const diff = Math.max(0, Date.now() / 1000 - seconds);
  if (diff < 60) return translate(locale, 'format.justNow');
  if (diff < 3600) {
    return translate(locale, 'format.mAgo', { count: Math.floor(diff / 60) });
  }
  if (diff < 86400) {
    return translate(locale, 'format.hAgo', { count: Math.floor(diff / 3600) });
  }
  if (diff < 86400 * 30) {
    return translate(locale, 'format.dAgo', { count: Math.floor(diff / 86400) });
  }
  if (diff < 86400 * 365) {
    return translate(locale, 'format.moAgo', { count: Math.floor(diff / (86400 * 30)) });
  }
  return translate(locale, 'format.yAgo', { count: Math.floor(diff / (86400 * 365)) });
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function plural(count: number, singular: string, pluralForm?: string): string {
  return count === 1 ? singular : (pluralForm ?? `${singular}s`);
}

export function shortHash(hash?: string | null): string {
  if (!hash) return '';
  return hash.slice(0, 7);
}

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}

export function modKeyLabel(): string {
  return isMacPlatform() ? '⌘' : 'Ctrl';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

export function fileExtension(name: string): string {
  const index = name.lastIndexOf('.');
  if (index <= 0 || index === name.length - 1) return '';
  return name.slice(index + 1).toLowerCase();
}
