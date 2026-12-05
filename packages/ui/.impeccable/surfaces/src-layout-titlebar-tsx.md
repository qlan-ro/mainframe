---
version: 1
slug: "src-layout-titlebar-tsx"
primary_target: "src/layout/TitleBar.tsx"
related_targets: ["src/app/AppShell.tsx","src/features/session-tabs","src/features/quota"]
---

# Shell & title bar

## Scope and mode
Operate. The window frame: title bar segments (Usage footer, session tabs, Search, Chat / Workspace toggles; the workspace tabs themselves belong to Workspace), nav rail, shortcuts sheet. Canvas page "Shell & title bar". Code and boards: `design/areas.json` (area `shell`). Spec rows: S, W1–W3, H in `design/redesign/DECISIONS.md`.

## Audience and job
A developer running several agent sessions at once. They switch between sessions and see usage at a glance, without the frame competing with the work.

## Constraints
The sidebar title row reserves 80 px for native traffic lights. Chat and Workspace toggle independently and the last open pane stays available. Search sits on the sidebar edge. The session tabs and New session share a header with the Info button.

Usage sits at the bottom of the open sidebar. Each provider shows its 5h window until Weekly reaches 80%. When both are at least 80%, the higher value wins. Each provider discloses all its windows.

Toasts are fixed at the top centre, 56 px below the window edge, so they clear the title bar without shifting the shell.

Simple agent questions can be answered directly in the request toast. Inline replies use the question ID when available, so Codex can match an answer even when questions share the same wording. Questions without an ID still use their text.

## Boot
The first frame is the ground (`sidebar` token, `#f5f5f8` light, `#262626` dark): the window's `backgroundColor`, the `index.html` background and the stored theme (`public/boot-theme.js`) all agree, so nothing paints white. The "Starting up" card is part of the wait only after 200 ms and stays at least 300 ms once shown. Once the shell is up it holds one stable frame: the rail, the content card under an opaque cover, and the sidebar title row. The session tabs and the Chat / Workspace actions are mounted but not painted. Everything under the cover stays mounted, laid out and focusable (never `visibility:hidden`, which makes WebKit drop the composer's autofocus), and the cover is marked as a preview overlay so a native preview webview steps aside. A spinner appears on the cover only after 400 ms. The cover lifts when the remembered chat's history is in, its transcript is mounted in the chat column and the first pin has landed at its tail, or after 1.5 s (`features/sessions/runtime/boot-restore.ts`); the keyboard then goes to the composer unless something has it. The New Session welcome, a "New Session" tab, "No sessions yet" and "quota unknown" are never shown as a guess; the welcome appears only once the list says there is nothing to restore. Usage reads "quota unknown" only after the first quota seed has answered.

## Theme
A mode change only toggles `.dark` on the root (`app/ThemeEffect.tsx`). Highlighted code is coloured with the code tokens as CSS variables, so it repaints with everything else in the same frame and nothing is tokenized again.

## Unresolved
None.
