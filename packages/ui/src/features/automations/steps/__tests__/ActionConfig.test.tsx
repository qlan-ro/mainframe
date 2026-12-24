/**
 * ActionConfig — the run_action pane: the catalog until an action is picked, then that action's
 * form, credential row, output segment and command preview.
 */
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsStore } from '../../data/use-automations-store';
import { ACTION_CATALOG_FIXTURE } from '../../fixtures/action-catalog';
import type { ChipText, RunActionStep } from '../../contract';
import { ActionConfig } from '../ActionConfig';

/** Holds the step the way the editor does; the param fields are fully controlled. */
function renderConfig(actionId: string, params: RunActionStep['params'] = {}) {
  const step: RunActionStep = { id: 'a', kind: 'run_action', actionId, params };
  const onChange = vi.fn();
  function Host() {
    const [current, setCurrent] = useState(step);
    return (
      <ActionConfig
        step={current}
        onChange={(next) => {
          setCurrent(next);
          onChange(next);
        }}
        tokens={[]}
        catalog={ACTION_CATALOG_FIXTURE}
        testId="cfg"
      />
    );
  }
  render(<Host />);
  return { step, onChange };
}

beforeEach(() => {
  useAutomationsStore.setState({ credentials: [], gateway: createFakeGateway() });
});

describe('picking', () => {
  it.each(['', 'not.a.real.action'])('shows the catalog for actionId %j, and a pick sets it', async (actionId) => {
    const { onChange } = renderConfig(actionId);
    await userEvent.click(screen.getByTestId('cfg-catalog-action-run_command'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      id: 'a',
      kind: 'run_action',
      actionId: 'run_command',
      params: { runIn: ['project root'] },
    });
    expect(screen.getByTestId('cfg-header')).toHaveTextContent('Run a command');
  });

  it('Change re-opens the catalog, and another pick replaces the action and clears its params', async () => {
    const { onChange } = renderConfig('run_command', { script: ['echo hi'] });
    await userEvent.click(screen.getByTestId('cfg-change'));
    await userEvent.click(screen.getByTestId('cfg-catalog-action-files.read'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      id: 'a',
      kind: 'run_action',
      actionId: 'files.read',
      params: {},
    });
    expect(screen.queryByTestId('cfg-catalog')).not.toBeInTheDocument();
  });
});

it.each([
  ['run_command', ['script', 'runIn'], { outputAs: true, preview: true, connect: null }],
  ['files.read', ['path'], { outputAs: true, preview: false, connect: null }],
  ['files.append', ['path', 'content'], { outputAs: false, preview: false, connect: null }],
  ['notion.add_row', ['databaseId'], { outputAs: false, preview: false, connect: 'Connect Notion…' }],
  ['github.list_prs', ['author'], { outputAs: false, preview: false, connect: 'Connect GitHub…' }],
])('%s shows the fields %j and only the sections it needs', (actionId, fields, sections) => {
  renderConfig(actionId);
  for (const key of fields) expect(screen.getByTestId(`cfg-form-${key}`)).toBeInTheDocument();
  expect({
    outputAs: screen.queryByTestId('cfg-outputas-lines') !== null,
    preview: screen.queryByTestId('cfg-preview-text') !== null,
    connect: screen.queryByTestId('cfg-credential-connect')?.textContent ?? null,
  }).toEqual(sections);
});

it('patches params from the form and outputAs from its segment', async () => {
  const user = userEvent.setup();
  const { step, onChange } = renderConfig('files.read');
  await user.click(screen.getByTestId('cfg-form-path'));
  await user.keyboard('~/log.md');
  const params = { path: ['~/log.md'] };
  expect(onChange).toHaveBeenLastCalledWith({ ...step, params });
  await user.click(screen.getByTestId('cfg-outputas-lines'));
  expect(onChange).toHaveBeenLastCalledWith({ ...step, params, outputAs: 'lines' });
});

it('stores the connected credential label on the step', async () => {
  const user = userEvent.setup();
  const { step, onChange } = renderConfig('notion.add_row');
  await user.click(screen.getByTestId('cfg-credential-connect'));
  await user.type(screen.getByTestId('cfg-credential-token'), 'secret_1');
  await user.click(screen.getByTestId('cfg-credential-save'));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, credential: 'notion' });
});

describe('an HTTP request token', () => {
  /** The daemon's rule for a credential label. */
  const putCredential = vi.fn(async (label: string) => {
    if (!/^[a-zA-Z0-9_-]+$/.test(label)) throw new Error(`invalid label '${label}'`);
  });

  it('is saved for its step alone', async () => {
    const user = userEvent.setup();
    useAutomationsStore.setState({ gateway: createFakeGateway({ putCredential }) });
    const { step, onChange } = renderConfig('http.request');
    await user.click(screen.getByRole('button', { name: 'Connect HTTP request…' }));
    await user.type(screen.getByTestId('cfg-credential-token'), 'secret_1');
    await user.click(screen.getByTestId('cfg-credential-save'));
    expect(putCredential).toHaveBeenCalledExactlyOnceWith('step-a', 'secret_1');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...step, credential: 'step-a' });
    expect(screen.getByTestId('cfg-credential-connected')).toHaveTextContent('HTTP request');
  });

  it('is asked for again when the step was closed without keeping it', () => {
    useAutomationsStore.setState({ credentials: ['step-a'] });
    renderConfig('http.request');
    expect(screen.getByTestId('cfg-credential-connect')).toBeInTheDocument();
  });
});

it.each<[string, ChipText, string, RegExp | null]>([
  [
    'a chip as a quoted placeholder',
    ['echo ', { token: { stepId: 's', output: 'x' } }, ' done'],
    'echo "$MF_1" done',
    null,
  ],
  [
    'a warning for a chip in single quotes',
    ["echo '", { token: { stepId: 's', output: 'x' } }, "'"],
    `echo '"$MF_1"'`,
    /will not expand/i,
  ],
])('the command preview shows %s', (_name, script, text, warning) => {
  renderConfig('run_command', { script });
  expect(screen.getByTestId('cfg-preview-text').textContent).toBe(text);
  const warnings = screen.queryAllByTestId(/^cfg-preview-warning-/).map((el) => el.textContent);
  expect(warnings).toEqual(warning ? [expect.stringMatching(warning)] : []);
});
