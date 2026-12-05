import { sessionsBenchEnabled, sessionsProbe } from '../../../gallery/sessions-probe';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import { useChatsStore } from '../../../store/chats';
import { useProjectsStore } from '../../../store/projects';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../../../store/draft-session';
import { getChats, getProjects } from '../../../lib/api';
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
import type { SessionRowVM } from '../../../components/SessionRow';
import type { Chat } from '@qlan-ro/mainframe-types';
import { taskStatusLabel } from '../../../lib/delegation';
import { buildSessionTree, type TreeRow } from '../../../lib/session-tree';

function relativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function openSession(id: string) {
  router.push(`/chat/${id}`);
}

export default function SessionsScreen() {
  const chats = useChatsStore((s) => s.chats);
  useLayoutEffect(() => {
    if (sessionsBenchEnabled) sessionsProbe.commit?.();
  }, [chats]);
  const setChats = useChatsStore((s) => s.setChats);
  const pendingPermissions = useChatsStore((s) => s.pendingPermissions);
  const projects = useProjectsStore((s) => s.projects);
  const setProjects = useProjectsStore((s) => s.setProjects);
  const activeProjectId = useProjectsStore((s) => s.activeProjectId);
  const setActiveProject = useProjectsStore((s) => s.setActiveProject);

  const loading = useChatsStore((s) => !s.chatsLoaded);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('All');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [daemonSheetOpen, setDaemonSheetOpen] = useState(false);
  const [addServerOpen, setAddServerOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<Server | null>(null);
  const [renameSessionId, setRenameSessionId] = useState<string | null>(null);
  const [repairTarget, setRepairTarget] = useState<Server | null>(null);
  const servers = useServersStore((s) => s.servers);
  const findServer = (id: string) => servers.find((s) => s.id === id) ?? null;

  const projectNameMap = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const projectIdByName = useMemo(() => new Map(projects.map((p) => [p.name, p.id])), [projects]);

  const projectFilters = useMemo(() => {
    const latest = new Map<string, number>();
    for (const c of chats) {
      const ts = new Date(c.updatedAt).getTime();
      if (ts > (latest.get(c.projectId) ?? 0)) latest.set(c.projectId, ts);
    }
    const sorted = [...projects].sort((a, b) => (latest.get(b.id) ?? 0) - (latest.get(a.id) ?? 0));
    return ['All', ...sorted.map((p) => p.name)];
  }, [projects, chats]);

  const fetchData = useCallback(async () => {
    try {
      const fetched = await getProjects();
      setProjects(fetched);
      const all = await Promise.all(fetched.map((p) => getChats(p.id).catch(() => [])));
      setChats(all.flat());
    } catch {
      /* ignore — offline; existing chats stay rendered */
    }
  }, [setChats, setProjects]);

  // Tapping a project row navigates here carrying a filter intent. Consume it once,
  // otherwise every later visit would snap the filter back to that project.
  useEffect(() => {
    if (!activeProjectId) return;
    const name = projects.find((p) => p.id === activeProjectId)?.name;
    if (!name) return;
    setProjectFilter(name);
    setActiveProject(null);
  }, [activeProjectId, projects, setActiveProject]);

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
    const scoped = projectFilter !== 'All' ? projectIdByName.get(projectFilter) : undefined;
    if (scoped) {
      openDraft(scoped);
      return;
    }
    setSheetOpen(true);
  }, [projects, projectFilter, projectIdByName, openDraft]);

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

  const { active, recent } = useMemo(() => {
    const visible = chats
      .filter((c) => c.status !== 'archived')
      .filter((c) => (projectFilter === 'All' ? true : projectNameMap.get(c.projectId) === projectFilter))
      .filter((c) => {
        if (!search) return true;
        const q = search.toLowerCase();
        const pName = projectNameMap.get(c.projectId) ?? '';
        return (
          (c.title ?? '').toLowerCase().includes(q) ||
          c.adapterId.toLowerCase().includes(q) ||
          pName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    const isHot = (c: Chat) =>
      pendingPermissions.has(c.id) ||
      c.displayStatus === 'waiting' ||
      c.processState === 'working' ||
      c.displayStatus === 'working';
    const toVM = (row: TreeRow): SessionRowVM => {
      const c = row.chat;
      const delegation = c.delegation;
      return {
        id: c.id,
        title: c.title ?? 'Untitled session',
        adapter: c.adapterId,
        model: c.model,
        time: relativeTime(c.updatedAt),
        working: c.processState === 'working' || c.displayStatus === 'working',
        attention: pendingPermissions.has(c.id) || c.displayStatus === 'waiting',
        depth: row.depth,
        relation: row.relation,
        parentId: row.parentId,
        statusLabel: delegation ? `Task · ${delegation.role} · ${taskStatusLabel(delegation.status)}` : undefined,
        taskCount: row.taskCount,
        taskRunning: row.taskRunning,
      };
    };
    const tree = buildSessionTree(visible, isHot);
    return { active: tree.active.map(toVM), recent: tree.recent.map(toVM) };
  }, [chats, projectFilter, projectNameMap, search, pendingPermissions]);

  const renameSessionChat = useMemo(
    () => chats.find((c) => c.id === renameSessionId) ?? null,
    [chats, renameSessionId],
  );

  const sheetProjects = useMemo(() => projects.map((p) => ({ id: p.id, name: p.name, path: p.path })), [projects]);

  return (
    <>
      <SessionsHome
        activeSessions={active}
        recentSessions={recent}
        projectFilters={projectFilters}
        activeFilter={projectFilter}
        onFilterChange={setProjectFilter}
        search={search}
        onSearchChange={setSearch}
        loading={loading}
        refreshing={refreshing}
        onRefresh={onRefresh}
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
