import { useEffect } from 'react';
import type { Worker } from '../hooks/useWorkers';
import type { ProjectGroup } from '../lib/project-groups';
import type { Conversation } from '../lib/worker-projects';
import { useServersStore, setServersSeedGuard, type Server as ServerModel, type ServerStatus } from '../store/servers';

export interface GallerySession {
  title: string;
  proj: string;
  adapter: string;
  model: string;
  time: string;
  working?: boolean;
  attention?: boolean;
}

export const MV_SESSIONS: GallerySession[] = [
  {
    title: 'Fix flaky retry test in daemon client',
    proj: 'mainframe',
    adapter: 'claude',
    model: 'opus-4.5',
    time: '4m',
    working: true,
  },
  {
    title: 'Add dark-mode toggle to settings',
    proj: 'mainframe-mobile',
    adapter: 'claude',
    model: 'sonnet-4.5',
    time: '28m',
    working: true,
    attention: true,
  },
  { title: 'Refactor event router types', proj: 'mainframe', adapter: 'codex', model: 'gpt-5.2-codex', time: '1h' },
  { title: 'Untitled session', proj: 'dotfiles', adapter: 'gemini', model: 'gemini-3-pro', time: '3h' },
  { title: 'Migrate launch configs to json5', proj: 'mainframe', adapter: 'claude', model: 'opus-4.5', time: '5h' },
  { title: 'Write release notes for 0.4', proj: 'mainframe-mobile', adapter: 'opencode', model: '', time: '1d' },
  {
    title: 'Investigate websocket reconnect loop',
    proj: 'mainframe',
    adapter: 'claude',
    model: 'sonnet-4.5',
    time: '2d',
  },
];

export interface GalleryDaemon {
  id: string;
  label: string;
  host: string;
  status: 'connected' | 'connecting' | 'unreachable' | 'needs-repair';
  paired: string;
}

export const MV_DAEMONS_SEED: GalleryDaemon[] = [
  { id: 'studio', label: 'Studio', host: 'studio.mainframe.dev', status: 'connected', paired: 'Jun 12' },
  { id: 'beast', label: 'Beast · 3970X', host: 'daemon.example.ts.net', status: 'connecting', paired: 'May 30' },
  { id: 'hel1', label: 'Hetzner · hel1', host: 'mf-hel1.example.com', status: 'unreachable', paired: 'Apr 02' },
  { id: 'oldbox', label: 'Old laptop', host: 'old.mainframe.dev', status: 'needs-repair', paired: 'Jan 18' },
];

export const MV_DAEMON_STATUS: Record<GalleryDaemon['status'], { word: string; tone: 'green' | 'amber' | 'red' }> = {
  connected: { word: 'Connected', tone: 'green' },
  connecting: { word: 'Connecting…', tone: 'amber' },
  unreachable: { word: 'Offline', tone: 'red' },
  'needs-repair': { word: 'Pair again', tone: 'amber' },
};

/** Seeds `useServersStore` from `GalleryDaemon` fixtures for the daemon gallery pages;
 * restores the pre-existing store state on unmount instead of persisting the fixture.
 *
 * The store's seed guard (`setServersSeedGuard`) is armed for the duration, so any
 * persisted write — including one that fires because the app is killed mid-gallery,
 * before the unmount cleanup below ever runs — writes the captured real snapshot,
 * never the fixture. */
export function useSeedServers(
  daemons: GalleryDaemon[] = MV_DAEMONS_SEED,
  activeId: string | null = daemons[0]?.id ?? null,
) {
  useEffect(() => {
    const prev = useServersStore.getState();
    setServersSeedGuard({ servers: prev.servers, activeId: prev.activeId, disconnected: prev.disconnected });
    const servers: ServerModel[] = daemons.map((d, i) => ({
      id: d.id,
      label: d.label,
      host: d.host,
      pairedAt: Date.now() - i * 86_400_000,
    }));
    const status: Record<string, ServerStatus> = Object.fromEntries(daemons.map((d) => [d.id, d.status]));
    useServersStore.setState({ servers, activeId, status });
    return () => {
      useServersStore.setState({ servers: prev.servers, activeId: prev.activeId, status: prev.status });
      setServersSeedGuard(null);
    };
  }, []);
}

export interface GalleryProject {
  name: string;
  path: string;
}

export const MV_PROJECTS: GalleryProject[] = [
  { name: 'mainframe', path: '~/dev/mainframe' },
  { name: 'mainframe-mobile', path: '~/dev/mainframe-mobile' },
  { name: 'dotfiles', path: '~/dotfiles' },
];

/** `SessionRowVM[]` view of `MV_SESSIONS`, for components that render session rows directly. */
export const MV_SESSIONS_VM = MV_SESSIONS.map((s, i) => ({
  id: `mv-session-${i}`,
  title: s.title,
  project: s.proj,
  answerable: s.attention,
  adapter: s.adapter,
  model: s.model || undefined,
  time: s.time,
  working: s.working,
  attention: s.attention,
}));

/** `Project[]` (from `@qlan-ro/mainframe-types`) view of `MV_PROJECTS`, for `NewSessionSheet`. */
export const MV_PROJECTS_FULL = MV_PROJECTS.map((p, i) => ({
  id: `mv-project-${i}`,
  name: p.name,
  path: p.path,
  createdAt: new Date(Date.now() - (i + 1) * 86_400_000).toISOString(),
  lastOpenedAt: new Date(Date.now() - (i + 1) * 60_000).toISOString(),
}));

const studio: Worker = {
  server: { id: 'studio', label: 'Studio', host: 'studio.mainframe.dev', pairedAt: 0 },
  origin: 'studio',
  state: 'connected',
};
const laptop: Worker = {
  server: { id: 'laptop', label: 'Laptop', host: 'laptop.mainframe.dev', pairedAt: 0 },
  origin: 'laptop',
  state: 'offline',
};
const galleryBot = (kind: 'assistant' | 'coordinator' | 'bot', name: string, title = name): Conversation => ({
  kind,
  chatId: `mv-${name}`,
  projectId: 'mv-project-0',
  botId: name,
  name,
  title,
  shared: false,
});
const gallerySession = (
  title: string,
  minutes: number,
  status: 'needs-you' | 'running' | 'idle' = 'idle',
): Conversation => ({
  kind: 'session',
  chatId: `mv-${title}`,
  projectId: 'mv-project-0',
  title,
  status,
  updatedAt: Date.now() - minutes * 60_000,
});

/** One project on two workers, one of them asleep. */
export const MV_PROJECT_GROUPS: ProjectGroup[] = [
  {
    key: 'personal',
    name: 'Personal',
    targets: [],
    shared: [],
    hasOlder: false,
    rows: [{ worker: studio, conversation: galleryBot('assistant', 'Personal assistant') }],
  },
  {
    key: 'name:mainframe',
    name: 'mainframe',
    targets: [{ worker: studio, projectId: 'mv-project-0' }],
    shared: [],
    hasOlder: false,
    rows: [
      { worker: studio, conversation: galleryBot('coordinator', 'Atlas', 'Home · Atlas') },
      { worker: laptop, conversation: galleryBot('bot', 'Iris') },
      { worker: studio, conversation: gallerySession('Review the release notes', 1, 'needs-you') },
      { worker: studio, conversation: gallerySession('Fix flaky retry test in daemon client', 4, 'running') },
      { worker: laptop, conversation: gallerySession('Refactor event router types', 60) },
    ],
  },
];

// ---------------------------------------------------------------------------
// Chat (P2) fixtures — mirror docs/design/v2/mainframe/mobile/mv2-chat.jsx
// ---------------------------------------------------------------------------

import type { Chat } from '@qlan-ro/mainframe-types';

const NOW = new Date().toISOString();

/** `Chat` fixture for the gallery's chat pages; seeded into `useChatsStore` so real
 * chat-screen components (`ChatHeader`/`Composer`) resolve config from it like the app does. */
export const MV_CHAT: Chat = {
  id: 'mv-chat-1',
  adapterId: 'claude',
  projectId: 'mv-project-0',
  // Spread keeps this compatible with both published and current daemon types.
  ...{ temporary: false, noProject: false },
  title: 'Fix flaky retry test',
  model: 'sonnet-4.5',
  permissionMode: 'acceptEdits',
  planMode: false,
  status: 'active',
  createdAt: NOW,
  updatedAt: NOW,
  totalCost: 0,
  totalTokensInput: 0,
  totalTokensOutput: 0,
  lastContextTokensInput: 0,
  processState: 'working',
};

export const MV_SLASH_ITEMS = [
  {
    type: 'skill' as const,
    name: 'commit',
    displayName: 'commit',
    invocationName: 'commit',
    description: 'Stage and commit with a conventional message',
    scope: 'project',
    source: 'claude',
  },
  {
    type: 'skill' as const,
    name: 'review-pr',
    displayName: 'review-pr',
    invocationName: 'review-pr',
    description: 'Review the currently checked-out PR',
    scope: 'user',
    source: 'claude',
  },
  { type: 'command' as const, name: 'compact', description: 'Compact the conversation context', source: 'built-in' },
  { type: 'agent' as const, name: 'code-reviewer', description: 'Thorough review agent for diffs', scope: 'project' },
];

/** Selected images mirroring `VChatAttach`'s attachment chips/thumbs. */
export const MV_ATTACH_IMAGES = [
  { uri: 'https://picsum.photos/seed/mv-ci-fail/200', base64: '', mediaType: 'image/png', name: 'ci-fail.png' },
  { uri: 'https://picsum.photos/seed/mv-trace/200', base64: '', mediaType: 'image/png', name: 'trace.png' },
];

// ---------------------------------------------------------------------------
// Sandbox (P3) fixtures — mirror docs/design/v2/mainframe/mobile/mv3-sandbox.jsx
// ---------------------------------------------------------------------------

/** The scope that keys all sandbox-gallery store seeds. */
export const MV_SANDBOX_PROJECT_ID = 'mv-sandbox-project';

export interface GalleryLaunchConfig {
  name: string;
  command: string;
  preview: boolean;
}

/** Two launch configs — `web` (preview) and `api` — mirroring `VLaunchSheet`'s rows. */
export const MV_LAUNCH_CONFIGS: GalleryLaunchConfig[] = [
  { name: 'web', command: 'npm run dev', preview: true },
  { name: 'api', command: 'npm run dev:api', preview: false },
];

/** `SandboxHeader`'s `configs` prop: per-config status for the segmented switcher. */
export const MV_LAUNCH_CONFIG_STATUSES = [
  { name: 'web', status: 'running' },
  { name: 'api', status: 'running' },
];

/**
 * Deliberately not http(s): `PreviewPage`'s tunnel-url guard only mounts a live `WebView` for
 * http(s) urls, so this sentinel renders the same "starting" placeholder it shows pre-tunnel
 * instead of a live WebView — sidestepping the WKWebView file-URL crash on fixture URIs.
 */
export const MV_PREVIEW_DATA_URL = 'data:text/html,gallery-preview-placeholder';

/** `SandboxHeader`'s url chip is display-only; mirrors the host used in the artboard's `VSandboxSubBar`. */
export const MV_PREVIEW_DISPLAY_URL = 'https://preview.example.com';

/** Log lines mirroring `MV_LOGS` from the sandbox artboard (lines 50-63), shaped as the real `logs` store entries. */
export const MV_SANDBOX_LOGS: Array<{ timestamp: number; level: 'info' | 'warn' | 'error'; text: string }> = [
  { timestamp: Date.now(), level: 'info', text: '$ npm run dev' },
  { timestamp: Date.now(), level: 'info', text: '> vite --port 5173' },
  { timestamp: Date.now(), level: 'info', text: '✓ built in 412ms' },
  { timestamp: Date.now(), level: 'info', text: '  ➜  Local:   http://localhost:5173/' },
  { timestamp: Date.now(), level: 'info', text: '  ➜  Network: http://192.0.2.44:5173/' },
  { timestamp: Date.now(), level: 'info', text: 'Hot reload: src/App.tsx updated' },
  { timestamp: Date.now(), level: 'warn', text: '[warn] chunk size 612kB exceeds limit' },
  { timestamp: Date.now(), level: 'info', text: '✓ page reload src/routes/index.tsx' },
  { timestamp: Date.now(), level: 'info', text: 'GET /api/health 200 3ms' },
  { timestamp: Date.now(), level: 'info', text: 'GET /api/chats 200 18ms' },
  { timestamp: Date.now(), level: 'error', text: '[error] WebSocket to daemon lost, retrying…' },
  { timestamp: Date.now(), level: 'info', text: '✓ reconnected (attempt 2)' },
];
