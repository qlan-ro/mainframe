# Bots

Part of the [projects, teams, bots and artifacts design](OVERVIEW.md). Labels follow the overview.

James shares a Designer template with Olivia. She creates her own Designer on her Mac. James cannot see what she asks it. They can also use one shared Designer on Studio Server. When Olivia talks to that bot from her Mac, James can follow her session from his. Both clients connect to Studio Server.

## Product rules

**First release (confirmed).** Ask first and Manual delegation, and single handoffs and consults between bots. Automatic delegation, multi-bot threads and bot discussions ship later.

**Templates and bots (D33, confirmed).** A template describes a role, its instructions and skills. It has no sessions or memory. A bot has a persistent identity and a home worker. Creating one starts no model call.

**Choosing a worker (D57, confirmed).** In **Account and workers**, choose a default personal worker. Start with **This Mac**. A personal server is also available while signed out of Cloud. Set a different worker for the personal assistant here or for your coordinator and private specialists in **Project settings → Bots**. Your choice affects only you. A shared bot always runs on its project worker.

The [journey audit](JOURNEYS.md#evidence-and-limits) covers revision `135069c72`. In [revision `1696231d0`](https://github.com/qlan-ro/mainframe/blob/1696231d0eceb49e779435335c251aa5f734bcd9/design/canvas/proposals/projects-collab/logic/17-bot-homes.js), you can change a bot's worker until you send the first message. A greeting alone does not count. The coordinator and assistant follow the default until you choose an override or start talking. Creating a specialist saves the worker selected in New bot. Changing the default leaves existing conversations and their memory where they are. Moving a bot would be a separate action outside this prototype.

**Direct conversation (D55, confirmed).** Each bot has one ongoing direct conversation with you in a project. Clicking the bot reopens it, including after closing its tab or switching projects. The first message starts it. A coordinator consult gets a separate task transcript and never replaces your direct conversation. Saved bot memory can carry decisions across those tasks.

| What James chooses | Where it lives | What Olivia can see |
| --- | --- | --- |
| Share a template with the project | Project settings | Reviewed instructions, skills and project knowledge references. She can create her own bot. |
| Create a private bot | James's Mac or personal server | Nothing unless James explicitly shares a reviewed branch |
| Create a shared bot | A project worker such as Studio Server | With project and worker access, the bot's memory, working files and every session, including new messages |

**Project Home (D34, confirmed).** Each project starts with one coordinator template. Each member gets a private coordinator from it, with their own provider, model, memory and Home conversation. The coordinator is an ordinary bot with coordination instructions. The personal assistant is a private bot scoped to a person across projects.

**Longer work (default).** The coordinator and the personal assistant answer short questions, plan and track. Anything that takes more than a few minutes becomes a separate session, which they start with a brief and name to the member. The brief holds the member's own words, what they already decided and what done looks like, without guesses about the cause. The assistant picks each session's provider, model and effort: effort fits the task, independent work is spread over the available providers, and a review goes to another provider than the author's. With one provider, only model and effort vary. A session that splits its work gets the same rule in its brief. The session reports back to the conversation that started it. The assistant compares the result with the request and opens a picture before passing it on. It sends a missing part or a claim without its check back once, then reports what is still unproven. The brief asks the session to report each finished piece as ready the moment it is, not in a batch. The assistant hands it over at once, in a line or two, also while other sessions run. The coordinator merges it when the member allowed that. The last one brings one full report. In a project, a session runs the checks its change needs. Nobody waits for a slow full check or holds a shared slot while waiting. That check runs once for a group of finished work, or afterwards. When nothing is left to do in a session, the assistant archives it. Each subject keeps one session: a question about its work that its report doesn't answer, a wider scope, a correction or a next step goes back to it, in the member's words. The assistant starts another session only for a new subject, parallel work, a review by someone who didn't do the work, or when the earlier session can't be used. A second look goes back to the same reviewer. When a message could belong to two sessions, the assistant asks which. Asking why something is broken, or sending a screenshot of it, starts the fix. Any other question gets an answer, not a change. Merging, deleting for good, publishing, spending and writing to other people wait for the member's own yes, never a session's. A session that this conversation didn't start, such as one the member opened, doesn't report back to it. The assistant says so and reads the answer there when asked. The assistant shows the result in the form that fits: before and after pictures for a visible change, one ranked table for a review, a chart for numbers over time, and plain text for a short answer. These are the default instructions. A member who edited them keeps their own text.

**Coordinator changes (D14, under review in R14).** Editing or replacing the coordinator template starts a fresh Home conversation for every member. Only the old conversation is archived. The project overview stays in place. A branch is a separate session started from a reply. It stays in the sidebar. See [J05 and J08](JOURNEYS.md#local-projects-sessions-and-bots).

### Updating the coordinator

**R14 · Proposed amendment to D14.** Editing instructions keeps each member's existing Home. On sync, show one notice per revision with the author and **View changes**. The notice starts no model call. The active reply finishes with its original instructions. Apply the new instructions before the next request and show the revision actually used. An offline member keeps the last synced revision until reconnecting. Earlier branches and running consults keep theirs. Replacing the coordinator itself still starts a fresh Home under D14.

**Instruction settings (D48, confirmed).** Put **Project instructions** beside **Project folders** at the top of Project Settings. All members can read them. Owners can edit them, including in local projects while signed out. Keep **My instructions** under **Settings → Bots**. **My instructions** belong to that member's private coordinator on its worker. They can refine style or add preferences where the project leaves a choice. On conflict the project rule wins. Neither field grants access or changes approval settings. Never include a private preference in the project change notice, template or shared bot request. See J08 and J52.

[Claude Code](https://code.claude.com/docs/en/memory) separates project and personal instructions. Its startup behaviour does not establish that a running session can adopt edits. Verify the next provider request in [E6](INTERACTIONS.md#experiments) before promising an update. If applying a change requires a fresh provider session, explain that before continuing.

### Specialists

**Private specialists (confirmed).** A specialist without a project exists once and answers from any of its owner's chats, in its own folder. A private project specialist belongs to one member in one project. Sharing a reviewed template derived from either leaves the original bot private. Only project owners edit shared settings.

**Shared specialists (D35, confirmed).** A shared bot uses its project worker's provider account. Show who started each session. Other authorized members can read the whole session and follow it live. They select the bot to ask a question in their own ongoing conversation. They can still follow a teammate's session under **Sessions**. They cannot steer, approve or stop someone else's run by default. The project owner can stop any run. A sleeping worker makes its bot and history unavailable. Opening a client never starts a substitute bot.

**Revisions (default).** Each session keeps the revision it started with. Edits to the bot apply to new sessions. Under [the proposed template rule](INTERACTIONS.md#x23--one-template-two-private-bots), changing a specialist template leaves existing bots alone.

**Addressing a private bot (D58, confirmed).** In Home, select a private bot with @ and send a question. Send starts one consult on that bot's worker. There is no second approval in any mode and the request uses none of the automatic delegation allowance. Only the question and selected references travel. Tool permissions still apply. See J45 for a shared bot.

**Specialist delegation (confirmed).** Each member chooses when the coordinator can initiate work with a specialist.

- **Ask first** is the default. The coordinator proposes the work and waits for approval.
- **Manual** means the coordinator acts only on an explicit request from the member.
- **Automatic (later, D4 and D39)** stays off until the member sets an explicit spending allowance and names who pays. Within the allowance the coordinator delegates within the member's permissions. When the allowance runs out, Mainframe says so and shows which runs wait for approval.

In every mode, members can open a direct conversation with any specialist available to them.

**Mentioning a coordinator from Home (confirmed).** In Home, a member mentions a project's coordinator by project and name. The message and everything attached to it go to that coordinator's own conversation, as if typed there. Home keeps a line that opens it and shows when the answer is there. Nothing asks the member how to send it. The rest of the personal conversation stays private.

**Schedules.** A coordinator, for its own project, and a personal assistant, for any project, can propose an automation: one question that an agent answers on a schedule. They can also propose to change one, turn it on or off, or delete it. Each proposal is a card in the conversation, and nothing happens until the member confirms it there (confirmed). Every result comes back to that conversation, and the assistant presents it. When nothing is new, it says so in one short sentence (confirmed). A run can't propose anything itself. Other bots have no schedules. A watch that reacts to events needs an owner, an expiry and a limit first.

## Bots working with bots

Bots work together on a member's request. A private consult and a request visible to everyone using a shared bot have different audiences.

**No shared rooms (confirmed).** Shared chat rooms with people and bots stay out of scope. People discuss shared work in comments, and each can privately ask their own bots about it.

**Cross-worker requests (D31, confirmed).** A coordinator on a server can delegate an Xcode build to the member's Mac and receive the report in the original conversation. The child uses the Mac's checkout and account. The coordinator stays on its server. See [Delegate or move](workers.md#delegate-or-move).

**Private handoffs and consults (confirmed).** A bot hands work to another bot, or asks it one question as a private consult, through Mainframe's existing delegation. Each opens a separate session and never enters the other bot's ongoing conversations. The answer returns to the asking bot, credited to the bot that gave it. A handoff carries only the question and the references the requester selected, and the member can see exactly what it sent. No transcript, personal memory or earlier replies travel automatically. A private consult opens a fresh session with a private bot the requester can use in that project. A bot in another project needs the member to pick it. For bot-initiated work the recipient's delegation mode applies, and a bot message can't approve work. Every message shows its sender, its recipient and the person who asked.

**Several bots in one thread (after first release).** A member can bring several bots into their own private session. The coordinator moderates. Each answer shows its author, and the coordinator ends with a synthesis. Other members see the thread only if the member shares a branch of it.

**Discussions inside a request (after first release).** Bots discuss among themselves only while answering a member's request, within caps on rounds, depth and concurrency. There are no standing bot channels. Bots never start a conversation on their own and never create groups.

**Limits and stopping (default).** Each request allows two levels of delegation, four handoffs per turn and four concurrent tasks. A bot can send at most two follow-ups nobody asked for. These are trial values. The member can stop one participant or the whole request, and Stop reaches every child session.

### Shared requests and private work

**R13, proposed.** Show the bot's audience and worker beside its name in Chat and mentions. A private consult can target a private bot. Selecting a shared Designer from Home opens a review of a new request visible to members with project and worker access. Show the exact text, shared references and audience before sending, even in Manual mode. Cancel leaves no shared record. Return a link to the new session. Keep Home private.

Keep private files, unpublished drafts, restricted tracker data and personal memory out of shared bots. Offer the member's private bot for sensitive work. Shared working files already have an audience. Creating a private artifact draft from one does not hide the source. Publishing still requires a person. See [X23 and X24](INTERACTIONS.md#x23--one-template-two-private-bots) for the two-window checks.

### Design references

[Synara Mates](synara-bots.md) inspired named roles, handoffs and a recap. [OpenClaw](https://docs.openclaw.ai/concepts/memory) keeps durable memory in the agent workspace. Its [queue](https://docs.openclaw.ai/concepts/queue) allows parallel sessions. Mainframe makes the audience explicit when someone chooses between a private bot and the team's bot.

## How bots are implemented (proposed)

This is the working design. It follows the rules above and reuses Mainframe's existing chats, adapters and delegation instead of adding a bot runtime.

**Template.** Track identity, revision, owner, project scope, name, instructions, skills and permitted knowledge references. Review private references before sharing. A template carries no worker, provider login, bot memory or session history.

**Bot.** Track identity, owner or project, home worker, configuration revision and any source template revision. The worker holds the bot's memory, files and histories. Keep each shared bot separate from member workspaces and other bots. Provider credentials stay with the worker. A bot needs no always-running model process.

**Session.** Reuse Mainframe chats and adapters. Record the requester, bot and revision, worker, provider account, permissions and audience. Resolve access on each read and action. Resolve the direct conversation by member, project and bot. Different members and delegated tasks can use the same bot concurrently. Serialize competing turns in one conversation. For competing edits to files or saved decisions, see [X24](INTERACTIONS.md#x24--one-shared-bot-two-clients).

**Coordinator.** The project references a coordinator template. Resolve the member's private coordinator and its current Home session by project and member. Reuse the existing fork path for a branch with the same private bot. Under R14 record the effective instruction revision per Home turn. Keep the Home link stable through edits.

**Delegation.** Use `delegate_task` for private consults. Link the child to its parent, requester and intended bot. The child's destination follows the bot's home or the selected worker for a standalone job. Recheck access and audience on delivery. [X03 and X16](INTERACTIONS.md) cover revision selection and late replies.

## Bots in the interface

The existing proposal contains preset examples. Test these routes in the full prototype.

1. Under each project in the sidebar, put **Bots** above **Sessions** (D41). List the member's available bots for that project. Bots without a project have their own **No project** group. Show the worker, visibility and availability when the member opens a bot. Members find shared templates in **Project settings → Bots → Project templates**. Open a template and choose **Create bot** to choose a personal worker for the new bot.
2. In New bot, start from a template or enter instructions. Choose Private or Shared with project and an eligible home worker. Preselect the default personal worker for a private bot. If the project has no worker, offer Add project worker. Saving a template alone needs no worker.
3. Choose a project or **No project** from **New session**, then use **Run on** for ordinary sessions. Select **Projects → Northwind → Bots → Finch** to talk to Finch. Open a specific past transcript under **Northwind → Sessions**. A specialist opens your existing conversation or an empty composer on first use. Omit the **New chat** button. Selecting the coordinator opens Home. Show its fixed worker and audience. A disconnected bot stays unavailable. Preserve the unsent message.
4. In Home, address a private specialist as in [J03](JOURNEYS.md#j03--mention-a-specialist-in-the-coordinator-conversation). Show outgoing context, Open and Stop. Check the separate approval for a coordinator suggestion in J09. Test the separate shared request in [J45](JOURNEYS.md#templates-and-shared-bots).
5. In My Work, hand a question to a private project coordinator. Keep multi-bot participation and Automatic delegation labelled after first release.
