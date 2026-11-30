import { useEffect, useState, type ReactNode } from 'react';
import { MantineProvider } from '@mantine/core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const lifecycle = vi.hoisted(() => ({ navigatorMount: vi.fn(), terminalUnmount: vi.fn() }));
vi.mock('@/features/tree/TreePanel', () => ({
  TreePanel: function TreePanel() {
    useEffect(() => {
      lifecycle.navigatorMount();
    }, []);
    return <div role="tree" aria-label="Directory tree" />;
  },
}));
vi.mock('@/features/repos/RepoView', () => ({ RepoView: () => <div>Repository families</div> }));
vi.mock('@/features/detail/DetailPanel', () => ({
  DetailPanel: () => <div>Directory details</div>,
}));
vi.mock('@/features/git/CommitDetailPanel', () => ({
  CommitDetailPanel: () => <div>Commit inspector</div>,
}));
vi.mock('@/features/terminal/TerminalPanel', () => ({
  TerminalPanel: function TerminalPanel({ visible }: { visible: boolean }) {
    const [input, setInput] = useState('');
    useEffect(
      () => () => {
        lifecycle.terminalUnmount();
      },
      [],
    );
    return (
      <input
        aria-label="Terminal input"
        data-visible={visible}
        value={input}
        onChange={(event) => setInput(event.currentTarget.value)}
      />
    );
  },
}));

const { Workspace } = await import('../Workspace');
const { useAppStore } = await import('@/stores/app-store');
const { I18nProvider, useI18n } = await import('@/lib/i18n');
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useAppStore.setState({
    view: 'directory',
    detailOpen: true,
    terminalOpen: false,
    commitPanel: null,
  });
});

function renderWorkspace(children: ReactNode) {
  return render(
    <MantineProvider>
      <I18nProvider>{children}</I18nProvider>
    </MantineProvider>,
  );
}

describe('directory-first workspace', () => {
  it('opens the terminal inside the extension area while keeping the directory mounted', async () => {
    const { container } = renderWorkspace(<Workspace />);
    const navigator = screen.getByRole('tree');
    expect(screen.queryByLabelText('Terminal input')).toBeNull();
    act(() => useAppStore.getState().toggleTerminal());
    const terminal = await screen.findByLabelText('Terminal input');
    expect(container.querySelector('#extensions')).toContainElement(terminal);
    expect(container.querySelector('#navigator')).toContainElement(navigator);
    expect(container.querySelector('#extension-rows')).not.toContainElement(navigator);
    expect(screen.getByRole('tree')).toBe(navigator);
    expect(lifecycle.navigatorMount).toHaveBeenCalledTimes(1);
  });

  it('keeps the same terminal when hidden, when details close, and when reopened', async () => {
    useAppStore.setState({ terminalOpen: true });
    renderWorkspace(<Workspace />);
    const terminal = await screen.findByLabelText('Terminal input');
    fireEvent.change(terminal, { target: { value: 'running shell state' } });
    act(() => useAppStore.getState().setDetailOpen(false));
    expect(screen.queryByText('Directory details')).toBeNull();
    expect(terminal).toHaveAttribute('data-visible', 'true');
    act(() => useAppStore.getState().setTerminalOpen(false));
    expect(terminal).toHaveAttribute('data-visible', 'false');
    act(() => useAppStore.getState().setTerminalOpen(true));
    expect(screen.getByLabelText('Terminal input')).toBe(terminal);
    expect(terminal).toHaveValue('running shell state');
    expect(lifecycle.terminalUnmount).not.toHaveBeenCalled();
  });

  it('opens the extension area for a terminal even when details are closed', async () => {
    useAppStore.setState({ detailOpen: false });
    const { container } = renderWorkspace(<Workspace />);
    expect(container.querySelector('section[aria-label="Extensions"]')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    act(() => useAppStore.getState().toggleTerminal());
    await screen.findByLabelText('Terminal input');
    expect(container.querySelector('section[aria-label="Extensions"]')).toHaveAttribute(
      'aria-hidden',
      'false',
    );
    expect(screen.queryByText('Directory details')).toBeNull();
  });

  it('keeps commit details and the terminal together on the right', async () => {
    useAppStore.setState({ terminalOpen: true });
    const { container } = renderWorkspace(<Workspace />);
    const navigator = screen.getByRole('tree');
    act(() => useAppStore.getState().openCommitPanel('/repo', 'abcdef'));
    const commit = await screen.findByText('Commit inspector');
    expect(container.querySelector('#inspectors')).toContainElement(commit);
    expect(container.querySelector('#extensions')).toContainElement(commit);
    expect(container.querySelector('#extensions')).toContainElement(
      await screen.findByLabelText('Terminal input'),
    );
    expect(screen.getByRole('tree')).toBe(navigator);
  });

  it('localizes the extensions region label when the locale switches to Simplified Chinese', async () => {
    function SwitchToChinese() {
      const { setLocale } = useI18n();
      useEffect(() => {
        setLocale('zh-CN');
      }, [setLocale]);
      return <Workspace />;
    }
    renderWorkspace(<SwitchToChinese />);
    expect(await screen.findByRole('region', { name: '扩展' })).toBeInTheDocument();
  });
});
