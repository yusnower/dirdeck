import { useMemo, useRef, useState } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Menu,
  Stack,
  Switch,
  Text,
  Tooltip,
} from '@mantine/core';
import { IconAlertCircle, IconCopy, IconGitCommit, IconRefresh } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useAppStore } from '@/stores/app-store';
import { useVirtualizer } from '@tanstack/react-virtual';
import { errorMessage, ipc } from '@/lib/ipc';
import { useI18n } from '@/lib/i18n';
import { copyText } from '@/lib/actions';
import type { CommitRef, GitCommit } from '@/lib/types';
import { formatRelative, formatTimestamp } from '@/lib/format';
import { buildGraph, graphWidth, laneColor, type GraphRow } from './git-graph';
import { messages } from './messages';

const ROW_HEIGHT = 26;
const PAGE_SIZE = 300;

function refColor(kind: CommitRef['kind']): string {
  switch (kind) {
    case 'head':
      return 'teal';
    case 'branch':
      return 'indigo';
    case 'remote':
      return 'cyan';
    case 'tag':
      return 'orange';
    default:
      return 'gray';
  }
}

function RefBadge({ commitRef }: { commitRef: CommitRef }) {
  return (
    <Badge
      size="xs"
      radius="sm"
      variant={commitRef.kind === 'head' ? 'filled' : 'light'}
      color={refColor(commitRef.kind)}
      styles={{
        label: {
          textTransform: 'none',
          fontSize: 9,
          fontFamily: 'var(--mantine-font-family-monospace)',
          lineHeight: 1.4,
        },
      }}
    >
      {commitRef.name}
    </Badge>
  );
}

function GraphCell({ row, maxLanes }: { row: GraphRow; maxLanes: number }) {
  const width = graphWidth(maxLanes);
  const middle = ROW_HEIGHT / 2;
  const x = (lane: number) => 10 + lane * 11;

  return (
    <svg
      width={width}
      height={ROW_HEIGHT}
      style={{ flex: '0 0 auto', overflow: 'visible' }}
      aria-hidden
    >
      {row.before.map((hash, lane) => {
        if (!hash || lane === row.lane) return null;
        return (
          <line
            key={`v-${lane}-${hash}`}
            x1={x(lane)}
            x2={x(lane)}
            y1={0}
            y2={ROW_HEIGHT}
            stroke={laneColor(lane)}
            strokeWidth={1.4}
            opacity={0.6}
          />
        );
      })}
      {row.fromAbove && (
        <line
          x1={x(row.lane)}
          x2={x(row.lane)}
          y1={0}
          y2={middle}
          stroke={laneColor(row.lane)}
          strokeWidth={1.6}
          opacity={0.8}
        />
      )}
      {row.parentLanes.map((parentLane, index) => {
        if (parentLane === row.lane) {
          return (
            <line
              key={`p-${index}`}
              x1={x(row.lane)}
              x2={x(row.lane)}
              y1={middle}
              y2={ROW_HEIGHT}
              stroke={laneColor(parentLane)}
              strokeWidth={1.6}
              opacity={0.8}
            />
          );
        }
        const startX = x(row.lane);
        const endX = x(parentLane);
        return (
          <path
            key={`p-${index}`}
            d={`M ${startX} ${middle} C ${startX} ${middle + ROW_HEIGHT * 0.35}, ${endX} ${
              middle + ROW_HEIGHT * 0.35
            }, ${endX} ${ROW_HEIGHT}`}
            fill="none"
            stroke={laneColor(parentLane)}
            strokeWidth={1.6}
            opacity={0.8}
          />
        );
      })}
      <circle
        cx={x(row.lane)}
        cy={middle}
        r={3.2}
        fill={laneColor(row.lane)}
        stroke="var(--mantine-color-body)"
        strokeWidth={1.4}
      />
    </svg>
  );
}

function LogRow({
  row,
  maxLanes,
  focused,
  menuOpen,
  onFocus,
  onOpenMenu,
  onCloseMenu,
  onViewDetails,
}: {
  row: GraphRow;
  maxLanes: number;
  focused: boolean;
  menuOpen: boolean;
  onFocus: () => void;
  onOpenMenu: () => void;
  onCloseMenu: () => void;
  onViewDetails: () => void;
}) {
  const { locale, t } = useI18n();
  const commit = row.commit;
  const refs = commit.refs.slice(0, 3);
  const extraRefs = commit.refs.length - refs.length;
  return (
    <Menu opened={menuOpen} onClose={onCloseMenu} withinPortal>
      <Menu.Target>
        <div
          className="dd-log-row"
          data-selected={focused || undefined}
          onClick={onFocus}
          onDoubleClick={onViewDetails}
          onContextMenu={(event) => {
            event.preventDefault();
            onFocus();
            onOpenMenu();
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onFocus();
              if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) onViewDetails();
            }
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              onOpenMenu();
            }
          }}
        >
          <GraphCell row={row} maxLanes={maxLanes} />
          <Text span className="dd-log-hash" title={commit.hash}>
            {commit.shortHash}
          </Text>
          <div className="dd-log-subject">
            <Tooltip
              label={<CommitHint commit={commit} />}
              openDelay={350}
              multiline
              withArrow
              maw={340}
            >
              <Group gap={4} wrap="nowrap" style={{ minWidth: 0 }}>
                <Text size="11.5px" truncate title={commit.subject}>
                  {commit.subject || t(messages.noSubject)}
                </Text>
                {refs.map((commitRef) => (
                  <RefBadge key={`${commitRef.kind}:${commitRef.name}`} commitRef={commitRef} />
                ))}
                {extraRefs > 0 && (
                  <Text size="9px" c="dimmed">
                    +{extraRefs}
                  </Text>
                )}
              </Group>
            </Tooltip>
          </div>
          <Text span className="dd-log-author" title={`${commit.author} <${commit.email}>`}>
            {commit.author}
          </Text>
          <Tooltip label={formatTimestamp(commit.timestamp, locale)}>
            <Text span className="dd-log-date">
              {formatRelative(commit.timestamp, locale)}
            </Text>
          </Tooltip>
        </div>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<IconGitCommit size={13} />} onClick={onViewDetails}>
          {t(messages.viewCommitDetails)}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          leftSection={<IconCopy size={13} />}
          onClick={() => void copyText(commit.hash, t(messages.commitHashCopied))}
        >
          {t(messages.copyHash)}
        </Menu.Item>
        <Menu.Item
          leftSection={<IconCopy size={13} />}
          onClick={() => void copyText(commit.subject, t(messages.commitSubjectCopied))}
        >
          {t(messages.copySubject)}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

/**
 * The auxiliary information of a commit.
 *
 * The row already carries the subject, the author and the relative date, so
 * the hint adds what the row cannot show: the full hash, the author's
 * address, the exact time and every ref.
 */
function CommitHint({ commit }: { commit: GitCommit }) {
  const { locale } = useI18n();
  return (
    <Stack gap={4} maw={320}>
      <Text size="10.5px" ff="monospace" style={{ wordBreak: 'break-all' }}>
        {commit.hash}
      </Text>
      <Text size="10.5px">
        {commit.author} &lt;{commit.email}&gt;
      </Text>
      <Text size="10.5px">
        {formatTimestamp(commit.timestamp, locale)} · {formatRelative(commit.timestamp, locale)}
      </Text>
      {commit.refs.length > 0 && (
        <Group gap={4} wrap="wrap">
          {commit.refs.map((commitRef) => (
            <RefBadge key={`${commitRef.kind}:${commitRef.name}`} commitRef={commitRef} />
          ))}
        </Group>
      )}
    </Stack>
  );
}

export function LogTab({ repo }: { repo: string }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  // The focused commit is the one the user is looking at; the details are a
  // separate, explicit step.
  const [focusedHash, setFocusedHash] = useState<string | null>(null);
  const [menuHash, setMenuHash] = useState<string | null>(null);
  const openCommitPanel = useAppStore((state) => state.openCommitPanel);
  const scrollRef = useRef<HTMLDivElement>(null);

  const logQuery = useQuery({
    queryKey: ['git', repo, 'log', all, limit],
    queryFn: () => ipc.getGitLog(repo, limit, 0, all),
    staleTime: 3000,
    refetchOnWindowFocus: false,
  });

  // Keep a stable array identity: `?? []` would allocate a new array on
  // every render and invalidate the layout memo each time.
  const commits = useMemo<GitCommit[]>(() => logQuery.data ?? [], [logQuery.data]);
  const layout = useMemo(() => buildGraph(commits), [commits]);
  const rows = layout.rows;

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 20,
    getItemKey: (index) => rows[index]?.commit.hash ?? index,
  });

  return (
    <div className="dd-log">
      <div className="dd-log-toolbar">
        <Group gap={6} wrap="nowrap">
          <Text size="10.5px" fw={650} tt="uppercase" c="dimmed" style={{ letterSpacing: 0.5 }}>
            {t(messages.logTitle)}
          </Text>
          <span className="dd-scan-badge">{commits.length}</span>
          {layout.maxLanes > 1 && (
            <Group gap={3} wrap="nowrap">
              {Array.from({ length: Math.min(layout.maxLanes, 8) }).map((_, lane) => (
                <span
                  key={lane}
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: '50%',
                    background: laneColor(lane),
                    display: 'inline-block',
                  }}
                />
              ))}
            </Group>
          )}
        </Group>
        <Group gap={8} wrap="nowrap">
          <Switch
            size="xs"
            checked={all}
            onChange={(event) => {
              setAll(event.currentTarget.checked);
              setLimit(PAGE_SIZE);
            }}
            label={t(messages.allBranches)}
            styles={{ label: { fontSize: 10.5, paddingLeft: 6 } }}
          />
          <Tooltip label={t(messages.refreshLog)}>
            <ActionIcon
              size={22}
              aria-label={t(messages.refreshLog)}
              onClick={() => void logQuery.refetch()}
              disabled={logQuery.isFetching}
            >
              <IconRefresh size={12} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </div>

      {logQuery.isLoading ? (
        <div className="dd-git-empty">
          <Loader size="sm" color="indigo" />
          <Text size="xs" c="dimmed">
            {t(messages.readingCommits)}
          </Text>
        </div>
      ) : logQuery.isError ? (
        <div style={{ padding: 10 }}>
          <Alert
            color="red"
            variant="light"
            title={t(messages.couldNotLoadLog)}
            icon={<IconAlertCircle size={15} />}
          >
            <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
              {errorMessage(logQuery.error)}
            </Text>
            <Button size="xs" mt="xs" variant="light" onClick={() => void logQuery.refetch()}>
              {t(messages.retry)}
            </Button>
          </Alert>
        </div>
      ) : rows.length === 0 ? (
        <div className="dd-git-empty">
          <IconGitCommit size={22} color="var(--mantine-color-dimmed)" />
          <Text size="xs" c="dimmed">
            {t(messages.noCommitsYet)}
          </Text>
        </div>
      ) : (
        <>
          <div ref={scrollRef} className="dd-log-scroll">
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const row = rows[virtualRow.index];
                if (!row) return null;
                return (
                  <div
                    key={virtualRow.key}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: virtualRow.size,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <LogRow
                      row={row}
                      maxLanes={layout.maxLanes}
                      focused={focusedHash === row.commit.hash}
                      menuOpen={menuHash === row.commit.hash}
                      onFocus={() => setFocusedHash(row.commit.hash)}
                      onOpenMenu={() => setMenuHash(row.commit.hash)}
                      onCloseMenu={() => setMenuHash(null)}
                      onViewDetails={() => {
                        setMenuHash(null);
                        openCommitPanel(repo, row.commit.hash);
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
          {commits.length >= limit && (
            <div className="dd-log-more">
              <Button
                size="compact-xs"
                variant="subtle"
                loading={logQuery.isFetching}
                onClick={() => setLimit((value) => value + PAGE_SIZE)}
              >
                {t(messages.loadMoreCommits)}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
