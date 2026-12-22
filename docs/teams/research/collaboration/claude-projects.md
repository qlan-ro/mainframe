# Claude Projects: teams, collaboration, projects, artifacts and remote workers

Projects in claude.ai, Anthropic's closed-source assistant. **Classic projects** group chats with shared instructions,
knowledge and memory, and can be shared on Team and Enterprise. **New projects** (public beta) are one coordinator
conversation that runs parallel Claude Code threads in cloud sandboxes, and belong to one user. Hosted by Anthropic,
with optional self-hosted runners. No repo; sources are Anthropic docs. Round 1: [../claude-projects.md](../claude-projects.md).

## Teams, spaces and workspaces

- **Unit: the claude.ai organization.** Team and Enterprise plans have roles (Owner, Admin, User) and, on Enterprise,
  custom roles and groups ([cloud environments][env], [projects][cp], [sharing][share]).
- **Classic project sharing** (Team and Enterprise): visibility "Everyone at [your organization]" or "Only people
  invited"; members get **Can view** (contents, knowledge, instructions, can chat) or **Can edit** (instructions,
  knowledge, members). Enterprise can share with groups; access follows group membership within about five minutes
  ([sharing][share]).
- **Owners can turn sharing off** org-wide or per role; then public projects become private "and stay that way even if
  sharing is re-enabled" ([sharing][share]).
- **New projects are personal**: "A project belongs to one user. You can't share a project with another user"
  ([projects][cp]). An Owner turns them on for the org with three settings in order: **Cloud sessions**, **Chat and
  Cowork unified**, **Project coordinator** ([projects][cp]).
- **Multi-person steering** is a separate product: Claude Tag in Slack, where "anyone in a channel can give it work,
  everyone in the channel sees and steers it" using connections an admin set up for that channel ([projects][cp]).
- Sign-in: claude.ai account. Optional **Trusted Devices** for Remote Control enrol a device key with biometric checks
  ([remote control][rc]).

## Collaborative work

- **Chats in a shared classic project stay private.** Sharing one makes a snapshot link; **Update** adds newer
  messages; switching to Private disables the link ([sharing][share]).
- **Sharing a Claude Code session** (cloud or Remote Control): **Team** link on Team and Enterprise, **Public** link on
  Pro, Max and Ultra. Recipients read the whole conversation, tool calls and results, including credentials that
  appeared, "and messages added to the session after you shared, until you stop sharing". Team recipients need access
  to the session's private repositories. Owners can turn **Share cloud sessions** off ([share sessions][shares]).
  Viewers steering or forking a shared session: not documented.
- **Same user, many devices.** A Remote Control session syncs across terminal, browser and phone; any device can send
  messages; a browser can **Fork** it into a new session ([remote control][rc]). Project threads can be steered from
  mobile ([projects][cp]).
- **Notifications**: the desktop app notifies when the coordinator posts, a thread errors or needs input; the Overview
  side-panel button shows a dot ([projects][cp]). Mobile push for Remote Control ([remote control][rc]).
- **Hand-off**: **Continue in project** or **Move to project** brings a cloud session or chat into a project; threads
  can't move between projects ([projects][cp]). `/teleport` pulls a cloud session into the terminal ([remote control][rc]).
- **Conflicts**: parallel threads work on separate branches, so overlap shows up as merge conflicts ([projects][cp]).
- Comments on chats or threads, presence, assignment between people: not documented.

## Projects

- **New project** = the project conversation (coordinator) + threads (each a full session with its own context
  window, branch and PR) + the **Overview** pane ([projects][cp]).
- **Standing context**: project memory (files with a `MEMORY.md` index read at thread start), project instructions
  (up to 16,000 characters), repositories, uploaded files under `/mnt/project-files`, and a cloud environment
  ([projects][cp]).
- **Repositories are optional.** "A project doesn't need a repository at all"; threads deliver files to the
  **Context** tab. A thread can add a repository to itself only ([projects][cp]).
- **Settings** live in claude.ai, not `settings.json`: name, goal, coordinator and thread models, instructions,
  repositories, environment, usage, memory, auto-continue at limit reset, Pause ([projects][cp]).
- **Overview** groups threads as Ready for review, Waiting on you, Working, Landing, Idle and Resolved, plus
  **Context** and **Scheduled tasks** tabs ([projects][cp]).
- **Lifecycle**: Pause, Archive, Delete; delete keeps pushed branches and PRs ([projects][cp]).
- **Classic project** = chats, knowledge, instructions and its own memory; can upgrade to a new project, which copies
  instructions, files and memory and writes `UPGRADE-NOTES.md`; shared projects can't be upgraded ([projects][cp]).
- Worktrees: cloud threads don't need them; local threads can use `--spawn worktree` ([projects][cp]).

## Artifacts

- **Thread outputs**: "Files a thread produced are also in the project's **Context** tab"; full results stay in the
  thread ([projects][cp]).
- **claude.ai artifacts**: docs, slides, designs, data, sheets, whiteboards, motion and small apps beside the chat.
  Exports to Word, PDF, Markdown, Google Docs, PowerPoint and others. The in-artifact editor saves a version per edit
  with **Undo** ([artifacts][art]).
- **Sharing**: private by default. Specific people (Viewer, Commenter, Contributor, Editor), "Anyone at [your
  organization]" on Team and Enterprise, or "Anyone with the link". Owners control external sharing and can stop
  sharing or delete artifacts after a creator leaves ([share artifacts][shareart]).
- **Storage**: artifacts can keep personal storage (each person's entries separate) or shared storage (everyone sees
  the same data); AI-powered artifacts bill each user's own plan ([artifacts][art]).
- **Classic projects**: a legacy artifact made in a project needs viewers to have access to that project
  ([share artifacts][shareart]).
- A draft and published version model: not documented in the sharing article ([share artifacts][shareart]).

## Remote workers and shared cloud

- **Cloud threads** run in Anthropic-hosted sandboxes; each clones its repositories and works on its own branch. The
  sandbox pauses between turns; if it can't resume, the thread restarts from a fresh clone and uncommitted work can
  be lost ([projects][cp]).
- **Cloud environments** set network access, environment variables, network secrets and a setup script. Personal by
  default; an Owner can create **organization-shared environments**, set the org default, and turn personal
  environments off to enforce limits ([cloud environments][env]).
- **Self-hosted environments** (Team and Enterprise beta): an Owner creates an environment in admin settings; runners
  on the org's hosts register with a shared environment key, poll `api.anthropic.com` and run sessions. "Anthropic
  never connects into your network." A runner locks to one owner at a time. Checkouts and files stay on org machines;
  transcripts go to Anthropic ([self-hosted][sh]).
- **Threads on your own computer** use Remote Control: the desktop app or `claude remote-control` in a folder;
  requires Claude Code v2.1.302+, and on Team/Enterprise an Owner must enable Remote Control. Such a thread uses local
  tools, hooks and permissions, starts without project memory, and pauses while the computer sleeps ([projects][cp]).
- **Remote Control transport**: "outbound HTTPS requests only"; the local session registers with the Anthropic API and
  polls; the server routes messages between devices. The transcript is stored on Anthropic servers while connected;
  execution stays local ([remote control][rc]).
- **Who can use what**: personal projects and environments; org-shared environments and self-hosted runner pools
  for the whole organization ([cloud environments][env], [self-hosted][sh]). Shared project workers: not documented.
- **Billing**: projects draw on the user's plan (threads, coordinator, PR watchers); self-hosted sessions use the
  org's Claude Code usage the same way ([projects][cp], [self-hosted][sh]).

## Upstream docs copied

None: closed source. Anthropic docs and help articles carry no licence that allows copying; linked above.

[cp]: https://code.claude.com/docs/en/claude-projects
[share]: https://support.claude.com/en/articles/9519189-project-visibility-and-sharing
[shares]: https://code.claude.com/docs/en/share-sessions
[env]: https://code.claude.com/docs/en/cloud-environments
[sh]: https://code.claude.com/docs/en/self-hosted-environments
[rc]: https://code.claude.com/docs/en/remote-control
[art]: https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them
[shareart]: https://support.claude.com/en/articles/9547008-share-artifacts
