export type PaletteMode = 'file' | 'cmd' | 'sym' | 'chg' | 'archived';

export interface ParsedQuery {
  mode: PaletteMode;
  /** Query with the mode prefix stripped and trimmed. */
  term: string;
  /** Mode chip label shown in the field, or null for the default mode. */
  chip: string | null;
  placeholder: string;
}

const FILE_PLACEHOLDER = 'Search sessions, projects, bots, files, commands…';

export function parseQuery(raw: string, project?: string): ParsedQuery {
  if (raw.startsWith('>')) {
    return { mode: 'cmd', term: raw.slice(1).trim(), chip: 'Commands', placeholder: 'Run a command…' };
  }
  if (raw.startsWith('@')) {
    return { mode: 'sym', term: raw.slice(1).trim(), chip: 'Symbols', placeholder: 'Go to symbol…' };
  }
  if (raw.startsWith('#')) {
    const placeholder = project ? `Search files in ${project}…` : 'Search project files…';
    return { mode: 'chg', term: raw.slice(1).trim(), chip: 'Files', placeholder };
  }
  return { mode: 'file', term: raw.trim(), chip: null, placeholder: FILE_PLACEHOLDER };
}

/** What an empty result list says. */
export function emptyText({ mode, term }: ParsedQuery, loading: boolean) {
  if (loading) return 'Searching…';
  if (mode === 'sym' && !term) return 'Type a symbol name';
  if (mode === 'archived' && !term) return 'No archived sessions';
  if (mode === 'chg' && !term) return 'No changed files';
  return 'No matches';
}
