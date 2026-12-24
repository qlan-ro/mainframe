/** Which sections each worker offers, in the panel and in its Sections menu. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { buildLocalTarget } from '@/lib/daemon/local-target';
import { visibleSections } from '../panel-sections';
import { SectionsMenu } from '../SectionsMenu';

afterEach(() => setActiveDaemon(buildLocalTarget(0)));

it('leaves tasks out on a project worker, which keeps none', async () => {
  setActiveDaemon({ id: 'workspace:w1', kind: 'remote', label: 'Team server', baseUrl: 'https://w1.test', token: 't' });
  expect(visibleSections([], false)).toEqual(['memory', 'skills']);
  render(<SectionsMenu />, { wrapper: TooltipProvider });
  await userEvent.click(screen.getByRole('button', { name: 'Sections' }));
  expect(screen.getByRole('menuitemcheckbox', { name: 'Skills' })).toBeVisible();
  expect(screen.queryByRole('menuitemcheckbox', { name: 'Project tasks' })).toBeNull();
});
