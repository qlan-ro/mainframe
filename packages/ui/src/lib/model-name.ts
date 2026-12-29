import type { AdapterModel } from '@qlan-ro/mainframe-types';
import { matchCatalogModel } from './model-catalog';

const CLAUDE = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/;

/** "Haiku 4.5" for `claude-haiku-4-5-20251001`: the provider's own name for it, else one read from the id. */
export function shortModelName(id: string, models: AdapterModel[]): string {
  const listed = matchCatalogModel(models, id)?.model;
  if (listed && listed.id !== 'default') return listed.label;
  const [, family, major, minor] = CLAUDE.exec(id) ?? [];
  const words = family ? `${family} ${[major, minor].filter(Boolean).join('.')}` : id;
  return /^[a-z]+( [\d.]+)?$/.test(words) ? words[0]!.toUpperCase() + words.slice(1) : words;
}
