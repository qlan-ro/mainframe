import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { readOlderStores } from '@/lib/api/disk';
import { OlderStoresNotice } from '../OlderStoresNotice';

vi.mock('@/lib/api/disk', () => ({ readOlderStores: vi.fn() }));

afterEach(() => void toast.dismiss());

it('says which older files hold newer work, and nothing when none do', async () => {
  const read = vi.mocked(readOlderStores);
  read.mockResolvedValueOnce([]);
  const view = render(
    <>
      <Toaster />
      <OlderStoresNotice port={1} />
    </>,
  );
  await waitFor(() => expect(read).toHaveBeenCalledWith(1));
  expect(toast.getToasts()).toEqual([]);

  read.mockResolvedValueOnce([
    { holds: 'tasks', path: '/data/plugins/todos/data.db' },
    { holds: 'automations', path: '/data/automations.db' },
  ]);
  view.rerender(
    <>
      <Toaster />
      <OlderStoresNotice port={2} />
    </>,
  );
  expect(await screen.findByText('Some tasks and automations are missing here')).toBeVisible();
  expect(screen.getByText(/\/data\/plugins\/todos\/data\.db and \/data\/automations\.db/)).toBeVisible();
});
