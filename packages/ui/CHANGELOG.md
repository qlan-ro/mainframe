# @qlan-ro/mainframe-ui

## 2.18.0

### Minor Changes

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A question asked with Ask now can't change anything. The side chat answers it with tools that only read, also in a session that runs Unattended.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations are harder to set up wrong. You can create one only when every step and trigger is filled in, and the editor takes you to what is missing. Automations you already saved with empty steps keep running.
  
  A new webhook automation connects its webhook right away and shows the address and secret to copy. Choices such as where a command runs are now saved. Before, the editor showed a choice it had not saved, and the run failed. A run that asks you something says Waiting at once. The list shows each automation's project, and a failed load offers Retry. File steps and file previews now leave out Mainframe's own folders.
  
  Automations of a removed project no longer keep starting and failing. They start again when you add the same folder.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations show what needs an answer, what failed and what runs next. Start or stop a run from the list and open a recent run under its name. The editor previews schedules and lets you choose which project's sessions start an automation. Existing session triggers still listen to every project.
  
  A run shows upcoming steps, also inside the pass or branch it is in, readable results and questions you can answer with the keyboard. After a failure, the steps that never started stay visible. A result too long to send with the run opens with Show all. Open a failed step in the editor to fix it.
  
  A schedule set in the hour the clock skips in spring now runs when that hour ends. An automation with a one-off trigger that already ran can be edited and saved. An automation whose project was removed no longer shows a next run. An automation opens on its latest run even while the webhook of another one still has to be connected.

- [#1444](https://github.com/qlan-ro/mainframe/pull/1444) [`5a2f00e`](https://github.com/qlan-ro/mainframe/commit/5a2f00e6c0b0f1772f5fddb28723884219d04dc6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Every bot has a face now, on your computer and on your phone. It replaces the letter beside a bot's name at the top of its chat, and it also stands in the @ list, beside each answer from a bot and in the list of bots in a project's settings. Bots in one project get different faces, and so do the coordinators of different projects. To give a bot another one, open its settings and press the face.

- [#1445](https://github.com/qlan-ro/mainframe/pull/1445) [`df7f9e4`](https://github.com/qlan-ro/mainframe/commit/df7f9e4112395b74c0a08e0adb88512733f8ec35) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Your bots stand in the sidebar as a row of faces. Bots without a project are under New session, and each project's own are under its name. Point at a face for the name and press it to open the bot's chat. An orange dot means the bot needs you, a blue one that you have something to read, and a shimmer that it's working. New bot is now in the project's menu, and the + above your projects makes a bot without a project. With no bots yet, that row says Create your first bot. The Bots button and its menu are gone. To start a bot afresh, archive its chat from the menu behind its name.

- [#1441](https://github.com/qlan-ro/mainframe/pull/1441) [`5171964`](https://github.com/qlan-ro/mainframe/commit/517196486d54f7613b65d42d48cfbf9c40e6bebf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A bot that belongs to no project is now one bot with one chat, instead of a copy in every project. A new bot asks where it belongs: this project or no project. In Projects they have their own group on the desktop. On the phone they are under Personal, next to your assistant.
  
  You can still mention such a bot from Home and from any project's chat. It keeps working in its own folder, and learns the project's name, instructions and folder from your question.
  
  The chats you had with these bots in your projects stay readable. The bot starts one new chat of its own.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A session you haven't used for a week says when you last did and offers "Catch me up": what is done, what is open and what you decided, in three short points.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Archiving a session with its worktree knows when the work is in main, also after a squash merge, and deletes the branch too. A commit that isn't in main is named, and its branch stays. Finished sub-agents no longer keep a worktree: they are archived with their session.
  
  Reports and pictures the chat links to, but git ignores, stay with the session when its worktree is deleted. The question lists them, and the links in the archived chat still open, also in a session that got the link from a sub-agent and after you go on in the project's folder.
  
  Settings says how many worktrees there are and how much space they take. "Free up space…" sorts them into those that can go and those that stay, each with its reason, and deletes the first group. Branches always stay, and so does a worktree with ignored files that are nowhere else, such as a local database. Below 10 GB free, a line above the message box says so and leads there. A step that failed because the disk is full says that.
  
  Settings has one choice for how long Claude keeps its chats: 30 days, 1 year or always. The notice in a chat Claude deleted says why it is gone and leads there.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - It is easier to see what an agent is doing. A group of running steps shows how long the current step has taken, and a turn that ends on a failed step keeps its steps open. The full output of a running command keeps updating, a delegated task's tab shows its answer, and side chats show when they need you.
  
  The composer says when a message will wait in the queue. A message that could not be sent stays above the message box with its files and quotes until you send, edit or remove it, also after you close its tab or restart the app. It says so when it could not be saved, and a message from a temporary chat is never saved. What you entered in a question or plan card is still there after a lost connection. Picking a model no longer closes the model picker, and text you select in a reply stays selected while the reply is being written. Find no longer freezes a very long chat, and it marks the right letters after a character such as "İ". A result whose preview holds the word several times marks the one it opens.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Review opens with a commit message written from the session and its changes, in the style of your last commits. "Commit and push" pushes the commit too, and then offers the page for a pull request.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Everything added to a message is a card with a note: files, pictures, pasted text, quotes, code, captures, a referenced file and a task. Quoting no longer moves or splits what you typed.
  
  What you pick in a workspace tab with Comment or Capture gets one small note box, right beside it. A note you typed and did not add still reaches your message, also when you press Send. If its session or folder is gone, Mainframe shows you the note.
  
  A question from the agent is plainer: one thin outline, rows without frames, and plain words for Back and Skip. Permission and plan cards start everything under their title, show the command larger, and say once where Always allow saves its rules. A long list of rules scrolls by itself, so the command and the buttons stay in view.
  
  “Private to you” under the coordinator’s message box shows only in a project you share. In your own project the line is gone, or names the computer when the coordinator runs on another one.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Start typing before choosing a project. Review proposed edits above the message box, keep your answers when skipping the rest of a questionnaire, and recover failed messages beside the draft. The microphone adds words to the draft for review before sending. Edit a queued message by taking it back into the draft. Stop returns all of them, with their files.
  
  Attach a task without replacing your draft, preview model and effort together, and choose a worktree when another session is using your folder. During a voice conversation, the empty message box shows what is being said. After you pick a command or skill with /, it shows which arguments that command takes.
  
  If neither Claude Code nor Codex is on your computer, a new session offers to install one and sign you in.

- [#1377](https://github.com/qlan-ro/mainframe/pull/1377) [`070a28e`](https://github.com/qlan-ro/mainframe/commit/070a28e9970ab0bce7b66beb829e0d4e50aec120) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Computer Use lets an agent see and control one Mac app you approve, such as the one your project builds. It is off until you switch it on in Settings, and it needs a Mac of your own. Mainframe then starts a small helper app that comes with it. The helper asks you to confirm, and the settings page leads you through the two macOS permissions the helper needs.
  
  An agent asks for one app at a time, in a panel on the Mac's screen. You choose whether it may only look or also click and type, and whether to always allow that app. Pressing a button or a key that may send, delete, publish or buy something needs its own approval, each time. Mainframe itself, other coding agents, terminals, code editors, automation, launcher and remote desktop apps, password managers and System Settings are always blocked.
  
  Each chat uses the app with its own model. In Settings you can choose one model for all of them, for example a quick one. The chat then hands it a goal, and the panel names the provider that gets the pictures and the one that gets the report. Temporary and side chats always use their own model.
  
  The strip above the message field says what waits for your approval or which app is in use, and has a Stop button. Each look and action is one line in the chat, without pictures or typed text. The phone shows the same state and can stop it, but not approve it.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On a Mac, a page in the chat, an artifact and an opened report have Copy file in their … menu. Paste it into a mail, a chat or a folder as one file with its pictures inside.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sessions that a usage limit stopped say when they continue and do so by themselves at the reset, or go on with another agent that has room. Several stops send one notification. After a restart, one notice continues the sessions it cut off, and each chat says when that was. A command the restart cut off no longer comes back as a permission request, while a request you had not answered does. A session whose agent is signed out offers Sign in and then goes on. When you stop one delegated task, the main agent hears of it at once. A server left running no longer keeps an answered session spinning: its card names the command and the port. A message sent into running work says so until the agent has read it, and Take back returns it to the message box. In Unattended a question waits ten minutes and then the agent goes on with its recommended answer, or decides itself. Wait for me or beginning to answer stops that, and a list shows what was decided without you, where Change sends another answer.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let agents call an API with your key without showing them the key. Add passwords, tokens and keys on the new Credentials page in Settings and choose which hosts each one works for. When an agent wants to use one, Mainframe asks you in a separate window on your Mac, unless you allowed it in every session before. Mainframe then makes the request itself and removes the key from the answer.
  
  Credentials stay in the system keychain, and Mainframe tells you when it is locked. On a computer without a keychain, Mainframe asks before it saves a credential to a file without encryption. This also covers automation tokens and webhook secrets.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - ⌘K also finds the project's pictures and PDFs, and lists shared and private artifacts under their own heading.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hand off a chat to another of your workers, or to someone in a shared project. The conversation, unpushed commits and uncommitted changes go along. The dialog opens on the worker you used last and shows what goes and what stays behind before anything is sent. A new file that looks like a secret can stay behind with one click. The Git changes can be up to 50 MB.
  
  A chat moves to your own worker in the background while you work on something else, and you can cancel until it is handed over. It then leaves its old place in the sidebar. If a worker goes offline, the chat goes on in one place only. Keep Mainframe open until the move is done. A person first accepts the chat and picks one of their own workers. You can take the offer back until they have it. An agent can suggest a hand-off, and you confirm or decline it in the chat.
  
  Chats that run in the project folder can be handed off or moved when the project also has Mainframe worktrees. The review shows commit IDs correctly when Git is set to show signatures in the log. A chat that arrives from another worker no longer shows its worktree folder as a new file in the project.
  
  Cloning a project removes the hidden partial copy that an earlier clone left in the same folder when the app stopped halfway.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep keys out of your chats. A key you paste into a message is held back, and you can save it as a credential whose name takes its place. When a service refuses a saved key, the step says so, and you can replace the key on the spot. The agent then tries again once. When a program needs a key, the agent asks with one field, and Mainframe writes it to `.env.local`, which Git ignores.
  
  Pair… in Connections opens a temporary address by itself and shows it with a code that renews itself. Cancel, or leaving the page, closes that address again. When you sign in to a provider on a worker, Mainframe sees that you are done. Settings no longer explain CLIProxyAPI before you have used it, and ask for a default provider only when you have more than one.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Mac tells you what your agents do while you are in another app. A banner names the session that asks, finished or failed, and a press opens it. Sessions that end within a minute share one banner, which names the ones that failed. If another computer goes away while agents work on it and isn't back after five minutes, you get one banner for that too. The switches in Settings, Notifications now cover banners and pushes to your phone.
  
  ⌘Q asks before it stops working sessions or an automation that is due soon. Close window, like the red button, closes only the window and lets them go on. A click in the Dock brings it back.
  
  Select text in another app and choose Services, New session in Mainframe. A new session opens with the text quoted.
  
  When a session's computer doesn't answer, its page says since when, how many agents were working there, and whether your own internet is the problem. One line at the bottom of the list replaces the cloud on every session.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings → Notifications lists each kind of request once, with separate choices for In Mainframe and Push to phone. The notification switches on the phone now work. Before, they changed nothing. The phone's Show Live Activity switch is gone, because nothing used it.
  
  The phone keeps unsent text when you leave a chat or close the app, and unsent photos until you close it. A message that failed to send goes back to the composer when the conversation has to reload or the app restarts. The phone tells you when something failed to load, save or send, instead of showing an empty list or nothing at all. The sandbox screen no longer loads forever when a project has no launch configurations. More buttons and menus work with VoiceOver and TalkBack.
  
  A new session on the phone starts on the provider set on its worker, or on the first one installed there. If a worker can't be reached while pairing, the phone says why in plain words. VoiceOver can reach the pairing code, sessions with the same name show their project, and the tab bar fits with larger text.
  
  Every worker paired with the phone can now send it notifications, from the moment you pair it. Before, only the worker in use when the app started could. The phone asks for permission once, after your first worker connects.
  
  The phone app now follows the phone's light or dark setting, unless you chose a look in Settings.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a project's documents and pages in its artifact library. Agents can save files from a chat as a private draft and change it later. You can compare an agent's change with the version before it, then keep or undo it.
  
  In a shared project, publish a draft when it is ready. Members can comment on it, compare versions and review the version you ask them to. Interactive HTML pages run only when you start them, and you choose for each version whether a page may use the network, save data, or use forms, dialogs and downloads.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add bots to your projects. Every project has a coordinator, and you can add specialists with their own instructions, skills and memory. Mention a bot with @ in any session of the project and read its answer there. The coordinator can suggest a question for a specialist, and nothing runs until you approve it. You can turn these suggestions off.
  
  A bot can belong to one project or to all your projects, and you choose which of your workers it runs on. Home has a personal assistant that can pass a request to a project's coordinator.
  
  In a shared project, the owner can also create a shared bot on a project worker that is set up to run one. Everyone with access to that worker can use the bot and read its conversations. Only the person who asked can stop a run or answer its permission requests.
  
  Try again on an approved question to a bot also works after you've written more in the chat.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open a task to read it, start a session, and return to the session from the task. Quick task keeps a draft when you close it and can create several tasks from a pasted list. Teammates can save different fields without overwriting each other.
  
  Today can finish a task for the team. The Tasks board sorts by orders such as Newest first or Most urgent first. Project pages separate work in progress from open tasks, and you can add several folders at once.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Projects now hold your sessions, tasks, bots and artifacts in one place. Create a project from a name alone and link folders when you need them. Several projects can use the same folder, and removing a link never deletes files. A new session can use more than one of a project's folders.
  
  Home and every project have an Overview and a Chat. The Overview shows what needs you, tasks, artifacts and recent activity. Home covers all your projects, next to your plan for today.
  
  The window has a new layout. The sidebar groups sessions by project and includes the sessions on your other workers. The left rail and the session tabs are gone. Automations and Setup Advisor are in the title bar's More menu, and Settings and your account are at the bottom of the sidebar. The chat header names the open session, and the Search button beside it finds another one. ⌘W goes back to the previous chat, and ⌘1 to ⌘9 open the first nine sessions in the sidebar.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - An unsent message is kept on this computer until you send or delete it.
  
  While you write, a request in the session comes as one line above the message box, and requests and failures from other sessions wait for one notice. Press Command-L again to go to the request, answer it with 1, 2 or 3, and carry on in your text.
  
  A notice shows Claude's command with its note, so you can answer it there.
  
  Press Command-S in the message box, or choose it in the + menu, to set your text aside with its files and quotes. It comes back after you send something else.
  
  Type /model, /permissions, /resume or /config to open the model menu, permissions, Search or Settings, as in the terminal.
  
  Press Shift-Command-Enter to send your message to the side chat while the agent goes on.
  
  A picture over 5 MB is made smaller instead of being refused. Its card says so, and the tooltip says by how much.
  
  Paste an answer from another session and it becomes a quote that names that session. In the sent message, open the quote to go back to the answer. Shift-Command-V pastes plain text.
  
  Search also finds your bookmarks in every session on the worker you're connected to. Type "bookmarks" to see them all.
  
  Select words in an answer or in your message and press Shift-Command-T to make them a task. Undo takes it back, and the task links to where the words came from.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - An answer you read on one device is read on all of them. The worker now remembers it, for the desktop app and the phone. A session left open while nobody is at the window stays unread elsewhere.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Run sessions on your own Linux server. Add worker installs Mainframe there over SSH, helps you set up Claude Code or Codex, and connects to it. If a step fails, you see why and can retry from that step. Setup goes on when you close its window, and Mainframe tells you when it needs you. Use Run on in a new session to choose where it runs. If a worker is offline, its sessions stay in the sidebar, greyed out.
  
  With Mainframe Cloud, a project owner can add a worker for a shared project. That server also needs an HTTPS proxy, and the setup explains how to add one.
  
  On a remote worker, you can send one text file from your Mac along with a message, up to 128 KB.
  
  A question that is still open when you switch to another worker closes without doing anything. It never removes a key, branch or task from the worker you went to.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Review comments now stay on their lines until you send them. You can edit or remove them and send them all to the agent in one message. They are still there if you close Review or a send fails.
  
  In a merge conflict, Ask agent to resolve writes a message with the conflicted files for you to check and send. Aborting a merge or rebase asks first. So does switching the branch of a folder where a delegated agent or a side chat works, also from a new session. The branch menu puts working in a new worktree first, marks branches that are not pushed and says why an action is unavailable. A push, merge, rebase, rename or new branch that fails after you closed the menu or opened another session still tells you. Creating and switching branches works with older Git versions, such as 2.39 and 2.43.
  
  Clicking + on a line outside the current selection comments on that line instead of the lines you selected earlier. Comments are no longer sent to a delegated task's read-only chat. Mainframe tells you and keeps them.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Projects you pin or hide on the Mac are pinned and hidden on your phone too, and the other way round. What you had already pinned or hidden stays.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work on a project with other people through Mainframe Cloud. Sign in from the account menu and invite people with a single-use link. Members share tasks, project instructions and knowledge, and each person keeps their own private sessions, notes and drafts.
  
  You can share a session with chosen members or the whole project. They read it live while its worker is online, and they can continue from it in a private copy. The title bar shows who can read a session, and you can stop sharing at any time.
  
  This needs a version of Mainframe that is set up with a Mainframe Cloud address. Without one, private projects, bots and your own workers still work, and you don't need an account for them.
  
  A shared session is listed as Shared session until it has a title of its own.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Search conversations and changed files, read archived sessions before restoring them, and filter sessions across projects. Undo an idle session archive and check a worktree before deleting it. Search stays fast in projects with thousands of sessions. An update that waits for a restart keeps unsent drafts and starts no new work on the way. Files attached to a draft are named afterwards and have to be added again. A failed update says why and can be downloaded again. A project's bots are grouped into yours and shared ones. The card of a failed session says why it failed. Settings of a project on another worker open from its menu, after a switch to that worker. The sidebar also shows provider limits together, warns about the one that runs out first and keeps requests and connection notices out of the way.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A task made from words in a session keeps the link to them beside its details instead of in them, so publishing the task to GitHub never shows where the words came from.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The step of a test run says how the tests went, such as "2 of 128 failed" or "128 passed", even when the command says "exit 0". A run with failed tests stays open until the same tests pass.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open the session menu from the chat title. Search the conversation you’re typing in, quote a numbered point or side chat reply, and add comments directly from an edit.
  
  The session panel groups agents started together. Press ⌘I to open it and use the arrow keys to move through its rows. Its header counts queued and scheduled work. Clicking a failed launch opens its output. Use the arrow beside it to start it again.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The notice after a commit from Review offers Undo for ten seconds. It takes the commit back and leaves its files as they were. A commit that is already pushed, or has a newer one after it, stays.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Talk to your sessions, bots and personal assistant on the desktop and the phone, with your own OpenAI key. In Live, a voice talks with you and sums up the agent's answers. In Exact, you press to talk and hear the answer word for word. You can talk to a shared bot once the project's owner allows it.
  
  You can also have any reply read aloud in your device's own voice, which needs no key. On the desktop, Settings has a Voice page for keys, the voice and its speed.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When a session ends while you aren't looking at it, one short sentence says what came out: in the phone's notice, on the session's card and in a list on Home, failed sessions first. It uses the model that names sessions and follows the same setting.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Home says under Activity what automations did since yesterday: first what failed, then what did not run and why, then the results. A row goes once you open or dismiss it. An automation whose agent asks something stands in Needs you.
  
  A new automation runs once when your Mac is back after it was off or asleep, however many times it missed. The run says when it was due and why it is late. Automations you already have keep their setting.
  
  Create opens the new automation, which offers Try it now. The run starts with what the agent wrote, and Change the request leads back to it.
  
  A failed step shows what it sent or ran, with the values of that run filled in. A missing value is marked “empty” and names the step it should have come from. Stored tokens never appear there.
  
  When an automation fails, your phone gets one silent notice with the step and the reason, and no “Task Complete” from the agent inside it. A tap opens the run with its steps, where you can run it again or stop it.
  
  A file you take out of the message box is also removed from the worker that had it already.
  
  What a session asks about is named from its own folder: “Edit src/app.ts” in place of the whole path.
  
  Each current Claude model says in a few words what it is good for, on one line of the phone’s list.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Clicking a running launch process opens its console instead of stopping it. Stop is now a separate button. A project without launch configurations offers to set them up.
  
  Files with unsaved edits are marked on their tab, and previews fill the pane. In the editor, hover and Go to definition come back on their own after a lost connection. Lists that can't load say so and offer Retry instead of looking empty, and search tells you when it failed. The folder picker uses the path you typed even if you did not press Enter. Its search shows each match as soon as the worker finds it.
  
  Mainframe is faster with many sessions, because a change in one no longer reloads the whole list.
  
  Mainframe's checks for changed files no longer lock the repository, so an agent's Git commands don't fail because of them in very large projects.
  
  In the editor, clicking a result in Find all references goes to its line, also when the file is already open. Back and Forward stay within the current project or worktree instead of opening files from another one.
  
  Saved copies of chat history are limited to about 1 GB in total, so very long chats no longer fill the disk.
  
  Removing a large worktree is no longer stopped halfway. Creating a worktree for a project whose folder was moved no longer brings back an empty folder at the old place.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Every tab in the workspace now has the same two lines: buttons above the content and facts below it. Find is a button in code, changes, Markdown, tables and reports. Comment and Capture stand in the same place in every file, web page, terminal and launch output. Comment also takes a single line of output, and Capture takes a picture of any part. An HTML report shows its source in the same tab. Launch output has Restart and Clear in view, and a web page keeps them in its … menu.
  
  Every tab has an icon, the open tab is easier to see, and short names are never cut.
  
  Sub-agents, delegated tasks and side chats look like your main chat. One line below each says what it is, which agent and branch it uses and how long it took. The message box of a second chat is smaller and grey until you click it.
  
  The review of changes shows each folder once, above its files.

### Patch Changes

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The next sub-agent you open takes the tab of the last one, as files already do. Double-click the tab, or choose "Keep open" in its right-click menu, to keep it. The Activity list puts running agents into one group.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A press on Allow or Reject always lands: the number hints no longer move the buttons away under the pointer. A sent message no longer shows twice when the answer comes quickly. The text stays in place when earlier messages load above it, and the keyboard stays in the conversation when a turn starts by itself. A new task waits its turn when another program writes to the same database.

- [#1461](https://github.com/qlan-ro/mainframe/pull/1461) [`0de40df`](https://github.com/qlan-ro/mainframe/commit/0de40dfde178a8d667c53db7b12cd376816685ba) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A click beside an artifact form no longer throws away your text. If you close a filled form, a notice offers to reopen it. A half-filled new draft asks before it goes. Escape in the find bar of a draft’s changes closes only the find bar.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The comment box under a line has "Ask now". The side chat answers right there while you read on, and you can still write a comment below the answer. With a comment open or added, the two sides of a change stay level.

- [#1511](https://github.com/qlan-ro/mainframe/pull/1511) [`19f9533`](https://github.com/qlan-ro/mainframe/commit/19f95335469e7e0f27bcf32ce284eb9a5fc40b37) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Ask me steps now accept number answers. You can skip any question that isn't marked required, including questions in saved automations.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Searching with ⌘K finds your bookmarks at once, however many sessions you have.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A chat with a bot shows only your questions and its answers. One line says what the bot is doing, across the full width until you point at it, See steps under an answer opens everything it did, and permissions, questions and the sessions it starts are cards in the chat. A request you scrolled away from says that it waits for you, and Find opens the steps when a match is in one. The model and permissions moved behind the bot's name. Stop is red. The line under a message has its own space, so it covers nothing. “Agent finished” and “Command finished” start where the answers do, and a long name is shortened there and in every other chat, with the full name on hover or keyboard focus. When a background command or agent finishes and wakes Claude, its reply is a turn of its own at once, as it already was after a reload. The answer before it stays in the chat, and the line names the step the bot is on.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A bot you ask with @ works in your session's folder, so it can read the changes you are working on. A line above the buttons says so. A quote, file or task in the message box goes along with the question. The bot always asks before it changes anything, and its permission request stands above your message box instead of in a row of its own in the sidebar.
  
  A bot's settings have one text for what it should know, its Instructions. A memory you wrote for a bot earlier stays and the bot still gets it. The coordinator keeps My instructions and Memory.
  
  In a shared project, Home and the project's page also tell you when a teammate finishes a task you made, comments on a task you made or have, or finishes a review you asked for.
  
  When you talk to an agent, it knows that you spoke and will hear the answer. It looks up a name that voice got wrong, and answers in a few short sentences without paths or code.
  
  When the agent loses a Mac app because the Mac was locked, the app quit or you pressed Stop, one line above the message box says so, with Continue. A request for an app that nobody answered leaves such a line too. After Continue the agent asks you for the app again.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A permission card names the file an agent wants to change, for Claude and Codex, and shows the lines the way the chat does. With several files it says how many. A file outside the folder the chat works in keeps its whole path, so a file of the main checkout and its copy in a worktree read apart. A space at the end of a name, two in a row, and any character you can’t see or could take for another are spelled out. It says when a write empties a file, when a file is only moved or deleted, and that a file Codex creates or moves can replace one that is already there.
  
  Permissions tell you that Codex runs commands in the project folder without asking under Auto-Edits. The model picker spells out Fast mode and Adaptive thinking.
  
  While you talk, the lines in the message box move with your voice, and Listening stays while the microphone is on. If nothing comes from the microphone, it says No sound and names it.
  
  The context card offers Compact only when the agent can do it, and says when Claude compacts by itself. In a narrow message box the ring drops its number.
  
  The / list says what Claude's own commands do even before Claude has described them. Find names who said each match and when, also in messages that aren't loaded.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A chat shows where each question starts: an answer stands close to its question, with clear space before the next one and around the time. Steps, lists and tables line up with the text, tables and attached files lost their frames, and the chat starts with its date.

- [#1375](https://github.com/qlan-ro/mainframe/pull/1375) [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switching a long chat to Claude and back to Codex no longer makes Codex forget the conversation.
  
  A slash command or skill sent together with a file or a long paste now runs in Claude Code and Antigravity chats.
  
  In a shared project, a bot no longer follows your old private project instructions when a delegated task's result comes back.
  
  A message waiting for background agents now offers Send now even when an older task result is stuck ahead of it.
  
  After you switch a chat to another provider, the new agent is told when an earlier file edit was refused or failed, instead of being told it was made.
  
  When you switch a chat to another provider, the agent's current task list is now passed on, including Claude tasks and Codex or Antigravity plans.
  
  Archiving the last chat in a folder no longer closes the terminals, tabs and dev servers of a new session you have open there.
  
  The "Back to" line shown when a chat returns to an earlier provider now names the model you picked.
  
  Project settings on a server now show the shared project's members and workers when you matched that server's project to it through Run on, and invitations go to that shared project.
  
  A question to a bot, or a proposal you approve, on one device now also appears in the same chat open on your other devices.
  
  Files and local server addresses in a reply from a shared bot, or from a bot on another worker, now show as plain text instead of opening something on your own computer.
  
  After a restart, a waiting permission shows its tool and details again, and a waiting plan shows its text, Keep planning and the permission choices.
  
  On the phone, "Fork from here" appears under the newest reply as soon as the turn finishes.
  
  On the phone, Send works again as soon as an archived session you have open is restored.
  
  Command output, file contents and other tool results in a chat now appear and copy exactly as they were printed, including leading spaces and tags.
  
  Pressing Enter in the tag menu now applies the highlighted tag instead of creating a new one from what you typed.
  
  Pressing Escape while renaming or recoloring a tag cancels only that change and keeps the tag menu open.
  
  A fork or side chat now opens beside the session you started it from, even if you switch to another one before it is ready.
  
  Text and files from a new session you discarded no longer reappear in the next one.
  
  An imported session keeps the name shown in the import dialog.
  
  A new session waits for the branch you just picked before it starts, and tells you if the switch didn't happen.
  
  A brief connection problem no longer resets the folder and worktree you chose for a new session.
  
  Adding another folder to a new session keeps the screenshots, notes and session mentions in your message.
  
  The @ file list now shows files created, renamed or deleted since you last searched.
  
  A chat you continued in a terminal shows the new messages when you reopen it in Mainframe.
  
  A permission request from a workflow agent stays open after the main reply ends, so the workflow can continue once you answer.
  
  Helper agents, full tool output and workflow details from before a provider switch or a cleared context open again.
  
  Switching provider in a fork whose first reply was cut off keeps that first message and its work.
  
  Switching a new fork to another provider and back keeps the effort you picked and removes the outdated switch notice.
  
  Archiving a session and deleting its worktree no longer deletes the branch it started on when the session had switched to another branch; both branches stay and you are told.
  
  Queued messages in a chat that switched provider are shown again after a restart, paused until you resume them.
  
  A message sent while a chat's worktree is being created now waits for the worktree instead of being cut off partway.
  
  The context meter now uses the new model's limit after you switch models in a Claude chat, instead of keeping the old one until the next turn ends.
  
  Attaching a chat to a worktree while its agent is still starting no longer leaves a second agent running in the old folder.
  
  Export as Markdown now saves the file to your Downloads folder in the desktop app, and says why if it could not.
  
  A setting you change on a coordinator just before opening its chat no longer shows the old value afterwards.
  
  Find in a chat now highlights the word it found in your own messages and scrolls to it, also when it was hidden behind Read more.

- [#1462](https://github.com/qlan-ro/mainframe/pull/1462) [`8a7ce2f`](https://github.com/qlan-ro/mainframe/commit/8a7ce2f5c58827d4c801f8c95579519655fefe4a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - "Clean up history" says how many attached files go with completed tasks. It now also removes archived sessions whose last turn was stopped or cut off.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A task you handed to another agent shows how long it took, also when it finished after the agent that started it moved on. Pointing at a button with a cut-off name shows one tooltip with the whole name instead of two. Closing the tab of a running launch keeps it closed. In a diff, a changed word is one mark, not a row of beads.
  
  A changed file name in a merge window, a failed update, the warning under a branch name and the empty workspace each say what they need to without breaking over two lines.
  
  When you pick a folder on another of your computers, the list includes the folders you used there with Claude Code or Codex. Both computers need this version.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A command in an answer has "Put in terminal" beside Copy. It opens a terminal in the session's folder with the command typed in, and nothing runs until you press Enter. If a terminal can't open, a notice now says why.

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open folder in the worktree menu opens the worktree's folder.
  
  A new session sends its first message even when the chosen model does not have your default effort level. It uses the level the picker shows.
  
  A permission mode you choose in a new session while another provider is loading is kept.
  
  The Compact conversation button in the context card works for Claude sessions.
  
  When a session refuses a change of permission mode, effort or feature, the app says so and shows the reason.
  
  Antigravity chats without a chosen model keep the thinking level of the model they run on, and start even if your preferred level isn't available there.
  
  The context meter no longer shows an old number after you switch a chat to another provider or approve a plan with Clear context. It fills in again when the new session reports its usage.
  
  SVG, HEIC and other images an agent cannot read directly are now passed to it as files, so the message no longer fails.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dictation shows one recording line. Enter finishes it, Esc discards it, and voice turns off once your words are in the message box.
  
  In a new session you can choose the model and permissions before the project. Recent projects show their icon and when you last used them.
  
  The branch menu suggests a new worktree first, and a busy folder says so beside the button that moves you out of it.
  
  Live voice keeps its time and cost in view while you type.
  
  The model menu names the model its effort slider changes. While a change waits for your answer, it marks the model in use.
  
  Unattended says what it may do: edit, run commands and go online without asking.
  
  The context card groups instructions and tools into one part you can open. Permission cards show Details only when there is more to see.

- [#1432](https://github.com/qlan-ro/mainframe/pull/1432) [`9d96d3d`](https://github.com/qlan-ro/mainframe/commit/9d96d3dd50c559d8ed518d78a8a3a7df7d1b425f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A project's coordinator is now called Coordinator instead of Atlas. A coordinator with a name of your own keeps it. One also stays Atlas while another of your bots there is already called Coordinator.
  
  You can tell whose coordinator you are looking at. Outside a project's own list, a bot is written with its project, such as "Northwind / Coordinator", on the desktop and on the phone. A project's page starts with the same two names, and Home with "Home / Personal assistant". Notifications on your phone and your Mac, and the panel that asks for a Mac app, use the same name.
  
  In the sidebar every project says "Coordinator" after its name and Home says "Personal assistant". The title of a running session shimmers in place of the ring. With reduced motion a still ring stays.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Retry slow lists, failed removals and rejected pushes where you started them. Review keeps every line of a comment visible, and the worktree panel shows the whole reason when it can’t load. Search the overflow menu when more than eight workspace tabs are hidden.
  
  Settings switches respond across the row. More controls explain why they’re unavailable and show their shortcuts. Task descriptions keep their size when you change the chat text size. Code and footnote numbers in messages are never smaller than the interface’s smallest text.
  
  Opening the changes of a deleted file shows the text that was removed instead of “Path outside project”.

- [#1483](https://github.com/qlan-ro/mainframe/pull/1483) [`4def7f4`](https://github.com/qlan-ro/mainframe/commit/4def7f446f43d679e52eb3d7492fce2506aca589) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Artifact drafts keep the selected file on reload and preserve Windows line endings. Undo says how many changes it removes. If the draft changes while you edit, you can compare every edited file and save the ones that remain. Edit reuses your draft of the latest version. You can review new changes without losing your version note. Publish confirms success even if the worker disconnects.

- [#1499](https://github.com/qlan-ro/mainframe/pull/1499) [`d4afed0`](https://github.com/qlan-ro/mainframe/commit/d4afed0bd8d191768aea3025ade32972bbd43c58) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Saving a file in the editor keeps Windows line endings and no longer adds an extra blank line.

- [#1488](https://github.com/qlan-ro/mainframe/pull/1488) [`53623c7`](https://github.com/qlan-ro/mainframe/commit/53623c7b98cd775f5e8d109516babc967568dcfb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The editor checks for newer text before saving and asks which version to keep. If it can’t reload a file, saving pauses until you retry. If a save would make the file too large to reopen, you can shorten your edits and try again. Text files that aren’t UTF-8 open read-only. The HTML viewer rejects invalid UTF-8.

- [#1375](https://github.com/qlan-ro/mainframe/pull/1375) [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Multi-line values exported from your shell profile now reach agents and terminals whole.
  
  The desktop app's log now records why something failed, including the error, code and path.
  
  Changing the update channel now checks for updates right away, so the update button no longer offers a version from the old channel.
  
  The window keeps its size and position when you quit with it slightly past the left edge of the screen.
  
  Diff tabs are now read-only, so you can no longer type changes there that could never be saved.
  
  In a chat without a project, files now open from the computer the chat runs on and are marked read-only, instead of accepting edits that could not be saved.
  
  In a Markdown file's preview, links to other files and to headings now work, and images stored next to the file are shown.
  
  If a GitHub sync is interrupted, the sync report now keeps the task text that the sync had already replaced.
  
  Unlinking a GitHub repository while an import or publish is running no longer leaves tasks paired with issues from the old repository.
  
  The Result value of an automation's event trigger now says what it holds: how the chat session ended, what the other automation's last step returned, or the error it stopped with.
  
  Automations that start when another automation finishes or fails no longer offer a Chat value, which was always blank.
  
  Automations that start when a chat session finishes no longer start for the chats of automation steps or for tasks an agent delegates, so they can't restart themselves through those chats.
  
  Adding a result or form field to an earlier automation step no longer changes which value a later step sends.
  
  Review opened from a new session now shows and commits the changes in the folder or worktree chosen for that session, not the project's main folder.
  
  Importing GitHub issues now tells you how many were imported and why each of the others was not.
  
  The GitHub button on the Tasks board no longer stays on "syncing…" after a sync started on another device has ended, and the tasks that sync changed now load.
  
  A full disk or a crash while saving no longer erases your list of paired computers, and the app tells you when pairing, renaming or removing one could not be saved.
  
  Review now updates the open diff when the file changes again, and keeps your comments on their lines.
  
  You can now comment on a line in Review from the keyboard: put the cursor on it, or select lines, and press Enter.
  
  The changes button now updates after a commit in Review and when the agent finishes a turn.
  
  The changes button stays visible while the agent edits, and Mainframe scans the repository less often.
  
  If you close Review or switch sessions during a commit, a message now tells you whether the commit succeeded.
  
  You can now save a token for an HTTP request step in an automation, and each HTTP step keeps its own token. The token is deleted when you save the automation without that step, or delete the automation. A run whose token is missing says to connect it again.
  
  The command preview in an automation now shows where values are filled in and warns when quotes would stop that.
  
  Adding a question to an Ask me step after removing another no longer makes two questions share one answer.
  
  Removing a question from an Ask me step no longer hides the questions that depended on it.
  
  A Run command step set to run in the worktree now runs where the nearest earlier agent step worked, instead of always failing.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Searching for a file in one folder finds every match, also in a project with many files of that name.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switching, merging and rebasing with uncommitted files starts at once. After a switch the notice says how many changed files came along and has "Switch back". If Git refuses, the notice names the file in the way.

- [#1484](https://github.com/qlan-ro/mainframe/pull/1484) [`fbe9885`](https://github.com/qlan-ro/mainframe/commit/fbe9885e9c7ee5a6480f4ea1f2f4d9fb9480991a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Interactive pages with Saved data keep changes across reloads and when you close the artifact. Two windows can save different entries without erasing each other's work. The warning clears when a save succeeds. Empty links leave the page in place.

- [#1464](https://github.com/qlan-ro/mainframe/pull/1464) [`ff45ff9`](https://github.com/qlan-ro/mainframe/commit/ff45ff99031a7a6d12d4de9dca69369c0c6b80ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - New sessions keep the permissions you chose when switching projects or providers. You can take a permission change back while the worker is still responding. Middle-clicking a link opens your browser, and a broken message leaves the rest of the chat usable.
  
  Web tabs remember the local address of a remote server. Review separates distant edits in long files and reuses the comparison while you type a comment.

- [#1497](https://github.com/qlan-ro/mainframe/pull/1497) [`1b3dc25`](https://github.com/qlan-ro/mainframe/commit/1b3dc2598726fccb6a54e8089db8d57958697771) Thanks [@doruchiulan](https://github.com/doruchiulan)! - GitHub sign-in in an automation now survives brief connection drops and keeps edits you make while waiting for approval.

- [#1381](https://github.com/qlan-ro/mainframe/pull/1381) [`3ff64ff`](https://github.com/qlan-ro/mainframe/commit/3ff64ff1c63ac875bc8d8d8b36cebf08356b0fec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude now asks for approval while it plans in an Interactive or Auto-Edits chat, and so does a helper it starts in plan mode. Before, commands could run without asking.
  
  On Claude Code older than 2.1.300, a running chat can no longer switch to Unattended. A chat started in Unattended and then changed to Interactive or Auto-Edits can't turn on plan mode there. Mainframe tells you to update Claude Code or start the session again.
  
  When a running chat can't change its model, permission mode or plan mode, Mainframe now says why.
  
  An automation's agent step shows the permission mode and model its run will use, including the defaults you saved in Settings.
  
  An automation's agent step moved from Auto to a provider without Auto now runs as Interactive.
  
  A chat you continue on another of your workers keeps its model, permission mode, plan mode, pin, tags, pull requests and bookmarks. It never gets a freer permission mode than it had.

- [#1465](https://github.com/qlan-ro/mainframe/pull/1465) [`613e0e2`](https://github.com/qlan-ro/mainframe/commit/613e0e282c3f29ae4f8070da9519855a4536f2dc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Saving a task keeps edits to other fields and asks before replacing a competing change. If someone deletes the task, you can save your draft as a new one. GitHub sync checks for edits made while it ran.
  
  New tasks show labels and dependencies for the project you pick. You can remove unavailable dependencies, paste several pictures at once and cancel a picture removal.

- [#1380](https://github.com/qlan-ro/mainframe/pull/1380) [`8752500`](https://github.com/qlan-ro/mainframe/commit/8752500e5460fa7b49b39af576763ef2d520f36a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Typing in a line that has a comment no longer joins the lines below it.
  
  Starting a shared task leaves an unfinished new session as it was.
  
  Undo after removing the comments on a file no longer puts them into another message.
  
  A message no longer goes to another session when you open that session right after you press Send.
  
  The app keeps working when its local storage is full. Saved tabs of archived and deleted sessions are cleaned up.
  
  Opening a session on another worker no longer ends the commands running in your terminals.
  
  Removing a worker or signing out says when it closes terminals.
  
  Moving a chat to a worktree or deleting a worktree asks first when files there have unsaved edits, and names them.
  
  Uninstalling a skill you wrote yourself asks first, because its files are deleted for good.
  
  The Remove project question says that artifact drafts, the project's own bots and its instructions are deleted for good. If the project is on several computers, it names the one whose copy goes.
  
  Switching to another worker no longer shows the previous worker's automations. An automation you were editing keeps its unsaved changes until you are back on its worker. What you type while an automation is being saved stays in the editor. Leaving a new automation while it is saved and pressing Create again no longer makes a second one.
  
  In the automation editor, removing a block that holds steps or disconnecting a shared login asks first. A double click on a bin no longer removes the next step too.
  
  Discarding a temporary session asks first when it has messages, is working or waits for you, and says what is deleted for good. The button shows a bin instead of the archive box.
  
  A comment you started on a change in the chat stays under its line, marked “Not in your message”, when you comment on another line or open another session. An unfinished edit of a comment in Review stays too.
  
  Answers you started in an automation run stay when you look at another run, until you send them or the run ends. A question you skipped stays skipped.

- [#1502](https://github.com/qlan-ro/mainframe/pull/1502) [`15bb02c`](https://github.com/qlan-ro/mainframe/commit/15bb02c4bf5ec50380b03b0e4ab6ef511f6e73f9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Large CSV previews, Review and the file tree draw nearby rows as you scroll. Find rows waits for a pause in typing on large tables. CSV columns stay in place as you scroll. Drag to select text in a cell or an open row without toggling it. In Preview, Select All and long drags only cover rows currently rendered. Switch to Source to copy the whole file.
  
  Files keeps linked folders under their own names and skips links back to a parent. The editor tells you when a file is read only, and Reveal in Finder reports failures.

- [#1470](https://github.com/qlan-ro/mainframe/pull/1470) [`3f792fb`](https://github.com/qlan-ro/mainframe/commit/3f792fba3ee8c4c77a8d7a9716daf84dce71d2e7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Text you type right before you quit or restart the app is there after the next start, in the message box, in an open file and in a quick task.
  
  The app no longer offers an update that needs a newer macOS than your Mac has.

- [#1449](https://github.com/qlan-ro/mainframe/pull/1449) [`572d3ca`](https://github.com/qlan-ro/mainframe/commit/572d3ca1984c042d471ee01be14a5e67970cb2a4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replies no longer fill up with screenshots nobody asked for. A picture shows in a reply only where the agent places it. One it only links stays a link, also with "Show files in the chat" on. Agents are told to leave out the screenshots they took to check their own work, and to show a picture when you ask for one or when a visible change is the point.

- [#1440](https://github.com/qlan-ro/mainframe/pull/1440) [`58de669`](https://github.com/qlan-ro/mainframe/commit/58de669b391575c68fcddc6f3b7c8123e6e11d6c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - In Home you mention a project's coordinator by its full name, such as "@larder-web Coordinator". Type part of either name to find it. Each coordinator is listed once.
  
  Your message goes straight into that coordinator's own conversation, with its attachments, quotes, notes, tasks and references. Home keeps one line, "Sent to larder-web / Coordinator", that opens the conversation and gets a dot when the answer is there. If the message can't be sent, your draft stays in Home.
  
  The choice between Ask, Continue in project and Delegate is gone. Chats started that way stay readable.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A file that was moved but not staged counts once in "Review 3 files", with none of its lines, and a moved picture is listed as moved too.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Files unfolds to the file you have open and follows you to the next one, and what an agent adds or deletes appears by itself. Its search field finds file names first and the lines that contain the word below them, so the separate find window is gone. "Find in folder" limits the same field to one folder.
  
  A right-click in code offers "Go to definition" and "Find all references" only in the languages where they can work. "Quote reference" is gone, because "Add to message" already brings the file, the lines and their text.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - What you start, pin, hand off, share and archive is called a session everywhere. Chat is the place where you read and write, a side chat, or talking with a bot. A helper is a sub-agent, named after its provider when that is another one, such as "Codex sub-agent".
  
  Messages that say something failed name the worker, Mainframe, Claude Code or Codex, and say what you can do. They no longer speak of a daemon, a CLI or a project root. "Use CLI setting" is now "Use Claude Code's setting" or "Use Codex's setting".
  
  When a session's worktree or transcript was deleted, the card is shorter, and its last button says what it does: Archive, or Discard for a temporary session. Every permission request is refused with Deny.

- [#1437](https://github.com/qlan-ro/mainframe/pull/1437) [`4c39b63`](https://github.com/qlan-ro/mainframe/commit/4c39b637d61016969a9041518ba0a4f796d8ba66) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Files that a chat without a project links to now open: pages, pictures, PDFs, CSVs and text, in older replies too. If Mainframe can't tell where a file is, it says so in a sentence. The session panel of such a chat now lists the files it mentions. Claude, Codex and Antigravity are now told to link files by full path.

- [#1486](https://github.com/qlan-ro/mainframe/pull/1486) [`075bd65`](https://github.com/qlan-ro/mainframe/commit/075bd65325f6d48e1d528851555fdcce8c5bf2ae) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On the phone, an HTML preview in a chat can no longer open a website by itself or put a false error or state in the chat. The app listens only to the chat page, not to what runs inside a preview.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Find waiting sessions first, answer requests from the list and undo an archive. Open a project to start a session, manage workers in Settings and review queued messages one at a time. Pair by scanning a code from Remote access or `mainframe pair`, and choose whether request details appear in notifications. A short command can then be allowed or rejected from the lock screen.
  
  When two devices answer the same request, the one whose answer wasn't used now says so. A session that failed keeps saying so when the agent refuses the next message.
  
  A session archived on the phone leaves the list at once, and its worker archives it only when the time for Undo has passed and nothing new happened in it. An older worker is asked to update first. The phone asks first when archiving would stop work, and says when a side chat is deleted with the session. For a session with a worktree, the phone shows what the worker's safety check found and offers to delete the worktree only when nothing would be lost.
  
  When a launch asked something while the phone was away, the console on the phone now shows the question before you can type an answer.

- [#1382](https://github.com/qlan-ro/mainframe/pull/1382) [`2c482cd`](https://github.com/qlan-ro/mainframe/commit/2c482cd02c82bc45736fd1ffa471c3e1d07f2da7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A new session on the phone runs with the settings you chose. Retrying a failed first message, or changing the defaults on the computer, no longer swaps them. A quick double tap on the permission button no longer picks a mode, and a new session you left and reopened keeps its plan mode and model.
  
  The phone no longer loses a message without telling you. If the conversation reloads or the app restarts before a message is delivered, the message goes back to the message box. This also holds when you write something else while it is being sent. The phone says when it may have arrived anyway, and when its photos are gone. Sending it again unchanged does not deliver it twice or start a second session, and another first message does not land in a session that already started. A message that comes back keeps its quote and the sessions it names. A message that did arrive no longer comes back as unsent, and leaves the message box when the conversation shows it.
  
  A message you send, or a Stop, right after the connection returns goes out at once, also when an earlier attempt to connect hangs. Other chats open while photos still upload. A held message shows again if the phone closed the conversation while sending it.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A chat with a bot on the phone shows only your questions and its answers. Hold an answer for its time and its steps. A request stands in the chat, and the bot's model and permissions are behind its name.
  
  Hold a session on the phone to read its last answer, or what it asks, without opening it. A message that didn't go out shows as "Not sent" in the list and waits above the message box with Send now, Edit and Remove. Search looks in every project, in archived sessions, in branches and in the chats themselves, and finds a session by its pull request's number. The title and the tabs get small while you scroll down, and a tap on the open tab goes back to the top.
  
  A short drop of the connection no longer covers the phone's chat or closes the keyboard. A line above the message box says that it reconnects, and after ten seconds which worker can't be reached. A tap on it lists the workers that do answer, with what waits on each. The phone asks about notifications the first time an agent works in a chat instead of right after pairing. Usage and provider versions in Settings stay fresh by themselves, so Check and Refresh are gone.
  
  Tap a notice about a request on the phone, and the session opens with its name and that request at once, before the chat has loaded. Reject and Allow once work right away where the notice offers them, and the card says so when the request no longer waits for an answer. Projects lists what you used last first. Hold a project to pin it to the top or hide it.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A session you write in from your phone or another computer moves to the top of the sidebar, as it does when you write in it on this Mac.

- [#1375](https://github.com/qlan-ro/mainframe/pull/1375) [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Running a launch configuration whose port is already taken now says so instead of showing the other server's app. Docker Compose and Podman configurations still attach to containers that are already up, and a restart waits for the old server to let go of its port.
  
  When a launch script crashes, the other servers it started are stopped too.
  
  Stopping a remote preview while it is still connecting no longer shows a tunnel error.
  
  A remote preview whose tunnel dies gets a new one by itself, and says so when it can't.
  
  Closing a remote localhost tab and opening it again right away no longer fails.
  
  If the background service stops, the app now starts it again and shows why it went down.
  
  Reloading the window now ends the programs that were running in its terminal tabs.
  
  The app now repeats a failed 'at the desk' report within seconds, so your phone stops getting alerts while you work at the Mac.
  
  While you work on a paired computer from the desktop app, that computer now holds back its phone alerts. They stay held back until nobody is at any of the computers that work with it.
  
  Launch configurations your agent adds or changes show up in the list without switching chats.
  
  After the background service restarts or the connection drops, a dev server that no longer runs shows as stopped, on the desktop and on the phone.

- [#1466](https://github.com/qlan-ro/mainframe/pull/1466) [`6c64f15`](https://github.com/qlan-ro/mainframe/commit/6c64f15d61fa3cea5260b4572be47e6f8c95afb1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Project Overview lets you change or stop sharing a session even when its original computer is gone. Before you leave or delete a shared project, Mainframe warns you to copy private edits to published artifacts.
  
  If Create loses the reply, retrying with the same name, folders and worker in the open dialog opens the project you already created. If someone changed the folder list, Mainframe shows the latest folders before you try again.
  
  My instructions shows what changed on another computer before you save over it. Saving project instructions keeps edits you typed while the save was in progress. Adding a space at the end of a note no longer triggers a duplicate warning.
  
  Coordinator changes reach project workers and wait for pending answers. Replacing a coordinator also updates its conversation on a paired worker. The new chat stays movable until you start it.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A new automation opens ready to write: every day at 09:00, with the cursor in the request. It takes its name from the request, and you can rename it in Edit.
  
  Add step is one list with a search for steps, actions and blocks. Repeat is one step, and you choose on its card how it repeats. Controls that did nothing are gone: attachments on Ask agent, and "Keep going" on Ask me and Notify me.
  
  Steps are quieter cards. What is missing stands beside the step's name, and the bar at the bottom names each unfinished step once.
  
  Settings part their groups with space instead of lines. New task and New bot start with a larger first field, and the boxes for a pairing code fill the window.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On the phone, a table of sentences now reads as one block for each row, and a table of numbers keeps its first column in place while you slide the rest. Diagrams and folder trees made of characters keep their shape, use the full width of the screen and show Copy when you tap them.
  
  Find in a chat lists the matches above the field while you type. The keyboard goes away once you choose a match, step to one or press Search, so you can read. When you quote something while Find is open, the message box comes back with the quote in it, and Find remembers your word.
  
  Tap a spot in a picture and it opens right there, about as large as on your Mac. Move it with one finger, or press Whole picture to see all of it.
  
  An opened file has one bar with its name, and the message box steps aside while you read. Quote something from the page, and a short note says it was added to your message. Back and the edge swipe go one step back, from a linked file to the same line of the report and then to the chat. × goes straight to the chat. Reports show the pictures stored beside them and open the files they link to. A picture that didn't load gives its name and has Try again.
  
  On the phone, a sub-agent, a delegated task and a workflow's agent each keep two lines in the chat: the name, and what it does now or what it found. Tap one to open its page with what it was asked and its steps. Stop is at the bottom of the page, where that agent can be stopped alone. Going back returns you to the same place in the chat. The name of the file in a running step shows again.

- [#1427](https://github.com/qlan-ro/mainframe/pull/1427) [`1c547a7`](https://github.com/qlan-ro/mainframe/commit/1c547a7990a278c7555be5cf92eb1c5878cf887e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The desktop app releases older messages and tool results when you jump back to the latest messages in a chat.

- [#1481](https://github.com/qlan-ro/mainframe/pull/1481) [`890332a`](https://github.com/qlan-ro/mainframe/commit/890332a9b47bc68c64856b575700848bec9e89ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - If GitHub sync stops during a retry, the next successful sync reports the issue text or status it replaced.
  
  Replacing a coordinator now waits for background work, side chats and pending decisions before publishing the change.

- [#1462](https://github.com/qlan-ro/mainframe/pull/1462) [`8a7ce2f`](https://github.com/qlan-ro/mainframe/commit/8a7ce2f5c58827d4c801f8c95579519655fefe4a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remote access you turn off from another computer stays off after a restart. Settings says when the tunnel couldn't open and is being tried again, lets you stop that, and shows why a stop failed.

- [#1495](https://github.com/qlan-ro/mainframe/pull/1495) [`8c6758c`](https://github.com/qlan-ro/mainframe/commit/8c6758ca38301ec19afe112ddd9fa409993a483c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A removed bot can no longer ask for your credentials or use them, and its waiting requests go away. A declined request stays declined, also when the agent asked twice at once. An expired request no longer blocks the next one, and a chat whose agent crashed stops asking. For another Mac that approves its own requests, Mainframe now says “Approve this on” that Mac.

- [#1384](https://github.com/qlan-ro/mainframe/pull/1384) [`80a513b`](https://github.com/qlan-ro/mainframe/commit/80a513bddea88543aa41dee23da445f37b069ca6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A commit from Review now takes only the files Review lists. If the files changed after the list was loaded, nothing is committed: Review shows the updated list and keeps your message. The list also follows the work of other sessions in the same folder. A repository cloned inside your project is no longer added to the commit, and a renamed file no longer hides another change from the list. A file you marked as viewed counts as not viewed again once it changes.
  
  The shortcuts that switch sessions no longer work behind an open dialog, and ⌘W works again while the session panel floats over the chat. When the session changes behind Review, your message no longer carries over to the other session's files.
  
  Review can now continue a stopped rebase, and finish a merge where you kept your own version of every file. While a rebase is stopped, the Branch view says so instead of showing no changes.
  
  A new branch or worktree now starts at the commit you are on when no branch is checked out, so it includes the commits you just made.

- [#1461](https://github.com/qlan-ro/mainframe/pull/1461) [`0de40df`](https://github.com/qlan-ro/mainframe/commit/0de40dfde178a8d667c53db7b12cd376816685ba) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Review keeps the commit message you typed and the files you marked as viewed when you close it, until you commit. Escape in the find bar closes only the find bar.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A finished commit closes Review, and a notice says how many files it took. The page that only had "Done" and the five prefix buttons are gone. If the commit fails, Review stays open and says why.
  
  A file that only moved is one row in Review instead of a deleted and a new one. Moved and generated files, such as pnpm-lock.yaml, stand folded at the end of the list, and you don't have to mark them.

- [#1383](https://github.com/qlan-ro/mainframe/pull/1383) [`ede7602`](https://github.com/qlan-ro/mainframe/commit/ede76027021bcbb7ce2a6feae83cb9397962ce08) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work now happens in the folder you chose, or fails with a message, instead of quietly using another one.
  
  A task your agent hands off runs in the folder its own session works in, also when a project has several folders, and gets the session's additional folders. Agents can start a new worktree from a branch with characters such as #, @, + or accented letters in its name.
  
  In an automation, a command needs a project and no longer runs in the project you added last when "All projects" is chosen. Read file, Write file and Append steps with a short path use the project's folder. Steps that need no folder, such as web requests, also work when you have no project.
  
  Before the first message of a session set to another worktree or folder, the Files panel, the editor, the @ and / menus, the Codex model settings and Launch use that worktree or folder.

- [#1485](https://github.com/qlan-ro/mainframe/pull/1485) [`ad5e2d3`](https://github.com/qlan-ro/mainframe/commit/ad5e2d384df59b0d690f10d106a6995d6bbfe3aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work that still runs is no longer ended without a word. A session with background agents, commands or planned wake-ups is not closed for being idle. While agents or commands run in it, it can't move to another worktree, computer or provider, and the message says why. If only scheduled work would end, switching the provider lists it and asks first. Removing a project or discarding a session leaves the commands of other sessions in the same folder alone.
  
  Servers and links stop when their session goes. That covers a session that moves to another folder, a discarded session, a server whose first process had already ended, and the link of a server tab once no app has been connected for 30 minutes. Your own terminals stay open when a session changes folder, and emoji no longer shift the text in them.

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Unsaved file edits no longer overwrite newer work by accident. When you come back to a file with an unsaved edit and the file has changed since, the editor says so and lets you choose. Choosing Keep mine is remembered until the file changes again. After a lost connection, open files show what changed in the meantime.
  
  Unsaved edits survive quitting, updating and a crash. The file opens with your edit and its unsaved mark, even if you had closed its tab. If there is no room to keep a copy of an edit, Mainframe tells you to save the file.
  
  The editor tells you when an open file was deleted on disk, and saving creates it again. Saving replaces a file in one step, also in an automation, so a failed save no longer leaves it empty or cut short.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tasks are harder to lose. Deleting a task asks first, and so does closing one with unsaved changes. An image you paste into the description of an existing task is now saved. You can open task cards with the keyboard and start a session from an open task. Labels are created only when you choose to.
  
  A private task moves to In progress when the first message of its session goes in, whichever device sends it. A message you take back before the agent has it leaves the task alone. Tasks of sessions you already started stay where they are.
  
  If you remove a project and add the same folder again, its tasks are back, also when the project used it as a linked folder. The dialog for removing a project says what happens to its sessions and tasks.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A page in the chat, an open artifact and an opened report have "Save to Downloads" in their … menu. You get one file with its pictures inside, ready to attach to a mail. The card of a captured whole page now says "Whole page".

- [#1453](https://github.com/qlan-ro/mainframe/pull/1453) [`01cb0bb`](https://github.com/qlan-ro/mainframe/commit/01cb0bb4f7c11c5f47810e2879913d2018b75621) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a chat's history whole when you jump to an old message and scroll down past the point where it was compacted. Before, the chat stopped there. A sub-agent's steps also stay in order when a page you retried answers late.

- [#1366](https://github.com/qlan-ro/mainframe/pull/1366) [`c7fcb53`](https://github.com/qlan-ro/mainframe/commit/c7fcb53a7d4890d4a1cf451ba722efb203679e4f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pressing outside an open select list closes it when you let go, so you can move back into the list and keep it open.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The label on Review shows only its shortcut while the button already says the rest. On a phone, Always allow stays on one line when it saves several rules.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Search Settings and choose defaults for new sessions. A credential request now also shows in the session that asks, and you can allow it once or in every session. A plugged-in Mac can stay awake while remote access is on. Project settings now show who can read each note and give each bot its own page.
  
  Setup Advisor says how to apply each suggestion. It can also put the steps you select in a new session's message for an agent to carry out. You run steps that need credentials yourself.

- [#1482](https://github.com/qlan-ro/mainframe/pull/1482) [`2efdd76`](https://github.com/qlan-ro/mainframe/commit/2efdd76a0f9a0d3cb227a9780259f19b76fb6577) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When someone loses access to a shared bot, the work and schedules they started with it now stop. A removed bot can finish the answer it is working on, and its schedules stop. Their chats stay readable for everyone else who can use the bot.
  
  The project owner can now stop any run of a shared bot, on the desktop and the phone.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Change the chat text size with ⌘+ and ⌘− and reset it with ⌘0, or choose it in Settings under Appearance. Long selection lists now offer search. Buttons, fields and confirmation dialogs can explain what went wrong where you acted. In a list with a search field, the arrow keys also show the full text of a name that is cut off.
  
  ⇧⌘H opens Home and ⌥⌘T opens Tasks.
  
  If the sidebar, the chat, the session panel or a page such as Settings breaks, the rest of the window keeps working. In a small window the sidebar gets narrower, so the chat keeps enough room.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A message you send now reaches the agent at once, also when only background agents or workflows are running and when older messages wait in the queue. Before, it waited in the queue until they finished. The message box says when a message would wait for background agents, and the phone offers Steer in every chat that has messages. A message that has to wait, for compaction for example, says what it waits for and can be taken back.

- [#1376](https://github.com/qlan-ro/mainframe/pull/1376) [`0b62e5f`](https://github.com/qlan-ro/mainframe/commit/0b62e5f7985743aa77c37e722b6cad99de733512) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A dev server that is still running after its worktree was deleted now stays in the Launch section and in the phone's Sandbox, where you can stop it.
  
  The desktop launch console now keeps the line breaks a process prints, so error traces and startup banners are readable.
  
  Starting a session from a task now uses your default provider and its plan mode setting instead of always using Claude.
  
  Mainframe now warns you when you close a task whose dependencies are still open.
  
  Starting a session from a task now attaches the task's images to the message.
  
  Deleting a task, or clearing completed tasks, now also removes its attached files from disk.
  
  GitHub sync no longer removes a task's labels when your account cannot set labels on the repository.
  
  A Run command or Read file step set to treat its output as Lines can now be used in Repeat for each, and an If on it offers the list comparisons.
  
  An automation that waits past midnight inside an If or loop on today's date now continues in the branch it started, instead of switching to the other one.
  
  Mainframe now opens right away when an automation was interrupted partway, and finishes that automation's remaining steps in the background.
  
  Pressing Escape in an automation text field now closes the suggestion list and keeps it closed, so the next Enter starts a new line.
  
  The Automations sidebar now shows "Needs you" only when an automation has a question for you or its agent waits for your permission, not while its agent works or a Wait step runs.
  
  When Codex asks to change files, the permission card now names each file and shows the changes in its details.
  
  Codex chats now ask you before running a tool from your own MCP server that needs approval, instead of declining it. In Unattended mode the tool runs without asking.
  
  When Codex asks for network access, the permission card now names the site.
  
  Quitting or updating the app now gives agents time to shut down, so a dev server they started no longer keeps running.
  
  You can switch provider, or to a model that restarts the session, while a command from before an app restart is still running.
  
  A dev server or other background command that survived a restart is no longer shown as stopped when the agent's process closes, and it no longer blocks approving a plan with Clear context.
  
  A session opened in an existing worktree now remembers which project folder it belongs to, so archiving, moving or recreating that worktree works in the right repository.
  
  A skill sent as the first message of a new Codex chat now runs, even when the skill list is still loading.
  
  A message sent right after stopping an unresponsive Claude turn now starts a new turn instead of staying paused in the queue.
  
  A chat saved without a permission mode now shows Interactive, the mode its agent really runs in, instead of your current default.
  
  After you change provider defaults in Settings, an open chat keeps showing the effort and Fast settings its agent is really using.
  
  Reopening and saving an automation no longer breaks a variable that is followed directly by text, such as `.log`.
  
  Inside a Repeat within a Repeat, automation steps can now use the outer item as well as the inner one. In text there, `$item` now means the item of the outermost Repeat, and `$item_2` that of the next one in.
  
  A Claude workflow that ends while you are disconnected or in another chat now shows as finished when you return.
  
  A chat you opened while offline now loads by itself when the connection returns.
  
  Find in chat now scrolls to the matching words in long replies instead of the middle of the reply.
  
  The first Enter in Find now shows the match the bar counts as current instead of jumping to the oldest one.
  
  Closing Find in chat now returns the keyboard to where you were, or to the message field.
  
  Temporary chats no longer offer to move to a new worktree, which used to restart the agent with no memory of the conversation.
  
  When an agent shows an image again at the same path, the new message shows the current picture, and an image that failed once is tried again.
  
  File links with a line number such as src/a.ts#L42 in a reply open the file at that line.
  
  Links to files in the project root with a line number, such as package.json:12, open the file at that line.
  
  You now get the Session Error alert, also on your phone, when an agent's process dies in the middle of a turn.
  
  A turn that has to be forced to quit after you press Stop now shows as stopped instead of as an error.
  
  Reopening a chat whose agent crashed no longer leaves a process running after the chat goes idle.
  
  The context meter now updates after Claude compacts an idle chat.
  
  Automation steps that use Codex now run the skill you pick with / at the start of the prompt.
  
  Long automation notifications now reach your phone, shortened to fit.
  
  Tapping an automation notification on your phone now opens the agent's session.
  
  If the network is not ready when Mainframe starts, remote access now keeps trying until it connects.
  
  Removing a credential now also ends the requests that were waiting for it.
  
  Removing a paired device now also closes the connections it has open. Its old access stays ended when you pair it again.
  
  A session that starts with only an image or file can now be shared, and one sent after a stopped reply no longer keeps the session from being moved.
  
  Tasks delegated from a chat without a project now run in that chat's folder, so the helper agent sees its files and saves its work there.
  
  Codex chats show pictures from connected tools as pictures and their text as plain text.
  
  Files that Codex creates or deletes show their content in the chat.
  
  Reopening, forking and restoring Codex chats, listing Codex skills and generating titles use the Executable Path from Settings.
  
  Edits by Codex helper agents show their changes after a reload.
  
  Earlier steps of a Codex sub-agent can be opened, searched and exported.
  
  The phone no longer shows an alert or plays a sound for the chat you are already reading.
  
  Sessions that finished or began to wait for you while the app was disconnected are now marked unread when it reconnects.
  
  The phone's Sandbox now shows and controls the servers of the folder its session works in, so a worktree's server is no longer mixed up with the main project's.
  
  Pairing an SSH worker again while you are using it now reconnects the app to it, without switching away and back.
  
  Adding a worker by an address you already paired on the desktop now renews that worker instead of listing it twice.
  
  Agents and terminal programs can now ask to control other Mac apps, such as Finder; macOS asks you before it allows each app.
  
  Accented letters now show and copy correctly in the built-in terminal on Macs whose shell files set no language.
  
  The built-in terminal now follows your own oh-my-zsh dotenv plugin settings.
  
  If another Mainframe background service already runs on this computer, the app now says the port is taken and connects once its own service has started.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tasks stand as white cards on one pale grey page, without panels or lines, and an empty column is one short block. In the list on the left the titles start near the edge, with the number at the end of the row. The status ring stands once, before the group's name, and shows in a row when you point at its mark. The search finds any word of a task: its number, type, priority, label or person too. It replaces the menus for type, priority and label. A GitHub sync that overwrote nothing no longer puts a strip above the board.
  
  The small windows for branches, worktree and permissions share one width and one search or title line at the top. Space parts their groups instead of lines, and a long worktree note is plain grey text.
  
  On the page of a new session the title, the names, the rows and the project all start on one line. The project and branch are a plain line above the message box, without a second outline.
  
  The windows for conflicts, folders and keyboard shortcuts have one width, a large title and no lines, with the explanation right under the title. Conflicted files show their whole path.
  
  New bot asks for a name and instructions. One line says what else the bot gets, and opens those fields when you press it.
  
  A closed automation step shows a value in its text as a chip, not as `${today}`.

- [#1379](https://github.com/qlan-ro/mainframe/pull/1379) [`e11ef03`](https://github.com/qlan-ro/mainframe/commit/e11ef039577dcd11a6aee9595bd66b5b99c19728) Thanks [@doruchiulan](https://github.com/doruchiulan)! - What you type goes where you are looking. Opening a session no longer puts the cursor in the chat beside it, a question in one chat no longer takes the keyboard from another, Tab stays inside the Create project window, and ⌘T puts the cursor in the new tab's address bar. Ctrl+Tab switches chats from a terminal, and a half-typed address survives a switch to another app and no longer moves along to another session.
  
  Enter picks the highlighted file or command from the @ and / lists while the agent works, and no longer sends the message while files are still being searched. The highlight stays on the item you chose, and the list scrolls with the arrow keys. Sending two files with the same name no longer crashes the window.

- [#1385](https://github.com/qlan-ro/mainframe/pull/1385) [`35c2705`](https://github.com/qlan-ro/mainframe/commit/35c27052ee85a3df8ea219c3eab2307f637e8c5a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Claude chat in Unattended no longer stops when Claude Code's own safety checks ask for permission. Mainframe answers and the agent carries on, on Claude Code 2.1.345 or later. If such a command deletes files, Mainframe allows it only when it does nothing else, and every path is written out in full and lies inside the project or a temp folder, and none is a `.git`, a git checkout or worktree, or a folder directly around one. Otherwise it refuses and tells the agent how to write the delete safely. Questions, plan approvals, and anything your own ask rules, your PreToolUse hooks or your organisation want confirmed still wait for you. This guards against accidents in the commands Claude Code stops. Claude Code runs most ordinary deletes without asking, so Mainframe never sees or checks them.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A list, file or page that takes more than ten seconds to load says how long it has been and offers Retry. A failed one says what went wrong on the same kind of line, with Retry beside it. When the changes of a file can't be loaded, its diff tab says so instead of saying there are none.
  
  A name too long for its place fades at the end and shows in full when you rest the pointer on it.
  
  A fork folds the messages from before it into one line, and dates the first message after it.
  
  The branch menu of a new session names the session whose files a switch would change.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The update menu asks when to restart: once your sessions finish, or now, and each choice says what it stops.
  
  With the sidebar hidden, the window's first line keeps only the sidebar switch and a waiting update. The chat button hides or shows the project page while you read one.
  
  A session's card says its state in words with its icon, and how long ago it happened. A worker that is offline says so in one line above the message box.
  
  Search names who wrote a found message, offers a new browser tab, and says which project's files it looks in. Shortcuts have clearer names, and holding ⌘ shows the key that goes to the message box.
  
  Settings, invitation links and pairing codes show their problem in the field's help line, and Save confirms with "Saved". Status of a shared task is one click.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add comments from files and Review to your next message, along with selections from pictures and web pages.
  
  Search Files, reopen a closed tab and switch branches from the list. Preview merge conflicts before changing your files, with the branch that deleted a file. If Mainframe can't check a merge, it says so and lets you merge anyway.
  
  While you work in the workspace, ⌘W closes the open tab and ⇧⌘[ and ⇧⌘] step through the tabs. A tab that breaks no longer takes the others with it. Close pane asks before it ends a terminal.
  
  A session open in the workspace has the same menu as in the chat column, and you rename it in its tab.
  
  Launches run in a real terminal: you can type into them, ⌃C stops them and full-screen programs follow the size of the panel. A failed preview opens its console so you can see what went wrong. Removing a project now stops its launches.
  
  A new web tab lists the servers running in your project and the last addresses you opened.
  
  Update all is gone from the branch menu. The row under New branch names the next step for your branch, such as Pull 3 commits.
  
  A new web tab opens a local page by itself once its server answers. In the terminal, a button by the selected text adds it to your message.
  
  Viewers show a file's folder, size and dimensions beside its name. Click a row of a table to read its long values in place and comment on it.
  
  The file tree lines names up by level and marks changed files. In the file search, Enter opens the first match. Files with the same name show their folder in their tabs.
  
  A comment on code marks the lines it covers while you drag and write.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On the phone, the model sheet starts with the newest model of each kind and the one you use, each with a few words on what it is good for when the provider says so. The others wait behind More models. Effort has its own slider below the list. A Codex model you pick in a Claude chat, or the other way round, takes over with that one tap.
  
  The phone asks before a session runs Unattended, once per session, and names the computer.
  
  A phone screenshot you tap in an answer opens at the size it had on the phone.
  
  Running tasks, undelivered results and queued messages share one white drawer behind the message box. Each queued message shows two lines of its text with Edit, Copy and Remove below. A picture in the message box is smaller and shows its full name.
  
  The keyboard comes back when you close the window you opened while writing, and it opens when you quote a reply.
  
  A question, a permission request or a plan has a small handle on the phone. Pull it down or tap it, and the card shrinks to one line so you can read the chat. Tap the line and it is back with what you had picked or typed.
  
  Voice on the phone has a Hear the answer button when an answer came during a call or you didn't catch it. It says the answer from the start and leaves the microphone off if it was off.
  
  In an existing chat, a picture goes to your computer as soon as you add it, and the message box says how far it is. If you send before it is there, the message moves to the chat with its progress below, and the box is free for the next one. The agent gets the message once the last picture is there.
- Updated dependencies [[`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`5a2f00e`](https://github.com/qlan-ro/mainframe/commit/5a2f00e6c0b0f1772f5fddb28723884219d04dc6), [`5171964`](https://github.com/qlan-ro/mainframe/commit/517196486d54f7613b65d42d48cfbf9c40e6bebf), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`070a28e`](https://github.com/qlan-ro/mainframe/commit/070a28e9970ab0bce7b66beb829e0d4e50aec120), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`fbe9885`](https://github.com/qlan-ro/mainframe/commit/fbe9885e9c7ee5a6480f4ea1f2f4d9fb9480991a), [`3ff64ff`](https://github.com/qlan-ro/mainframe/commit/3ff64ff1c63ac875bc8d8d8b36cebf08356b0fec), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`58de669`](https://github.com/qlan-ro/mainframe/commit/58de669b391575c68fcddc6f3b7c8123e6e11d6c), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`075bd65`](https://github.com/qlan-ro/mainframe/commit/075bd65325f6d48e1d528851555fdcce8c5bf2ae), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`2c482cd`](https://github.com/qlan-ro/mainframe/commit/2c482cd02c82bc45736fd1ffa471c3e1d07f2da7), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`6c64f15`](https://github.com/qlan-ro/mainframe/commit/6c64f15d61fa3cea5260b4572be47e6f8c95afb1), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`8a7ce2f`](https://github.com/qlan-ro/mainframe/commit/8a7ce2f5c58827d4c801f8c95579519655fefe4a), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`80a513b`](https://github.com/qlan-ro/mainframe/commit/80a513bddea88543aa41dee23da445f37b069ca6), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`ede7602`](https://github.com/qlan-ro/mainframe/commit/ede76027021bcbb7ce2a6feae83cb9397962ce08), [`ad5e2d3`](https://github.com/qlan-ro/mainframe/commit/ad5e2d384df59b0d690f10d106a6995d6bbfe3aa), [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c), [`01cb0bb`](https://github.com/qlan-ro/mainframe/commit/01cb0bb4f7c11c5f47810e2879913d2018b75621), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`0b62e5f`](https://github.com/qlan-ro/mainframe/commit/0b62e5f7985743aa77c37e722b6cad99de733512), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`e11ef03`](https://github.com/qlan-ro/mainframe/commit/e11ef039577dcd11a6aee9595bd66b5b99c19728), [`35c2705`](https://github.com/qlan-ro/mainframe/commit/35c27052ee85a3df8ea219c3eab2307f637e8c5a), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd)]:
  - @qlan-ro/mainframe-types@2.18.0
  - @qlan-ro/mainframe-client-core@0.2.0
