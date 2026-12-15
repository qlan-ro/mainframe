import { sortProjectsByRecentActivity } from '@qlan-ro/mainframe-client-core/sessions/view-model/project-activity';
import { sessionsBenchEnabled, sessionsProbe } from '../../../gallery/sessions-probe';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import { useChatsStore } from '../../../store/chats';
import { useSessionScope, EMPTY_PROJECT_SCOPE } from '../../../store/session-scope';
import { useProjectsStore } from '../../../store/projects';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../../store/draft-session';
import { refreshChatWindow } from '../../../lib/chat-window';
import { getProjects } from '../../../lib/api';
import { archiveSessionWithConfirm } from '../../../lib/archive-session';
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
import type { StatusFilter } from '@qlan-ro/mainframe-client-core/sessions/filter/apply-session-filters';
import type { SortMode } from '@qlan-ro/mainframe-client-core/sessions/view-model/group-sessions';
import type { SyntheticTag } from '@qlan-ro/mainframe-types';

function openSession(id: string) {
  router.push(`/chat/${id}`);
}

export default function SessionsScreen() {
  const chats = useChatsStore((s) => s.chats);
  useLayoutEffect(() => {
    if (sessionsBenchEnabled) sessionsProbe.commit?.();
  }, [chats]);
  const limit = useChatsStore((s) => s.limit);
  const listedAutomationIds = useChatsStore((s) => s.listedAutomationIds);
  const unread = useChatsStore((s) => s.unread);
  const projects = useProjectsStore((s) => s.projects);
  const setProjects = useProjectsStore((s) => s.setProjects);
  const activeProjectId = useProjectsStore((s) => s.activeProjectId);
  const setActiveProject = useProjectsStore((s) => s.setActiveProject);

  const loading = useChatsStore((s) => !s.chatsLoaded);
  const [refreshing, setRefreshing] = useState(false);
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
  const items = useMemo(() => listedMobileSessions(chats, listedAutomationIds), [chats, listedAutomationIds]);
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

  const fetchData = useCallback(async () => {
    try {
      const fetched = await getProjects();
      setProjects(fetched);
      await refreshChatWindow();
    } catch {
      /* ignore — offline; existing chats stay rendered */
    }
  }, [setProjects]);

  const searching = search.trim() !== '';
  useEffect(() => {
    if (!searching) return;
    const previous = useChatsStore.getState().limit;
    useChatsStore.setState({ limit: 2147483647 });
    void refreshChatWindow().catch(() => {});
    return () => {
      if ((useServersStore.getState().activeId ?? '') !== serverId) return;
      useChatsStore.setState({ limit: previous });
      void refreshChatWindow().catch(() => {});
    };
  }, [searching, serverId]);

  // Tapping a project row navigates here carrying a filter intent. Consume it once,
  // otherwise every later visit would snap the filter back to that project.
  useEffect(() => {
    if (!activeProjectId) return;
    if (!projects.some((project) => project.id === activeProjectId)) return;
    setScope(serverId, [activeProjectId]);
    setActiveProject(null);
  }, [activeProjectId, projects, serverId, setActiveProject, setScope]);

  // Opening a draft creates NO daemon chat — the session persists only on first
  // send (see createAndSend in chat/[chatId]). Abandoned drafts leave nothing behind.
  const openDraft = useCallback((projectId: string) => {
    useDraftSessionStore.getState().init(projectId, 'claude');
    setSheetOpen(false);
    router.push(`/chat/${DRAFT_CHAT_ID}`);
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

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  }, [fetchData]);

  const handleArchive = useCallback((id: string, close: () => void) => {
    const chat = useChatsStore.getState().chats.find((c) => c.id === id);
    if (chat) archiveSessionWithConfirm(chat, close);
    else close();
  }, []);

  const groups = useMemo(
    () =>
      mobileSessionGroups(
        items,
        sortedProjects,
        {
          filterProjectIds: scope,
          statusFilter: status,
          selectedTags: tags,
          selectedSynthetic: synthetic,
        },
        sort,
        search,
        unread,
      ),
    [items, sortedProjects, scope, status, tags, synthetic, sort, search, unread],
  );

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
        loading={loading}
        refreshing={refreshing}
        onRefresh={onRefresh}
        onOlder={
          !searching && chats.length >= limit
            ? () => {
                useChatsStore.setState({ limit: limit + 100 });
                void onRefresh();
              }
            : undefined
        }
        onSessionPress={openSession}
        onArchive={handleArchive}
        onOpenSandbox={(id) => {
          const chat = chats.find((c) => c.id === id);
          if (chat) router.push({ pathname: '/sandbox', params: { projectId: chat.projectId } });
        }}
        onNewSession={handleNewSession}
        onRename={(id) => setRenameSessionId(id)}
        onOpenDaemonSheet={() => setDaemonSheetOpen(true)}
        canCreate={projects.length > 0}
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
