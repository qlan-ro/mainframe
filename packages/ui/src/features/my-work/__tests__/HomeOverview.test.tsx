import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { useAutomationNews } from '../../automations/data/use-automation-news';
import { createFakeGateway } from '../../automations/data/__tests__/fake-gateway';
import { useAutomationsStore } from '../../automations/data/use-automations-store';
import { useCloudAccount } from '../../cloud/account';
import { bindLocalProject } from '../../cloud/workspace';
import { ownerProject } from '../../cloud-team/__tests__/fixtures';
import { fake, mine, published, renderHome, setProjects, share, stored, update } from './home-overview-harness';

const list = (name: string) => within(screen.getByRole('list', { name }));
const rows = (name: string) => list(name).getAllByRole('listitem');
const today = () => list('Today');
const writeItem = async (user: ReturnType<typeof userEvent.setup>, title: string) => {
  await user.type(screen.getByRole('combobox', { name: 'New item for today' }), title);
  await user.click(screen.getByRole('button', { name: 'Add' }));
};

it('keeps personal items through edits, completion and the first sign-in, and puts them away on sign-out', async () => {
  const user = userEvent.setup();
  renderHome();
  expect(screen.getByPlaceholderText('Plan something for today')).toBeVisible();
  expect(screen.getByTestId('home-sign-in')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();

  await user.type(screen.getByRole('combobox', { name: 'New item for today' }), 'Check the plan');
  await user.click(screen.getByRole('combobox', { name: 'Project' }));
  await user.click(await screen.findByRole('option', { name: 'Fieldnotes' }));
  await user.click(screen.getByRole('button', { name: 'Add' }));
  expect(rows('Today')[0]).toHaveTextContent(/Check the plan.*Fieldnotes/);
  await user.click(screen.getByRole('button', { name: 'Check the plan' }));
  // An unused Escape would also send the floating Overview away.
  expect(fireEvent.keyDown(screen.getByRole('textbox', { name: 'Item title' }), { key: 'Escape' })).toBe(false);
  expect(screen.queryByRole('textbox', { name: 'Item title' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Check the plan' }));
  await user.clear(screen.getByRole('textbox', { name: 'Item title' }));
  await user.type(screen.getByRole('textbox', { name: 'Item title' }), 'Send the plan{Enter}');
  expect(screen.getByRole('checkbox', { name: 'Complete Send the plan' })).toHaveFocus();
  await user.click(screen.getByRole('checkbox', { name: 'Complete Send the plan' }));

  await share({});
  expect(await screen.findByRole('checkbox', { name: 'Complete Send the plan' })).toBeChecked();
  await share();
  expect(await screen.findByPlaceholderText('Plan something for today')).toBeVisible();
  await share({});
  await user.click(screen.getByRole('button', { name: 'Remove Send the plan from Today' }));
  expect(screen.getByRole('combobox', { name: 'New item for today' })).toHaveFocus();
  expect(screen.getByPlaceholderText('Plan something for today')).toBeVisible();
});

it('lists an assigned task in every place it belongs, and only a live reference to it on Today', async () => {
  const user = userEvent.setup();
  renderHome();
  await share({ issues: [mine()] });
  expect(await screen.findByRole('list', { name: 'Needs you' })).toHaveTextContent(
    'Finalize launch briefAssigned to youNorthwind',
  );
  await user.click(screen.getByRole('button', { name: 'Add Finalize launch brief to Today' }));
  expect(rows('Today')).toHaveLength(1);
  expect(rows('Assigned to me')[0]).toHaveTextContent('On Today');
  expect(screen.queryByRole('button', { name: 'Add Finalize launch brief to Today' })).toBeNull();
  expect(stored()).toContain(mine().id);
  expect(stored()).not.toMatch(/Finalize launch brief|Northwind/);

  await update({ issues: [mine({ title: 'Updated brief' })] });
  expect(today().getByRole('button', { name: 'Updated brief' })).toBeVisible();
  await update({ issues: [] });
  expect(today().getByText('Task unavailable')).toBeVisible();
  expect(screen.queryByText('Updated brief')).toBeNull();
  expect(screen.queryByText('Needs you')).toBeNull();
});

it('keeps an item it could not save and saves it on Retry', async () => {
  const user = userEvent.setup();
  renderHome();
  const failure = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage full', 'QuotaExceededError');
  });
  await writeItem(user, 'Keep this item');
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t save Today');
  expect(today().getByText('Keep this item')).toBeVisible();
  failure.mockRestore();
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(stored()).toContain('Keep this item');
});

it('shows five rows, then all of them, and always shows an item just added', async () => {
  const user = userEvent.setup();
  renderHome();
  for (const n of [1, 2, 3, 4, 5]) await writeItem(user, `Item ${n}`);
  expect(screen.queryByTestId('today-show-all')).toBeNull();
  await writeItem(user, 'Item 6');
  expect(today().getByText('Item 6')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Show fewer' }));
  expect(rows('Today')).toHaveLength(5);
  await user.click(screen.getByRole('button', { name: 'Show all 6' }));
  expect(rows('Today')).toHaveLength(6);
});

it('lists the newest artifacts of every project by name, and drops those of a project the person left', async () => {
  const garden = { ...ownerProject, id: 'proj-garden', name: 'Garden', membershipId: 'mem-garden' };
  fake.drafts.mockResolvedValue([
    { id: 'd', title: 'Brand guide', projectId: 'desk', updatedAt: '2026-12-10T09:00:00Z' },
  ]);
  renderHome();
  await share(
    { projects: [ownerProject, garden] },
    {
      [ownerProject.id]: [published(ownerProject, 'a', 'Brand guide', 12)],
      [garden.id]: [published(garden, 'b', 'Seed list', 8)],
    },
  );
  await waitFor(() => expect(rows('Artifacts')).toHaveLength(3));
  expect(rows('Artifacts').map((row) => row.textContent)).toEqual([
    'Brand guidev4 · YouNorthwind',
    'Brand guidePrivate draftFieldnotes',
    'Seed listv4 · YouGarden',
  ]);
  expect(list('Artifacts').getByRole('img', { name: 'Private' })).toBeVisible();
  await update({ projects: [garden] });
  expect(rows('Artifacts').map((row) => row.textContent)).toEqual([
    'Brand guidePrivate draftFieldnotes',
    'Seed listv4 · YouGarden',
  ]);
});

it.each([
  ['', 'nothing changed since', { revision: 3, publishedRevision: 3 }],
  [' · Draft changed', 'an edit since', { revision: 4, publishedRevision: 3 }],
  [' · Draft changed', 'a publish from before revisions were recorded', { revision: 3 }],
])(
  'lists a published artifact and its draft as one row that says “v4 · You%s” after %s',
  async (said, _, revisions) => {
    const base = {
      cloudProjectId: ownerProject.id,
      membershipId: ownerProject.membershipId,
      artifactId: 'a',
      version: 4,
    };
    const draft = { projectId: 'desk', locallyCreated: true, updatedAt: '2026-12-13T09:00:00Z' };
    fake.drafts.mockResolvedValue([
      { ...draft, ...revisions, id: 'd', title: 'Brand guide', base },
      { ...draft, revision: 1, id: 'other', title: 'Interview notes' },
    ]);
    renderHome();
    await share({}, { [ownerProject.id]: [published(ownerProject, 'a', 'Brand guide', 12)] });
    bindLocalProject(useCloudAccount.getState().account!, ownerProject, 'desk');
    await update({});
    await waitFor(() => expect(list('Artifacts').getByText(`v4 · You${said}`)).toBeVisible());
    expect(rows('Artifacts')).toHaveLength(2);
    expect(list('Artifacts').getByText('Interview notes')).toBeVisible();
  },
);

it('shows Shared projects only while this worker has no page for one, with a way to join another', async () => {
  const user = userEvent.setup();
  renderHome();
  expect(screen.queryByRole('region', { name: 'Shared projects' })).toBeNull();
  await share({});
  await user.click(await screen.findByRole('button', { name: 'Join with a link…' }));
  expect(await screen.findByRole('dialog', { name: 'Join a shared project' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await user.click(screen.getByRole('button', { name: 'Northwind' }));
  await waitFor(() => expect(fake.openPage).toHaveBeenCalledWith('made'));
  expect(screen.queryByRole('region', { name: 'Shared projects' })).toBeNull();
});

it('keeps the day and names unopened projects after the sign-in ends, and asks for a new one', async () => {
  const user = userEvent.setup();
  renderHome();
  await share({ issues: [mine()] });
  await user.click(await screen.findByRole('button', { name: 'Add Finalize launch brief to Today' }));
  await writeItem(user, 'Call the printer');
  await act(async () => useCloudAccount.setState({ account: null }));
  expect(today().getByText('Call the printer')).toBeVisible();
  expect(today().getByText('Sign in to see this task')).toBeVisible();
  expect(screen.getByTestId('assigned')).toHaveTextContent('Your sign-in ended. Sign in again to see tasks');
  expect(list('Shared projects').getByText('Northwind')).toBeVisible();
  expect(list('Shared projects').queryByRole('button', { name: 'Northwind' })).toBeNull();
});

it('finds a team task from Today and follows a teammate completing it', async () => {
  const user = userEvent.setup();
  renderHome();
  await share({ issues: [mine()] });
  await user.type(screen.getByRole('combobox', { name: 'New item for today' }), 'launch{ArrowDown}{Enter}');
  expect(today().getByRole('button', { name: mine().title })).toBeVisible();
  await update({ issues: [mine({ status: 'done', revision: 4 })] });
  expect(today().getByRole('checkbox')).toBeChecked();
  expect(today().getByText('Done for the team')).toBeVisible();
});

it('keeps a team task open on failure and retries the change with its revision', async () => {
  const user = userEvent.setup();
  renderHome();
  await share({ issues: [mine()] });
  await user.click(screen.getByRole('button', { name: 'Add Finalize launch brief to Today' }));
  const api = useCloudAccount.getState().account!.api;
  vi.mocked(api.updateIssue).mockRejectedValueOnce(new Error('offline'));
  await user.click(today().getByRole('checkbox'));
  expect(await screen.findByText('Couldn’t mark “Finalize launch brief” done')).toBeVisible();
  await update({ issues: [mine({ revision: 8 })] });
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(today().getByRole('checkbox')).not.toBeChecked();
  await user.click(retry);
  expect(api.updateIssue).toHaveBeenLastCalledWith(ownerProject.id, mine().id, {
    status: 'done',
    revision: 8,
  });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());
});

it('finishes and reopens the original private task when its Today checkbox changes', async () => {
  const user = userEvent.setup();
  fake.todos = [{ id: 'release', project_id: 'desk', title: 'Release notes', status: 'open' }];
  renderHome();
  await user.type(screen.getByRole('combobox', { name: 'New item for today' }), 'Release');
  await user.click(await screen.findByTestId('my-work-match-release'));
  const check = () => today().getByRole('checkbox', { name: 'Complete Release notes' });
  await user.click(check());
  await waitFor(() => expect(fake.todos[0]?.status).toBe('done'));
  await waitFor(() => expect(check()).toBeChecked());
  await user.click(check());
  await waitFor(() => expect(fake.todos[0]?.status).toBe('open'));
  await waitFor(() => expect(check()).not.toBeChecked());
});

it('tells matching tasks apart over the rows below, and adds the typed text when none is picked', async () => {
  const user = userEvent.setup();
  setProjects([
    { id: 'desk', name: 'Fieldnotes' },
    { id: 'web', name: 'Atlas' },
  ]);
  fake.todos = [
    { id: 'desk-refund', project_id: 'desk', title: 'Refund wording', status: 'open' },
    { id: 'web-refund', project_id: 'web', title: 'Refund wording', status: 'in_progress' },
  ];
  renderHome();
  await share({
    issues: [
      mine({ title: 'Refund wording' }),
      mine({ id: 'theirs', title: 'Refund wording', assigneeId: 'mem-olivia' }),
    ],
  });
  const field = screen.getByRole('combobox', { name: 'New item for today' });
  await user.type(field, 'refund');
  const matches = within(await screen.findByRole('listbox', { name: 'Open tasks' }));
  const texts = () => matches.getAllByRole('option').map((option) => option.textContent);
  await waitFor(() =>
    expect(texts().sort()).toEqual([
      'Refund wordingAssigned to youNorthwind',
      'Refund wordingOliviaNorthwind',
      'Refund wordingOnly youAtlas',
      'Refund wordingOnly youFieldnotes',
    ]),
  );
  expect(screen.getByTestId('today')).not.toContainElement(screen.getByRole('listbox', { name: 'Open tasks' }));

  await user.keyboard('{ArrowDown}');
  const first = matches.getAllByRole('option')[0]!;
  expect(first).toHaveAttribute('aria-selected', 'true');
  expect(field).toHaveAttribute('aria-activedescendant', first.id);
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(field).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(rows('Today')).toHaveLength(1);
  expect(today().getByRole('checkbox', { name: 'Complete refund' })).toBeVisible();
});

it('says under Activity what automations did, until it is dismissed, and lists an agent that asks', async () => {
  const user = userEvent.setup();
  const markNewsSeen = vi.fn(async () => {});
  useAutomationsStore.setState({ gateway: createFakeGateway({ markNewsSeen }) });
  const at = Date.now();
  const row = (automationId: string, automationName: string) => ({ automationId, automationName, projectId: null, at });
  useAutomationNews.setState({
    news: [
      { ...row('a1', 'Update the packages'), kind: 'failed', runId: 'r1', text: '3 tests broke' },
      { ...row('a2', 'Back up the shop data'), kind: 'missed', reason: 'asleep' },
      { ...row('a3', 'Review the changes'), kind: 'done', runId: 'r3', text: '2 remarks' },
    ],
    asking: [
      { chatId: 'c1', automationName: 'Sort bug reports', projectId: 'desk', reason: 'question', text: 'Close it?' },
    ],
  });
  renderHome();
  const activity = within(screen.getByRole('region', { name: 'Activity' }));
  expect(activity.getByText('3 automations')).toBeVisible();
  expect(activity.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    expect.stringContaining('Update the packagesFailed: 3 tests broke'),
    expect.stringContaining('Back up the shop dataDidn’t run, because the Mac was asleep'),
    expect.stringContaining('Review the changes2 remarks'),
  ]);
  expect(rows('Needs you')[0]).toHaveTextContent(/Sort bug reports.*Asks: Close it\?.*Fieldnotes/);

  await user.click(activity.getByRole('button', { name: 'Dismiss Update the packages' }));
  expect(activity.queryByText('Update the packages')).toBeNull();
  expect(markNewsSeen).toHaveBeenCalledWith('a1');
});
