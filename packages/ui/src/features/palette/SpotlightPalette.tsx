import { useMemo, useState } from 'react';
import { useHistoryResult } from '../sessions/runtime/use-session-history';
import { Button } from '@/components/ui/button';
import { CommandDialog } from '@/components/ui/command';
import { useFilesStore } from '@/store/files';
import { parseQuery, type ParsedQuery } from './palette-modes';
import { useSpotlightResults, useFileResults } from './use-spotlight-results';
import { PaletteList } from './PaletteList';
import { useConversations, conversationRows } from './use-conversations';
import { PendingPick, usePendingPick, useConversationPick } from './use-conversation-pick';
import { useAui } from '@assistant-ui/react';
import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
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
import type { Destinations } from './destination-rows';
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

interface BodyProps {
  query: string;
  setQuery: (q: string) => void;
  onClose: () => void;
  parsed: ParsedQuery;
}

function SearchBody(props: BodyProps) {
  const { parsed } = props;
  const [revision, retry] = useState(0);
  const aui = useAui();
  const threadItems = useThreadItems();
  const port = useDaemonPort();
  const archived = parsed.mode === 'archived';
  const term = parsed.mode === 'file' || archived ? parsed.term : '';
  const history = useHistoryResult(port, archived || !!term, revision);
  const sessions = history?.rows ?? withoutTaskChats(threadItemsToSessionItems(threadItems));
  const identity = useActiveIdentity();

  const destinations = useDestinations();
  const projectNames = useMemo(
    () => new Map(destinations.projects.map((p) => [p.id, p.name])),
    [destinations.projects],
  );
  const results = useSpotlightResults({
    parsed,
    port,
    ...identity,
    vendorSessionId: threadItemsToSessionItems(threadItems).find((s) => (s.remoteId ?? s.id) === identity.chatId)
      ?.custom.vendorSessionId,
    draftFolder: identity.draftFolder,
    sessions,
    projectNames,
    destinations,
    switchToThread: (id, archived) => {
      takeTurn();
      if (archived) aui.threads.switchToThread(id, { unarchive: false });
      else aui.threads.switchToThread(id);
      showChat();
    },
  });
  const conversation = useConversations(archived ? '' : term, history?.rows, revision);
  const pick = useConversationPick(showChat);
  const rows = [...results.rows, ...conversationRows(conversation.matches, term, projectNames, pick)];
  const notices = history?.failed ? ['Couldn’t load the session list.'] : conversation.notices;
  const notice = notices.length ? <Retry notices={notices} retry={() => retry((r) => r + 1)} /> : undefined;
  return (
    <PaletteList
      {...props}
      {...results}
      notice={notice}
      rows={rows}
      loading={results.loading || conversation.busy || (archived && !history)}
    />
  );
}

function FilesBody(props: BodyProps) {
  const port = useDaemonPort();
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const results = useFileResults({ port, projectId, chatId, draftFolder, parsed: props.parsed }, true);
  if (!projectId)
    return (
      <div data-testid="file-picker-no-project" className="py-6 text-center text-muted-foreground">
        No project selected
      </div>
    );
  return <PaletteList {...props} {...results} picker />;
}

function PaletteBody({ picker, archived, onClose }: { picker: boolean; archived: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [initialPicker] = useState(picker);
  const files = initialPicker && !query.startsWith('>') && !query.startsWith('@');
  const parsed: ParsedQuery = archived
    ? { mode: 'archived', term: query.trim(), chip: 'Archived', placeholder: 'Search by name or project…' }
    : parseQuery(files && !query.startsWith('#') ? '#' + query : query);
  const Body = files ? FilesBody : SearchBody;
  return <Body query={query} setQuery={setQuery} parsed={parsed} onClose={onClose} />;
}

export function SpotlightPalette() {
  const open = useOverlaysStore((s) => s.paletteOpen);
  const scope = useOverlaysStore((s) => s.paletteScope);
  const picker = useFilesStore((s) => s.pickerOpen);
  const pending = usePendingPick();
  const close = () => {
    useOverlaysStore.getState().setPaletteOpen(false);
    useFilesStore.getState().setPickerOpen(false);
  };
  return (
    <>
      {pending && <PendingPick />}
      <CommandDialog
        open={open || picker}
        onOpenChange={(visible) => {
          if (!visible) close();
        }}
        title="Search"
        description="Search sessions, projects, bots, files, symbols and commands"
        className="sm:max-w-xl"
      >
        <PaletteBody picker={picker} archived={scope === 'archived'} onClose={close} />
      </CommandDialog>
    </>
  );
}

function Retry({ notices, retry }: { notices: string[]; retry: () => void }) {
  return (
    <div role="status" className="flex items-center justify-between gap-2 px-3 py-1 text-meta text-muted-foreground">
      {notices.join(' ')}
      <Button size="sm" variant="ghost" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
