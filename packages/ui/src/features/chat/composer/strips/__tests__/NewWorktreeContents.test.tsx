/** The new worktree form's lines over the real draft; only the worker's two calls are faked. */
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const api = vi.hoisted(() => ({ readWorktreeContents: vi.fn(), keepWorktreeContents: vi.fn() }));
vi.mock('@/lib/api/worktree-setup', () => api);

import { TooltipProvider } from '@/components/ui/tooltip';
import { getDraftConfig, setDraftConfig } from '@/features/sessions/runtime/draft-config';
import { NewWorktreeContents } from '../NewWorktreeContents';

const ID = 'local-1';
const contents = () => getDraftConfig(ID)?.worktreeContents;

async function show(offered: object = {}) {
  api.readWorktreeContents.mockResolvedValue({
    files: [
      { path: '.env.local', copied: true },
      { path: 'certs/dev.pem', copied: false },
    ],
    commands: ['pnpm install'],
    lockFile: 'pnpm-lock.yaml',
    ...offered,
  });
  render(<NewWorktreeContents port={31415} projectId="p1" folder="/repo" localId={ID} />, { wrapper: TooltipProvider });
  await screen.findByTestId('composer-worktree-contents');
}

beforeEach(() => {
  vi.resetAllMocks();
  api.keepWorktreeContents.mockResolvedValue(undefined);
  setDraftConfig(ID, { projectId: 'p1', adapterId: 'claude' });
});

it('shows what the new worktree gets, and the draft holds what is left ticked', async () => {
  await show();
  expect(screen.getByText('.env.local')).toBeInTheDocument();
  expect(screen.getByText('The project has a pnpm-lock.yaml')).toBeInTheDocument();
  expect(contents()).toMatchObject({ files: ['.env.local'], copy: true, commands: ['pnpm install'], run: true });
  fireEvent.click(screen.getByRole('checkbox', { name: /Copy files that Git ignores/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Run pnpm install first/ }));
  expect(contents()).toMatchObject({ copy: false, run: false });
  expect(api.keepWorktreeContents).not.toHaveBeenCalled();
});

it('keeps another choice of files for the project', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Change… the files to copy' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'certs/dev.pem' }));
  const both = ['.env.local', 'certs/dev.pem'];
  expect(contents()).toMatchObject({ files: both });
  expect(api.keepWorktreeContents).toHaveBeenLastCalledWith(31415, 'p1', '/repo', { copyFiles: both });
});

it('takes one command per line, and keeps them once the panel closes', async () => {
  await show({ files: [], commands: [], lockFile: null });
  expect(screen.queryByText('Copy files that Git ignores')).toBeNull();
  expect(screen.getByRole('checkbox', { name: 'Run commands first' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Change… the commands' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Run in new worktrees' }), {
    target: { value: 'make deps\n\nmake assets\n' },
  });
  expect(contents()).toMatchObject({ commands: ['make deps', 'make assets'], run: true });
  expect(api.keepWorktreeContents).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
  expect(api.keepWorktreeContents).toHaveBeenCalledExactlyOnceWith(31415, 'p1', '/repo', {
    commands: 'make deps\n\nmake assets\n',
  });
  expect(screen.getByRole('checkbox', { name: 'Run make deps and 1 more first' })).toBeChecked();
});
