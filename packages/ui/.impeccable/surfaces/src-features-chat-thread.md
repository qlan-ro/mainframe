---
version: 1
slug: 'src-features-chat-thread'
primary_target: 'src/features/chat/thread'
related_targets:
  [
    'src/features/chat/messages/turn',
    'src/features/chat/tools',
    'src/features/chat/links',
    'src/features/chat/view-model/turn',
  ]
---

# Transcript

Give the reader one record per finished turn, with the answer visible and the work available on demand. Use the same message rows in both scrollers and in child transcripts.

## Restoring a chat

On desktop, show the restored chat with the normal transcript renderer from its first frame. Keep the startup cover until the transcript is positioned at the latest message or the restore times out.

## Turns and work

- Use daemon turn stamps and `partState` in `build-turns.ts`. Preserve the same outcome across paging and reconnects. A missing end is unknown. Show Stopped only with cancellation or task evidence. Ignore assistant-ui placeholders.
- A turn ends when its model stops. Background work can outlive it. Keep child status in Activity and the composer strip. Attach late completion, failure or stop to the launching step. A notification during a run leaves the current turn intact. Show the next turn's trigger without exposing a hidden prompt as the user's words.
- While running, show one progress indicator only when no text or visible step shows progress. Show Thinking immediately on send and after a quiet second between steps. Its clock keeps counting when the chat is left and opened again. Distinguish requests, stopping, compacting and reconnects. Count waited-on work only when its live rows are absent.
- A running turn groups its calls into one summary row by default, on desktop and phone, and the row opens on demand. With Show steps while a turn runs enabled, the plain list delays grouping until completion. The phone's Settings switch sets this in its transcript. Respect the finished-work preference. Defer folding under a reader who scrolled up. Previously finished turns can arrive folded.
- Group consecutive calls across message boundaries where no content intervenes. Keep the reader's disclosure choice across prepends. Show the live target with the clock of the step that runs now, not of the group, after any failure count. Then show a short past-tense summary by category. Fold a long tail into the number of calls it holds (“7 more calls”). Count failures and denials separately, on repeated calls too. Denied calls show why they never ran, without a proposed change or output. Pause the step during approval. The request card speaks for it.
- Only auto-open a final failed step after the turn ends, with no later success or recovery. A command that runs tests goes by the totals it printed (Vitest, Jest, pytest, Cargo, Go, Swift), also when it says exit 0: its receipt is “2 of 128 failed” or “128 passed”, and a run with failed tests counts as a failed step until the same tests pass. Say nothing when the output leaves a doubt. On the plain list, the chat's last turn then keeps its steps open instead of folding, also when the chat is opened again. It folds once the next turn starts, and a turn that has folded never reopens by itself. The last turn of a jump window folds. Honour manual choices. Keep answered questions outside the fold, showing selected options, typed answers and skipped questions.
- A steered message the agent has not read after a second says “Not read yet. The agent reads it when this step ends.” in 12 px muted text under its bubble, with a blue Take back. The line goes when the agent reads the message. Take back removes it and puts its text and files in the message box, below the draft, on the phone too. Codex takes nothing back, so its line has no button. A message from another agent has no line.
- A middle click on a web link opens it in the system browser. The chat stays open.
- If a message cannot be displayed, mark its place and keep the rest of the conversation usable. Try again when the message content changes.
- In Unattended a question card has a line above its buttons: “No answer by 14:14: it goes on with the recommended one.”, or “the agent decides itself” without a recommendation, with a blue “Wait for me” that removes the line and the clock. Beginning to answer does the same: a pick or a typed letter, or an answer kept from before. Permissions, plans and other programs’ forms never have it.
- Questions that went on alone are listed in one “Decided without you” card after the last message: the question muted, the answer in medium weight. Change shows on hover and focus, always on touch, and opens the offered answers and “Other” in the row. Sending one removes its row and tells the agent. The card goes when the person writes to the chat.
- User-sent steers stay in the current turn after reload. Queued rows stay in the composer. A failed send moves to the composer, with Send now, Edit and Remove. Where the composer holds no such row, the bubble stays with Retry.
- A refused send says Failed to send. A send whose reply was lost says Not confirmed and warns that it may already be in the conversation. Neither is ever resent automatically, and a retry reuses the send’s key and uploads. A prompt that Stop or a closed session took back returns to the composer with the daemon's latest copy and leaves no bubble.
- Show provider and Stop notices, including a sub-agent's, as toasts once per window. A Stop that fails returns the turn to running so Stop can be pressed again.
- The degraded card's last button says Archive, in normal colour, and archives the session with its worktree kept. On a temporary session or a side chat it says Discard, in red, and deletes it. Removing a worktree goes through the archive dialog or the branch menu, which say what would be lost.
- Agent prompts use the user bubble with sender and robot icon. Distinguish launch from send or task. Show dropped messages as delivery notices that name the chat, never its id, with the lost text, Send it yourself and Copy text.
- Keep worktree moves, questions, plans, failures and running monitors visible. Group three consecutive routine pills under one line. Opened, they are left-aligned rows. Name a removed schedule when its creation is loaded. Fold completed skills, removed schedules and finished monitors into work. A monitor that fails after its call returned stays visible as failed. Reserve 22 px plus spacing for compaction and provider switches. Put timestamps in hover footers.
- A request with a stored credential names the address, the credential and what the service said: “answered”, or red with “refused, 401”. Once the agent has stopped, a card above the message box offers “Replace key…” for a 401. The new value goes into the approval window, the pill “You replaced “Name”” follows, and the agent tries once more. The card goes once the key was changed after the refusal, wherever that happened. A 403 has no card, because a new key may not help.

## File links in assistant replies

On desktop, link absolute paths, local file URLs and paths under a known daemon home. Link relative paths only in inline code when they have a slash and a filename extension. Shorten paths inside the project to their relative names. A path is set in mono, in the one link style. Hover shows its full path with Copy, as a web link shows its address. A click opens it at the given line and column, and dragging selects text. Make mentions in sent messages clickable. In tool output link only file names with a line number, never an address and its port. On the phone only HTML pages and images are links. A tap opens the file over the whole transcript, with its name and Close on top.

In a chat without a project, resolve paths against the chat's own folder. Tool rows and links show names relative to it, and previews, Copy path and the opened tab use the full path.

With "Show files in the chat" on (a preview setting, off by default, kept per device), the last three HTML pages a finished reply mentions show under it. Each has its name and Open in a header, and a 420 px frame. A picture shows only where the reply draws it with `![…](…)`. One it links or names stays a link. A file that can't be read shows nothing.

A page an agent shows in the chat has a … button at its top right, there while the pointer or the keyboard is on it. On a Mac, Copy file puts it on the clipboard as one HTML file under the page's title, to paste into a mail or a chat. Save to Downloads writes the same file there. An existing file is never replaced: the next one gets a number.

Open HTML and HTM links in a Workspace browser tab. A link with a line number opens the source editor at that position. In tool output, "Open in editor" always opens source and jumps to the first numbered line when available, including line 1.

## Reading position and history

- Default to the plain list. Settings also offers shadcn Message Scroller. Keep assistant-ui auto-scroll off. Open at the tail before first paint. Delay loading feedback 200 ms and retain it for at least 300 ms unless an error arrives.
- In both scrollers, keep the end of an overflowing transcript within 2 px of the bottom while following. Keep following as a visible reply grows, tools fold and the composer resizes. Scrolling inside command output leaves transcript follow unchanged.
- Respect upward scroll, selection and jumps. Only user input back to the bottom, End, the jump button or an explicit send resumes following. Background starts, history loads and daemon queue releases preserve position. Show the jump button when detached beyond 2 px. Ease the plain list’s top and bottom fades over 1 rem on desktop and 2 rem on touch screens. On touch screens each fade holds solid background for its outer 0.25 rem, then eases in and out, so a row fades before the WebView edge instead of being cut there. Pad the ends of both owned scrollers by the fade size so the first and last lines remain readable at rest.
- Load older pages on upward input, anchor the reader and release old pages on return to the tail if the daemon supports it. Keep the top 48 px band stable through loading, Earlier messages and the start. A chat without older pages has no band: the date comes first, and screen readers still hear “Beginning”.
- Find and Activity jumps load a window around the target. Keep the live tail updating separately. Support paging both ways, Later messages and Back to latest. Sending returns to live output. Refresh the snapshot on turn end, compaction, clear or resync. Explain unavailable search on desktop. On mobile, show Find only when the daemon can search the full history.
- A call to a Computer Use tool is the daemon’s one line, such as "Pressed Save in Notes". Its row has nothing to open unless the call failed, and never shows a picture, an argument or what was typed. An action that was refused, or whose result is unknown, says so at the end of the row.
- Mark tool rows with `data-activity-id` (space-separated for groups). Make the row disclosure the first `aria-expanded` control. Put unmounted call IDs in `data-activity-group` so jumps can reveal them.

## Reading and replying

- Click or right-click the session title for its menu. The project and parent session names open their respective pages. Use ⌘K for global search.
- ⌘F opens Find in the focused conversation. Show matches in yellow and the current match in orange, in the chat and in the list. Each line of the list names who said it (You or Agent), quotes the words around its match and gives the time, also from messages that aren't loaded. The matches of one message name it once. A message without a recorded time shows none. Enter accepts the highlighted line.
- Fold quotes to one line above the reply. A numbered item offers Quote in reply. Code up to three lines wraps without a header. An edit offers line comments and reveals skipped context on request.
- A new side chat starts with a removable quote of the conversation through its latest finished answer, which says up to what time. Past 40,000 characters it keeps the latest part. Quote in the main chat puts the answer into the main draft.
- A code block with one shell command has Put in terminal beside Copy. It types the command at the prompt of a new terminal in the chat's folder and never presses Enter. It stays away for several commands, hidden control characters and remote workers.
- Show Copy, Fork and More under replies. Keep an active bookmark and Stop reading visible. On touch, tap an earlier message to show its actions.

## Child work

- Group consecutive agents. When all have ended the group folds, and failed ones stay visible under it. While an individual row is closed, a second line shows its current step. Open it for usage counts, the expandable request, steps and result.

- A delegated task that ended well shows no toast: its result stands in the chat that gave it. Muting Sub-agent results silences the Failed and Stopped toasts too. Never replay missed results. Keep stalled delivery warnings and their Retry delivery and Dismiss actions available.
- Keep the latest three steps on the inline card through settlement. Earlier steps opens saved pages. Use the workspace Agent tab for full history. A delegated task's tab shows its status in its row's words, also when the session list leaves the task out. Keep page controls and loading rows the same height. Offer Retry after failure or eviction.
- Use recorded Claude outcomes and usage. Distinguish unknown outcomes before and after loading. Resume opens the original agent. Only show a round's report inline when matched to that round.
- An agent card's Stop appears only while the daemon offers a stop for that task on this window's connection, and says Stopped only once the agent is seen to end. An unconfirmed stop after 10 seconds offers Stop again.
- Keep Stop available during Codex inactivity. Show the ten-minute inactivity notice. Answer requests in the shared footer.
- Preserve selection as Markdown streams. Reparse only the unfinished block, hold typing reveal during selection and reserve 240 px for images. Show alt text on failure or a 15-second timeout.

## Touch mode

On iPhone, the embedded transcript shows questions and approvals above
the native composer. The desktop model picker stays out of the phone bundle.
When no request is open, the transcript footer leaves no gap above the input.

The embed opts into touch density at the document root. Live gates can use the
available viewport height with a strip of transcript above. Actions pin to the
bottom on taller viewports and scroll with the card when space is limited.

The live AskUserQuestion tool row belongs to the turn trace. The footer owns
the controls for the same pending question. Deduplicating those two renderers
belongs to the transcript row work, where it can preserve the answered tool
history and desktop rendering.

The touch gate uses a solid action footer and native scrolling. A scroll fade
needs to track the active scroll edge separately from permission read progress,
with coverage for short viewports, keyboard resize and reaching the end.

In touch mode, work, thought and tool disclosures have 44 px targets. Keep
collapsed titles on one line that fades out. What failed and how long it ran
stand at the end of the line. Expand to read the full command. The body shows it exactly
while the command runs, after it stops and once its full output loads. A
command without a description or a Codex read, search or list summary is named
by its steps, such as "Check Git status and run tests". Known programs read as
what they do and others as their program name. Inline code reads as its
language, such as "Run a Python script". The title has at most three phrases.
Loops, heredocs, groups and very long lines read "Run a shell script". Approval
and denied rows and desktop keep the command line. Inset nested groups by 10 px per
level and let code and output use the row width. Hide editor and task
navigation controls that require desktop routes.

A table of sentences reads as one block for each row: the first cell names it and the other columns stand below
with their headings. A table with mostly numbers stays a table, and its first column stays while the rest slides.
A drawing or folder tree made of characters never wraps. It has no bar and no line numbers, reaches past the text
on both sides and slides when it is wider. A tap shows Copy, which a screen reader always finds.

## Pages over the phone's transcript

A file, a picture and a sub-agent each open as a page over the transcript. The transcript stays mounted under them, so
leaving a page shows the same place. The app draws one bar for the page on top in place of the chat's header, and the
message box steps aside with its draft kept. Back, the edge swipe and Android's Back each leave one page. A page opened
from another page also has ×, which goes straight to the chat.

- **File:** a link in a Markdown file starts from that file's folder and opens over it. Its pictures load the same way.
  A local picture that fails says "Couldn’t load" with its file name, and offers Try again.
- **Picture:** the bar has the file name and ×. It opens at the tapped spot, at the size it has on a desktop display;
  a screenshot over 1800 px wide counts as two pixels to the point. One finger moves it. Whole picture fits it to the
  screen, and a tap on it goes back in at that spot. A gallery opens whole, with its arrows.
- **Sub-agent:** a sub-agent, a delegated task and a workflow's agent each keep two lines in the chat: the name with how
  it stands (its running time, done, failed, needs you), then what it does now or what it found. Nothing unfolds there.
  A tap opens its page: one line with what it was asked, which unfolds, then its steps. A working agent opens at its
  latest step. The app's footer says "Read-only. The main agent leads it." with a red Stop where the agent can be stopped
  alone; a workflow's agent can't. A delegated task opens as its own session, with the same footer.

## Find on iOS

Open Find from the chat header. Replace the composer and its trays with a
native search field, count, Previous, Next and Done. Keep the draft, quote
and attachments intact. Typing updates the count. Stepping through matches
moves the transcript. Done leaves it at the last reading position.
While the person types, the matches around the current one stand above the field, each with who said it and when.
Choosing one, an arrow or Search puts the list and the keyboard away, and the word, the count and the arrows stay.
A tap on the field brings both back. Quoting while Find is open closes it, so the message box shows the quote. The
transcript stays where it was, and Find opens with the same word the next time.

## Composer on iOS

The Shared transcript screen places the native composer below the embedded
transcript. It uses a 17 pt input and scrollable model and permission controls.
Attachment, send and stop targets are 44 pt. During a run, an empty composer
offers Stop. A draft can be queued or steered into the run. While a send is
pending, keep the draft visible and offer Stop as soon as the turn starts,
including during image uploads. A failed send keeps the text and images.
Saving a queued edit keeps the checkmark disabled until it finishes. The model,
effort and permission controls and the `/` picker follow the open chat's
session, sent from the embedded page, and fall back to the catalog and REST
lists in a draft or before the first update. A phone change shows at once and
is reverted if the session refuses it. A send whose reply was lost shows a Not
confirmed alert and keeps the text in the composer.

Fold active tasks, pending messages from other chats and queued drafts into
separate trays above the composer. Hide completed task counts. Show a toast
above the keyboard when a task finishes in the visible chat. Fold stalled
results under one “Sub-agent’s result not delivered” header, open at first when there is
one, with Retry and Hide per result. Keep Send now
or Resume visible on a folded paused queue. Expand it for the full text and
44 pt Edit, Copy and Remove controls.

Messages held after a Stop or a lost reply fold ahead of the queue as one
batch, because Send sends every one of them. The folded line counts the whole
batch and how many may have been sent, and Send carries the count. If any held
message may have been sent, Send opens a native alert with the count and a
Cancel. Send covers exactly the messages shown when it was pressed. If they
changed before they could go out, for example because a Stop took back another
message, nothing is sent and an alert asks the user to review them and send
again. A paused daemon queue under a held batch gets its own line with its
count and its own Send now or Resume. It never counts toward the batch.

While an ordinary send is pending, Edit is disabled with a note, so the
outgoing draft is not set aside and restored later. Stop stays available. A
Every Copy made meanwhile lands once the send is answered, in the order the
user picked them, with their images. Switching between queued
edits while an edit save is pending still works.

Quotes from the embedded transcript appear in the native draft. Restore the
draft, images and quote after saving or cancelling a queued edit. If the
message goes out while the user is editing, append the unsaved edit to the
restored draft.

The Transcript Embed artboard covers
the WebView boundary. The composer and queue sit outside that boundary.

## Bot conversations and shared sessions

On desktop a chat with a bot shows questions and answers only (`messages/bot/`). The person's messages are blue, the answers grey.

- While the bot works, one grey line says what it does now. Remarks between steps show in that line and nowhere else.
- Under an answer, on hover or focus: its time, how long it took and See N steps, which opens the full session view on that turn. Back to the answers leads out.
- A session the bot starts is a card with its name and state. Files, artifacts, saved drafts, errors and a stopped turn stay in sight.
- A permission, question or plan is a card at the end of the chat, shown whole. An answered permission leaves one line until the window closes. While the card is out of view, the jump button says “Waiting for you” and leads to it. Its Allow answers stay locked until the chat has shown the end of everything they allow.
- Find and Activity jumps change the chat to its steps when what they look for only shows there.
- What the person asks a bot stands in the asking session, under the message it was sent after, also in a session without a project. The bot's face and name stand over its answer. A bot's own chat has no face beside its messages. In Home, a message to a coordinator leaves one line in that place instead.
- The chat a bot answers in names the session that asked and leads back to it, whichever project that session is in.

The phone keeps the full transcript until its own version is built. In a session that asks a bot, show who answered, with a link to the request. Offer Fork on a coordinator reply. Ask for the session name first and keep a link on the original reply. Mark captured artifacts as private drafts and open them on their own worker.

A follower can read the chosen branch and fork completed turns privately. Hide the transcript if the connection drops. Keep controls for a shared bot’s tool request with the member who started the turn.
