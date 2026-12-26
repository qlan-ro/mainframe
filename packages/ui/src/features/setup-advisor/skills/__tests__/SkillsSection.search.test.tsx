/**
 * Search asks the registry, never the loaded catalog. Installed rows are the
 * exception: the registry knows nothing about this machine, so they filter here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import type { SkillsSearchResult } from '@qlan-ro/mainframe-types';

vi.mock('@/lib/api/skills-cli');
vi.mock('@/lib/toast');

import {
  api,
  flush,
  makeEntry,
  mockCatalog,
  mockManifest,
  notes,
  PDF,
  pickScope,
  renderSkills,
  resetSkills,
  rowKeys,
  SHADCN,
} from './harness';
import { deferred } from '../../__tests__/fixtures';

const PDF_KEY = 'anthropic/skills/pdf';
const result = (skillId: string): SkillsSearchResult => ({
  source: 'obscure/repo',
  skillId,
  name: skillId,
  installs: 12,
  isOfficial: null,
});

const type = (value: string) => fireEvent.change(screen.getByTestId('skills-browse-search'), { target: { value } });
const pastDebounce = () => flush(() => vi.advanceTimersByTime(400));

beforeEach(() => {
  resetSkills();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => void vi.useRealTimers());

describe('SkillsSection — search', () => {
  it('asks once per burst, lists every hit beside the matching installed rows, and clears back to the catalog', async () => {
    mockManifest([SHADCN, makeEntry('linter', 'project', 'yaml/tools'), makeEntry('yaml-fmt')]);
    mockCatalog([PDF]);
    api.searchSkills.mockResolvedValue([result('lint-all')]);
    await renderSkills();

    for (const value of ['ya', 'yam', 'YAML ']) type(value);
    expect(screen.getByTestId('skills-browse-loading')).toBeVisible();

    await pastDebounce();
    expect(api.searchSkills.mock.calls).toEqual([['YAML']]);
    expect(rowKeys()).toEqual(['yaml/tools/linter', 'shadcn/ui/yaml-fmt', 'obscure/repo/lint-all']);
    expect(screen.queryByTestId('skills-browse-loading')).toBeNull();

    type('');
    expect(rowKeys()).toEqual(['yaml/tools/linter', 'shadcn/ui/shadcn', 'shadcn/ui/yaml-fmt', PDF_KEY]);
  });

  it('lands only the newest query, and installs from it with the catalog gone', async () => {
    const slow = deferred<SkillsSearchResult[]>();
    api.searchSkills.mockReturnValueOnce(slow.promise).mockResolvedValueOnce([result('second')]);
    await renderSkills();

    type('first');
    await pastDebounce();
    type('second');
    await pastDebounce();
    await flush(() => slow.resolve([result('first')]));
    expect(rowKeys()).toEqual(['obscure/repo/second']);

    await pickScope('obscure/repo/second', 'project');
    expect(api.installSkills).toHaveBeenCalledExactlyOnceWith(
      'proj-a',
      'obscure/repo',
      ['second'],
      'project',
      undefined,
    );
  });

  it('abandons the search and asks nothing under two characters', async () => {
    const slow = deferred<SkillsSearchResult[]>();
    mockCatalog([PDF]);
    api.searchSkills.mockReturnValue(slow.promise);
    await renderSkills();

    type('yaml');
    await pastDebounce();
    type('y');
    await flush(() => slow.resolve([result('late')]));
    await pastDebounce();

    expect(api.searchSkills.mock.calls).toEqual([['yaml']]);
    expect(rowKeys()).toEqual([PDF_KEY]);
  });

  it.each<[string, () => void, string[]]>([
    [
      'nothing matches',
      () => api.searchSkills.mockResolvedValue([]),
      ['skills-browse-no-results', 'No skills match that search'],
    ],
    [
      'the search fails',
      () => api.searchSkills.mockRejectedValue(new Error('Registry is unreachable')),
      ['skills-browse-search-error', 'Couldn’t search skills.sh · Registry is unreachable'],
    ],
  ])('says so when %s', async (_case, mock, note) => {
    mockCatalog([PDF]);
    mock();
    await renderSkills();

    type('zzzz');
    await pastDebounce();

    expect(notes()).toEqual([note]);
    expect(rowKeys()).toEqual([]);
  });
});
