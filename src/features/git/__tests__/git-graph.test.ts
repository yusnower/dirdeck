import { describe, expect, it } from 'vitest';
import { buildGraph, graphWidth, laneColor, LANE_COLORS } from '@/features/git/git-graph';
import type { GitCommit } from '@/lib/types';

function commit(hash: string, parents: string[] = []): GitCommit {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    parents,
    author: 'Tester',
    email: 'tester@example.com',
    timestamp: 1_700_000_000,
    subject: `commit ${hash}`,
    refs: [],
  };
}

describe('buildGraph', () => {
  it('returns an empty layout for no commits', () => {
    const layout = buildGraph([]);
    expect(layout.rows).toHaveLength(0);
    expect(layout.maxLanes).toBe(1);
  });

  it('assigns a single lane to a linear history', () => {
    const layout = buildGraph([commit('a', ['b']), commit('b', ['c']), commit('c')]);
    expect(layout.rows).toHaveLength(3);
    expect(layout.rows.every((row) => row.lane === 0)).toBe(true);
    expect(layout.maxLanes).toBe(1);
  });

  it('creates a second lane for a merge', () => {
    const layout = buildGraph([
      commit('merge', ['main', 'side']),
      commit('main', ['base']),
      commit('side', ['base']),
      commit('base'),
    ]);
    expect(layout.maxLanes).toBeGreaterThan(1);
    const mergeRow = layout.rows[0];
    expect(mergeRow.parentLanes).toHaveLength(2);
  });

  it('reuses an existing lane when a commit is already open', () => {
    const layout = buildGraph([commit('a', ['b']), commit('c', ['b']), commit('b')]);
    const last = layout.rows[layout.rows.length - 1];
    expect(last.fromAbove).toBe(true);
    expect(last.lane).toBe(0);
  });

  it('treats a duplicate parent as a single lane', () => {
    // A commit listing the same parent twice must not open a second lane.
    const layout = buildGraph([commit('x', ['p', 'p']), commit('p')]);
    expect(layout.rows[0].parentLanes).toHaveLength(1);
  });

  it('collapses trailing empty lanes', () => {
    const layout = buildGraph([commit('a', ['b']), commit('b')]);
    expect(layout.maxLanes).toBe(1);
    expect(layout.rows[1].after.filter((lane) => lane !== null)).toHaveLength(0);
  });

  it('keeps the lane snapshot before and after each commit', () => {
    const layout = buildGraph([commit('a', ['b']), commit('b')]);
    expect(layout.rows[0].before).toEqual(['a']);
    expect(layout.rows[0].after).toEqual(['b']);
  });
});

describe('laneColor', () => {
  it('cycles through the palette', () => {
    expect(laneColor(0)).toBe(LANE_COLORS[0]);
    expect(laneColor(LANE_COLORS.length)).toBe(LANE_COLORS[0]);
  });

  it('handles negative lanes', () => {
    expect(laneColor(-1)).toBe(LANE_COLORS[LANE_COLORS.length - 1]);
  });
});

describe('graphWidth', () => {
  it('never goes below the minimum width', () => {
    expect(graphWidth(0)).toBe(28);
    expect(graphWidth(1)).toBe(28);
  });

  it('grows with the lane count', () => {
    expect(graphWidth(5)).toBeGreaterThan(graphWidth(2));
  });
});
