import { CAPTURE_TIME } from '../../determinism.mts';
const MINUTE = 60_000;
type Json = Record<string, unknown>;

const task = (id: string, kind: string, description: string, minutesAgo: number, extra: Json = {}) => ({
  id,
  kind,
  toolName: 'Bash',
  toolUseId: `toolu_${id}`,
  command: '',
  description,
  outputPath: null,
  startedAt: CAPTURE_TIME - minutesAgo * MINUTE - MINUTE / 2,
  endedAt: null,
  status: 'running',
  lastOutputLine: null,
  summary: null,
  usage: null,
  ...extra,
});
const ended = (id: string, kind: string, description: string, status: string, extra: Json = {}) => ({
  ...task(id, kind, description, 90, extra),
  endedAt: CAPTURE_TIME - 60 * MINUTE,
  status,
});

export const LIVE_TASKS = () => [
  task('a1', 'agent', 'Review the quota reset diff', 4),
  task('wf1', 'workflow', 'release-checks', 3, { workflowName: 'release-checks' }),
  task('m1', 'bash', 'pnpm dev until "ready"', 5, { toolName: 'Monitor', command: 'pnpm dev' }),
  task('c1', 'bash', 'pnpm test --run', 1, { command: 'pnpm test --run' }),
];
export const FINISHED_TASKS = () => [
  ended('e1', 'agent', 'Explore the rate-limit sources', 'completed'),
  ended('e2', 'workflow', 'nightly-audit', 'completed', { workflowName: 'nightly-audit' }),
  ended('e3', 'agent', 'Translate the release notes', 'failed'),
  ended('e4', 'agent', 'Profile the capsule render', 'stopped'),
];
