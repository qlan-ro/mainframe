# Claude Projects (claude.ai)

Projects are workspaces in claude.ai, Anthropic's closed-source assistant on web, desktop (macOS, Windows) and the
iOS and Android apps. There are two kinds. A **classic project** is a folder of chats that shares instructions, a
knowledge base and its own memory ([what are projects][what]). The **new version** (beta since September 2026) turns a
project into one long conversation with a **Project coordinator** that starts parallel cloud **threads** (full Claude
Code sessions) and tracks them in an Overview pane ([Projects docs][cp], [launch post][blog]). claude.ai has no named
personas or bots; the closest bot concept is the project itself (classic) or the coordinator plus its threads (new).
Anthropic's team bot is a separate product, Claude Tag in Slack, noted under Teams.

Sources: [What are projects?][what], [Create and manage projects][manage], [Visibility and sharing][share],
[RAG for projects][rag], [Chat search and memory][mem], [Memory import/export][memio], [Projects (new) docs][cp],
[Turn on new projects for orgs][org], [Projects redesigned][blog], [Scheduled tasks][routines], [Styles][styles],
[Skills][skills], [Research][research], [Unified Chat and Cowork][unified], [Pricing][pricing],
[2024 launch][news-projects], [Memory launch][news-memory], [Claude Tag][tag].

## What a bot is

**Classic project** fields: name and description ("Claude can't see these"), **Set project instructions** (apply to
every chat in the project), project knowledge (documents, text, code via "+"), and on Enterprise optional project tags
(beta) ([manage][manage]). Each project has its own memory ([mem][mem]). A per-project model is not documented; the
model picker stays in the message box ([unified][unified]). There are no avatars, roles or templates.
Styles (Normal, Concise, Explanatory, Formal, or custom from writing samples) are account-level, not project-level, and
custom styles are being migrated to skills, e.g. `/concise-pirate-style` ([styles][styles]).

**New project** fields in the **New project** dialog: **Name**, **What do you want to work on?** (one-line goal),
**Context** (GitHub repos, files, folders, Google Drive folders) and the **Project coordinator** toggle (off = classic)
([cp][cp]). After creation, **Project settings** hold: name and icon, **Initial goal**, **Coordinator** model,
**Threads** model and effort, **Project instructions** (up to 16,000 characters, sent to every new thread and to the
coordinator), repositories, cloud environment, usage, memory, **Continue threads automatically when usage limits
reset**, **Restart Claude**, **Pause** ([cp][cp]). Threads also load each repo's `CLAUDE.md`, `.claude/rules/`, and
skills, agents and commands under `.claude/`, but not `.mcp.json`, hooks, permission rules or `env` ([cp][cp]).

Creation: always by the user. On the first project, the coordinator takes a turn on its own and may start one
exploration thread or post **Setup recommendations** (repos and scheduled tasks, each on by default, applied with
**Update setup**) ([cp][cp]). A cloud session can be turned into a project with **Continue in project** >
**Continue as new project** (Pro/Max/Ultra), where Claude proposes the setup; a chat or session can be moved in with
**Move to project** ([cp][cp]). Claude Code subagents and agent teams exist but are out of scope for claude.ai; a thread
may use subagents internally ([cp][cp]).

## Scope

A classic project scopes chats, knowledge, instructions and memory; context is not shared between chats unless added
to knowledge ([manage][manage]). Chats can be moved in or out with **Add to project** / **Move chat** ([manage][manage]).
A new project scopes repositories, uploaded files (`/mnt/project-files`), a cloud environment, instructions and memory
([cp][cp]). Repos not in the project can be added by a single thread mid-task ("added to this thread only") ([cp][cp]).
Upload limits: 1,000 files and 2 GB per upload, 480 MB per file, at most 10 folders plus Drive folders; uploads are
copies ([cp][cp]). A thread belongs to one project and cannot be moved out; projects cannot be merged ([cp][cp]).
Folder-level scope rules (globs) inside a repo are not documented.

## Engine

Classic: Claude models via the chat model picker; no per-project engine documented ([unified][unified]). Research runs
on Claude Opus 5.5 with fallback to Opus 4.8 regardless of the chat's model ([research][research]).
New: separate model settings for the **Coordinator** and for **Threads** (model plus effort) in **Project settings >
General**; a single task can ask for another model ("Do this task with a smaller model"), and a running thread has its
own model picker ([cp][cp]). Only Anthropic models. Threads compact automatically; the coordinator works from recent
messages, recent threads and project memory rather than full history ([cp][cp]). Threads run as cloud sessions or, on
request, on the user's machine via Remote Control (Claude Code v2.1.302+) ([cp][cp]).

## Autonomy and approval

Classic projects only answer in chat. In the unified Chat/Cowork experience, tool permissions default to "Auto" on
Pro/Max/Ultra/Team and "Manual" on Enterprise, and a connector tool can be set to "Always ask" ([unified][unified]).

New projects: the coordinator decides per message whether to answer in place, start a thread, or route to an existing
thread; several unrelated tasks become several threads ([cp][cp]). It may show **Suggested threads** instead of
starting them ([cp][cp]). Threads run in auto mode when available; a permission prompt waits inside that thread, and
telling the coordinator to proceed does not unblock it ([cp][cp]). Limits are conversational, not enforced: "Run at most
two threads at a time", "Propose threads and wait for my go-ahead". Claude saves these to project memory, and the docs
say a thread limit given this way "isn't a hard cap"; put it in project instructions to apply it from the start
([cp][cp]). No documented depth or fan-out caps. The only hard caps are plan usage limits and `CLAUDE_CODE_MAX_TURNS`
("Reached the turn limit") ([cp][cp]).

## Work flow

New projects: each cloud thread is a separate session with its own context window, its own sandbox clone and its own
branch from the default branch; overlap shows up as ordinary merge conflicts ([cp][cp], [blog][blog]). Threads open a
PR when asked, or on their own for a concrete fix, then watch it with auto-fix: push fixes on CI failure, address review
comments, and reply when checks pass ([cp][cp]). Local threads can use a `--spawn worktree` or **Worktree** option so
two threads in one folder don't overwrite each other ([cp][cp]).

Follow-ups: a message in a thread's own box goes straight to it; a message in the project conversation reaches it only
when the coordinator matches it to that thread ([cp][cp]). Results: the coordinator "sees what threads report back, not
every step they take"; full results stay in the thread, produced files land in the **Context** tab ([cp][cp]). Hand-off
between threads is not documented; all routing goes through the coordinator. Stop: **Stop** in a thread; project
**Pause** interrupts the coordinator and all cloud threads and blocks new threads, scheduled runs and messages until
**Resume**; **Archive** stops threads and PR watching; **Delete** removes threads, memory and files but not pushed
branches or PRs ([cp][cp]). Sandboxes pause between turns; if one can't resume the thread restarts from a fresh clone
and uncommitted work can be lost ([cp][cp]). Recovering from many failed threads is a prompt: "For every open thread,
list what you asked it to do, what it assumed or couldn't reach, and what it's waiting on" ([cp][cp]).

## Monitoring

New projects: threads watching a PR wake on CI failure or review comments; an idle project uses usage only when a
scheduled task, watched PR or limit-reset wakes it ([cp][cp]). Asking for scheduled work creates a **cloud scheduled
task** (formerly routines) that runs as threads in the project, listed under **Scheduled tasks** in the Overview pane
([cp][cp]). Scheduled tasks have **Schedule**, **API** (bearer-token POST) and **GitHub event** triggers with filters;
cron more often than hourly is rejected; caps are 100 scheduled runs per hour per account and 30 **Run now**/API fires
per hour per task ([routines][routines]). A fired prompt "can't act as approval or consent for actions during the run"
([routines][routines]). A missing GitHub connection skips runs for up to 72 hours, then turns the task off
([routines][routines]). Scheduled tasks also exist in unified Chat/Cowork, running in the cloud ([unified][unified]).
Classic projects keep scheduled tasks across an upgrade ([what][what]). Pre-model gates other than trigger filters are
not documented.

## Memory and knowledge

Classic knowledge: files are loaded into context; when knowledge nears the context limit, paid plans switch to RAG
automatically, "up to 10x" capacity, shown by an indicator and a project knowledge search tool; users can't control the
switch ([rag][rag]). Project files are limited to 30 MB each ([uploads][uploads]). At launch (June 2024) a project had a
"200K context window", about "a 500-page book" ([news][news-projects]).

Account memory: Claude saves topics as you chat (or on "remember this"); listed as Topics under **Settings > Your
Claude > Manage**, editable or deletable, or changed by asking in chat ([mem][mem]). A background review on
Pro/Max/Ultra merges duplicates and moves stale lines under a History heading without adding facts ([mem][mem]).
Sensitive topics are off unless "Include sensitive topics in memory" is on; government IDs, criminal history,
financial account numbers and immigration status are never saved ([mem][mem]). Controls: **Generate memory from
chats** with **Pause** or **Reset**, per-chat "Memory" off in "+", and incognito (ghost icon, all plans, not saved to
history or memory) ([mem][mem]). Imports from other assistants run through **Start import** with a prompt pasted from
the other service; marked experimental ([memio][memio]).

Project memory: each project has its own memory; Claude combines it with non-project memory but never with other
projects; **Use account memory** off isolates the project; project memory is deleted with the project ([mem][mem]).
Anthropic frames this as "a safety guardrail that keeps sensitive conversations contained" ([news-memory][news-memory]).
Chat search ("Search and reference chats") is scoped the same way: inside a project only that project's chats
([mem][mem]). In new projects, memory is a set of files with a `MEMORY.md` index that every cloud thread reads at
start; the user asks the coordinator or any thread to remember or forget something, and can delete files except
`MEMORY.md` in **Project settings > Memory** ("Auto memory") ([cp][cp]). Local threads start without memory files
([cp][cp]). Upgrading copies instructions, files and memory, and writes `UPGRADE-NOTES.md` for anything skipped ([cp][cp]).

## Teams and collaboration

Classic projects on Team and Enterprise can be shared: **Can view** (see contents, knowledge, instructions and chat) or
**Can edit** (change instructions, knowledge and members, add tags) ([share][share]). Visibility is "Only people
invited" or "Everyone at [your organization]"; the Projects page has "Your projects", "Organization" and "Shared with
you" tabs ([share][share], [manage][manage]). Chats stay private even in a shared project; sharing one creates a
snapshot link with an **Update** button for later messages ([share][share]). Enterprise can share with groups (beta);
access follows group membership, changes take up to five minutes ([share][share]). Owners can turn off sharing (per
role on Enterprise); public projects then become private ([share][share]). The 2024 launch had a shared "activity
feed" of conversation snapshots for Team ([news][news-projects]).

New projects belong to one user and cannot be shared ([cp][cp], [org][org]). For multi-human steering Anthropic points
to **Claude Tag**: Claude in Slack channels on Team/Enterprise, where anyone in a channel gives it work and the whole
exchange is visible ([tag][tag]). Tag keeps memory per channel (not per person) plus workspace notes that public
channels can write and every channel reads; anyone in the channel can read and correct it ([tag-mem][tag-mem]). Tag
routines (schedules at most hourly, channel watches, single-PR subscriptions) are visible to and stoppable by anyone in
the channel and survive their creator leaving ([tag-routines][tag-routines]).

## UI surfaces

Classic: **Projects** in the left sidebar or claude.ai/projects, **+ New Project**, pin icon to add to the sidebar,
archive and delete via "..." ([manage][manage]). New: **Projects** item in claude.ai/code, the desktop Code tab and the
mobile apps (not CLI or IDE plugins) ([cp][cp]). The **Overview** pane groups threads as **Ready for review**,
**Waiting on you** (needs reply, approval, or failed), **Working**, **Landing** (queued to merge), **Idle** and
**Resolved** (by user, by Claude after the last step such as a merge, or after a week idle) ([cp][cp]). The side panel
button shows a dot when a thread waits on you; desktop notifies when Claude posts, a thread errors or needs input, not
while viewing the project, with per-project **Notifications** ([cp][cp]). Mobile: steer threads and answer questions
from the phone; tasks started on desktop show on mobile ([cp][cp], [unified][unified]). Research started on mobile uses
web search only, not connectors ([research][research]).

## Safety

Approval lives in the thread that asked, not the coordinator ([cp][cp]). Cloud threads ignore repo permission rules and
hooks, relying on auto mode and the user's approvals ([cp][cp]). Merge, force-push and CI changes are not gated by the
product; the docs' sample instructions add "Don't merge, force-push, or change CI configuration without asking me in
the thread" ([cp][cp]). Everything a scheduled task does appears as the user, using their GitHub identity and
connectors ([routines][routines]). Kill switches: thread **Stop**, project **Pause**/**Archive**, and the org
**Project coordinator** toggle, which makes projects read-only and skips scheduled runs but does not interrupt running
threads ([cp][cp]). Not available for HIPAA, ZDR, CMEK or some custom-retention orgs ([org][org]). Enterprise skill
uploads can be scanned and owners can require review before publishing ([skills][skills]).

## Pricing

Free: up to 5 projects, no project sharing, no Research; Pro $20/month ($17 annual); Max $100; Ultra $200; Team $25
standard / $125 premium per seat monthly; Enterprise $20/seat plus API-rate usage ([pricing][pricing]). Feature gates:
RAG on paid plans ([rag][rag]); sharing on Team/Enterprise ([share][share]); chat search on paid plans ([mem][mem]);
memory on all plans, owner-controlled on Team/Enterprise ([mem][mem]); Research on paid plans ([research][research]);
skills on all plans with code execution ([skills-use][skills-use]); new projects in beta on Pro/Max/Ultra (waitlist), Team
(default on from 17 December 2026 unless **Keep disabled**) and Enterprise (off until an Owner enables it, not on Lite
seats) ([org][org], [cp][cp]). Projects draw on plan usage; parallel threads, the coordinator and PR watchers all
consume it, visible per thread in **Project settings > Usage** ([cp][cp]).

## Notable ideas for Mainframe

- Status lanes, not a feed (UI surfaces): **Ready for review / Waiting on you / Working / Landing / Idle / Resolved**,
  with auto-resolve after a week idle, is a compact model for a coordinator's dashboard.
- Coordinator sees reports, not steps (Work flow): keeps the coordinator's context small; full detail stays in the
  thread. Pair with a direct per-thread input box so steering doesn't depend on routing.
- Soft limits are a trap to avoid copying blindly (Autonomy): "run at most two threads" saved as memory "isn't a hard
  cap". Mainframe should enforce fan-out and approval gates in code, as Synara does.
- Approval stays where it was asked (Autonomy, Safety): the coordinator cannot approve on the user's behalf, and a
  scheduled trigger's prompt "can't act as approval or consent". Worth adopting verbatim as a rule.
- File-based project memory with a `MEMORY.md` index (Memory): read at thread start, editable in settings, separate
  from repo `CLAUDE.md`. Maps directly onto Mainframe's agent setup; channel-scoped memory in Claude Tag is the shared
  variant for multiple humans.
- Pause vs Archive vs org toggle (Safety): three distinct stop levels with clearly different effects on running work,
  scheduled runs and PR watchers.

[what]: https://support.claude.com/en/articles/9517075-what-are-projects
[manage]: https://support.claude.com/en/articles/9519177-how-can-i-create-and-manage-projects
[share]: https://support.claude.com/en/articles/9519189-project-visibility-and-sharing
[rag]: https://support.claude.com/en/articles/11473015-retrieval-augmented-generation-rag-for-projects
[uploads]: https://support.claude.com/en/articles/8241126-what-kinds-of-documents-can-i-upload-to-claude
[mem]: https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context
[memio]: https://support.claude.com/en/articles/12123587-importing-and-exporting-your-memory-from-claude
[cp]: https://code.claude.com/docs/en/claude-projects
[org]: https://support.claude.com/en/articles/18672918
[blog]: https://claude.com/blog/projects-redesigned
[routines]: https://code.claude.com/docs/en/routines
[styles]: https://support.claude.com/en/articles/10181068-configure-and-use-styles
[skills]: https://support.claude.com/en/articles/13119606-provision-and-manage-skills-for-your-organization
[research]: https://support.claude.com/en/articles/11088861-use-research-on-claude
[unified]: https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude
[pricing]: https://claude.com/pricing
[news-projects]: https://www.anthropic.com/news/projects
[news-memory]: https://claude.com/blog/memory
[news]: https://www.anthropic.com/news/projects
[tag]: https://claude.com/docs/claude-tag/overview
[tag-mem]: https://claude.com/docs/claude-tag/users/memory
[tag-routines]: https://claude.com/docs/claude-tag/users/proactivity
[skills-use]: https://support.claude.com/en/articles/12512180-use-skills-in-claude
