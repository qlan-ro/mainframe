import { useReadMarks } from '../../../store/read-marks';
import { sortProjectsByRecentActivity } from '@qlan-ro/mainframe-client-core/sessions/view-model/project-activity';
import { sessionsBenchEnabled, sessionsProbe } from '../../../gallery/sessions-probe';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { useChatsStore } from '../../../store/chats';
import { useSessionScope, EMPTY_PROJECT_SCOPE } from '../../../store/session-scope';
import { newSessionAdapterId } from '../../../store/adapters';
import { useProjectsStore } from '../../../store/projects';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../../store/draft-session';
import { openScreen } from '../../../lib/open-screen';
import { useSessionSearch } from '../../../components/sessions/useSessionSearch';
import { useSessionRefresh } from '../../../components/sessions/useSessionList';
import { useNow } from '../../../hooks/useNow';
import { archiveSessionWithConfirm } from '../../../lib/archive-session';
import { useArchiving, withoutArchiving } from '../../../lib/idle-archive';
import { SessionsHome } from '../../../components/sessions/SessionsHome';
import { NewSessionSheet } from '../../../components/sessions/NewSessionSheet';
import { RenameSessionSheet } from '../../../components/sessions/RenameSessionSheet';
import { DaemonSheet } from '../../../components/daemon/DaemonSheet';
import { AddServerSheet } from '../../../components/daemon/AddServerSheet';
import { RenameSheet } from '../../../components/daemon/RenameSheet';
import { RepairSheet } from '../../../components/daemon/RepairSheet';
import { confirmRemoveServer } from '../../../components/daemon/RemoveConfirm';
import { useServersStore, type Server } from '../../../store/servers';
import { listedMobileSessions, mobileSessionGroups } from '../../../lib/session-list';
import { useBots } from '../../../lib/bot-names';
import { useUnsentMessages } from '../../../lib/unsent-message';
import { useSharedDirectory } from '../../../lib/shared-bots/directory';
import type { StatusFilter } from '@qlan-ro/mainframe-client-core/sessions/filter/apply-session-filters';
import type { SortMode } from '@qlan-ro/mainframe-client-core/sessions/view-model/group-sessions';
import type { SyntheticTag } from '@qlan-ro/mainframe-types';

function openSession(id: string) {
  openScreen(`/chat/${id}`);
}

export default function SessionsScreen() {
  const chats = useChatsStore((s) => s.chats);
  useLayoutEffect(() => {
    if (sessionsBenchEnabled) sessionsProbe.commit?.();
  }, [chats]);
  const limit = useChatsStore((s) => s.limit);
  const listedAutomationIds = useChatsStore((s) => s.listedAutomationIds);
  const projects = useProjectsStore((s) => s.projects);

  const loading = useChatsStore((s) => !s.chatsLoaded);
  const failed = useChatsStore((s) => s.chatsFailed);
  const [search, setSearch] = useState('');
  const serverId = useServersStore((state) => state.activeId) ?? '';
  const projectFilter = useSessionScope((state) => state.scopes[serverId]) ?? EMPTY_PROJECT_SCOPE;
  const setScope = useSessionScope((state) => state.setScope);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [daemonSheetOpen, setDaemonSheetOpen] = useState(false);
  const [addServerOpen, setAddServerOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<Server | null>(null);
  const [renameSessionId, setRenameSessionId] = useState<string | null>(null);
  const [repairTarget, setRepairTarget] = useState<Server | null>(null);
  const servers = useServersStore((s) => s.servers);
  const findServer = (id: string) => servers.find((s) => s.id === id) ?? null;

  const [sort, setSort] = useState<SortMode>('recent');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [tags, setTags] = useState(new Set<string>());
  const [synthetic, setSynthetic] = useState(new Set<SyntheticTag>());
  const marks = useReadMarks();
  const archiving = useArchiving();
  const items = useMemo(
    () => listedMobileSessions(withoutArchiving(chats, serverId, archiving), listedAutomationIds, marks),
    [chats, serverId, archiving, listedAutomationIds, marks],
  );
  const sortedProjects = useMemo(() => sortProjectsByRecentActivity(projects, items), [projects, items]);
  const scope = useMemo(
    () => new Set(projects.filter((project) => projectFilter.includes(project.id)).map((project) => project.id)),
    [projects, projectFilter],
  );
  const changeScope = useCallback(
    (id: string) => {
      const next = new Set(useSessionScope.getState().scopes[serverId] ?? EMPTY_PROJECT_SCOPE);
      if (!id) next.clear();
      else if (!next.delete(id)) next.add(id);
      setScope(serverId, [...next]);
    },
    [serverId, setScope],
  );

  const { refreshing, refresh, loadOlder } = useSessionRefresh();
  const filtered = scope.size > 0 || status !== 'all' || tags.size > 0 || synthetic.size > 0;
  const clearFilters = () => {
    changeScope('');
    setStatus('all');
    setTags(new Set());
    setSynthetic(new Set());
  };

  // Opening a draft creates NO daemon chat — the session persists only on first
  // send (see createAndSend in chat/[chatId]). Abandoned drafts leave nothing behind.
  const openDraft = useCallback((projectId: string) => {
    useDraftSessionStore.getState().init(projectId, newSessionAdapterId());
    setSheetOpen(false);
    openScreen(`/chat/${DRAFT_CHAT_ID}`);
  }, []);

  const handleNewSession = useCallback(() => {
    if (projects.length === 0) return;
    // A specific project is already in context — start there directly, no picker.
    const [scopedProject] = scope;
    if (scope.size === 1 && scopedProject) {
      openDraft(scopedProject);
      return;
    }
    setSheetOpen(true);
  }, [projects, scope, openDraft]);

  const handleArchive = useCallback((id: string, close: () => void) => {
    const chat = useChatsStore.getState().chats.find((c) => c.id === id);
    if (chat) archiveSessionWithConfirm(chat, close);
    else close();
  }, []);

  const shared = useSharedDirectory((s) => s.projects);
  const members = useMemo(() => shared.flatMap((entry) => entry.members), [shared]);
  const unsent = useUnsentMessages(serverId);
  const bots = useBots((s) => s.bots);
  const now = useNow(60_000);
  const filters = useMemo(
    () => ({ filterProjectIds: scope, statusFilter: status, selectedTags: tags, selectedSynthetic: synthetic }),
    [scope, status, tags, synthetic],
  );
  const state = useMemo(() => ({ members, now, unsent, bots }), [members, now, unsent, bots]);
  const groups = useMemo(
    () => mobileSessionGroups(items, sortedProjects, filters, sort, state),
    [items, sortedProjects, filters, sort, state],
  );
  const found = useSessionSearch({ query: search, serverId, items, projects, filters, state });

  const renameSessionChat = useMemo(
    () => chats.find((c) => c.id === renameSessionId) ?? null,
    [chats, renameSessionId],
  );

  const sheetProjects = useMemo(() => projects.map((p) => ({ id: p.id, name: p.name, path: p.path })), [projects]);

  return (
    <>
      <SessionsHome
        groups={groups}
        listControls={{
          projects: sortedProjects,
          scope,
          sort,
          setSort,
          status,
          setStatus,
          items,
          tags,
          setTags,
          synthetic,
          setSynthetic,
        }}
        onFilterChange={changeScope}
        search={search}
        onSearchChange={setSearch}
        found={found}
        loading={loading}
        failed={failed}
        filtered={filtered}
        onClearFilters={clearFilters}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        onOlder={!search.trim() && chats.length >= limit ? () => void loadOlder() : undefined}
        onSessionPress={openSession}
        onArchive={handleArchive}
        onOpenSandbox={(id) => {
          const chat = chats.find((c) => c.id === id);
          if (chat) openScreen({ pathname: '/sandbox', params: { projectId: chat.projectId, chatId: chat.id } });
        }}
        onNewSession={handleNewSession}
        onRename={(id) => setRenameSessionId(id)}
        onOpenDaemonSheet={() => setDaemonSheetOpen(true)}
        canCreate={projects.length > 0}
        paired={servers.length > 0}
      />
      <RenameSessionSheet
        visible={renameSessionId !== null}
        chat={renameSessionChat}
        onClose={() => setRenameSessionId(null)}
      />
      <NewSessionSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        projects={sheetProjects}
        onSelect={openDraft}
      />
      <DaemonSheet
        testID="sessions-daemon-sheet"
        visible={daemonSheetOpen}
        onClose={() => setDaemonSheetOpen(false)}
        onAddServer={() => {
          setDaemonSheetOpen(false);
          setAddServerOpen(true);
        }}
        onRename={(id) => setRenameTarget(findServer(id))}
        onRepair={(id) => setRepairTarget(findServer(id))}
        onRemove={(id) => {
          const target = findServer(id);
          if (target) confirmRemoveServer(target);
        }}
      />
      <AddServerSheet visible={addServerOpen} onClose={() => setAddServerOpen(false)} />
      <RenameSheet visible={renameTarget !== null} server={renameTarget} onClose={() => setRenameTarget(null)} />
      <RepairSheet visible={repairTarget !== null} server={repairTarget} onClose={() => setRepairTarget(null)} />
    </>
  );
}
