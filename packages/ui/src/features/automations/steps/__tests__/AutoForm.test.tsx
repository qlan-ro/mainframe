/** AutoForm — catalog field schemas as controls, each committing a `ChipText` under its own param key. */
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ActionFieldSchema } from '../action-fields';
import { AutoForm, type AutoFormProps } from '../AutoForm';

function renderForm(fields: ActionFieldSchema[], initial: AutoFormProps['params']) {
  const onChange = vi.fn();
  function Host() {
    const [params, setParams] = useState(initial);
    return (
      <AutoForm
        schema={{ fields }}
        params={params}
        onChange={(next) => {
          setParams(next);
          onChange(next);
        }}
        tokens={[
          {
            ref: { stepId: 'ask', output: 'title' },
            label: 'Title',
            type: 'text',
            sourceKind: 'askme',
            source: 'Ask me',
          },
        ]}
        testId="form"
      />
    );
  }
  render(<Host />);
  return onChange;
}

it('commits text, select and chip controls, and shows a showWhen field once its sibling matches', async () => {
  const user = userEvent.setup();
  const onChange = renderForm(
    [
      { key: 'repo', label: 'Repository', control: 'text' },
      { key: 'runIn', label: 'Run in', control: 'select', options: ['project root', 'worktree', 'custom'] },
      { key: 'cwdPath', label: 'Path', control: 'chip', showWhen: { key: 'runIn', equals: 'custom' } },
    ],
    { repo: ['org/repo'], runIn: ['worktree'] },
  );

  await user.type(screen.getByTestId('form-repo'), '!');
  expect(onChange).toHaveBeenLastCalledWith({ repo: ['org/repo!'], runIn: ['worktree'] });

  expect(screen.getByTestId('form-runIn')).toHaveTextContent('worktree');
  expect(screen.queryByTestId('form-cwdPath')).not.toBeInTheDocument();
  await user.click(screen.getByTestId('form-runIn'));
  await user.click(screen.getByTestId('form-runIn-option-custom'));
  expect(onChange).toHaveBeenLastCalledWith({ repo: ['org/repo!'], runIn: ['custom'] });

  await user.click(screen.getByTestId('form-cwdPath-var-picker'));
  await user.click(screen.getByTestId('form-cwdPath-var-picker-option-title'));
  expect(onChange).toHaveBeenLastCalledWith({ repo: ['org/repo!'], runIn: ['custom'], cwdPath: ['$title'] });
});

it('a columns control renders a row per column of the picked source and writes each under its own name', async () => {
  const user = userEvent.setup();
  const onChange = renderForm(
    [
      {
        key: '__columns',
        label: 'Row',
        control: 'columns',
        columnsSourceKey: 'databaseId',
        columnsByOption: { 'Health Log': ['Date', 'Mood'], 'Reading list': ['Title'] },
      },
    ],
    { databaseId: ['Health Log'] },
  );
  const columns = screen.getAllByTestId(/^form-column-\w+$/).map((field) => field.dataset.testid);
  expect(columns).toEqual(['form-column-Date', 'form-column-Mood']);

  await user.click(screen.getByTestId('form-column-Date'));
  await user.keyboard('today');
  expect(onChange).toHaveBeenLastCalledWith({ databaseId: ['Health Log'], Date: ['today'] });
});
