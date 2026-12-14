# #612 Open HTML files in a browser tab

Implement the [approved spec](../specs/2026-12-12-todo-612-html-browser-tabs.md) in order.
Complete group 1, including the shared types build and client checks, before group 2 binds or
verifies the UI. Each group owns its tests. Capture a failing regression before each fix and
rerun it after. Integrate once both pass.

## Contract

- `POST /api/workspace-html` accepts `{ purpose: "preview" | "source", path, projectId?, chatId? }`.
  Require a project for relative paths and chat IDs. Without a project accept only explicit absolute
  external reads. Return `ok({ absolutePath, access, ... })` with `access` one of `project`,
  `worktree`, `external`. Source adds `content` with the original text. Preview adds independent
  base64url strings `documentId` and `ticket` from 16 and 32 random bytes respectively.
- Build the single-use URL on the captured daemon base. `POST /api/workspace-html/{documentId}`
  takes `{ ticket }` in JSON. Only success returns raw `text/html; charset=utf-8`. Use `fail` for
  all errors. Keep both requests authenticated, reject redirects and set no-store and no-referrer.
  Keep credentials and tickets out of URLs, logs, errors, markup and storage.
- The renderer fetches the document as text and sets an empty-sandbox iframe's `srcDoc` with
  `referrerPolicy="no-referrer"`. This works through the existing connection even when a newly
  paired daemon is absent from Tauri's startup frame policy. Leave that policy, native webviews and
  transcript preview routes unchanged.

## 1. Core and shared client

Own `packages/core-rs`, `packages/types` and `packages/client-core`.

1. Register `crates/mainframe-server/src/routes/workspace_html/` through `routes/mod.rs` and
   `http.rs::http_routes`. Require JSON, strict serde shapes, bounded nonempty paths without NUL and
   validated IDs. Require a validated device off loopback even with auth disabled, using the
   middleware's trusted proxy rules. Keep a per-router table of up to 256 grants for 60 seconds.
   Bind a 32-byte random ticket to document ID, caller, request, resolved scope, path and access.
   Atomically consume before reading, reauthorize and reject changed targets. Store no document
   bytes.
2. Share resolution across source, mint and redemption. Use only the effective root from
   `AppCtx::resolve_scope` (active worktree, otherwise project), as in #611 Open external files
   in Workspace. Resolve relative paths there. For absolute paths compare components against
   that root. Require strict canonical containment for scoped reads. Never retry a failed scoped
   read as external. Keep outside selections absolute and return `access: "external"` if allowed,
   including the main checkout while a worktree is active. Apply `routes/files.rs` external
   restrictions to both requested and resolved external paths, including `~/.claude`. Extract
   helpers and lower the file ratchet. Require case-insensitive HTML/HTM on both names.
   Use one safe opener for source, preview documents (including mint checks and redemption)
   and assets. Walk canonical components from a trusted directory handle without following
   replacement symlinks, including the final component. Extract the regular-file check and
   bounded read in `bounded_read.rs` to operate on that same open handle. Never reopen by path.
   Keep the 10 MiB document limit and errors from `routes/files/external.rs`.
3. Build one static document in a bounded blocking worker. Add `html5ever` and `cssparser` through
   the Cargo manifests and lockfile. Stream HTML tokens into a fresh allowlist serializer for report
   text, tables, layout, safe attributes and images. Escape text and attributes. Discard active and
   foreign content, navigation, author metadata and all other URL attributes. Parse inline
   declarations, style blocks and linked stylesheets. Emit only parsed safe rules and values. Drop
   imports, unknown functions and unhandled URL forms, including user-supplied data URLs. Escape
   literal `<` in emitted style text. Put CSP first in the generated head and repeat it on the
   response. Deny by default, allow only inline styles and data images, forbid bases and form
   actions. Add header sandbox and nosniff.
4. Resolve stylesheet links, image sources and CSS image URLs relative to their referring file.
   Decode once, reject schemes, absolute paths, encoded traversal or separators and backslashes.
   Allow literal parent steps only within the document directory. Check both names against that
   directory and the original permission rules. Use the safe opener from step 2 for each read.
   Inline only UTF-8 CSS and images with matching PNG, JPEG, GIF or WebP extensions and signatures.
   Generate data URLs locally. Expose no asset route.
5. Limit concurrent builds to two. Cap nesting at 64, asset attempts at 128, each sheet at 1 MiB,
   each image at 5 MiB and combined asset reads at 16 MiB. Count misses and repeats. Charge repeated
   substitutions against a 32 MiB output budget before allocating. Omit failed or excessive assets
   individually. Fail explicitly on excessive document complexity. Test exact limits, hostile
   markup, CSS escapes, repeated references, blocked aliases and scope changes in Rust. Register
   route tests in `tests/integration.rs` for malformed inputs, remote auth, wrong, absent, expired
   and concurrent tickets, raw responses and source permissions. In deterministic Rust tests,
   replace a parent or leaf with a symlink after validation and before open. Source and preview
   must fail without returning replacement bytes. Omit a swapped asset. Also swap the document
   between mint and redemption and verify the ticket fails. With a worktree active, assert both
   preview and source return `worktree` for its report and `external` for the main checkout copy.
6. Export strict Zod schemas and inferred types from `packages/types/src/index.ts`. Include
   `WorkspaceHtmlTarget` with `path`, optional `projectId` and optional `chatId`. Run
   `nice -n 10 pnpm --filter @qlan-ro/mainframe-types build` before client work and repeat
   after any schema change. Both consumers load the package from `dist`.
7. Export `createWorkspaceHtmlApi(endpoint, fetch)` from `packages/client-core/src/api/workspace-html.ts`
   through the existing `./api/*` export. Use the endpoint getters from `createHttpClient`'s
   input type and `ClientFetch`. Return `getWorkspaceHtmlSource` and `getWorkspaceHtmlPreview`.
   Both take `(target: WorkspaceHtmlTarget, signal?: ClientAbortSignal)` and return promises
   with `absolutePath` and `access`. Source adds `content: string`. Preview redeems the ticket
   internally and adds `srcDoc: string`. Keep one endpoint and auth snapshot across both requests.
   Extend `http-port.ts` fetch options as needed. Test schema rejection, JSON errors, MIME, size,
   aborts and endpoint changes. Typecheck, lint and test types and client-core before group 2.

## 2. Workspace UI

Own `packages/ui`, Workspace design updates and one app patch changeset. Start after group 1.
Confirm the built types and client exports are present before binding the client or running UI checks.

1. Extend `src/store/surface-intents.ts` with `source?: true` on `open-file`. In
   `intent-subscriber.ts`, after `fileOpenPaths`, route only case-insensitive HTML/HTM without
   source or a numeric line to a permanent `html` browser tab. Key it by daemon, scope and
   `fileOpenPaths().key`. Use `run-pane.ts` and `run-pane-file-tabs.ts` to reuse cross-pane focus,
   `alternatePath`, scope, first visible pane and `openRequest`. Use the same default kind in
   `FileTreeRowMenu.tsx`. Distinguish source by kind. Keep the Files panel unchanged. Persist only
   stable tab metadata in daemon-scoped `layout-persist.ts`. Give it the globe in
   `layout/WorkspaceTabPill.tsx`.
2. Dispatch in `layout/surfaces/WorkspaceSurface.tsx` to a new
   `features/url-tab/WorkspaceHtmlTab.tsx`. Reuse browser chrome with filename, read-only location,
   Reload, Open source and the guarded native open action on the verified local path. Explain
   disabled states. Omit navigation, tunnels, capture and inspection. In `lib/api/workspace-html.ts`,
   import `createWorkspaceHtmlApi` from `@qlan-ro/mainframe-client-core/api/workspace-html`.
   Bind it to `browserEndpoint` and `browserFetch` and export `getWorkspaceHtmlPreview` and
   `getWorkspaceHtmlSource`. Load on first visibility, reload and failed reopen. Clear old
   content first. Abort and guard results, frame events and toasts by tab, attempt, daemon and
   scope. Show progress through iframe load, with no script handshake. Show the failure inline and
   in a filename toast. Use `reportFileLoadError` and dismiss on success.
3. Emit the same path with explicit source. Retire `features/editor/HtmlEditorTab.tsx` and its
   toggle. Use `EditorTab.tsx`'s normal CodeMirror path with the source response. Keep dirty buffers
   separate from preview. Preserve the active scope and chat ID on reads. Only files within the
   effective root may use editable drafts and normal saves. Treat external source, including the
   main checkout under an active worktree, as read-only on every open. Keep the absolute target
   and bypass editable cache, save, watch and LSP. In `CmEditor.tsx` consume scoped reveal
   requests on mount and while mounted. Honor line zero and default missing columns to zero.
4. Extend intent, pane, persistence, editor and toolbar tests. Exercise tree gestures, picker and
   transcript actions through their existing intents, split panes, both extensions, exact cursor
   positions, drafts, retries, delayed close/switch, restore, SVG and diffs. With a worktree active,
   open same-named reports in both roots. Verify distinct previews and source tabs, a writable
   worktree draft and read-only main source on reopen and line jumps. Attempt to save the main
   copy and assert no write request. Exercise the links shipped in #1299 Link file paths in
   assistant replies and inline code. Leave picker selection, link detection and mobile alone.
   Update the Workspace brief and arrange authorized Workspace-Viewers and Workspace-Files
   captures per the [design workflow](../../design/README.md).

## Integration

Apply the [development checks](../guides/development.md) throughout both groups with `nice -n 10`,
Cargo `-j2`, `CARGO_INCREMENTAL=0` and Vitest `--maxWorkers=1`. Run the server crate and Rust gate.
Count passing group checks on unchanged inputs. After shared edits rebuild types first, then
typecheck, lint and test types, client-core and UI in that order. Use `exec tsc --noEmit` for
the types package's typecheck. Finish with
`node design/tools/check.mjs --base origin/main`.

In authorized isolated QA, run the [size fixtures](../guides/workspace-html-qa.md) and spec cases
locally and on a newly paired remote. Verify changed pixels after reload, native opening, source
saves inside the effective root, no writes outside it and zero outbound requests, navigation or
bridge calls from hostile content. Record light-theme evidence and any unverified cases.
No local Playwright suite.
