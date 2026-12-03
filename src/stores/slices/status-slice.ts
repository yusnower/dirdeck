import { ipc } from '@/lib/ipc';
import type { DirEntry } from '@/lib/types';
import { isPathInside } from '@/lib/paths';
import { shallowEqual } from '../reconcile';
import type { SliceCreator, StatusSlice } from './types';

/** How many repositories are refreshed per polling round. */
const STATUS_BATCH = 12;

/** Upper bound for a single event-driven refresh. */
const STATUS_EVENT_BATCH = 24;

const isGitMetaPath = (path: string) => /(^|[\\/])\.git([\\/]|$)/.test(path);

/**
 * Rotating cursor so consecutive polling rounds cover different repositories
 * instead of always re-reading the same first batch.
 */
let statusCursor = 0;

function supportsStatus(node?: DirEntry): boolean {
  return Boolean(
    node &&
    (node.kind === 'repository' || node.kind === 'worktree' || node.kind === 'submodule') &&
    !node.git?.prunable,
  );
}

export const createStatusSlice: SliceCreator<StatusSlice> = (set, get) => {
  const inFlight = new Set<string>();
  const fetchStatuses = async (rootId: string | null, paths: string[]) => {
    const batch = paths.filter((path) => !inFlight.has(`${rootId}:${path}`));
    if (batch.length === 0) return;
    for (const path of batch) inFlight.add(`${rootId}:${path}`);
    try {
      const statuses = await ipc.getGitStatuses(batch);
      if (get().activeRootId !== rootId) return;
      set((state) => {
        let next = state.statuses;
        for (const status of statuses) {
          if (shallowEqual(next[status.path], status)) continue;
          if (next === state.statuses) next = { ...next };
          next[status.path] = status;
        }
        return next === state.statuses ? state : { statuses: next };
      });
    } catch (error) {
      console.error('Status refresh failed', error);
    } finally {
      for (const path of batch) inFlight.delete(`${rootId}:${path}`);
    }
  };
  return {
    statuses: {},

    refreshRepoStatuses: async (paths) => {
      const { activeRootId, nodes, scan } = get();
      const batch: string[] = [];
      for (const path of paths) {
        if (supportsStatus(nodes[path]) && (!scan || isPathInside(path, scan.root.path))) {
          batch.push(path);
          if (batch.length === STATUS_EVENT_BATCH) break;
        }
      }
      await fetchStatuses(activeRootId, batch);
    },

    refreshStatuses: async (paths) => {
      const rootId = get().activeRootId;
      const nodes = get().nodes;
      const scan = get().scan;
      const candidates = new Set<string>();
      for (const node of Object.values(nodes)) {
        if (supportsStatus(node)) {
          candidates.add(node.path);
        }
      }
      const rootPath = scan?.root.path;
      if (scan && rootPath) {
        for (const family of scan.families) {
          if (family.bare) continue;
          for (const worktree of family.worktrees) {
            if (!worktree.prunable && isPathInside(worktree.path, rootPath)) {
              candidates.add(worktree.path);
            }
          }
        }
      }
      const all = Array.from(candidates);
      if (all.length === 0) return;

      let batch: string[];
      if (paths && paths.length > 0) {
        const changed = paths.filter((path) => !rootPath || isPathInside(path, rootPath));
        const affected = new Set(
          all.filter((candidate) =>
            changed.some((path) => isPathInside(path, candidate) || isPathInside(candidate, path)),
          ),
        );
        // .git/HEAD and .git/worktrees live under the common directory, which
        // can be outside a linked worktree path. Map those changes back to the
        // family's worktrees.
        for (const family of scan?.families ?? []) {
          const touchesCommon = changed.some(
            (path) => isPathInside(path, family.commonDir) || isPathInside(family.commonDir, path),
          );
          if (!touchesCommon) continue;
          if (family.mainWorktreePath) affected.add(family.mainWorktreePath);
          for (const worktree of family.worktrees) {
            if (!worktree.prunable) affected.add(worktree.path);
          }
        }
        batch = Array.from(affected).slice(0, STATUS_EVENT_BATCH);
        // Git metadata lives under the common .git directory, not necessarily
        // under the linked worktree path. A small rotating batch is enough to
        // refresh the affected repository without scanning all worktrees.
        if (batch.length === 0 && changed.some(isGitMetaPath)) {
          batch = all.slice(0, STATUS_BATCH);
        }
      } else {
        const selected = get().selectedPath;
        batch = [];
        if (selected && all.includes(selected)) batch.push(selected);
        const pool = all.filter((path) => path !== selected);
        for (let index = 0; batch.length < STATUS_BATCH && index < pool.length; index += 1) {
          batch.push(pool[(statusCursor + index) % pool.length]);
        }
        if (pool.length > 0) statusCursor = (statusCursor + STATUS_BATCH) % pool.length;
      }
      await fetchStatuses(rootId, batch);
    },
  };
};
