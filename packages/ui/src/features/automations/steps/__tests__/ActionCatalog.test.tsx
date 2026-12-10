/** ActionCatalog — the searchable, source-segmented action picker. */
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ACTION_CATALOG_FIXTURE } from '../../fixtures/action-catalog';
import { ActionCatalog } from '../ActionCatalog';

const rows = () => screen.queryAllByTestId(/^catalog-action-/);
const rowIds = () => rows().map((row) => row.dataset.testid!.replace('catalog-action-', ''));

it('lists every action with its provider name and a LIST badge where the output is a list', () => {
  render(<ActionCatalog catalog={ACTION_CATALOG_FIXTURE} onPick={vi.fn()} testId="catalog" />);
  expect(rowIds()).toEqual(ACTION_CATALOG_FIXTURE.map((action) => action.id));
  expect(rows().map((row) => row.textContent)).toEqual([
    expect.stringMatching(/^Run a command(?!LIST).*Built-in$/),
    expect.stringMatching(/Built-in$/),
    expect.stringMatching(/Built-in$/),
    expect.stringMatching(/Built-in$/),
    expect.stringMatching(/^HTTP requestADVANCED/),
    expect.stringMatching(/GitHub$/),
    expect.stringMatching(/^List my open PRsLIST.*GitHub$/),
    expect.stringMatching(/Notion$/),
    expect.stringMatching(/Azure DevOps$/),
  ]);
});

it.each([
  // "Create a pull request" matches by title, "List my open PRs" only by its blurb.
  ['pull request', 'all', ['github.create_pr', 'github.list_prs']],
  ['', 'builtin', ['run_command', 'files.append', 'files.write', 'files.read', 'http.request']],
  ['file', 'connector', ['ado.create_item']],
  ['zzz', 'all', []],
])('searching %j in the %s segment shows %j', async (query, segment, expected) => {
  const user = userEvent.setup();
  render(<ActionCatalog catalog={ACTION_CATALOG_FIXTURE} onPick={vi.fn()} testId="catalog" />);
  await user.click(screen.getByTestId(`catalog-filter-${segment}`));
  if (query) await user.type(screen.getByTestId('catalog-search'), query);
  expect(rowIds()).toEqual(expected);
  expect(screen.queryAllByText(/no actions match/i)).toHaveLength(expected.length ? 0 : 1);
});

it('an unavailable action shows why and refuses the pick, while the others stay pickable', async () => {
  const user = userEvent.setup();
  const onPick = vi.fn();
  const REASON = "The GitHub CLI isn't signed in. Run `gh auth login`.";
  const catalog = ACTION_CATALOG_FIXTURE.map((action) =>
    action.id === 'github.create_pr' ? { ...action, available: false, unavailableReason: REASON } : action,
  );
  render(<ActionCatalog catalog={catalog} onPick={onPick} testId="catalog" />);

  const unavailable = screen.getByTestId('catalog-action-github.create_pr');
  expect(unavailable).toBeDisabled();
  expect(unavailable.textContent).toBe(`Create a pull requestUNAVAILABLE${REASON}GitHub`);
  await user.click(unavailable);
  expect(onPick).not.toHaveBeenCalled();

  await user.click(screen.getByTestId('catalog-action-github.list_prs'));
  expect(onPick).toHaveBeenCalledExactlyOnceWith(catalog.find((action) => action.id === 'github.list_prs'));
});
