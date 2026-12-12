/**
 * What the Skills panel lists, and what it says when one of its two reads (the
 * CLI manifest and the skills.sh catalog) is slow, empty or gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import type { DaemonTarget, SkillsCliManifest } from '@qlan-ro/mainframe-types';

vi.mock('@/lib/api/skills-cli');

import { bumpSkillsRevalidation } from '@/features/skills/use-skills-revalidation';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { SkillsSection } from '../SkillsSection';
import {
  ACME_PDF,
  api,
  cells,
  flush,
  makeEntry,
  mockCatalog,
  mockManifest,
  notes,
  PDF,
  PDF_ROW,
  renderSkills,
  resetSkills,
  rowTexts,
  SHADCN,
  SHADCN_ROW,
} from './harness';
import { deferred } from '../../__tests__/fixtures';

const LOCAL = getActiveDaemon();
const REMOTE: DaemonTarget = { ...LOCAL, id: 'remote-1', kind: 'remote', label: 'Office Mac', token: 'tok' };

beforeEach(resetSkills);
afterEach(() => setActiveDaemon(LOCAL));

describe('SkillsSection — one list', () => {
  it('puts installed skills first, by name, matched to the registry on source and id', async () => {
    mockManifest([
      makeEntry('pdf', 'project', 'anthropic/skills'),
      makeEntry('pdf', 'global', 'anthropic/skills'),
      makeEntry('pdf', 'global', 'private/repo'),
      makeEntry('linter', 'project', null),
    ]);
    mockCatalog([
      { source: 'yaml/tools', skillId: 'linter', name: 'YAML Linter', installs: 900, isOfficial: false },
      PDF,
      ACME_PDF,
    ]);

    await renderSkills();

    const list = screen.getByTestId('skills-row-local:linter').parentElement!;
    expect(Array.from(list.children, cells)).toEqual([
      'Installed',
      'linter |  | Installed',
      'pdf | private/repo |  | Installed',
      'PDF Reader | Official | anthropic/skills | 2.8M | Installed',
      'From skills.sh',
      'YAML Linter | yaml/tools | 900 | Install',
      'Acme PDF | acme/skills | 1.5K | Install',
    ]);
  });

  it('shows the top 50 of the catalog, unlabelled, when nothing is installed', async () => {
    mockCatalog(Array.from({ length: 60 }, (_, i) => ({ ...ACME_PDF, skillId: `s${i}`, name: `S${i}`, installs: i })));

    await renderSkills();

    expect(rowTexts()).toHaveLength(50);
    expect(rowTexts()[49]).toBe('S49 | acme/skills | 49 | Install');
    expect(screen.queryByText('From skills.sh')).toBeNull();
    expect(notes()).toEqual([]);
  });
});

describe('SkillsSection — reading', () => {
  it.each<[string, (gate: Promise<void>) => void, string[]]>([
    [
      'manifest',
      (gate) => api.getSkillsCliManifest.mockReturnValue(gate.then(() => ({ status: 'available', entries: [SHADCN] }))),
      [],
    ],
    [
      'catalog',
      (gate) => api.getSkillsCatalog.mockReturnValue(gate.then(() => ({ status: 'available', entries: [PDF] }))),
      [SHADCN_ROW],
    ],
  ])('holds skeletons and the loading mark until the %s lands', async (_slow, hold, early) => {
    const gate = deferred<void>();
    mockManifest([SHADCN]);
    mockCatalog([PDF]);
    hold(gate.promise);

    await renderSkills();
    expect(rowTexts()).toEqual(early);
    expect(screen.getAllByTestId('skills-browse-skeleton').length).toBeGreaterThan(0);
    expect(screen.getByTestId('skills-browse-loading')).toBeVisible();

    await flush(gate.resolve);
    expect(rowTexts()).toEqual([SHADCN_ROW, PDF_ROW]);
    expect(screen.queryByTestId('skills-browse-skeleton')).toBeNull();
    expect(screen.queryByTestId('skills-browse-loading')).toBeNull();
  });

  it('keeps its rows through a refresh, and ignores a read the next project overtook', async () => {
    const slow = deferred<SkillsCliManifest>();
    mockManifest([SHADCN]);
    const { rerender } = await renderSkills();

    api.getSkillsCliManifest.mockReturnValueOnce(slow.promise);
    await flush(bumpSkillsRevalidation);
    expect(rowTexts()).toEqual([SHADCN_ROW]);
    expect(screen.queryByTestId('skills-browse-skeleton')).toBeNull();
    expect(screen.getByTestId('skills-browse-loading')).toBeVisible();

    mockManifest([makeEntry('linear')]);
    await flush(() => rerender(<SkillsSection projectId="proj-b" />));
    await flush(() => slow.resolve({ status: 'available', entries: [SHADCN] }));
    expect(rowTexts()).toEqual(['linear | shadcn/ui |  | Installed']);
  });
});

describe('SkillsSection — degraded', () => {
  const PROMPT = ['skills-browse-catalog-unavailable', 'Search skills.sh to find a skill to install'];

  it.each<[string, () => void, string[]]>([
    ['is unavailable', () => api.getSkillsCatalog.mockResolvedValue({ status: 'unavailable' }), PROMPT],
    ['cannot be fetched', () => api.getSkillsCatalog.mockRejectedValue(new Error('Network down')), PROMPT],
  ])('prompts for a search and keeps the installed rows when the catalog %s', async (_case, mock, note) => {
    mockManifest([SHADCN]);
    mock();

    const { container } = await renderSkills();

    expect(notes()).toEqual([note]);
    expect(rowTexts()).toEqual([SHADCN_ROW]);
    expect(container.querySelector('.text-fail')).toBeNull();
  });

  it('says when the registry returned nothing', async () => {
    mockCatalog([]);

    await renderSkills();

    expect(notes()).toEqual([['skills-browse-catalog-empty', 'The registry returned no skills']]);
  });

  it('says that no row is marked when the manifest cannot be read', async () => {
    api.getSkillsCliManifest.mockRejectedValue(new Error('502 Bad Gateway'));
    mockCatalog([PDF]);

    await renderSkills();

    expect(notes()).toEqual([
      ['skills-browse-manifest-error', "Couldn't read your installed skills, so none are marked here."],
    ]);
    expect(rowTexts()).toEqual([PDF_ROW]);
  });

  it("notes that other lists show Claude's skills, only under another adapter", async () => {
    const { rerender } = await renderSkills('codex');
    expect(screen.getByTestId('skills-section-adapter-note')).toHaveTextContent(
      "The composer and sidebar skill lists show Claude's skills.",
    );

    await flush(() => rerender(<SkillsSection projectId="proj-a" adapterId="claude" />));
    expect(screen.queryByTestId('skills-section-adapter-note')).toBeNull();
  });

  it.each([
    ['local', LOCAL, 'Mainframe could not run skills or npx skills.'],
    ['remote', REMOTE, 'Mainframe could not run skills or npx skills on Office Mac.'],
  ])('is only an explanation when the %s daemon has no skills CLI', async (_kind, daemon, sentence) => {
    setActiveDaemon(daemon);
    api.getSkillsCliManifest.mockResolvedValue({
      status: 'unavailable',
      executable: 'skills',
      packageRunner: 'npx skills',
    });

    const { container } = await renderSkills();

    expect(screen.getByTestId('skills-section-cli-unavailable')).toBeVisible();
    expect(container.textContent).toBe(`${sentence}Install the skills CLI to manage skills from here.`);
    expect(container.querySelector('button, input, [role="alert"]')).toBeNull();
  });
});
