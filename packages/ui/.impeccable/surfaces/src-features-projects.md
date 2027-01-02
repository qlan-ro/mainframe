---
version: 1
slug: 'src-features-projects'
primary_target: 'src/features/projects'
related_targets:
  [
    'src/features/my-work',
    'src/features/needs-you',
    'src/features/shared-bots',
    'src/features/cloud-team',
    'src/features/session-moves',
    'src/features/project-workers',
    'src/features/artifact-library',
    'src/features/published-artifacts',
  ]
---

# Projects & Home

Home and every project's page are built alike: the Overview on the left and the chat with its coordinator on the right, with a divider to share the width. Text that wasn't sent is still there after a visit elsewhere. Where both don't fit, only the chat shows. The Overview's button at the left of its header slides it over the chat, and Escape, a press outside or sending a message sends it away.

Every bot's header starts with where it belongs, its face and its name, such as “Northwind / Coordinator”, or “Home / Personal assistant” on Home. A shared bot’s header does too. In a bot’s settings the face stands before the name, and a press on it offers the five faces in one row. A pick is kept at once, without Save. A shared bot, or one on a worker that is offline, shows its face without the choice. In a project's settings, each row on Bots starts with the bot's face. The first part switches the conversation. The coordinator's name opens a menu with its model, permissions, memory and Find in chat. Another bot's name opens the same menu, with Settings in place of memory. The workspace opens to the right of the page.

Most projects have a bot called Coordinator. Outside a list that stands under the project's name, a bot is always written with its project, on the desktop and on the phone.

## Home

- Only space parts the groups of the Overview, each under a small grey name. A link to the full view is blue and stands right behind the name. Needs you lies on a pale amber ground while something is in it.
- Overview starts with Needs you, which is left out while nothing waits. Then come Activity, Today, Assigned to me and the latest artifacts of every project. The sidebar counts what Needs you lists.
- A row under Needs you says what is asked in one line and which project it belongs to, under the title, and opens the question itself. Point at a long command to read all of it.
- Activity starts with the sessions of every project that ended unopened, failed ones first. Under each name stands why it failed, or one sentence on what came out, and the project. The heading counts them. Then comes what automations did since yesterday, one row each: failures, then what did not run and why, then results in one line. Runs started by hand are left out. What teammates did follows: a session shared, an artifact published, a task of this person finished or commented on, a review they asked for finished, access that ended. An open task clears its own rows once its comments are on screen. Each row stays until it is opened or dismissed, and none of them count. An automation whose agent asks something is in Needs you. It is left out while empty.
- Today keeps personal items on this device. Checking a team task marks it done for everyone. Checked items stay below the open ones. Click a personal title to edit it. Add an item is the last row of the list. Typing there lists matching open tasks over the rows below, each with whose it is and its project.
- Chat is the personal assistant. It never shows as a session.
- A message that mentions a project's coordinator goes to that coordinator's own chat. Home stays open and shows one quiet line at the right where the message was sent, such as “Sent to northwind / Coordinator”. The line opens that chat. Only the last line to a chat gets the unread dot, once an answer came. The answer itself is not repeated in Home.
- If the message can't go, Home says why in the message box and keeps the draft. A person who has left Home by then gets the reason in a toast and finds the draft when they return.

## A project's page

- Overview lists Needs you, Working now, New for you, Up next and artifacts. Failed sessions come before unread answers, and each says why it failed or what came out. What you haven’t seen under New for you is bold with a blue dot. Activity folds below them, leaves out your own sessions and quotes the latest comment on a task where there is room. A session a teammate shares appears once under New for you, then stays in the sidebar. Shared sessions lists the sessions you share. It offers Retry if the list fails to load and disappears when the list is empty. Manage changes who can read one or stops sharing it, even when the original chat is on another computer. All tasks leads to Tasks, narrowed to the project.
- Chat is the person's own conversation with the coordinator. The line under the message box says it is private and where it runs.
- Choose the worker before linking folders or cloning a repository. A folder can supply the project name. Typing a name suggests matching folders and says which project already links one. Join with a link sits in the same dialog. Pick several folders, or paste a path. The initial home folder starts unselected. The picker keeps checked folders on each worker until you add them. If a folder changes elsewhere while settings are open, show the latest list and ask the person to review it before trying again.
- The back arrow stands right before the title, in the settings and on each bot's page. Settings open over the page as General and Bots, with Members and Workers once the project is shared. If someone saves project instructions or you save My instructions elsewhere while editing, compare the saved text with your edit and choose which to keep. What each tab holds is in the Settings brief.

## Bots

- New bot asks for a name and instructions. It also asks where the bot belongs: This project or No project. One line below says what else the bot gets, such as “Claude Code · This Mac · No skills”. A press opens Provider, Runs on and Skills, and it opens by itself while one of them stops Create, such as a worker that didn’t answer. It stays open once the person works in it. A worker known to be offline says so in the line. “Who can use it” stays in sight for the owner of a shared project.
- Bots are opened by their face in the sidebar, as the Sidebar brief says. A shared bot stands after the person's own and says “shared” when pointed at. New bot in a project's menu starts on This project, and the plus above the projects starts on No project. A new bot starts private to the person.
- Each bot has one conversation per person. The open one marks the bot's face, also when the project is folded. Archive in the menu behind the bot's name ends it like any session, and the bot then starts a fresh one. Opening the bot again ends the time for Undo. A coordinator has no Archive.
- Replacing a coordinator waits for its work and side chat to finish and for pending decisions. If work starts during replacement, the conversation stays on its worker and the person can retry.
- A bot's chat stays on its worker, so Hand off is off there and says so.
- A shared bot's conversation is read by everyone in its audience. Name the readers before Send. Only the person who started a conversation can write in it and answer its requests. They and the project owner can stop its run. Others read along.
- A removed bot's conversations stay readable and take no message. While its worker or access can't be checked, the conversation is hidden.

On the phone, a shared bot's conversation follows the same rules on a screen of its own. It uses the app's normal transcript. A message that couldn't be sent stays in the box, and the box gives way to one line that says why when the person can't write.

## Artifacts

- Chat opens an artifact in a workspace tab. Home and a project's Overview open it in a window. Closing the tab or pane asks before discarding text.
- A click beside a form with text in it does nothing. Closing one leaves a notice with “Reopen”. A filled “New draft from files” asks before it goes.
- The menu beside the name switches between a private draft and published versions. Comments and Compare on a draft open the version it started from.
- One row per artifact, on Overview and in the library. A published one says its version, who published it and when, and adds "Draft changed" when the person's own draft has edits nobody else has.
- A draft that was never published says it is private. Publishing first shows the files that go out. If someone published a newer version meanwhile, it shows the differences and offers Overwrite.
- A page stays still until the person runs it and chooses what it may do. Unsaved text can't run. Leave Run out on a worker that can't run pages.
- Leaving with unsaved edits or an unsent comment asks first.

## A shared project

- Signing in shows a short code to enter in the browser. Local projects and personal workers need no account.
- A cloud marks the shared project in the sidebar. In a private project the person icon opens the first invitation at once, after the sign-in if one is needed. The owner reviews it. Later invitations copy a single-use link directly. A recipient name stays on this device. Pending links can be copied again on the device that made them. Elsewhere the row’s menu replaces the link. The row shows the last day, with the exact time in a tooltip.
- Leave project is in your own row menu. Owners choose a successor there. If leaving fails after the transfer, the question names the new owner and retries only the leave. Delete project is at the end of General. Both confirmations warn that private drafts made from published artifacts will become unavailable.
- Team tasks show their assignee. Read before editing. Status and assignee save immediately. Ask about conflicting edits to the same field and keep changes to other fields.
- Losing access removes the shared work from the app and says so once. Own sessions, forks and files stay.

## Hand off

- Hand off moves an idle chat once, to another worker of the person or to a member of the project. Without a place to go, the button says what is missing.
- One dialog, one button. It opens on the worker used last, or the only one. One sentence names the project and the provider there, with Change. The two boxes show by themselves when something is missing.
- What goes along shows below as soon as a worker is chosen, and is read again after every change. The button works only for what was read last. A list of more than three files folds into its count.
- A new file that can hold secrets has Keep it here in its warning. It then stands under Stays here, with Undo and where it stays. A tracked one can't stay behind, and the warning says what to do.
- Where the project is missing, the button first says Clone.
- The dialog closes when the move starts. A line takes the message box's place and says what happens, with Cancel until the chat is handed over. It asks to keep Mainframe open, because a move doesn't go on after quitting. The sidebar says Moving.
- Quitting during a move keeps the text of an unsent message, but not its attachments. When it has some, one line above the review says so.
- When it doesn't work, the message box returns with the reason above it, Dismiss and Try again. The row needs you. Try again opens the dialog with the same choice.
- When the chat arrives, the app stays where the person is. The original says so, or a notification offers Open.
- In an offer to a person, an unsent message doesn't go along. A warning above the review says so.
- A reason it can't go stands above the choices, with what to do about it.
- After a move to another worker only the new chat is listed. Its transcript says where it came from. A chat given to a person stays in the sender's list, marked with their name.
- An offer to a person stands above the message box until it is accepted, declined or taken back.

## Tasks

- A card shows the title first. Its second line omits Feature and Medium. A linked session opens from the card. Otherwise Start appears on hover or focus. Right-click or open the menu to move the task or publish it to the linked GitHub repository.
- Search finds a word of a task from its beginning: title, number, type, priority, label, resolution, or the person on a team task. Project is the only filter menu. It shows how many projects are chosen, and Clear beside it resets the projects and the search.
- Open a task to read its description, labels, dependencies and images. Status, type and priority save immediately. Edit opens the full form. Start session leaves the message unsent. The worker remembers which sessions belong to the task.
- On a saved task, choose Won’t fix, Duplicate or Invalid under Status to move the task to Done. Its card shows the reason in place of priority. Reopening clears the reason and keeps the task type. GitHub calls both Won’t fix and Invalid “Not planned”.
- Quick task saves the text, project and remaining images separately for each worker, even across restarts. Enter in a single title creates it. Paste a list and press ⌘↵ to create the tasks together. A failed save keeps the unfinished work. When the saved draft can't be opened, Quick task still opens, says so, and keeps what is written until Mainframe quits.
