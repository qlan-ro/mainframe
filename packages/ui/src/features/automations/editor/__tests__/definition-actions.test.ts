/** Edits whose effect reaches other steps are derived from the patch: old steps vs new. */
import { expect, it } from 'vitest';
import { findStepById } from '@qlan-ro/mainframe-types';
import type { AutomationDefinition, AutomationStep, ChipText } from '../../contract';
import { ACTION_CATALOG_FIXTURE } from '../../fixtures/action-catalog';
import { applyStepsEdit } from '../definition-actions';
import { definitionToSave } from '../draft';

const value = (id: string, name: string): AutomationStep => ({
  id,
  kind: 'set_variable',
  name,
  value: ['Release day'],
});
const form = (key: string): AutomationStep => ({
  id: 'q1',
  kind: 'ask_me',
  title: 'Check-in',
  outputName: 'answers',
  fields: [{ key, label: 'Headline', type: 'text' }],
});
const inRepeat = (...steps: AutomationStep[]): AutomationStep => ({
  id: 'r1',
  kind: 'repeat',
  items: { stepId: 'builtin', output: 'today' },
  steps,
});
const inBranch = (...steps: AutomationStep[]): AutomationStep => ({
  id: 'if1',
  kind: 'if',
  match: 'all',
  conditions: [],
  then: steps,
  otherwise: [],
});

type Recipe = (reader: AutomationStep) => AutomationStep[];

it.each<[name: string, before: Recipe, after: Recipe, text: string, rewritten: string]>([
  [
    'a renamed value keeps its dotted path',
    (reader) => [value('v1', 'release'), reader],
    (reader) => [value('v1', 'shipment'), reader],
    'See $release.notes',
    'See $shipment.notes',
  ],
  [
    'a rename reaches refs inside a block',
    (reader) => [value('v1', 'headline'), inRepeat(reader)],
    (reader) => [value('v1', 'title'), inRepeat(reader)],
    'Ship $headline',
    'Ship $title',
  ],
  [
    'a rename inside a block reaches refs after it',
    (reader) => [inBranch(value('v1', 'headline')), reader],
    (reader) => [inBranch(value('v1', 'title')), reader],
    'Ship $headline',
    'Ship $title',
  ],
  [
    'an edit that renames nothing leaves refs alone',
    (reader) => [value('v1', 'headline'), reader],
    (reader) => [value('v1', 'headline'), reader, value('v2', 'other')],
    'Ship $headline',
    'Ship $headline',
  ],
  [
    'naming a value for the first time is not a rename',
    (reader) => [value('v1', ''), reader],
    (reader) => [value('v1', 'headline'), reader],
    'Ship $headline',
    'Ship $headline',
  ],
  [
    'clearing a name leaves its refs until a real name replaces it',
    (reader) => [value('v1', 'headline'), reader],
    (reader) => [value('v1', ''), reader],
    'Ship $headline',
    'Ship $headline',
  ],
  [
    'adding a value is not a rename',
    (reader) => [reader],
    (reader) => [value('v1', 'headline'), reader],
    'Ship $headline',
    'Ship $headline',
  ],
  [
    'a renamed form field leaves refs for validation to report',
    (reader) => [form('field_1'), reader],
    (reader) => [form('headline'), reader],
    'Ship $field_1',
    'Ship $field_1',
  ],
  // Landing on a taken name used to rewrite the other holder's refs onto this step, silently.
  [
    'a name another step holds is not taken over',
    (reader) => [value('v1', 'headline'), value('v2', 'title'), reader],
    (reader) => [value('v1', 'title'), value('v2', 'title'), reader],
    'Ship $title, filed under $headline',
    'Ship $title, filed under $headline',
  ],
  [
    'a name held inside an isolated Repeat body is not taken over either',
    (reader) => [value('v1', 'headline'), inRepeat(value('v2', 'title')), reader],
    (reader) => [value('v1', 'title'), inRepeat(value('v2', 'title')), reader],
    'Ship $headline',
    'Ship $headline',
  ],
])('%s', (_name, before, after, text, rewritten) => {
  const reader = (message: string): AutomationStep => ({ id: 'n1', kind: 'notify', message: [message] });
  const previous = { triggers: [], steps: before(reader(text)) };
  expect(applyStepsEdit(previous, after(reader(text)), []).steps).toEqual(after(reader(rewritten)));
});

it('an agent step added above another gets its own output name, leaving the incumbent its bare one', () => {
  const incumbent: AutomationStep = { id: 'a1', kind: 'ask_agent', prompt: [], outputName: 'agent_result' };
  const added: AutomationStep = { id: 'a0', kind: 'ask_agent', prompt: [] };
  const result = applyStepsEdit({ triggers: [], steps: [incumbent] }, [added, incumbent], []);
  expect(result.steps).toEqual([{ ...added, outputName: 'agent_result_2' }, incumbent]);
});

const agentWith = (...keys: string[]): AutomationStep => ({
  id: 'a1',
  kind: 'ask_agent',
  prompt: [],
  outputName: 'agent_result',
  expects: keys.map((key) => ({ key, type: 'text' })),
});
const request: AutomationStep = {
  id: 'h1',
  kind: 'run_action',
  actionId: 'http.request',
  params: {},
  outputName: 'status',
};
const formWith = (id: string, ...keys: string[]): AutomationStep => ({
  id,
  kind: 'ask_me',
  title: id,
  outputName: `${id}_first`,
  fields: keys.map((key) => ({ key, label: key, type: 'text' })),
});

it.each<[name: string, edits: Recipe[], text: string, savedOutput: { stepId: string; output: string }]>([
  [
    'an expected result named like a later HTTP output',
    [(reader) => [agentWith(), request, reader], (reader) => [agentWith('status'), request, reader]],
    'Result: $status',
    { stepId: 'h1', output: 'status' },
  ],
  [
    'a result key that takes the name and is renamed again',
    [
      (reader) => [agentWith('result_1'), request, reader],
      (reader) => [agentWith('status'), request, reader],
      (reader) => [agentWith('status_code'), request, reader],
    ],
    'Result: $status',
    { stepId: 'h1', output: 'status' },
  ],
  [
    'an earlier form gaining a field key a later form uses',
    [
      (reader) => [formWith('q1', 'title'), formWith('q2', 'mood'), inRepeat(reader)],
      (reader) => [formWith('q1', 'title', 'mood'), formWith('q2', 'mood'), inRepeat(reader)],
    ],
    'Result: $mood',
    { stepId: 'q2', output: 'mood' },
  ],
])('a saved reference keeps its value after %s', (_name, [first, ...edits], text, savedOutput) => {
  const reader = (message: ChipText): AutomationStep => ({ id: 'n1', kind: 'notify', message });
  const opened: AutomationDefinition = { triggers: [], steps: first!(reader([text])) };
  const edited = edits.reduce((definition, edit) => {
    const current = findStepById(definition.steps, 'n1')!;
    return applyStepsEdit(definition, edit(current), ACTION_CATALOG_FIXTURE);
  }, opened);
  const saved = definitionToSave(edited, ACTION_CATALOG_FIXTURE, null);
  expect(findStepById(saved.steps, 'n1')).toEqual(reader(['Result: ', { token: savedOutput }]));
});
