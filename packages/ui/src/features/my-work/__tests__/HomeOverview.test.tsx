import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ownerProject, sampleInvitation } from '../../cloud-team/__tests__/fixtures';
import { fake, mine, published, renderHome, share, stored, update } from './home-overview-harness';

const list = (name: string) => within(screen.getByRole('list', { name }));
const rows = (name: string) => list(name).getAllByRole('listitem');
const today = () => list('Today');
const writeItem = async (user: ReturnType<typeof userEvent.setup>, title: string) => {
  await user.type(screen.getByRole('textbox', { name: 'New item for today' }), title);
  await user.click(screen.getByRole('button', { name: 'Add' }));
};

it('keeps personal items per account, with their project, through edits and completion', async () => {
  const user = userEvent.setup();
  renderHome();
  expect(screen.getByText('Nothing planned for today.')).toBeVisible();
  expect(screen.getByTestId('home-sign-in')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();

  await user.type(screen.getByRole('textbox', { name: 'New item for today' }), 'Check the plan');
  await user.click(screen.getByRole('combobox', { name: 'Project' }));
  await user.click(await screen.findByRole('option', { name: 'Fieldnotes' }));
  await user.click(screen.getByRole('button', { name: 'Add' }));
  expect(rows('Today')[0]).toHaveTextContent('Check the planFieldnotes');
  await user.click(screen.getByRole('button', { name: 'Edit Check the plan' }));
  await user.clear(screen.getByRole('textbox', { name: 'Item title' }));
  await user.type(screen.getByRole('textbox', { name: 'Item title' }), 'Send the plan{Enter}');
  await user.click(screen.getByRole('checkbox', { name: 'Complete Send the plan' }));

  await share({});
  expect(await screen.findByText('Nothing planned for today.')).toBeVisible();
  await share();
  expect(await screen.findByRole('checkbox', { name: 'Complete Send the plan' })).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Remove Send the plan from Today' }));
  expect(screen.getByText('Nothing planned for today.')).toBeVisible();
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

it('offers invitations, and shared projects until this worker has a page for them', async () => {
  renderHome();
  await share({ invitations: [{ ...sampleInvitation, projectName: 'Atlas' }] });
  expect(await screen.findByText(/Atlas/)).toBeVisible();
  await userEvent.click(list('Shared projects').getByRole('button', { name: 'Northwind' }));
  await waitFor(() => expect(fake.openPage).toHaveBeenCalledWith('made'));
  expect(screen.queryByRole('list', { name: 'Shared projects' })).toBeNull();
});
