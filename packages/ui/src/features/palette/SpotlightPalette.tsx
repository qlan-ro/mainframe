/**
 * The ⌘K four-mode command palette, on the stock cmdk engine.
 * Modes by prefix: (none) sessions+projects+bots+files · ">" commands · "@" symbols · "#" changes.
 *
 * All result computation stays in the shared `useSpotlightResults`
 * (imported, not cloned) — the daemon does the matching, so cmdk runs with
 * `shouldFilter={false}` and only contributes the input, listbox semantics and
 * keyboard navigation the v1 version hand-rolled.
 */
import { useEffect, useMemo, useState } from 'react';
import { useAui } from '@assistant-ui/react';
import { useSessionHistory } from '../sessions/runtime/use-session-history';
import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import { Badge } from '@/components/ui/badge';
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandList } from '@/components/ui/command';
import { InputGroupAddon } from '@/components/ui/input-group';
import { useOverlaysStore } from '@/store/overlays';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useUiPrefs } from '@/store/ui-prefs';
import { useDirectoryEntries, useOpenBot } from '@/features/projects/bot-directory';
import { threadItemsToSessionItems } from '@/features/sessions/view-model/chat-to-thread-custom';
import { takeTurn } from '@/features/sessions/navigation-turn';
import { withoutTaskChats } from '@/features/sessions/view-model/task-chats';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useProjects } from '@/features/sessions/use-projects';
import { emptyText, parseQuery, type ParsedQuery } from '@/features/palette/palette-modes';
import { useSpotlightResults, type SpotlightRow } from '@/features/palette/use-spotlight-results';
import type { Destinations } from './destination-rows';
import { SpotlightRowView } from './SpotlightRow';

interface Section {
  label: string;
  rows: SpotlightRow[];
}

const KINDS = [
  ['Sessions', 'session'],
  ['Projects', 'project'],
  ['Bots', 'bot'],
] as const;

/** Before anything is typed each kind has its own heading; results are one list. */
function sectionsOf(parsed: ParsedQuery, rows: SpotlightRow[]): Section[] {
  if (rows.length === 0) return [];
  if (parsed.mode !== 'file' || parsed.term) return [{ label: sectionLabelFor(parsed), rows }];
  return KINDS.map(([label, type]) => ({ label, rows: rows.filter((row) => row.type === type) })).filter(
    (section) => section.rows.length > 0,
  );
}

function sectionLabelFor(parsed: ParsedQuery): string {
  if (parsed.mode === 'cmd') return 'Commands';
  if (parsed.mode === 'sym') return 'Symbols';
  if (parsed.mode === 'chg') return 'Working tree';
  return 'Results';
}

const FOOTER_HINTS = [
  ['↑↓', 'Navigate'],
  ['⏎', 'Open'],
  ['esc', 'Dismiss'],
] as const;

function PaletteFooter() {
  return (
    <div data-testid="search-palette-footer" className="flex h-8 shrink-0 items-center gap-4 border-t px-3">
      {FOOTER_HINTS.map(([k, l]) => (
        <span key={l} className="inline-flex items-center gap-1.5">
          <kbd className="rounded-sm bg-muted px-1 text-xs font-medium text-muted-foreground">{k}</kbd>
          <span className="text-xs text-muted-foreground">{l}</span>
        </span>
      ))}
    </div>
  );
}

/** A pick shows the chat, whatever view the window was on. */
function showChat() {
  useUiPrefs.getState().setSidebarView('chats');
  emitSurfaceIntent({ type: 'activate-surface', surface: 'chat' });
}

function useDestinations(): Destinations {
  const { projects } = useProjects();
  const bots = useDirectoryEntries();
  const open = useOpenBot();
  const go = (projectId: string, botId?: string) => {
    showChat();
    void open(
      projectId,
      bots.get(projectId)?.data?.bots.find((bot) => bot.id === botId),
    );
  };
  return { projects, bots, openProject: go, openBot: go };
}

function PaletteBody({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const parsed = parseQuery(query);

  const aui = useAui();
  const threadItems = useThreadItems();
  // Task chats are found through their parent: search lists what the sidebar lists.
  const port = useDaemonPort();
  const history = useSessionHistory(port, parsed.mode === 'file' && parsed.term !== '');
  const sessions = history ?? withoutTaskChats(threadItemsToSessionItems(threadItems));
  const { projectId, projectPath, chatId, draftFolder } = useActiveIdentity();
  const destinations = useDestinations();
  const { projects } = destinations;
  const projectNames = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);

  const { rows, loading, failed } = useSpotlightResults({
    parsed,
    port,
    projectId,
    projectPath,
    chatId,
    draftFolder,
    sessions,
    projectNames,
    switchToThread: (id) => {
      takeTurn();
      aui.threads.switchToThread(id);
      showChat();
    },
    destinations,
  });

  // Controlled selection: rows land async, after cmdk's own
  // select-first-on-search tick (see FilePickerDialog).
  const [selected, setSelected] = useState('');
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === selected)) setSelected(rows[0]!.id);
  }, [rows, selected]);

  const confirm = (row: SpotlightRow) => {
    row.run();
    onClose();
  };

  return (
    <Command shouldFilter={false} value={selected} onValueChange={setSelected} data-testid="search-palette">
      <CommandInput
        autoFocus
        data-testid="search-palette-input"
        value={query}
        onValueChange={setQuery}
        placeholder={parsed.placeholder}
      >
        {parsed.chip && (
          <InputGroupAddon>
            <Badge
              data-testid="search-palette-mode-chip"
              variant="secondary"
              className="px-1.5 py-0 text-xs text-accent-ink"
            >
              {parsed.chip}
            </Badge>
          </InputGroupAddon>
        )}
      </CommandInput>
      <CommandList className="max-h-[50vh]">
        <CommandEmpty data-testid={loading ? 'search-palette-loading' : 'search-palette-empty'}>
          {emptyText(parsed, { loading, failed })}
        </CommandEmpty>
        {sectionsOf(parsed, rows).map((section) => (
          <CommandGroup key={section.label} heading={section.label}>
            {section.rows.map((row) => (
              <SpotlightRowView key={row.id} row={row} onSelect={confirm} />
            ))}
          </CommandGroup>
        ))}
        {failed && rows.length > 0 && (
          <p data-testid="search-palette-failed" className="px-3 pb-2 text-xs text-muted-foreground">
            File search failed
          </p>
        )}
      </CommandList>
      <PaletteFooter />
    </Command>
  );
}

export function SpotlightPalette() {
  const open = useOverlaysStore((s) => s.paletteOpen);
  const setPaletteOpen = useOverlaysStore((s) => s.setPaletteOpen);

  // Rendered closed rather than early-returning null — the Radix
  // pointer-events leak (see the v2-stock dialog ledger). The body still
  // unmounts with the closed content, so query state resets per open.
  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setPaletteOpen(false);
      }}
      title="Command palette"
      description="Search sessions, projects, bots, files, symbols and commands"
      className="sm:max-w-xl"
    >
      <PaletteBody onClose={() => setPaletteOpen(false)} />
    </CommandDialog>
  );
}
