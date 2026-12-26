/**
 * Drives the Skills section through its rendered panel and reads it back as
 * text. Each suite still declares its own `vi.mock`s: they are hoisted per file.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import type { SkillsCatalogEntry, SkillsCliEntry, SkillsCliScope } from '@qlan-ro/mainframe-types';
import * as skillsCliApi from '@/lib/api/skills-cli';
import { SkillsSection } from '../SkillsSection';
import { useSkillsBrowseStore } from '../use-skills-browse-store';
import { useSkillsCliStore } from '../use-skills-cli-store';

export const api = vi.mocked(skillsCliApi);

export function makeEntry(
  name: string,
  scope: SkillsCliScope = 'project',
  source: string | null = 'shadcn/ui',
): SkillsCliEntry {
  return { name, scope, source, sourceType: source && 'github', skillPath: null };
}

export const SHADCN = makeEntry('shadcn');
export const SHADCN_ROW = 'shadcn | shadcn/ui |  | Installed';
export const PDF: SkillsCatalogEntry = {
  source: 'anthropic/skills',
  skillId: 'pdf',
  name: 'PDF Reader',
  installs: 2_800_000,
  isOfficial: true,
};
export const PDF_ROW = 'PDF Reader | Official | anthropic/skills | 2.8M | Install';
/** Shares its skill id with `PDF`: only the source tells the two apart. */
export const ACME_PDF: SkillsCatalogEntry = {
  source: 'acme/skills',
  skillId: 'pdf',
  name: 'Acme PDF',
  installs: 1_500,
  isOfficial: false,
};

export const mockManifest = (entries: SkillsCliEntry[]) =>
  api.getSkillsCliManifest.mockResolvedValue({ status: 'available', entries });
export const mockCatalog = (entries: SkillsCatalogEntry[]) =>
  api.getSkillsCatalog.mockResolvedValue({ status: 'available', entries });

/** An empty manifest and no catalog, until a test says otherwise. */
export function resetSkills(): void {
  vi.resetAllMocks();
  useSkillsCliStore.setState(useSkillsCliStore.getInitialState(), true);
  useSkillsBrowseStore.getState().reset();
  mockManifest([]);
  api.getSkillsCatalog.mockResolvedValue({ status: 'unavailable' });
}

/** Runs `work`, then lets every settled read reach the screen. */
export const flush = (work: () => unknown = () => {}) => act(async () => void work());

export async function renderSkills(adapterId?: string) {
  const view = render(<SkillsSection projectId="proj-a" adapterId={adapterId} />);
  await flush();
  return view;
}

/** One element's cells as "a | b | c"; an icon reads as its label. */
export const cells = (el: Element) => {
  // A skill row holds its facts in a line of their own, then the action.
  const line = el.matches('[data-testid^=skills-row-]') && el.firstElementChild!.firstElementChild!;
  const all = line ? [...line.children, el.lastElementChild!] : Array.from(el.children);
  return all.map((cell) => cell.getAttribute('aria-label') ?? cell.textContent).join(' | ');
};

const rows = () => screen.queryAllByTestId(/^skills-row-(?!action-|scope-)/);
export const rowTexts = () => rows().map(cells);
export const rowKeys = () => rows().map((row) => row.dataset.testid?.replace('skills-row-', ''));
export const rowAction = (key: string) => screen.getByTestId(`skills-row-action-${key}`);

/** Every explanatory line on screen, as [testid, text]. */
export const notes = () =>
  screen
    .queryAllByTestId(/^skills-browse-(catalog-|manifest-error|no-results|search-error)/)
    .map((note) => [note.dataset.testid, note.textContent?.replace(/Retry$/, '')]);

export const press = (testId: string) => flush(() => fireEvent.click(screen.getByTestId(testId)));

/** Radix menu triggers open on pointerdown, not click. */
export function openMenu(triggerTestId: string, menuTestId: string): HTMLElement {
  fireEvent.pointerDown(screen.getByTestId(triggerTestId), { button: 0 });
  return screen.getByTestId(menuTestId);
}

export const openScopeMenu = (key: string) => openMenu(`skills-row-action-${key}`, `skills-row-scope-${key}`);

export async function pickScope(key: string, scope: SkillsCliScope): Promise<void> {
  openScopeMenu(key);
  await press(`skills-row-scope-${key}-${scope}`);
}
