/** The pure view models behind the run panel and the session panel's phases. */
import { expect, it } from 'vitest';
import type { ClaudeWorkflowRunStatus } from '@qlan-ro/mainframe-types';
import { agentDetailLine, neutralizeStaleAgents, type ViewAgent } from '../workflow-agent-view';
import { currentPhase, donePhaseCount, runTimeline } from '../workflow-phase-view';
import { agent, phases, run } from './workflow-fixtures';

const NOW = 500_000;
const unknown = (staleNote: string) => ({ state: 'unknown', staleNote });

it.each([
  ['running', 200_000, {}],
  ['completed', 200_000, unknown('Last observed 10s before the run ended')],
  ['failed', 200_000, unknown('Last observed 10s before the run ended')],
  ['unavailable', 200_000, unknown('Last observed 10s before the run ended')],
  ['stopped', 200_000, unknown('Last observed 10s before the run stopped')],
  ['stopped', undefined, unknown('Last observed 310s before the run stopped')],
] as const)('a %s run with terminalAt %s gives its unfinished agents %j', (status, terminalAt, patch) => {
  const start = agent({ state: 'start', lastProgressAt: 190_000, tokens: 222, durationMs: 5_555 });
  const progress = agent({ state: 'progress', lastProgressAt: 190_000 });
  const settled = [agent(), agent({ state: 'error', error: 'boom' })];
  const agents = [start, progress, ...settled];
  expect(neutralizeStaleAgents(run({ status, terminalAt, agents }), NOW)).toEqual([
    { ...start, ...patch },
    { ...progress, ...patch },
    ...settled,
  ]);
});

it('details an agent by its stale note, else its error, its result, its last tool, or nothing', () => {
  const tool = { lastToolName: 'Edit', lastToolSummary: 'src/foo.ts' };
  const result = { ...tool, resultPreview: 'Reviewed 3 files' };
  const error = { ...result, error: 'boom' };
  const stale = { ...error, staleNote: 'Last observed 10s before the run stopped' };
  const lines = [stale, error, result, tool, {}].map((details) => agentDetailLine(agent(details), run()));
  expect(lines).toEqual([stale.staleNote, 'boom', 'Reviewed 3 files', 'Edit · src/foo.ts', null]);
});

type Row = [
  name: string,
  status: ClaudeWorkflowRunStatus,
  titles: string,
  spawned: string,
  shown: string,
  upNext: string,
  current: string | undefined,
  done: number,
  orphans: string,
];
it.each<Row>([
  ['keeps a skipped phase', 'running', 'A B C D E', 'A:done C:progress', 'done pending running', 'D E', 'C', 1, ''],
  ['queues all before the first agent', 'running', 'A B', '', '', 'A B', undefined, 0, ''],
  ['holds the last phase open between waves', 'running', 'A B', 'A:done B:done', 'done running', '', 'B', 1, ''],
  ['closes it when the run ends', 'completed', 'A B', 'A:done B:done', 'done done', '', undefined, 2, ''],
  ['names a live phase over a failed one', 'running', 'A B', 'A:error B:start', 'failed running', '', 'B', 0, ''],
  ['names a failed phase when none is live', 'failed', 'A B', 'A:error B:done', 'failed done', '', 'A', 1, ''],
  ['ranks live over failed', 'running', 'A', 'A:error A:done A:progress', 'running', '', 'A', 0, ''],
  ['ranks failed over done', 'failed', 'A', 'A:done A:error', 'failed', '', 'A', 0, ''],
  ['counts only done phases', 'stopped', 'A B C', 'A:done C:unknown', 'done pending unknown', '', undefined, 1, ''],
  ['surfaces an agent of an unseeded phase', 'completed', 'A', 'A:done H:done', 'done', '', undefined, 1, 'H'],
  ['surfaces every agent without phases', 'completed', '', 'A:done B:done', '', '', undefined, 0, 'A B'],
])('the run timeline %s', (_name, status, titles, spawned, shown, upNext, current, done, orphans) => {
  const words = (list: string) => list.split(' ').filter(Boolean);
  const agents = words(spawned).map((entry) => {
    const [label, state] = entry.split(':') as [string, ViewAgent['state']];
    return agent({ label, phaseIndex: 'ABCDEFGH'.indexOf(label), state });
  });
  const timeline = runTimeline(run({ status, phases: phases(...words(titles)), agents }));
  expect({
    shown: timeline.shown.map((view) => view.status).join(' '),
    upNext: timeline.upNext.map((phase) => phase.title).join(' '),
    current: currentPhase(timeline)?.phase.title,
    done: donePhaseCount(timeline),
    orphans: timeline.orphans.map(({ label }) => label).join(' '),
  }).toEqual({ shown, upNext, current, done, orphans });
});
