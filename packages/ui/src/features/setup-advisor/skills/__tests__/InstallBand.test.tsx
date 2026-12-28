/**
 * Installing from a typed source. The probe spawns a CLI process on the daemon,
 * so what may start one matters as much as what it returns.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import type { SkillsCliProbe } from '@qlan-ro/mainframe-types';

vi.mock('@/lib/api/skills-cli');
vi.mock('@/lib/toast');

import * as revalidation from '@/features/skills/use-skills-revalidation';
import { mfToast } from '@/lib/toast';
import {
  api,
  flush,
  mockManifest,
  openMenu,
  press,
  renderSkills,
  resetSkills,
  rowTexts,
  SHADCN,
  SHADCN_ROW,
} from './harness';
import { deferred } from '../../__tests__/fixtures';

const sourceField = () => screen.getByTestId('skills-section-source');
const installButton = () => screen.getByTestId('skills-section-install');
const typeSource = (value: string) => fireEvent.change(sourceField(), { target: { value } });
const probe = (value: string) => flush(() => (typeSource(value), fireEvent.blur(sourceField())));

beforeEach(resetSkills);

describe('InstallBand — probe', () => {
  it('reads the source on blur or Enter, never while typing', async () => {
    const pending = deferred<SkillsCliProbe>();
    api.probeSkillsSource.mockReturnValueOnce(pending.promise).mockResolvedValue({ status: 'probed', skills: [] });
    await renderSkills();
    expect(installButton()).toHaveAccessibleDescription('Enter a source first');

    typeSource('owner/repo');
    expect(api.probeSkillsSource).not.toHaveBeenCalled();

    fireEvent.blur(sourceField());
    expect(api.probeSkillsSource.mock.calls).toEqual([['proj-a', 'owner/repo', undefined]]);
    expect(screen.getByTestId('skills-section-skill-picker-spinner')).toBeVisible();
    expect(installButton()).toBeDisabled();

    await flush(() => pending.resolve({ status: 'probed', skills: [{ name: 'bare-name', description: null }] }));
    expect(screen.getByTestId('skills-section-skill-option-bare-name')).toHaveTextContent('bare-name');

    typeSource('owner/repo2');
    await flush(() => fireEvent.keyDown(sourceField(), { key: 'Enter' }));
    expect(api.probeSkillsSource.mock.calls.slice(1)).toEqual([['proj-a', 'owner/repo2', undefined]]);
  });

  it.each<[string, SkillsCliProbe, string[]]>([
    ['asks for a name when the output is unreadable', { status: 'unparseable' }, ['skills-section-skill-name-input']],
    ['says a source has no skills', { status: 'probed', skills: [] }, ['skills-section-skill-picker-empty']],
  ])('%s, with Install disabled and no command to run by hand', async (_case, outcome, shown) => {
    api.probeSkillsSource.mockResolvedValue(outcome);
    const { container } = await renderSkills();

    await probe('owner/repo');

    const answers = screen.queryAllByTestId(/^skills-section-skill-/).map((el) => el.dataset.testid);
    expect(answers).toEqual(shown);
    expect(installButton()).toHaveAttribute('aria-disabled', 'true');
    expect(container.textContent).not.toMatch(/npx/);
  });

  it.each([
    ['a flag', '-x/y'],
    ['a local path', '~/skills'],
    ['a host off the allowlist', 'https://evil.example.com/r'],
  ])('rejects %s before any process is spawned', async (_label, source) => {
    await renderSkills();

    await probe(source);

    expect(screen.getByTestId('skills-section-source-error')).toBeVisible();
    expect(api.probeSkillsSource).not.toHaveBeenCalled();
    expect(installButton()).toBeDisabled();
  });
});

describe('InstallBand — install', () => {
  it('installs the picked skill to the picked scope, then refreshes every skill list', async () => {
    const pending = deferred<void>();
    const bump = vi.spyOn(revalidation, 'bumpSkillsRevalidation');
    api.probeSkillsSource.mockResolvedValue({
      status: 'probed',
      skills: [
        { name: 'shadcn', description: 'shadcn/ui components' },
        { name: 'charts', description: null },
      ],
    });
    api.installSkills.mockReturnValue(pending.promise);
    await renderSkills();
    await probe('shadcn/ui');
    expect(installButton()).toHaveAttribute('aria-disabled', 'true');

    await press('skills-section-skill-option-shadcn');
    expect(installButton()).toBeEnabled();
    openMenu('skills-section-install', 'skills-section-install-scope');
    expect(api.installSkills).not.toHaveBeenCalled();

    await press('skills-section-install-scope-global');
    expect(api.installSkills).toHaveBeenCalledExactlyOnceWith('proj-a', 'shadcn/ui', ['shadcn'], 'global', undefined);
    expect(sourceField()).toBeDisabled();
    expect(installButton()).toHaveAttribute('aria-disabled', 'true');

    mockManifest([SHADCN]);
    api.getSkillsCliManifest.mockClear();
    await flush(pending.resolve);
    expect(mfToast.success).toHaveBeenCalledExactlyOnceWith('Skill installed', { description: 'shadcn' });
    expect(bump).toHaveBeenCalledBefore(api.getSkillsCliManifest);
    expect(rowTexts()).toEqual([SHADCN_ROW]);
  });
});
