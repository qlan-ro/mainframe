/**
 * Installing and uninstalling from a row: which skill and scope reach the CLI,
 * and what the panel shows while it runs and after it fails.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SkillsCliError } from '@qlan-ro/mainframe-client-core/api/skills-cli';

vi.mock('@/lib/api/skills-cli');
vi.mock('@/lib/toast');

import * as revalidation from '@/features/skills/use-skills-revalidation';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import {
  ACME_PDF,
  api,
  flush,
  makeEntry,
  mockCatalog,
  mockManifest,
  openScopeMenu,
  PDF,
  pickScope,
  press,
  renderSkills,
  resetSkills,
  rowAction,
  rowTexts,
  SHADCN,
} from './harness';
import { SkillsSection } from '../SkillsSection';
import { makeRec } from '../../__tests__/fixtures';
import { deferred } from '../../__tests__/fixtures';

const SHADCN_KEY = 'shadcn/ui/shadcn';
const PDF_KEY = 'anthropic/skills/pdf';
const ACME_KEY = 'acme/skills/pdf';
const SCOPES = 'This projectAll projects';

const bump = vi.spyOn(revalidation, 'bumpSkillsRevalidation');

beforeEach(() => {
  resetSkills();
  mockManifest([SHADCN]);
  mockCatalog([PDF, ACME_PDF]);
});
afterEach(() => void vi.useRealTimers());

describe('SkillsSection — install from a row', () => {
  it.each([
    [ACME_KEY, 'project', undefined, 'acme/skills', [PDF_KEY, SHADCN_KEY]],
    [PDF_KEY, 'global', 'codex', 'anthropic/skills', [ACME_KEY, SHADCN_KEY]],
  ] as const)(
    'installs %s to the %s scope and locks every other row',
    async (key, scope, adapterId, source, others) => {
      api.installSkills.mockReturnValue(new Promise(() => {}));
      await renderSkills(adapterId);

      expect(openScopeMenu(key).textContent).toBe(SCOPES);
      expect(api.installSkills).not.toHaveBeenCalled();
      await press(`skills-row-scope-${key}-${scope}`);

      expect(api.installSkills).toHaveBeenCalledExactlyOnceWith('proj-a', source, ['pdf'], scope, adapterId);
      expect(rowAction(key)).toHaveAttribute('aria-busy', 'true');
      expect(rowAction(key)).toHaveAttribute('aria-disabled', 'true');
      for (const other of others) {
        expect(rowAction(other)).toBeDisabled();
        expect(rowAction(other)).not.toHaveAttribute('aria-busy');
      }
    },
  );
});

describe('SkillsSection — uninstall', () => {
  it('offers Uninstall on hover and on keyboard focus, and stays enabled at rest', async () => {
    await renderSkills();
    const row = screen.getByTestId(`skills-row-${SHADCN_KEY}`);
    const action = rowAction(SHADCN_KEY);
    expect(action).toHaveTextContent('Installed');
    expect(action).toBeEnabled();

    fireEvent.mouseEnter(row);
    expect(action).toHaveTextContent('Uninstall');
    fireEvent.mouseLeave(row);
    expect(action).toHaveTextContent('Installed');
    fireEvent.focus(action);
    expect(action).toHaveTextContent('Uninstall');
  });

  it.each([
    ['project', undefined],
    ['global', 'codex'],
  ] as const)('removes a skill from its only scope (%s) without asking, then refreshes', async (scope, adapterId) => {
    const pending = deferred<void>();
    mockManifest([makeEntry('shadcn', scope)]);
    mockCatalog([]);
    api.uninstallSkills.mockReturnValue(pending.promise);
    await renderSkills(adapterId);

    await press(`skills-row-action-${SHADCN_KEY}`);
    expect(api.uninstallSkills).toHaveBeenCalledExactlyOnceWith('proj-a', ['shadcn'], scope, adapterId);
    expect(rowAction(SHADCN_KEY)).toHaveAttribute('aria-busy', 'true');
    expect(rowAction(SHADCN_KEY)).toHaveAttribute('aria-busy', 'true');

    mockManifest([]);
    await flush(pending.resolve);
    expect(bump).toHaveBeenCalledOnce();
    expect(rowTexts()).toEqual([]);
  });

  it('asks which scope when the skill is in both, and removes only that one', async () => {
    mockManifest([SHADCN, makeEntry('shadcn', 'global')]);
    await renderSkills();

    expect(openScopeMenu(SHADCN_KEY).textContent).toBe(SCOPES);
    expect(api.uninstallSkills).not.toHaveBeenCalled();
    await press(`skills-row-scope-${SHADCN_KEY}-global`);

    expect(api.uninstallSkills).toHaveBeenCalledExactlyOnceWith('proj-a', ['shadcn'], 'global', undefined);
  });

  it.each([
    ['project', ['project'], 'Uninstall skill in this project?', ''],
    ['global', ['global'], 'Uninstall skill for all projects?', ''],
    ['global', ['project', 'global'], 'Uninstall skill for all projects?', ' The copy in this project stays.'],
  ] as const)('asks before deleting a hand-made skill (%s of %j)', async (scope, scopes, title, stays) => {
    const key = 'local:release-notes';
    const dialog = `skills-uninstall-confirm-${key}`;
    mockManifest(scopes.map((s) => makeEntry('release-notes', s, null)));
    render(<ConfirmDialogHost />);
    await renderSkills();
    const uninstall = () => (scopes.length > 1 ? pickScope(key, scope) : press(`skills-row-action-${key}`));

    await uninstall();
    expect(screen.getByRole('alertdialog', { name: title })).toHaveAccessibleDescription(
      `release-notes Its files are deleted for good. It has no source, so it can’t be installed again.${stays}`,
    );
    await press(`${dialog}-cancel`);
    expect(api.uninstallSkills).not.toHaveBeenCalled();
    expect(rowAction(key)).toBeEnabled();

    await uninstall();
    await press(`${dialog}-confirm`);
    expect(api.uninstallSkills).toHaveBeenCalledExactlyOnceWith('proj-a', ['release-notes'], scope, undefined);
  });
});

describe('SkillsSection — CLI failure', () => {
  it.each([
    ['Couldn’t install the skill', api.installSkills, () => pickScope(PDF_KEY, 'project')],
    ['Couldn’t remove the skill', api.uninstallSkills, () => press(`skills-row-action-${SHADCN_KEY}`)],
  ])('%s: toasts, keeps the CLI output on screen and the rows as re-read', async (title, cli, attempt) => {
    const tail = '\u001B[31mnpm ERR! code E404\u001B[0m\nnpm ERR! 404 Not Found';
    cli.mockRejectedValue(new SkillsCliError('npx exited with status 1', tail, 1));
    await renderSkills();
    const before = rowTexts();
    api.getSkillsCliManifest.mockClear();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    await attempt();

    expect(mfToast.error).toHaveBeenCalledExactlyOnceWith(title, { description: 'npx exited with status 1' });
    expect(screen.getByText('npx exited with status 1')).toBeVisible();
    expect(api.getSkillsCliManifest).toHaveBeenCalledOnce();
    expect(bump).not.toHaveBeenCalled();
    expect(rowTexts()).toEqual(before);

    // Longer than any toast lives: the panel is where the reason stays readable.
    act(() => void vi.advanceTimersByTime(30_000));
    expect(screen.getByTestId('skills-section-failure-tail').textContent).toBe(
      'npm ERR! code E404\nnpm ERR! 404 Not Found',
    );
  });
});

it('offers a third-party recommendation once and installs only the selected scope', async () => {
  const suggested = makeRec({
    id: 'pdf',
    category: 'skills',
    provenance: 'third-party',
    title: 'Read PDFs',
    source: { repo: 'acme/skills', installs: 1500 },
    command: 'npx skills add acme/skills --skill pdf -a claude-code -g',
  });
  const file = makeRec({ id: 'local', category: 'skills', targetPath: '.claude/skills/local/SKILL.md' });
  render(<SkillsSection projectId="p" suggestions={[suggested, file]} />);
  await flush();
  expect(screen.getByText('Third-party')).toBeVisible();
  fireEvent.click(screen.getByText(file.title));
  expect(screen.getByRole('button', { name: 'Copy' })).toBeVisible();
  api.installSkills.mockReturnValue(new Promise(() => {}));
  await pickScope(ACME_KEY, 'project');
  expect(api.installSkills).toHaveBeenCalledWith('p', 'acme/skills', ['pdf'], 'project', undefined);
  expect(rowAction(ACME_KEY)).toHaveAttribute('aria-busy', 'true');
});

it('does not read the skills of the next worker for a removal that ends late', async () => {
  const before = getActiveDaemon();
  const pending = deferred<void>();
  api.uninstallSkills.mockReturnValue(pending.promise);
  await renderSkills();
  await press(`skills-row-action-${SHADCN_KEY}`);
  api.getSkillsCliManifest.mockClear();
  cleanup();
  setActiveDaemon({ ...before, id: 'studio' });
  await flush(pending.resolve);
  setActiveDaemon(before);
  expect(api.getSkillsCliManifest).not.toHaveBeenCalled();
});

it('retries a failed hand-made skill removal inside the question', async () => {
  mockManifest([makeEntry('release-notes', 'project', null)]);
  api.uninstallSkills.mockRejectedValueOnce(new Error('Folder is read-only'));
  render(<ConfirmDialogHost />);
  await renderSkills();
  await press('skills-row-action-local:release-notes');
  const confirm = 'skills-uninstall-confirm-local:release-notes-confirm';
  await press(confirm);
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Folder is read-only');
  expect(screen.getByTestId(confirm)).toHaveTextContent('Try again');
  await press(confirm);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
