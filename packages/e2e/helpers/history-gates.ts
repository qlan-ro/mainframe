import type { HistoryMeasurement } from './tauri/history-performance.js';

type Runs = HistoryMeasurement[];

/** The limit is a share of the legacy transcript's time in the same run, so a slow machine moves both. */
export interface HistoryGate {
  name: string;
  ms: number;
  limit: number;
}

function median(values: number[]): number {
  if (values.length !== 10) throw new Error(`Expected 10 runs, got ${values.length}`);
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[4]! + sorted[5]!) / 2;
}

const open = (runs: Runs) => median(runs.map((run) => run.openMs));
const openWithoutDaemon = (runs: Runs) => median(runs.map((run) => run.openMs - run.historyLoadMs));
const switched = (runs: Runs) => median(runs.map((run) => run.switchMs));

/** Both limits lie above all 88 measurements GitHub made in December 2026. Only the ceiling sees a slowdown of both. */
export function historyGates(measurements: Record<string, Runs>): HistoryGate[] {
  const memory = measurements['windowed-memory']!;
  const cold = measurements['windowed-jsonl']!;
  const legacy = measurements['legacy-uncompressed-memory']!;
  const legacyCold = measurements['legacy-uncompressed-jsonl']!;
  const gate = (name: string, ms: number, relative: number, ceiling: number) => ({
    name,
    ms,
    limit: Math.min(relative, ceiling),
  });
  return [
    gate('open', open(memory), 0.155 * open(legacy), 400),
    gate('cold open without the daemon', openWithoutDaemon(cold), 0.125 * openWithoutDaemon(legacyCold), 300),
    gate('switch', switched(memory), 0.335 * switched(legacy), 190),
    gate('earlier page', median(memory.map((run) => run.pageMs!)), 0.34 * switched(legacy), 200),
    // One or two frames: too short to follow the machine's speed.
    gate('key press', median(memory.map((run) => run.keypressMs!)), 50, 50),
  ];
}
