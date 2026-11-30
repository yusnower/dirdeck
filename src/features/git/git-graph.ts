import type { GitCommit } from '@/lib/types';

export interface GraphRow {
  commit: GitCommit;
  lane: number;
  before: (string | null)[];
  after: (string | null)[];
  parentLanes: number[];
  fromAbove: boolean;
}

export interface GraphLayout {
  rows: GraphRow[];
  maxLanes: number;
}

export const LANE_COLORS = [
  '#818cf8',
  '#2dd4bf',
  '#f472b6',
  '#fbbf24',
  '#60a5fa',
  '#a78bfa',
  '#34d399',
  '#fb7185',
];

export function laneColor(lane: number): string {
  return LANE_COLORS[((lane % LANE_COLORS.length) + LANE_COLORS.length) % LANE_COLORS.length];
}

/** Lay out commit lanes in the style of a JetBrains/IntelliJ Git log. */
export function buildGraph(commits: GitCommit[]): GraphLayout {
  const lanes: (string | null)[] = [];
  const rows: GraphRow[] = [];
  let maxLanes = 1;

  for (const commit of commits) {
    let lane = lanes.indexOf(commit.hash);
    const fromAbove = lane !== -1;
    if (lane === -1) {
      lane = lanes.findIndex((value) => value === null);
      if (lane === -1) {
        lane = lanes.length;
        lanes.push(commit.hash);
      } else {
        lanes[lane] = commit.hash;
      }
    }

    const before = [...lanes];
    const parents = commit.parents;
    const parentLanes: number[] = [];

    if (parents.length > 0) {
      lanes[lane] = parents[0];
      parentLanes.push(lane);
    } else {
      lanes[lane] = null;
    }

    for (const parent of parents.slice(1)) {
      if (parent === parents[0]) continue;
      let index = lanes.indexOf(parent);
      if (index === -1) {
        index = lanes.findIndex((value) => value === null);
        if (index === -1) {
          index = lanes.length;
          lanes.push(parent);
        } else {
          lanes[index] = parent;
        }
      }
      parentLanes.push(index);
    }

    const after = [...lanes];
    maxLanes = Math.max(maxLanes, before.length, after.length, lane + 1);
    rows.push({ commit, lane, before, after, parentLanes, fromAbove });

    while (lanes.length > 0 && lanes[lanes.length - 1] === null) {
      lanes.pop();
    }
  }

  return { rows, maxLanes };
}

export function graphWidth(maxLanes: number): number {
  return Math.max(28, 10 + Math.max(0, maxLanes - 1) * 11 + 14);
}
