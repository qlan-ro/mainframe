import { artifactEntries } from '@/features/projects/page/artifact-entries';
import { useOwnDrafts } from '@/features/projects/page/drafts';
import { useOpenArtifact } from '@/features/projects/page/open-artifact';
import { useSharedLibraries } from '@/features/projects/page/shared-library';
import type { Destinations } from './destination-rows';
import type { SpotlightRow } from './use-spotlight-results';

const LIMIT = 10;

/** The artifacts whose title has `term`, newest first: published ones, and drafts only this person sees. */
export function useArtifactRows(term: string, projects: Destinations['projects']) {
  const libraries = useSharedLibraries();
  const drafts = useOwnDrafts(term ? projects.map((project) => project.id) : []);
  const open = useOpenArtifact();
  const query = term.toLowerCase();
  const found = term
    ? artifactEntries(libraries.libraries, drafts.drafts).filter((entry) => entry.title.toLowerCase().includes(query))
    : [];
  return {
    rows: found.slice(0, LIMIT).map((entry): SpotlightRow => ({
      type: 'artifact',
      id: `artifact:${entry.key}`,
      testid: `search-palette-artifact-row-${entry.key}`,
      title: entry.title,
      tag: entry.own ? 'Private' : 'Shared',
      at: entry.at,
      run: () => void open(entry.target),
    })),
    busy: !!term && (libraries.loading || drafts.loading),
    failed: !!term && (libraries.failed || drafts.failed),
    retry: () => {
      libraries.reload();
      drafts.reload();
    },
  };
}
