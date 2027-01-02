# Private project bots

These routes use the existing daemon authentication and success envelope. The path prefix is `/api/projects/{projectId}/bots`. The project ID `mainframe-no-project` stands for the person's [bots without a project](#bots-without-a-project). All IDs are opaque and worker-local.

- GET on the prefix returns `BotDirectory`. Every existing project starts with a coordinator named Coordinator. Looking up the directory starts no model call and creates no chat.
- POST on the prefix accepts `{name, instructions, adapterId, model?, skills?, delegation?, face?}` and returns the created private `ProjectBot`. A specialist starts without a conversation. Its name must be free among the project's bots and the bots without a project.
- GET on `/skills?adapterId=…` returns the skill names and descriptions the chosen provider offers in this project. Creation validates the names on the selected worker. The specialist receives the names in its instructions. Selecting a skill grants no extra permissions.
- PUT on `/{botId}` accepts `{previous, next}`, each `{name, instructions, skills, memory}`, and returns the saved `ProjectBot`. If any stored value differs from `previous`, nothing is saved and it returns 409. Only skills added by the edit are checked against the provider. The coordinator takes its instructions from the project and its name from a replacement, so changing either here returns 400. A new name follows the rules of a new bot: a taken one returns 409. The bot's own conversation takes the new name too, unless the person named it. Memory is refused on a project worker, which other people use. The next turn uses the new settings in the existing conversation.
- DELETE on `/{botId}` marks a specialist removed and returns it. Removing it again returns the same bot. Its waiting proposals are declined, also approved ones that never started, its name is free again, and the coordinator returns 400, because it is replaced instead. Its conversations and consults stay readable. Every message, steer or new question to them is refused. A turn that is already running finishes. Messages still in the queue pause there, so the person can copy or remove them.
- PUT on `/{botId}/face` accepts `{face}` and returns the bot with its new [face](#faces). It takes effect at once, apart from the other settings, and the last one sent stays. A removed bot returns 409.
- PUT on `/delegation` accepts `{previous, next}` and returns the coordinator, which holds the project's one setting. A stale `previous` returns 409. A specialist's own `delegation` has no effect.
- POST on `/coordinator` accepts `{previousId, name, adapterId?, model?, cloudRevision?}`. It archives the old coordinator's conversation, opens a new one and returns the new coordinator with its `chatId`. Project instructions, My instructions and delegation stay. The old coordinator's memory stays with it. A repeated request returns the same coordinator. If another replacement came first, it returns 409.
- PUT on `/instructions` accepts `{revision, projectInstructions, myInstructions}` and returns the updated directory. Reject a stale revision with 409. This is the single-user worker. Cloud project ownership checks are required before exposing writes outside that scope.
- POST on `/{botId}/conversation` accepts `{adapterId?, model?}` for first use and returns the standard `Chat`. Concurrent requests must resolve to one chat. Opening never submits a prompt. Respect the configured provider and permission defaults. The user's ordinary send goes through the normal ACP runtime.
- POST on `/{botId}/consult` accepts `{homeChatId, requestId, messageId?, question, draft?, fileReference?, attachments?, projectInstructions?, projectKnowledge?}` for a private specialist of this project or one without a project. In a shared project `projectInstructions` holds the [team instructions](CLOUD.md#instructions-and-knowledge). Approving a proposal takes the same two fields, which [Project context with a question](#project-context-with-a-question) describes. `homeChatId` is any of the user's open, saved chats in this project. Another project's chat, or a temporary, archived, moved or removed bot's chat, returns 409. `messageId` names the message the answer belongs under. GET on `/consults?homeChatId=…` returns it, also after that chat is archived. A draft belongs to this project and worker. Its exact revision must still exist. Return `{chatId}` after initiating one normal provider turn in a separate chat. Retries with the same request ID must not run twice. A different question under the same ID conflicts. No private Home history is passed. A project's specialist works in the folders of the chat that asked, its worktree included, and a chat whose folder is gone returns 409. A bot without a project works in its own folder. Both always work in the mode that asks before a change. `attachments` are uploads as in `POST /api/chats/:id/attachments` and go along with the question. While the bot waits for an answer, the asking chat has `delegatedWaiting: true` and shows the request. The answering `Chat` carries `askedByChatId`, the chat that asked, while that chat is not deleted. A question from another worker names this worker’s Home there. Only the asking device knows the original session.

```ts
interface BotDirectory {
  revision: number
  projectInstructions: string
  myInstructions: string
  bots: ProjectBot[]
  removed: ProjectBot[]
  coordinatorRevision: number
}
interface ProjectBot {
  id: string
  projectId: string
  name: string
  coordinator: boolean
  face: 'pip' | 'nova' | 'milo' | 'dash' | 'sunny'
  instructions: string
  skills: string[]
  delegation: 'ask' | 'manual'
  adapterId: string | null
  model: string | null
  chatId: string | null
  shared: boolean
  memory: string
  removedAt: string | null
}
```

## Faces

Every bot has one of five faces, in blue (`pip`), red (`nova`), green (`milo`), purple (`dash`) or orange (`sunny`). The names are for code only and never shown. The drawings are in `packages/client-core/src/projects/bot-faces.ts`, and `BotFace` draws them on the desktop and on the phone.

The worker gives a bot its face when it makes it:

- A project's bot gets the face used least among the active bots of that project, its coordinator included. The bots without a project count as one such group, with the personal assistant.
- A coordinator gets the one used least among the other projects' coordinators. A replacement is a new bot, so it can have another face than the one before it.
- The personal assistant is `sunny`.
- A tie goes to the first in the order above.

The face stays until its person picks another in the bot's settings. It also stays when a bot without a chat moves to another worker: the app reads it from the old worker and sends it as `face` with the new bot. A bot made without `face` gets one by the rules above, and an unknown one returns 400. A removed bot keeps its face, which no longer counts.

A shared bot has no stored face, because Cloud holds its definition. Each app works one out from the bot's ID, so it is the same on every device, and its settings offer no picker.

The face travels with the bot's name, so consults and proposals carry it too. Where an app doesn't know it yet, as with a bot on a worker it hasn't reached, its place stays empty. The desktop sidebar, where a face stands alone, works one out from the bot’s ID instead.

The face stands beside the bot's name, so screen readers get only the name. In the desktop sidebar the face stands alone. There it is a button named after the bot and what goes on in its chat, such as “Finch, unread”.

## Replacing the coordinator of a shared project

Cloud's `coordinatorName` and `coordinatorRevision` reach every member. The owner publishes the name first, then sends the same name to their worker with the revision Cloud returned as `cloudRevision`. When a member's client reads a Cloud revision above 0 that differs from the directory's `coordinatorRevision`, it sends the same request to that member's worker. The worker applies each revision once, so two devices can't replace the coordinator twice, and a replacement that keeps the name still starts a new conversation.

Project instructions and the bot's own instructions, skills and memory apply to its own turns, consults included. In a project shared through Cloud, the current Cloud instructions replace the worker's own for the turn. No other bot's turn carries its memory. My instructions apply to the user's coordinator only. Never copy provider secrets, unrelated transcripts or memory into consults. Only a selected bot with an explicit request initiates a direct consult. Sending text that happens to contain a name is ordinary chat.

## Project context with a question

A turn in an open conversation carries its context in `turnContext`. A consult and an approved proposal start a chat of their own, so their requests carry `projectInstructions` and `projectKnowledge` themselves. The desktop and the phone read both from Cloud just before they send. The desktop adds the notes this person keeps for the project on that device. In a shared project `projectInstructions` is always there, as an empty string when the team has none, so the worker's stored ones don't apply. If Cloud can't be read, nothing is sent. The worker uses both for that turn and never stores them. Together they may hold 32 KB, and the instructions 20,000 characters. There is no field for a memory, and later turns in that chat ignore any memory they receive.

`turnContext.spoken: true` goes with a message the person spoke to live or exact voice, not with dictated text they send themselves. The agent then reads that names may be misheard and that the answer is read aloud. The transcript and the session's name keep the words only. A queued message that lost only this after a restart still goes out. Voice with a shared bot goes through Cloud and doesn't carry it.

Project memory and Home memory stay on the computer they were written on. They go along with turns there and on the person's own servers, never to a project worker. The person's notes for a project do go to a project worker. A temporary chat, an automation run, a delegated task and a shared bot's conversation get none of this, not even the team instructions.

## Where the coordinator's settings are

Each worker keeps its own My instructions and delegation, and the coordinator reads those of the worker it runs on. When that is another worker, the settings page says so and opens the coordinator there instead of saving values it would never read.

## Shared bots

A shared bot's definition lives in Cloud, so these routes don't edit it. The project owner changes or removes it through [Cloud](CLOUD.md#creating-editing-and-removing-a-shared-bot), with the same rules as a private bot: a stale edit returns 409, the next turn uses the new settings in the existing conversation, and a removed bot's conversations stay readable but take no message.

`GET /shared-bot/sessions/{id}` on the bot's worker returns the conversation as text rows, `{role, text, complete}`. The reply being written is one of them, with `complete: false`, so a reader who polls sees it grow. A question whose run was stopped carries `stopped: true`, also after the worker restarts if the provider recorded the stop. The desktop shows the person's own conversations beside the project's sessions. One that waits for their answer is also listed on Home. All of this comes from the bot's worker, and Cloud learns none of it.

A shared bot's agent stays inside its own conversation. Of the `mainframe` MCP tools it gets only `capabilities`, `html_render`, `artifact_create`, `artifact_read` and `artifact_update`. Every other tool is neither listed for it nor accepted from it, and a new tool stays closed until it is added to that list. All conversations of a shared bot are chats in one local project on its worker, so a tool that reaches other chats would let one member read, write into or stop another member's conversation. A chat it started would ask permission questions nobody could answer. The draft tools reach any draft an agent or person made in that local project, but only by its ID. Private bots keep all the tools except `chat_move_propose`. Only a coordinator and the personal assistant also get `result_show`, which shows a result as pictures, a table or a chart, and only in their own direct conversation. A specialist, a consult or a handoff doesn't get it, because whoever asked receives only the text of the answer. The guidance each agent gets about these tools names only the ones it has.

## Bots without a project

A bot belongs to one project or to none. One without a project exists once on its worker: one bot, one direct chat and one memory, whichever screen opens it. Any of the person's chats on that worker can ask it, in a project or outside one, and a coordinator can propose it. A project lists it as a guest only where a bot is asked. The project's settings, sidebar group and overview leave it out. On the desktop its face stands above the projects, in one row with those of the person's other workers. On the phone it stays under **No project**. Settings opens from the menu in its chat.

It always works in its own private folder, also when a project's chat asks. It never runs in the folder or worktree of the chat that asked. All its chats share that one folder, so a file it saves while answering one project can show up in its answer to another. The question brings that chat's context as text and attachments:

- the typed text, quotes, notes, files and references
- the project's instructions and knowledge
- the project's name and the folder the asking chat works in, unless that chat is the personal assistant's

The bot can open files there by their full path. It asks before it changes one, and Claude also asks before it reads outside the bot's folder. The answer appears in the chat that asked. A question still goes out when the asking chat's folder is gone. Later messages in the answering chat follow the asking project's instructions and knowledge too, read from Cloud each time when the project is shared. An answer to a question from another worker is the exception: later messages there don't.

The routes are the ones above, with `mainframe-no-project` as the project. `homeChatId` in a consult can be a chat of any project, and the request then goes to that project's path. On a project worker these routes return 404, because other people use that worker.

The desktop also offers the bots without a project on the person's other workers. They need no linked project there.

## Personal assistant

GET on `/api/projects/mainframe-no-project/bots` lists the personal assistant as the coordinator, next to the bots without a project. POST on its `/conversation` returns the sole live assistant chat, scoped to a scratch directory. Ordinary scratch chats never display Today. The account on this computer owns Today and personal memory. Anything written before the first sign-in moves to that account, unless the account already has its own. A sign-in that ends by itself leaves them in place. Signing out puts them away until the same account returns. A Cloud project has no access to either.

Home's @ list names each project's coordinator once, by project and name, such as `larder-web Coordinator`. Send puts the message in that coordinator's own conversation as if it were typed there, and creates the conversation if the project has none. Attachments, quotes, notes, tasks and references go along. The mention and the rest of Home's conversation don't. In a shared project the turn carries the team instructions and knowledge like any other turn there. A busy coordinator gets the message after its turn, or during it when the person's Enter setting is to steer.

Home shows one line where the message was sent, "Sent to larder-web / Coordinator", which opens that conversation and gets an unread dot when the answer is there. The answer isn't copied into Home. The device keeps the line, so it survives a restart. If the message can't be sent, for example because the coordinator works on another worker, Home says why and the draft stays. If the person has left Home by then, a toast says why.

## Asking a specialist

An explicit mention in Home sends the typed question once. A shared bot chip identifies the audience before Send. Give the worker only the question, the project rules and a request ID for this consult. A private bot on this worker also gets the quotes, notes, files and references in the message box. For a shared bot or one on another worker exclude them, and always exclude private drafts nobody attached, memories and earlier messages. A grant change or unavailable worker leaves the text unsent. Save only IDs on this device to reopen the request from the same Home and membership.

A message box that is reopened keeps its bot only while the bot's ID, name, audience, worker and project all still match. Otherwise nothing is sent until the person removes the mention or chooses again. Never send it to the coordinator instead.

A consult can take one private draft from this project and worker. The list leaves out every draft with a published base, because even its title could disclose shared work after access ended. The worker checks the draft again when the question arrives.

When a Home on another worker asks a bot on This Mac for a build, the desktop compares both checkouts first. The same clean commit sends at once, whatever the branches are called. Any difference waits for the person to choose the Mac's checkout. Other questions, also ones about build scripts, send without that check.

A coordinator and the personal assistant propose automations with `automation_propose`, and list them with `automation_list`. The person confirms on a card in the conversation, and each run's result comes back there. See [the tools](../specs/2026-10-06-mcp-orchestration-server.md#automations-of-an-assistant). A waiting proposal also sets `decisionWaiting` and is pushed.

A coordinator, the personal assistant and private specialists archive finished sessions with `chat_archive`. See [what can go and what stays](../specs/2026-10-06-mcp-orchestration-server.md#archiving-finished-sessions).

A coordinator proposing work uses `handoff_propose` with a specialist and question. A proposal runs nothing. While one is open, or a move an agent suggested, the chat carries `decisionWaiting: true`. A new one is pushed to paired phones like a permission request. A proposal reaches only the bots on the Home's own worker. On a personal worker the app adds the person's private bots on other workers, each with its worker's name, to the coordinator's context, so the coordinator can tell the person to ask them with @. While the project's delegation is Manual, every proposal is rejected. An approved request uses the existing consult route with a stable request ID. A declined request stays declined. Switching to Manual blocks approval of pending requests. Decline the proposal or ask directly. A retry of an already approved request keeps its original approval. An approved request that never started can still be declined. An approval may carry the `messageId` its answer belongs under. Provider permission checks apply to every path.

### A specialist on another worker

The coordinator can also propose a private specialist on another of the person's workers. Workers never talk to each other, so the app connects them.

1. A message to the coordinator carries `turnContext.remoteSpecialists`: `{workerId, workerName, projectId, botId, name}` for each bot this app could `@mention` there. A bot without a project has `mainframe-no-project` as its `projectId`. The worker keeps the last list for that conversation and puts the names and workers in the coordinator's instructions. A message without the field changes nothing, so writing from the phone keeps the desktop's list. The app names the bots it last read on each worker, also while that worker is offline. It leaves the field out on a project worker, and while This Mac hasn't answered for a project linked to it.
2. `handoff_propose` takes a name and, when two workers have a bot of that name, `worker`. A bot on the coordinator's own worker comes first. The proposal keeps the bot's worker in `elsewhere`.
3. To approve, the app checks the bot on its own worker and opens the Home there. If that worker is offline, the bot is gone or this device has no link to that project, nothing is recorded and the proposal keeps waiting.
4. `POST /handoffs/{id}/approve` with `remoteHomeChatId` records the approval. It starts nothing. The first approval's Home and `messageId` stay, so every try sends the same request.
5. The app sends the consult there under the request ID `handoff:{id}` and reports its chat with `POST /handoffs/{id}/started`. Another window, a lost answer or a restart in between finds the same run.

An approved question that didn't report a chat may already be running. The app looks for `requestId` in the consults of that Home before it declines, and sends `neverStarted: true` only when it isn't there. Without that, the worker returns 409. A start reported after a decline wins, because the question did run.

The bot reads the project's instructions and knowledge like any other consult, and no memory. Worker IDs are the ones this app uses, so another device shows the proposal but asks the person to approve it where they wrote.

Agents can't get around this through the bot's own conversation. `chat_send` and `chat_interrupt` refuse every bot conversation, whichever agent calls them and also when it is the bot's own: direct chats, consults, handoffs and shared bot conversations. The refusal names `handoff_propose` and asking the user. [External MCP clients](../guides/external-mcp.md) get the same refusal, also for `chat_configure` and `chat_answer`. A message held for a busy chat is checked again before delivery. If the chat has become a bot's conversation, the message is dropped and its sender is told why. The result of a delegated task still reaches a bot that started it, and what the person types is unaffected.

## Queued prompts

The worker holds private turn instructions in memory until delivery. A restart can leave the queued text and attachments without those instructions. Desktop and Pocket show `delivery: "context-lost"` and offer Copy and Remove. Copy leaves the original in place. Review the copy and remove the original before sending again. If the provider might already have received the message, `unconfirmed` takes precedence.

A file reference gives one turn on another worker one named text file. The worker, and on a project worker the grant, are checked right before it leaves. A one-use file cannot wait in the queue or go to a shared conversation. If a prompt needs private context or a file and the worker cannot read its instructions, the prompt stays unsent.

A command the provider runs itself, such as `/compact`, goes out without instructions or context, because the provider only recognizes a command at the start of the message. Shared bots keep their instructions in front of every message.
