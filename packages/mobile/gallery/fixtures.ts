import { useEffect } from 'react';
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
  'needs-repair': { word: 'Re-pair needed', tone: 'amber' },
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
    setServersSeedGuard({ servers: prev.servers, activeId: prev.activeId });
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
  branch: string;
  sessions: number;
  time: string;
}

export const MV_PROJECTS: GalleryProject[] = [
  { name: 'mainframe', path: '~/dev/mainframe', branch: 'main', sessions: 4, time: '4m ago' },
  { name: 'mainframe-mobile', path: '~/dev/mainframe-mobile', branch: 'feat/redesign', sessions: 2, time: '28m ago' },
  { name: 'dotfiles', path: '~/dotfiles', branch: 'main', sessions: 1, time: '3h ago' },
];

/** `SessionRowVM[]` view of `MV_SESSIONS`, for components that render session rows directly. */
export const MV_SESSIONS_VM = MV_SESSIONS.map((s, i) => ({
  id: `mv-session-${i}`,
  title: s.title,
  adapter: s.adapter,
  model: s.model || undefined,
  time: s.time,
  working: s.working,
  attention: s.attention,
}));

/** `Project[]` (from `@qlan-ro/mainframe-types`) view of `MV_PROJECTS`, for `ProjectCard`/`NewSessionSheet`. */
export const MV_PROJECTS_FULL = MV_PROJECTS.map((p, i) => ({
  id: `mv-project-${i}`,
  name: p.name,
  path: p.path,
  createdAt: new Date(Date.now() - (i + 1) * 86_400_000).toISOString(),
  lastOpenedAt: new Date(Date.now() - (i + 1) * 60_000).toISOString(),
}));

// ---------------------------------------------------------------------------
// Chat (P2) fixtures — mirror docs/design/v2/mainframe/mobile/mv2-chat.jsx
// ---------------------------------------------------------------------------

import type { Chat, ControlRequest, DisplayContent, DisplayMessage } from '@qlan-ro/mainframe-types';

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

let mid = 0;
const nextId = () => `mv-msg-${mid++}`;
const msg = (
  type: DisplayMessage['type'],
  content: DisplayContent[],
  metadata?: Record<string, unknown>,
): DisplayMessage => ({
  id: nextId(),
  chatId: MV_CHAT.id,
  type,
  content,
  timestamp: NOW,
  metadata,
});

const userTurn = (text: string, queued?: boolean) =>
  msg('user', [{ type: 'text', text }], queued ? { queued: true } : undefined);
const prose = (text: string) => msg('assistant', [{ type: 'text', text }]);
const readOrGrep = (name: 'Read' | 'Grep', id: string, key: string, value: string): DisplayContent => ({
  type: 'tool_call',
  id,
  name,
  input: { [key]: value },
  category: 'explore',
  result: { content: '', isError: false },
});

const groupCard = (): DisplayMessage =>
  msg('assistant', [
    {
      type: 'tool_group',
      calls: [
        readOrGrep('Read', 'g1', 'file_path', 'lib/daemon-client.ts'),
        readOrGrep('Read', 'g2', 'file_path', '__tests__/daemon-client.test.ts'),
        readOrGrep('Read', 'g3', 'file_path', 'lib/retry.ts'),
        readOrGrep('Grep', 'g4', 'pattern', 'reconnect'),
        readOrGrep('Grep', 'g5', 'pattern', 'backoff'),
      ],
    },
  ]);

const editCard = (): DisplayMessage =>
  msg('assistant', [
    {
      type: 'tool_call',
      id: 'edit-1',
      name: 'Edit',
      input: { file_path: 'daemon-client.test.ts' },
      category: 'default',
      result: {
        content: '',
        isError: false,
        structuredPatch: [
          {
            oldStart: 12,
            oldLines: 2,
            newStart: 12,
            newLines: 3,
            lines: [
              '-    await sleep(900);',
              '-    expect(client.connected).toBe(true);',
              '+    vi.useFakeTimers();',
              '+    await vi.advanceTimersByTimeAsync(800);',
              '+    await expect(p).resolves.toBeUndefined();',
            ],
          },
        ],
      },
    },
  ]);

const bashCard = (opts: { pending?: boolean; out?: string[] } = {}): DisplayMessage =>
  msg('assistant', [
    {
      type: 'tool_call',
      id: `bash-${nextId()}`,
      name: 'Bash',
      input: { command: 'npx vitest run daemon-client --repeat 20' },
      category: 'default',
      result: opts.pending
        ? undefined
        : {
            content: (
              opts.out ?? ['✓ 20/20 passed (14.2s)', 'Test Files  1 passed (1)', '     Tests  6 passed (6)']
            ).join('\n'),
            isError: false,
          },
    },
  ]);

const skillMarker = (): DisplayMessage =>
  msg('system', [
    {
      type: 'skill_loaded',
      skillName: 'tdd',
      path: '.claude/skills/tdd/SKILL.md',
      content: 'Test-driven development workflow.',
    },
  ]);
const compactionMarker = (): DisplayMessage => msg('system', [{ type: 'compaction' }]);

/** VChatWorking transcript: user turn, prose, group card, prose, edit card, pending bash card. */
export const MV_CHAT_WORKING_MESSAGES: DisplayMessage[] = [
  userTurn('The daemon client retry test keeps flaking in CI — can you fix it?'),
  prose('Looking at the failing test and the retry logic first.'),
  groupCard(),
  prose("The test races a real 800ms backoff timer against a 1s timeout — that's the flake. Switching to fake timers:"),
  editCard(),
  bashCard({ pending: true }),
];

/** VChatQueued transcript: running bash, skill marker, queued user turn. */
export const MV_CHAT_QUEUED_MESSAGES: DisplayMessage[] = [
  prose('Running the suite 20× now…'),
  bashCard({ pending: true }),
  skillMarker(),
  userTurn('After that, also bump the reconnect jitter to 250ms', true),
];

/** VChatSlash transcript: green run + compaction marker, for the slash popover backdrop. */
export const MV_CHAT_SLASH_MESSAGES: DisplayMessage[] = [
  prose('All 20 runs green. The flake is fixed — want me to commit?'),
  bashCard({ out: ['✓ 20/20 passed (14.2s)', 'Test Files  1 passed (1)', '     Tests  6 passed (6)'] }),
  compactionMarker(),
];

/** VChatAttach transcript: a user turn + reply, ahead of the attachment sheet/thumbs. */
export const MV_CHAT_ATTACH_MESSAGES: DisplayMessage[] = [
  userTurn("Here's the CI failure screenshot"),
  prose('Got it — that trace points at the reconnect race.'),
];

/** Base transcript reused by the model/effort/permission composer-sheet pages. */
export const MV_CHAT_SHEET_MESSAGES: DisplayMessage[] = [
  prose('All 20 runs green. The flake is fixed — want me to commit, or keep going on the jitter tweak?'),
  bashCard({ out: ['✓ 20/20 passed (14.2s)'] }),
];

/** Dimmed backdrop transcript behind the permission/plan/question interaction cards. */
export const MV_CHAT_PERMISSION_MESSAGES: DisplayMessage[] = [
  prose('Fix applied. I need to run the test suite to verify.'),
];
export const MV_CHAT_PLAN_MESSAGES: DisplayMessage[] = [userTurn("Plan it out first, don't touch anything yet.")];
export const MV_CHAT_QUESTION_MESSAGES: DisplayMessage[] = [
  prose('Before I rewrite the test, one decision affects the approach:'),
];

/** `ControlRequest` fixture for the plain permission card (Bash command approval). */
export const MV_PERMISSION_REQUEST: ControlRequest = {
  requestId: 'mv-req-perm',
  toolName: 'Bash',
  toolUseId: 'mv-tool-perm',
  input: { command: 'npx vitest run daemon-client --repeat 20' },
  suggestions: [
    {
      type: 'addRules',
      rules: [{ toolName: 'Bash', ruleContent: 'npx vitest *' }],
      behavior: 'allow',
      destination: 'session',
    },
  ],
};

/** `ControlRequest` fixture for the plan-approval card. */
export const MV_PLAN_REQUEST: ControlRequest = {
  requestId: 'mv-req-plan',
  toolName: 'ExitPlanMode',
  toolUseId: 'mv-tool-plan',
  input: {
    plan: [
      '1. Replace real timers with fake timers',
      '2. Await the reconnect promise directly',
      '3. Add jitter bounds assertion',
      '4. Run suite 20× to confirm stability',
    ].join('\n'),
  },
  suggestions: [],
};

/** `ControlRequest` fixture for the ask-user-question card. */
export const MV_QUESTION_REQUEST: ControlRequest = {
  requestId: 'mv-req-question',
  toolName: 'AskUserQuestion',
  toolUseId: 'mv-tool-question',
  input: {
    questions: [
      {
        question: 'How should I handle the retry timing in tests?',
        header: 'Test strategy',
        multiSelect: false,
        options: [
          { label: 'Fake timers', description: 'Deterministic, fastest suite' },
          { label: 'Real timers, generous timeouts', description: 'Closer to production behavior' },
        ],
      },
      {
        question: 'Should the jitter bound be configurable per adapter?',
        header: 'Jitter scope',
        multiSelect: false,
        options: [
          { label: 'Global constant', description: 'One value for all adapters' },
          { label: 'Per-adapter override', description: 'Config knob per adapter' },
        ],
      },
    ],
  },
  suggestions: [],
};

/** Slash-popover items mirroring `VSlashMenu` (commands + one project agent). */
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

/** `projectId` used to key all sandbox-gallery store seeds. */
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
