# Private project bots

These routes use the existing daemon authentication and success envelope. The path prefix is `/api/projects/{projectId}/bots`. All IDs are opaque and worker-local.

- GET on the prefix returns `BotDirectory`. Every existing project starts with a coordinator named Atlas. Looking up the directory starts no model call and creates no chat.
- POST on the prefix accepts `{name, instructions, adapterId, model?, skills?, delegation?, personal?}` and returns the created private `ProjectBot`. A specialist starts without a conversation. On a personal worker, `personal: true` shares the definition and delegation setting across the owner’s projects. Each project has a distinct bot ID, private chat and consult history. Resolve that ID in the linked project on the selected worker.
- GET on `/skills?adapterId=…` returns the skill names and descriptions the chosen provider offers in this project. Creation validates the names on the selected worker. The specialist receives the names in its instructions. Selecting a skill grants no extra permissions.
- PUT on `/{botId}/settings` accepts `{previous: {instructions, delegation}, instructions, delegation}`. A concurrent edit returns 409. Editing a personal specialist updates the definition for all its projects on that worker. The next turn uses the new settings in the existing conversation.
- PUT on `/instructions` accepts `{revision, projectInstructions, myInstructions}` and returns the updated directory. Reject a stale revision with 409. This is the single-user worker. Cloud project ownership checks are required before exposing writes outside that scope.
- POST on `/{botId}/conversation` accepts `{adapterId?, model?}` for first use and returns the standard `Chat`. Concurrent requests must resolve to one chat. Opening never submits a prompt. Respect the configured provider and permission defaults. The user's ordinary send goes through the normal ACP runtime.
- POST on `/{botId}/consult` accepts `{homeChatId, requestId, question, draft?, fileReference?}` for a private specialist. A draft belongs to this project and worker. Its exact revision must still exist. Return `{chatId}` after initiating one normal provider turn in a separate chat. Retries with the same request ID must not run twice. A different question under the same ID conflicts. No private Home history is passed. The coordinator client follows this chat for results. Ordinary tool permission requests still apply.

```ts
interface BotDirectory {
  revision: number
  projectInstructions: string
  myInstructions: string
  bots: ProjectBot[]
}
interface ProjectBot {
  id: string
  name: string
  coordinator: boolean
  instructions: string
  skills: string[]
  delegation: 'ask' | 'manual'
  adapterId: string | null
  model: string | null
  chatId: string | null
  shared: boolean
}
```

Project instructions and the bot's own instructions apply to actual turns. My instructions apply to the user's coordinator only. Never copy provider secrets, unrelated transcripts or memory into consults. Only a selected bot with an explicit request initiates a direct consult. Sending text that happens to contain a name is ordinary chat.

## Personal assistant

GET /api/my-work returns the private assistant directory on a personal worker. POST /api/my-work/{id}/conversation returns the sole live assistant chat, scoped to a scratch directory. A project bot cannot be used on this route. Ordinary scratch chats never display Today. The account on this computer owns Today and personal memory. A Cloud project has no access to either.

## Asking a specialist

An explicit mention in Home sends the typed question once. A shared bot chip identifies the audience before Send. Give the worker only the question and a request ID for this consult. Exclude attachments, quotes, private drafts, memories and earlier messages. A grant change or unavailable worker leaves the text unsent. Save only IDs on this device to reopen the request from the same Home and membership.

A coordinator proposing work uses `handoff_propose` with a specialist and question. A proposal runs nothing. Manual specialists reject proposals. An approved request uses the existing consult route with a stable request ID. A declined request stays declined. Switching to Manual blocks approval of pending requests. Decline the proposal or ask directly. A retry of an already approved request keeps its original approval. Provider permission checks apply to every path.

## Queued prompts

The worker holds private turn instructions in memory until delivery. A restart can leave the queued text and attachments without those instructions. Desktop and Pocket show `delivery: "context-lost"` and offer Copy and Remove. Copy leaves the original in place. Review the copy and remove the original before sending again. If the provider might already have received the message, `unconfirmed` takes precedence.

A one-use file cannot wait in the queue or go to a shared conversation. If a prompt needs private context or a file and the worker cannot read its instructions, the prompt stays unsent.

A command the provider runs itself, such as `/compact`, goes out without instructions or context, because the provider only recognizes a command at the start of the message. Shared bots keep their instructions in front of every message.
