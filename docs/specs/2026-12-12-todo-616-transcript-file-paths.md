# Turn file paths in assistant text and inline code into links

## Problem

A Markdown file link opens in the workspace. When an assistant writes the same path in a sentence or in backticks, the reader has to find the file and line by hand.

## Behavior

On desktop, assistant replies from every provider show the existing file chip for absolute paths, local file URLs and home paths the chat can resolve. Inline code also accepts relative paths with a slash and a filename extension. The chip preserves the text as written, including any line and column.

Hover shows the usual file preview. Click or choose "Open file" to activate the file in the workspace at the stated position. The menu also offers "Copy absolute path" and "Copy relative path". Dragging selects text without opening a tab.

## Not Included

- **declined** Changes to agent prompts, user messages, tool output, fenced code or existing links.
- **declined** Changes to workspace opening, viewer selection or external file permissions.
- **platform** Mobile and touch keep their current behavior. Native message actions get plain text.

## Edge cases

- Match standalone tokens. Leave surrounding quotes, brackets and sentence punctuation outside the chip. Keep encoded spaces in the label and decode them once for opening.
- Leave a lone slash, directory prefixes ending in a slash and ambiguous slash commands alone. An absolute path with another segment or a filename extension qualifies.
- Read a trailing numeric `:line[:column]` as one-based. A missing column starts at the first character. Copy actions omit the position.
- An unknown home leaves the entire token unlinked. Never substitute the desktop's home for a remote daemon's home.

## Acceptance criteria

1. Run the same reply fixtures for Claude, Codex and every other supported provider. In prose and inline code, `(/repo/src/a.ts:12:3), file:///repo/a%20b.ts` yields exactly two chips. The parentheses and comma stay outside. The second chip opens `/repo/a b.ts`. Streaming and reopening the reply produce the same final links.
2. Only inline code links `src/a.ts:12`, `./src/a.ts` and `../lib/a.ts`. Neither context links `README.md`, `and/or`, `/`, `example.com/a.ts` or `//example.com/a.ts`. A known slash instruction keeps its action.
3. In both contexts, `~/notes/a.md` opens under the chat daemon's known home. With no known home, the same text has no file action.
4. Existing absolute, relative and file URL Markdown links retain one target and their label, even with inline code in the label. HTTP(S) links and app links such as `vscode://file/repo/a.ts` keep their destinations. Fences, tool output, user text and touch replies gain no file actions.
5. In an isolated split workspace with a fork visible and Files open, give the checkout and worktree different copies of `src/a.ts`. Click `/repo/src/a.ts:12:3` and verify the checkout file opens at line 12, column 3. Click it again and verify it reuses the open tab. Then choose "Open file" on `src/a.ts:12` and verify the worktree file opens at line 12, column 1. Repeat the menu action and verify it reuses the worktree tab.
6. Hover the relative chip to see its preview. Copy both paths and verify the worktree's absolute path and `src/a.ts`. Drag across the label and verify selection with no open. A missing file still gets a chip without a file lookup during rendering. Hover shows "Preview unavailable" and opening shows a toast naming the path.
7. Before closing both tasks, record the provider results, capture light-theme evidence of both chip forms and the split workspace, update affected Transcript boards and include a changeset.

## Decisions

- **reversible** Consolidate automatic path linking (#610) under "Turn file paths in assistant text and inline code into links" (#616). Both need the same recognition rules.
- **reversible** Reuse `parseFileHref` and `FileRefLink` after filtering bare candidates in assistant replies. Explicit Markdown allows shorter targets and other views share the renderer.
- **reversible** Require a slash and an extension for inline relative paths and reserve single names like `/review` for instructions. This avoids turning ordinary prose and commands into file actions.
- **reversible** Use only a known daemon home and skip per-file existence checks. This avoids guessing the machine and reading files as replies stream.
- **reversible** Reuse the workspace behavior shipped in #1287, "Open transcript file links reliably in the workspace". The workspace resolves relative paths against the chat's worktree or, if absent, its project. It preserves absolute paths and focuses an existing tab or opens a preview in the first visible pane.
