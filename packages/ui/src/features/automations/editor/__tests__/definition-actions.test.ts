/** A value rename is the one edit whose effect reaches other steps, so it is derived from the patch: old steps vs new. */
import { expect, it } from 'vitest';
import type { AutomationStep } from '../../contract';
import { applyStepsEdit } from '../definition-actions';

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
