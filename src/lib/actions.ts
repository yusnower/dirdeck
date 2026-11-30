import { open } from '@tauri-apps/plugin-dialog';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { useAppStore } from '@/stores/app-store';
import { t, type LocalizedMessage } from './i18n';
import { ipc, normalizeError } from './ipc';
import { reportError, reportSuccess } from './notify';

const messages: Record<string, LocalizedMessage> = {
  chooseRootTitle: { en: 'Choose a root directory', 'zh-CN': '选择根目录' },
  folderPickerFailed: { en: 'Could not open the folder picker', 'zh-CN': '无法打开文件夹选择器' },
  revealFailed: { en: 'Could not reveal path', 'zh-CN': '无法显示路径' },
  terminalFailed: { en: 'Could not open terminal', 'zh-CN': '无法打开终端' },
  openFileFailed: { en: 'Could not open file', 'zh-CN': '无法打开文件' },
  openLinkFailed: { en: 'Could not open link', 'zh-CN': '无法打开链接' },
  openInFailed: { en: 'Could not open in {name}', 'zh-CN': '无法使用 {name} 打开' },
  shortcutHelp: {
    en: 'Edit or remove this shortcut in Settings → Open with.',
    'zh-CN': '可以在「设置 → 打开方式」里更新程序路径或命令，也可以移除此快捷方式。',
  },
  shortcutUnavailable: {
    en: 'The program is no longer at its saved path.',
    'zh-CN': '保存的程序路径已不可用，应用可能已移动或卸载。',
  },
  copiedToClipboard: { en: 'Copied to clipboard', 'zh-CN': '已复制到剪贴板' },
  copyFailed: { en: 'Could not copy to clipboard', 'zh-CN': '无法复制到剪贴板' },
  pathCopied: { en: 'Path copied', 'zh-CN': '路径已复制' },
  copyPathFailed: { en: 'Could not copy path', 'zh-CN': '无法复制路径' },
};

export async function pickAndAddRoot() {
  try {
    const selected = await open({
      directory: true,
      multiple: false,
      title: t(messages.chooseRootTitle),
    });
    if (typeof selected === 'string' && selected.length > 0) {
      await useAppStore.getState().addRoot(selected);
    }
  } catch (error) {
    reportError(t(messages.folderPickerFailed), error);
  }
}

export async function revealPath(path: string) {
  try {
    await ipc.revealPath(path);
  } catch (error) {
    reportError(t(messages.revealFailed), error);
  }
}

export async function openInTerminal(path: string) {
  try {
    await ipc.openInTerminal(path);
  } catch (error) {
    reportError(t(messages.terminalFailed), error);
  }
}

export async function openFile(path: string) {
  try {
    await ipc.openFile(path);
  } catch (error) {
    reportError(t(messages.openFileFailed), error);
  }
}

/** Open an http(s) or mailto link in the system browser. */
export async function openUrl(url: string) {
  try {
    await ipc.openUrl(url);
  } catch (error) {
    reportError(t(messages.openLinkFailed), error);
  }
}

export async function openInEditor(path: string, editorId: string, editorName: string) {
  try {
    await ipc.openInEditor(path, editorId);
  } catch (error) {
    reportError(t(messages.openInFailed, { name: editorName }), error);
  }
}

/** Open a path with one of the programs that are installed. */
export async function openWithApp(path: string, appId: string, appName: string) {
  try {
    await ipc.openWithApp(path, appId);
  } catch (error) {
    const { code, message } = normalizeError(error);
    if (code === 'app_unavailable' || code === 'app_launch_failed') {
      const reason = code === 'app_unavailable' ? t(messages.shortcutUnavailable) : message;
      reportError(
        t(messages.openInFailed, { name: appName }),
        reason + '\n' + t(messages.shortcutHelp),
      );
    } else {
      reportError(t(messages.openInFailed, { name: appName }), error);
    }
  }
}

/**
 * Copy to the clipboard, falling back to the browser API when the Tauri
 * clipboard plugin is unavailable (for example in a browser-hosted preview).
 */
export async function copyText(text: string, label = t(messages.copiedToClipboard)) {
  try {
    await writeText(text);
    reportSuccess(label, t(messages.copiedToClipboard), 1800);
  } catch {
    try {
      await navigator.clipboard.writeText(text);
      reportSuccess(label, t(messages.copiedToClipboard), 1800);
    } catch (error) {
      reportError(t(messages.copyFailed), error);
    }
  }
}

export async function copyPath(path: string) {
  try {
    await writeText(path);
    reportSuccess(t(messages.pathCopied), path, 2200);
  } catch (error) {
    try {
      await navigator.clipboard.writeText(path);
      reportSuccess(t(messages.pathCopied), path, 2200);
    } catch (fallbackError) {
      reportError(t(messages.copyPathFailed), fallbackError);
    }
  }
}
