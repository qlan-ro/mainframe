/**
 * TriggerTextField — every text input in an automation: `$` variables and the `⟨⟩` picker from
 * `scope`, plus `/` skills and `@` files sourced from the automation's own project.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdapterInfo, Project, Skill, TokenDescriptor } from '@qlan-ro/mainframe-types';

vi.mock('@/lib/api/projects', () => ({ getProjects: vi.fn() }));
vi.mock('@/lib/api/skills', () => ({ getSkills: vi.fn() }));
vi.mock('@/lib/api/files', () => ({
  searchFiles: vi.fn(async () => []),
  getFileTree: vi.fn(async () => []),
  browseFilesystem: vi.fn(async () => []),
}));

import { getProjects } from '@/lib/api/projects';
import { getSkills } from '@/lib/api/skills';
import { searchFiles } from '@/lib/api/files';
import { resetAdapters, seedAdapters } from '@/store/adapters';
import { useAutomationsStore } from '../../data/use-automations-store';
import { TriggerTextField, type TriggerTextFieldProps } from '../TriggerTextField';

const PROJECT: Project = {
  id: 'p1',
  name: 'P',
  path: '/proj',
  createdAt: '2026-06-06T00:00:00.000Z',
  lastOpenedAt: '2026-06-06T00:00:00.000Z',
};
const SKILL: Skill = {
  id: 'skill-1',
  adapterId: 'claude',
  name: 'my-skill',
  displayName: 'My Skill',
  description: 'Does something useful',
  scope: 'project',
  filePath: '/proj/.claude/skills/my-skill.md',
  content: '# My Skill',
  invocationName: 'my-skill',
};
const SCOPE: TokenDescriptor[] = [
  {
    ref: { stepId: 'trigger', output: 'result' },
    label: 'Result',
    type: 'text',
    sourceKind: 'trigger',
    source: 'Trigger',
  },
  {
    ref: { stepId: 'set-1', output: 'value' },
    label: 'release_notes',
    type: 'text',
    sourceKind: 'variable',
    source: 'Set release_notes',
  },
];

function adapter(id: string, installed = true): AdapterInfo {
  return { id, name: id, description: '', installed, models: [], capabilities: { planMode: false } };
}

function renderField({ initial = '', ...props }: Partial<TriggerTextFieldProps> & { initial?: string } = {}) {
  function Field() {
    const [value, setValue] = useState(initial);
    return <TriggerTextField value={value} onChange={setValue} testId="msg" scope={SCOPE} {...props} />;
  }
  render(<Field />);
  return screen.getByTestId('msg') as HTMLTextAreaElement;
}

function typeInto(field: HTMLTextAreaElement, value: string) {
  fireEvent.change(field, { target: { value, selectionStart: value.length, selectionEnd: value.length } });
}

function seedProjectWithSkills() {
  useAutomationsStore.setState({ scopeProjectId: PROJECT.id });
  vi.mocked(getProjects).mockResolvedValue([PROJECT]);
  seedAdapters([adapter('opencode', false), adapter('codex'), adapter('claude')]);
  vi.mocked(getSkills).mockImplementation(async (_port, id) => {
    if (id === 'codex') throw new Error('Adapter not found or does not support skills');
    return [SKILL];
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetAdapters();
  useAutomationsStore.setState({ scopeProjectId: null });
});

describe('$ variables', () => {
  it.each([
    ['a bare $ lists every name with its source', '$', ['$trigger_resultTrigger', '$release_notesSet release_notes']],
    ['a name prefix narrows the list, whatever its case', 'see $REL', ['$release_notesSet release_notes']],
    ['letters elsewhere in a name do not match', '$notes', []],
    ['a source label does not match', '$set', []],
    ['$ in the middle of a word is literal', 'costs$tri', []],
  ])('%s', (_name, typed, expected) => {
    typeInto(renderField(), typed);
    expect(screen.queryAllByTestId(/^msg-variable-item-/).map((item) => item.textContent)).toEqual(expected);
    expect(screen.queryAllByTestId('msg-trigger-popover')).toHaveLength(expected.length ? 1 : 0);
  });

  it('picking a name inserts the literal $name and one space, and closes the list', () => {
    const field = renderField();
    typeInto(field, '$');
    fireEvent.click(screen.getByTestId('msg-variable-item-trigger_result'));
    expect(field.value).toBe('$trigger_result ');
    expect(screen.queryByTestId('msg-trigger-popover')).not.toBeInTheDocument();
  });

  it('Enter inserts a newline, also after a $ token nothing matches (todo #353)', async () => {
    const user = userEvent.setup();
    const field = renderField();
    await user.click(field);
    await user.keyboard('a{Enter}$nomatch{Enter}b');
    expect(field.value).toBe('a\n$nomatch\nb');
  });

  it('Escape closes the list for good, so Enter inserts a newline, until the caret moves', async () => {
    const user = userEvent.setup();
    const field = renderField();
    await user.click(field);
    await user.keyboard('$rel');
    expect(screen.getByTestId('msg-trigger-popover')).toBeInTheDocument();

    await user.keyboard('{Escape}{Shift}');
    expect(screen.queryByTestId('msg-trigger-popover')).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(field.value).toBe('$rel\n');

    await user.keyboard('{ArrowLeft}');
    expect(screen.getByTestId('msg-trigger-popover')).toBeInTheDocument();
  });
});

describe('⟨⟩ picker', () => {
  it.each([
    ['$name at the caret', 'before  after', 7, 'before $trigger_result after'],
    // A bare `$` only opens a reference at a word boundary, so mid-word needs the braces.
    ['${name} mid-word', 'todo/', 5, 'todo/${trigger_result}'],
    ['${name} before text that would join the name', '.log', 0, '${trigger_result}.log'],
  ])('inserts %s and gives the field its focus back', async (_name, initial, caret, expected) => {
    const user = userEvent.setup();
    const field = renderField({ initial });
    field.setSelectionRange(caret, caret);

    await user.click(screen.getByRole('button', { name: 'Insert variable' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '$trigger_resultTrigger',
      '$release_notesSet release_notes',
    ]);
    await user.click(screen.getByTestId('msg-var-picker-option-trigger_result'));

    expect(field.value).toBe(expected);
    expect(field).toHaveFocus();
  });

  it('says so when nothing is in scope', async () => {
    renderField({ scope: [] });
    await userEvent.click(screen.getByTestId('msg-var-picker'));
    expect(screen.getByText('No variables in scope yet.')).toBeInTheDocument();
  });
});

describe('/ skills and @ files', () => {
  it('by default lists skills of the first installed adapter that serves any, and searches project files', async () => {
    seedProjectWithSkills();
    const field = renderField();

    await waitFor(() =>
      expect(vi.mocked(getSkills).mock.calls).toEqual([
        [0, 'codex', '/proj'],
        [0, 'claude', '/proj'],
      ]),
    );
    typeInto(field, '/');
    expect(await screen.findByTestId('automations-skill-item-my-skill')).toHaveTextContent(
      'My SkillDoes something useful',
    );

    typeInto(field, '@read');
    await waitFor(() => expect(vi.mocked(searchFiles)).toHaveBeenCalledWith(0, 'p1', 'read'));
  });

  it('drops the skills of the last project when the next one cannot be loaded', async () => {
    seedProjectWithSkills();
    typeInto(renderField(), '/');
    expect(await screen.findByTestId('automations-skill-item-my-skill')).toBeInTheDocument();

    vi.mocked(getProjects).mockRejectedValue(new Error('offline'));
    act(() => useAutomationsStore.setState({ scopeProjectId: 'p2' }));
    await waitFor(() => expect(screen.queryByTestId('automations-skill-item-my-skill')).not.toBeInTheDocument());
  });

  it('a variables-only field never fetches skills and leaves / literal', async () => {
    seedProjectWithSkills();
    const field = renderField({ triggers: 'variables-only' });
    await Promise.resolve();
    expect(vi.mocked(getProjects)).not.toHaveBeenCalled();
    expect(vi.mocked(getSkills)).not.toHaveBeenCalled();

    typeInto(field, '/');
    expect(screen.queryByTestId('msg-trigger-popover')).not.toBeInTheDocument();
  });
});
