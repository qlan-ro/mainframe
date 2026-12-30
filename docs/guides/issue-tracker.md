# Issue tracker: Mainframe Todos Plugin

Issues (todos) for this repo live in the Mainframe app's own todos plugin — a per-project SQLite table, not GitHub Issues. Use `sqlite3` directly, with `-readonly` for every read.

## Databases

- `~/.mainframe/mainframe.db` — resolve this repo's `project_id`: `SELECT id FROM projects WHERE path = '<repo-path>';`
- `~/.mainframe/mainframe.db` — the `todos` table, scoped by `project_id`.

## Schema

`id` (nanoid), `number` (per-project, issued once and never reused), `project_id`, `title`, `body`, `status` (default `open`), `type` (default `feature`), `priority` (default `medium`), `labels` (JSON array), `assignees` (JSON array), `milestone`, `order_index`, `created_at`, `updated_at`.

## Conventions

- **Create a todo**: resolve `project_id`, generate a 21-char nanoid `id`, and insert with the number allocated inside the same statement (see **Numbering** below).
- **Read a todo**: `sqlite3 -readonly -json ~/.mainframe/mainframe.db "SELECT * FROM todos WHERE project_id = '<id>' AND number = <n>;"`
- **List todos**: `SELECT * FROM todos WHERE project_id = '<id>' ORDER BY status, order_index, created_at;`, filtering on `status`/`type`/`priority`/`labels`.
- **Apply / remove labels**: `labels` is a JSON array column — read, mutate, write back the full array. There's no single-label add/remove.
- **Close**: `UPDATE todos SET status = 'closed', updated_at = <now> WHERE id = '<id>';`
- **Comments**: no comment table exists — append updates to `body` under a `## Comments` heading.

## Numbering

A todo's number is issued once per project and is never handed out again, even after the todo is deleted. Dependencies, briefs, branches and sync reports refer to todos by number, so a reused number would silently point them at an unrelated todo.

The table `todo_numbers (project_id, last_number)` holds each project's last issued number. Triggers on `todos` raise it after every insert or renumber, and abort any insert or renumber to a number at or below it with `todo number already issued in this project`. The same error applies to a number in `todo_reserved_numbers`, which holds old numbers that a dependency still refers to above the mark. When the mark reaches the number just below a reserved run, it moves to the end of that run, so `last_number + 1` is always free.

Allocate the number inside the insert, in one statement, so no other writer can take it between the read and the write:

```sql
INSERT INTO todos (id, number, project_id, title, body, status, type, priority, labels, created_at, updated_at)
VALUES ('<id>',
  COALESCE((SELECT last_number FROM todo_numbers WHERE project_id = '<project>'), 0) + 1,
  '<project>', '<title>', '<body>', 'open', 'feature', 'medium', '[]', '<now>', '<now>')
RETURNING number;
```

Report the number `RETURNING` gives, not one computed beforehand. Do not compute `MAX(number) + 1` in a separate query: after the highest todo is deleted it returns a used number, and the insert fails with the error above. On that error, rerun the statement above; never pick a number by hand.

Limits:

- A number deleted before the database reached schema version 3 is only protected if something still refers to it. The upgrade seeds the mark from the remaining todos, their `dependencies` and the GitHub sync report rows. A number nothing refers to any more can be issued once more. Dependencies count only when the column is a JSON array of 64-bit integers, as the daemon reads it. A reference from 1 to 2147483647 raises the mark. A larger one, up to 9007199254740991, is reserved alone and skipped, so one extreme value cannot exhaust a project. Existing todo numbers count as issued, and sync report rows count up to 9007199254740991.
- Check `PRAGMA user_version` before inserting. Below 3 there is no `todo_numbers` table; use `COALESCE(MAX(number), 0) + 1` from `todos` inside the insert instead.
- Numbers stop at 9007199254740991 (2^53 − 1), the largest integer the UI's JavaScript numbers keep distinct. An insert or renumber past it, or to a non-integer, fails with `todo number out of range`.
- A failed or rolled-back insert does not consume a number. No row was committed, so nothing can refer to it.
- `todos` has no unique index on `(project_id, number)`, because older databases can already hold a duplicate. The triggers stop new duplicates.
- The triggers live in the database. A writer that drops them, edits `todo_numbers` or `todo_reserved_numbers` by hand or lowers `last_number` can still reuse a number.
- Older Mainframe builds open a version 3 database with a warning. Their inserts use `MAX(number) + 1` and fail after the highest todo is deleted, rather than reuse its number.

## When a skill says "publish to the issue tracker"

Insert a row into the `todos` table for this project, per **Create a todo** above.

## When a skill says "fetch the relevant ticket"

Query `todos` by `number` (or `id`) scoped to this project's `project_id`, per **Read a todo** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is one todo row with **child** todo rows as tickets.

- **Map**: a todo with a `wayfinder:map` entry in `labels`, holding the Notes / Decisions-so-far / Fog body in `body`.
- **Child ticket**: a todo with a `wayfinder:<type>` label (`research`/`prototype`/`grilling`/`task`) and a `Part of #<map-number>` line at the top of `body`.
- **Blocking**: a `Blocked by: <n>, <n>` line near the top of `body` (schema has no dependency edges). Unblocked when every listed todo has `status = 'closed'`.
- **Frontier query**: open, unassigned todos for the map (`status = 'open'`, empty `assignees`), dropping any with an open blocker; first by `order_index`/`number` wins.
- **Claim**: set `assignees` to `["@me"]` — the session's first write.
- **Resolve**: append the answer to `body` under `## Answer`, set `status = 'closed'`, append a context pointer (gist + link) to the map todo's Decisions-so-far.
