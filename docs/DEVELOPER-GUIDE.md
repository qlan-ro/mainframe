# Mainframe Developer Guide

> Getting started, development workflow, and contribution guidelines

> **Stale below the Build Commands table.** This guide predates the Tauri/Rust
> rewrite: the Electron shell it describes (`packages/desktop` here, actually
> `packages/app-electron`) was retired in the Rust daemon cutover
> (`docs/rust-port/CUTOVER.md`). The Monorepo Structure, Package Details,
> Electron DevTools, and native-dependency-bundling sections below describe
> that retired pipeline and have not been rewritten for `packages/app-tauri` /
> `packages/core-rs`. Treat them as historical only.

## Prerequisites

| Tool | Version | Purpose |
|------|---------|---------|
| Node.js | 20+ (22 recommended) | Runtime |
| pnpm | 8+ | Package manager |
| Git | 2.x | Version control |
| Claude CLI | Latest | Required adapter |

## Quick Start

```bash
# Clone the repository
git clone https://github.com/qlan-ro/mainframe.git
cd mainframe

# Install dependencies
pnpm install

# Build all packages (types must build first)
pnpm build
```

For the desktop app, see `packages/app-tauri`'s own dev instructions
(`pnpm tauri:dev`, run from that package).

### Running the daemon standalone

```bash
pnpm dev:core
```

## Monorepo Structure

```
mainframe/
├── packages/
│   ├── types/      # @qlan-ro/mainframe-types — shared TypeScript definitions
│   ├── core/       # @qlan-ro/mainframe-core  — Node.js daemon server
│   ├── desktop/    # @qlan-ro/mainframe-desktop — Electron + React app
│   ├── mobile/     # @qlan-ro/mainframe-mobile — React Native companion (Expo)
│   └── e2e/        # @qlan-ro/mainframe-e2e — Playwright E2E tests
├── scripts/        # Build/deploy scripts (install.sh, etc.)
├── docs/           # Documentation
├── package.json    # Root workspace config
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

### Dependency Graph

```
@qlan-ro/mainframe-desktop → @qlan-ro/mainframe-types
@qlan-ro/mainframe-core    → @qlan-ro/mainframe-types
@qlan-ro/mainframe-mobile  → @qlan-ro/mainframe-types
@qlan-ro/mainframe-e2e     → (runtime dependency on desktop + core)
```

Both `core` and `desktop` depend on `types`. They do **not** depend on each other — communication happens over HTTP/WebSocket at runtime. The mobile app communicates with the daemon over HTTP/WebSocket at runtime, like desktop.

## Package Details

### @qlan-ro/mainframe-types

Pure TypeScript type definitions. Zero runtime dependencies.

```bash
pnpm --filter @qlan-ro/mainframe-types build    # Compile types
```

**When to modify**: Adding new API endpoints, changing data models, adding adapter capabilities.

**Key files**:
- `src/adapter.ts` — Adapter interface, process types, permission types
- `src/chat.ts` — Chat, Project, ChatMessage, MessageContent
- `src/events.ts` — DaemonEvent (server→client), ClientEvent (client→server)
- `src/api.ts` — REST API response types
- `src/skill.ts` — Skill and Agent configuration types
- `src/context.ts` — Session context, mentions, attachments
- `src/settings.ts` — Permission modes, provider config

### @qlan-ro/mainframe-core

Node.js daemon that manages CLI adapters and serves the API.

```bash
pnpm --filter @qlan-ro/mainframe-core build    # Compile
pnpm --filter @qlan-ro/mainframe-core dev      # Watch mode (tsx)
pnpm --filter @qlan-ro/mainframe-core test     # Run tests (vitest)
```

**Key files**:
- `src/index.ts` — Entry point, starts HTTP + WebSocket servers
- `src/config.ts` — Port and data directory configuration
- `src/chat/chat-manager.ts` — Core orchestrator, manages chat lifecycle
- `src/chat/permission-manager.ts` — Permission queue (FIFO)
- `src/chat/event-handler.ts` — Adapter event wiring
- `src/chat/message-cache.ts` — In-memory message store
- `src/plugins/manager.ts` — Plugin lifecycle management
- `src/plugins/builtin/claude/` — Claude CLI adapter (builtin plugin)
- `src/launch/launch-manager.ts` — Dev server/sandbox management
- `src/messages/display-pipeline.ts` — DisplayMessage transform pipeline
- `src/tunnel/tunnel-manager.ts` — Cloudflare tunnel management
- `src/auth/token.ts` — JWT auth for mobile pairing
- `src/server/http.ts` — Express app + CORS + error middleware
- `src/server/routes/` — ~15 route modules (files, git, chats, skills, etc.)
- `src/server/websocket.ts` — WebSocket event handler + broadcast

**Data directory**: `~/.mainframe/` (SQLite DB, attachments, config)

### @qlan-ro/mainframe-desktop

Electron application with React frontend.

```bash
pnpm --filter @qlan-ro/mainframe-desktop build     # Build for production
pnpm --filter @qlan-ro/mainframe-desktop dev       # Development mode
pnpm --filter @qlan-ro/mainframe-desktop package   # Create distributable
```

**Key files**:
- `src/main/index.ts` — Electron main process
- `src/preload/index.ts` — Preload script (IPC bridge)
- `src/renderer/App.tsx` — Root React component
- `src/renderer/lib/client.ts` — DaemonClient (WebSocket + REST)
- `src/renderer/lib/ws-event-router.ts` — WebSocket event routing
- `src/renderer/lib/api/` — REST API client modules
- `src/renderer/hooks/useAppInit.ts` — App initialization and daemon connection
- `src/renderer/hooks/useChatSession.ts` — Chat session management
- `src/renderer/store/` — Zustand state stores

### @qlan-ro/mainframe-mobile

React Native companion app built with Expo.

```bash
cd packages/mobile
npx expo start          # Start Expo dev server
npx expo run:ios        # Run on iOS simulator
```

**Key files**:
- `app/` — Expo Router screens
- `components/` — React Native UI components
- `hooks/` — Custom hooks
- `lib/` — API client, utilities
- `store/` — Zustand state management

### @qlan-ro/mainframe-e2e

Playwright end-to-end test suite.

```bash
pnpm test:e2e           # Run full E2E suite
```

Tests live in `packages/e2e/tests/` and cover the full desktop app (daemon + Electron).

## Build Commands

| Command | Description |
|---------|-------------|
| `pnpm build` | Build all packages |
| `pnpm build:types` | Build types only |
| `pnpm build:core` | Build core only |
| `pnpm dev:core` | Start the (orphaned) TS daemon in watch mode |
| `pnpm test` | Run all tests |
| `pnpm test:e2e` | Run Playwright E2E tests |
| `pnpm lint` | Lint all packages |
| `pnpm format` | Format code with Prettier |
| `pnpm format:check` | Check formatting |
| `pnpm clean` | Clean build artifacts |

Desktop-app dev/build/package commands now live in `packages/app-tauri` (Tauri CLI), not the root `package.json`.

## Releasing

The npm package uses the existing GitHub Actions [trusted publisher](https://docs.npmjs.com/trusted-publishers/) for `qlan-ro/mainframe` and `publish-types.yml`. If recreating the registration, leave Environment blank and explicitly allow `npm publish`.

1. Refresh the design boards: on a new branch from `main`, run `pnpm design:refresh`, look at the changed boards and merge the PR. Without that, the release stops before its tag, and you can do this step then and rerun the failed "Release on Version Merge".
2. Merge the changesets version PR when the newest commit of `main` has a green `Main check` status. To get one now, run `gh workflow run main.yml`. Merging pushes the release tag.
3. The Release workflow builds a draft and runs every check but the speed tests on the tagged commit. It publishes only when all of them pass. After a flaky failure, rerun the failed jobs of that run. After a real one, delete the draft and the tag, fix `main` and release the next version.
4. The Release workflow dispatches the npm publisher after publishing on GitHub. Publishing a draft from GitHub starts the same npm workflow through the release event.
5. Verify the exact package version with `npm view @qlan-ro/mainframe-types@<version> version`. Prereleases use `next`. Stable versions older than `latest` get a version-specific `backfill-<version>` tag.

For recovery or backfills, run `publish-types.yml` from the default branch and pass the release tag as its `ref` input.

## Development Workflow

### Adding a New REST Endpoint

1. **Define types** in `packages/types/src/api.ts` (or relevant type file)
2. **Build types**: `pnpm build:types`
3. **Add route** in `packages/core/src/server/routes/<resource>.ts` (or create a new route module)
4. **Register route** in `packages/core/src/server/routes/index.ts` and `packages/core/src/server/http.ts`
5. **Add client method** in `packages/desktop/src/renderer/lib/client.ts`
6. **Wire up UI** in the relevant React component

### Adding a New WebSocket Event

1. **Add event type** to `DaemonEvent` or `ClientEvent` in `packages/types/src/events.ts`
2. **Build types**: `pnpm build:types`
3. **Emit event** from `ChatManager` in `packages/core/src/chat/chat-manager.ts`
4. **Handle event** in `WebSocketManager` (`packages/core/src/server/websocket.ts`)
5. **Process event** in `ws-event-router.ts` (`packages/desktop/src/renderer/lib/ws-event-router.ts`)

### Adding a New Adapter (Plugin)

Adapters are implemented as builtin plugins. See `packages/core/src/plugins/builtin/claude/` for the reference implementation.

1. Create a new directory under `packages/core/src/plugins/builtin/<name>/`
2. Implement the `Adapter` interface from `@qlan-ro/mainframe-types`
3. Create an `index.ts` that exports a plugin activation function
4. Register the plugin in `PluginManager`

### Adding a New Zustand Store

1. Create `packages/desktop/src/renderer/store/<name>.ts`
2. Export from `packages/desktop/src/renderer/store/index.ts`
3. Initialize in `useAppInit.ts` if it needs daemon event synchronization

## Architecture Decisions

### Why No Message Persistence?

Each CLI agent (Claude, Gemini, etc.) persists its own conversation history. Mainframe stores only metadata (session IDs, costs, timestamps) in SQLite. When resuming a chat, the CLI's `--resume` flag replays stored messages. This avoids duplicating storage and keeps the source of truth in the CLI tools.

### Why WebSocket + REST?

- **WebSocket**: Real-time streaming of chat messages, permission requests, and process events
- **REST**: CRUD operations (projects, chats, files, settings) where request-response is sufficient

### Why Zustand Over Redux?

Lightweight, minimal boilerplate, and scales well for the app's complexity. Each domain has its own store (projects, chats, ui, tabs, settings) without the ceremony of Redux actions/reducers.

### Why assistant-ui?

The `@assistant-ui/react` library provides headless chat primitives that work with external message stores. This lets Mainframe control the full rendering pipeline (custom tool cards, thinking blocks, etc.) while getting scroll management, streaming UX, and composer behavior for free.

## Environment Variables

Configuration precedence: **env vars > `~/.mainframe/config.json` > defaults**.

### Daemon (`@qlan-ro/mainframe-core`)

| Variable | Default | Description |
|----------|---------|-------------|
| `DAEMON_PORT` | 31415 | Daemon HTTP + WebSocket server port |
| `MAINFRAME_DATA_DIR` | `~/.mainframe` | Data directory (SQLite DB, config, plugins, logs) |
| `LOG_LEVEL` | info | Logging verbosity (`trace`, `debug`, `info`, `warn`, `error`) |
| `AUTH_TOKEN_SECRET` | auto-generated | JWT signing secret for mobile pairing (min 32 chars) |
| `TUNNEL` | — | Set to `true` to enable Cloudflare tunnel on startup |
| `TUNNEL_URL` | — | Named tunnel URL (e.g. `https://mainframe.example.com`) |
| `TUNNEL_TOKEN` | — | Cloudflare tunnel token for named tunnels |
| `NODE_ENV` | — | `development` skips embedded daemon startup in Electron |

### Desktop (`@qlan-ro/mainframe-desktop`)

| Variable | Default | Description |
|----------|---------|-------------|
| `VITE_PORT` | 5173 | Vite dev server port |
| `VITE_DAEMON_HOST` | `127.0.0.1` | Daemon host for CSP and API connections |
| `VITE_DAEMON_HTTP_PORT` | 31415 | Daemon HTTP port the renderer connects to |
| `VITE_DAEMON_WS_PORT` | 31415 | Daemon WebSocket port the renderer connects to |

### IntelliJ Run Configurations

The `.run/` directory contains pre-configured IntelliJ run configs. For development with isolated data, these set `DAEMON_PORT=31416`, `VITE_PORT=5174`, and `MAINFRAME_DATA_DIR=~/.mainframe_dev` to avoid colliding with a production instance.

## Testing

Tests use [Vitest](https://vitest.dev/) and live in `packages/core/src/__tests__/`.

```bash
# Run all tests
pnpm test

# Run core tests only
pnpm --filter @qlan-ro/mainframe-core test

# Watch mode
pnpm --filter @qlan-ro/mainframe-core test -- --watch
```

### E2E Tests

End-to-end tests use Playwright and run against the full app:

```bash
pnpm test:e2e
```

Tests are in `packages/e2e/tests/`. See `packages/e2e/playwright.config.ts` for configuration.

## Debugging

### Daemon Logs

The daemon logs to stdout. In dev mode (`pnpm dev:core`), all output is visible in the terminal.

### Electron DevTools

In development, the Electron window opens with DevTools enabled and remote debugging on port 9222.

### SQLite Database

The database is at `~/.mainframe/mainframe.db`. Inspect with any SQLite client:

```bash
sqlite3 ~/.mainframe/mainframe.db ".tables"
sqlite3 ~/.mainframe/mainframe.db "SELECT * FROM chats ORDER BY updatedAt DESC LIMIT 5;"
```

## Bundling Native & Platform Binaries

The daemon (`@qlan-ro/mainframe-core`) is bundled into a single `daemon.cjs` via esbuild. Packages that ship native addons (`.node` files) or platform-specific binaries cannot be inlined — they must be kept external and copied into the Electron app separately.

### How It Works

1. **esbuild externals** — `packages/desktop/scripts/bundle-daemon.mjs` marks the package as external so `require('<pkg>')` is emitted as-is in the bundle.
2. **electron-builder extraResources** — the `build.extraResources` array in `packages/desktop/package.json` copies the package from `node_modules` into `Contents/Resources/node_modules/<pkg>/` (outside the `.asar` archive).
3. **pnpm build allowlist** — if the package has a postinstall/install script (native compilation or binary download), approve it under `allowBuilds` in `pnpm-workspace.yaml`.

### Adding a New Native/Binary Dependency

Follow these four steps (same pattern used by `better-sqlite3`, `pyright`, and `typescript-language-server`):

**Step 1 — Install the package:**
```bash
pnpm --filter @qlan-ro/mainframe-core add <package-name>
```

**Step 2 — Allow its build script** (if it has a postinstall/install hook):
```yaml
allowBuilds:
  "<package-name>": true
```

**Step 3 — Mark it external in esbuild:**
```js
// packages/desktop/scripts/bundle-daemon.mjs → external array
external: ['better-sqlite3', '*.node', 'typescript-language-server', 'pyright', '<package-name>'],
```

**Step 4 — Add an extraResources entry:**
```jsonc
// packages/desktop/package.json → build.extraResources
{
  "from": "../../node_modules/<package-name>",
  "to": "node_modules/<package-name>",
  "filter": ["**/*", "!**/*.md"]
}
```

If the package depends on helper modules for binary resolution (like `better-sqlite3` depends on `bindings` and `file-uri-to-path`), add those as separate `extraResources` entries too.

### Standalone (Non-Electron) Builds

For headless daemon deployments (`scripts/build-standalone.sh`), native `.node` files or platform binaries must be copied manually into the output directory. See the standalone build script for the `better-sqlite3` example.

## Code Conventions

- **TypeScript strict mode** with `NodeNext` module resolution
- **No comments for absent code** — don't explain what doesn't exist
- **Tailwind CSS** for all styling (desktop renderer)
- **No `/opacity` modifier** on CSS variable colors — use `opacity-*` utility instead
- **File size limit**: 300 lines per file (split if larger)
- **Function size limit**: 50 lines per function
