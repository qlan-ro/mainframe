import { expect, it } from 'vitest';
import type { ActionCatalogEntry, AutomationStep } from '../../contract';
import { automaticName } from '../automatic-name';

const ask = (...prompt: string[]): AutomationStep => ({ id: 'a', kind: 'ask_agent', prompt });
const LIST_PRS = { id: 'list_prs', title: 'List my open PRs' } as ActionCatalogEntry;
const run: AutomationStep = { id: 'r', kind: 'run_action', actionId: 'list_prs', params: {} };

it.each<[string, AutomationStep[], string]>([
  ['the first sentence of the request', [ask('Check  release\nnotes. List what breaks.')], 'Check release notes'],
  ['a version number, which ends no sentence', [ask('Compare v2.1 with main')], 'Compare v2.1 with main'],
  [
    'a long request, cut between words',
    [ask('Read the release notes of every package we use and list what breaks')],
    'Read the release notes of every package we use…',
  ],
  ['the request behind an action', [run, ask('Review them')], 'Review them'],
  ['an action when no agent is asked', [run], 'List my open PRs'],
  ['a step that says nothing', [{ id: 'w', kind: 'wait', seconds: 60 }], 'Wait'],
])('names an automation after %s', (_case, steps, name) => {
  expect(automaticName(steps, [LIST_PRS])).toBe(name);
});
