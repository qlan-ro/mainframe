# @qlan-ro/mainframe-app-tauri

## 2.6.0

### Minor Changes

- [#1443](https://github.com/qlan-ro/mainframe/pull/1443) [`9382b71`](https://github.com/qlan-ro/mainframe/commit/9382b71c430798f298de17e441412f11448eb998) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agents now show charts, comparisons and mock-ups in the chat when seeing one makes the answer clearer. They can also show a picture from your disk in their reply. In dark mode a dark page fills its preview, without a white strip below it.

- [#1434](https://github.com/qlan-ro/mainframe/pull/1434) [`629fa85`](https://github.com/qlan-ro/mainframe/commit/629fa855868b14f108b344444ba70b7be938e551) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Your assistants show results in the form that fits. A visible change comes with before and after pictures, and pressing one opens it large. A review comes as one table with the worst finding first and links to the code. Numbers over time come as a chart. Short answers stay plain text.

- [#1435](https://github.com/qlan-ro/mainframe/pull/1435) [`9f6a5e3`](https://github.com/qlan-ro/mainframe/commit/9f6a5e3295afd6b3d7ebd7ece232c76265f1a77b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Ask a project's coordinator or your personal assistant for something regular, such as "Every Monday morning, check the open PRs", and it suggests an automation. A card in the chat shows what runs, when and where. Nothing is created until you press Create. You can also ask it to change an automation, turn it on or off, or delete it.
  
  Each result comes back to that chat and the assistant tells you what matters. When nothing is new since last time, it says so in one short message. A run that fails says so.
  
  Home's Activity leaves out results you were already told in a chat. Instructions you edited stay as they are.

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

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Review opens with a commit message written from the session and its changes, in the style of your last commits. "Commit and push" pushes the commit too, and then offers the page for a pull request.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Start typing before choosing a project. Review proposed edits above the message box, keep your answers when skipping the rest of a questionnaire, and recover failed messages beside the draft. The microphone adds words to the draft for review before sending. Edit a queued message by taking it back into the draft. Stop returns all of them, with their files.
  
  Attach a task without replacing your draft, preview model and effort together, and choose a worktree when another session is using your folder. During a voice conversation, the empty message box shows what is being said. After you pick a command or skill with /, it shows which arguments that command takes.
  
  If neither Claude Code nor Codex is on your computer, a new session offers to install one and sign you in.

- [#1377](https://github.com/qlan-ro/mainframe/pull/1377) [`070a28e`](https://github.com/qlan-ro/mainframe/commit/070a28e9970ab0bce7b66beb829e0d4e50aec120) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Computer Use lets an agent see and control one Mac app you approve, such as the one your project builds. It is off until you switch it on in Settings, and it needs a Mac of your own. Mainframe then starts a small helper app that comes with it. The helper asks you to confirm, and the settings page leads you through the two macOS permissions the helper needs.
  
  An agent asks for one app at a time, in a panel on the Mac's screen. You choose whether it may only look or also click and type, and whether to always allow that app. Pressing a button or a key that may send, delete, publish or buy something needs its own approval, each time. Mainframe itself, other coding agents, terminals, code editors, automation, launcher and remote desktop apps, password managers and System Settings are always blocked.
  
  Each chat uses the app with its own model. In Settings you can choose one model for all of them, for example a quick one. The chat then hands it a goal, and the panel names the provider that gets the pictures and the one that gets the report. Temporary and side chats always use their own model.
  
  The strip above the message field says what waits for your approval or which app is in use, and has a Stop button. Each look and action is one line in the chat, without pictures or typed text. The phone shows the same state and can stop it, but not approve it.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sessions that a usage limit stopped say when they continue and do so by themselves at the reset, or go on with another agent that has room. Several stops send one notification. After a restart, one notice continues the sessions it cut off, and each chat says when that was. A command the restart cut off no longer comes back as a permission request, while a request you had not answered does. A session whose agent is signed out offers Sign in and then goes on. When you stop one delegated task, the main agent hears of it at once. A server left running no longer keeps an answered session spinning: its card names the command and the port. A message sent into running work says so until the agent has read it, and Take back returns it to the message box. In Unattended a question waits ten minutes and then the agent goes on with its recommended answer, or decides itself. Wait for me or beginning to answer stops that, and a list shows what was decided without you, where Change sends another answer.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let agents call an API with your key without showing them the key. Add passwords, tokens and keys on the new Credentials page in Settings and choose which hosts each one works for. When an agent wants to use one, Mainframe asks you in a separate window on your Mac, unless you allowed it in every session before. Mainframe then makes the request itself and removes the key from the answer.
  
  Credentials stay in the system keychain, and Mainframe tells you when it is locked. On a computer without a keychain, Mainframe asks before it saves a credential to a file without encryption. This also covers automation tokens and webhook secrets.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sessions that end or fail in the minutes after you leave the computer reach your phone. Once nobody has touched it for five minutes, one notice counts them, failed ones first, and opens Sessions.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - ⌘K also finds the project's pictures and PDFs, and lists shared and private artifacts under their own heading.

- [#1463](https://github.com/qlan-ro/mainframe/pull/1463) [`0999576`](https://github.com/qlan-ro/mainframe/commit/0999576039a3591578954c532439c6fd59ea2599) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Your session list stays short. A bot archives the sessions it started once nothing is left to do in them, and sessions started by a bot or another session are archived after a week without activity. Sessions you started or pinned stay, and so does everything that still runs, waits for you or has an open pull request. Nothing is deleted, and a follow-up from a bot brings the same session back.

- [#1447](https://github.com/qlan-ro/mainframe/pull/1447) [`f699209`](https://github.com/qlan-ro/mainframe/commit/f6992090df8e8722c064ebdc8bb66d550ae2a24c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - You can now run sessions with Grok. Install xAI's Grok Build 2 or newer, sign in with `grok login`, and pick Grok beside Claude Code, Codex and Google Antigravity. Its models and effort levels come from your account, including Grok 5 Beta if xAI has given you access.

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

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mainframe has a new icon: three panes that form an M. It is orange on black on the Mac and the phone. The start and welcome screens of the phone show it too.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The workspace button stays at the end of the chat’s header, whether the workspace is open or closed.
  
  Session details and Files share one grey column at the right edge of the window, with one button. In a narrow window it slides in and leaves by itself. Running work shows there or above the message box, not in both.
  
  Home and every project show the overview beside the chat. A narrow window keeps the chat and slides the overview over it. The coordinator’s memory and Find in chat are in the menu of its name.
  
  The session panel drops its card, lines and empty lists.
  
  Tasks and Automations use one top bar.
  
  Your messages, code and the message box share their corners and edges.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a project's documents and pages in its artifact library. Agents can save files from a chat as a private draft and change it later. You can compare an agent's change with the version before it, then keep or undo it.
  
  In a shared project, publish a draft when it is ready. Members can comment on it, compare versions and review the version you ask them to. Interactive HTML pages run only when you start them, and you choose for each version whether a page may use the network, save data, or use forms, dialogs and downloads.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add bots to your projects. Every project has a coordinator, and you can add specialists with their own instructions, skills and memory. Mention a bot with @ in any session of the project and read its answer there. The coordinator can suggest a question for a specialist, and nothing runs until you approve it. You can turn these suggestions off.
  
  A bot can belong to one project or to all your projects, and you choose which of your workers it runs on. Home has a personal assistant that can pass a request to a project's coordinator.
  
  In a shared project, the owner can also create a shared bot on a project worker that is set up to run one. Everyone with access to that worker can use the bot and read its conversations. Only the person who asked can stop a run or answer its permission requests.
  
  Try again on an approved question to a bot also works after you've written more in the chat.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Projects now hold your sessions, tasks, bots and artifacts in one place. Create a project from a name alone and link folders when you need them. Several projects can use the same folder, and removing a link never deletes files. A new session can use more than one of a project's folders.
  
  Home and every project have an Overview and a Chat. The Overview shows what needs you, tasks, artifacts and recent activity. Home covers all your projects, next to your plan for today.
  
  The window has a new layout. The sidebar groups sessions by project and includes the sessions on your other workers. The left rail and the session tabs are gone. Automations and Setup Advisor are in the title bar's More menu, and Settings and your account are at the bottom of the sidebar. The chat header names the open session, and the Search button beside it finds another one. ⌘W goes back to the previous chat, and ⌘1 to ⌘9 open the first nine sessions in the sidebar.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Home, project and bot pages part their groups by space alone. Links to a full view are blue and stand right behind the name, Add an item is the last row of Today, the back arrow stands before the title, and Needs you lies on pale amber while something is in it.
  
  The person icon of a private project opens the invitation at once. The Members page comes with the first link and then stays.
  
  A delegated task or an automation that went well shows no notice any more. A push, pull, branch switch or launch that fails again replaces its notice, and one that works takes it away.
  
  Deleting a task, a project note, a tag, a side chat, an artifact draft or a branch of an automation no longer asks. It goes at once, and a notice offers Undo for ten seconds. Only then is it deleted for good, also when the window closes or the worker changes in between. If that fails, it returns with the reason.
  
  “Discard changes?” is gone from every form. ×, Esc and Cancel close it at once, and when something wasn't saved a notice says so. Its Reopen brings the form back with everything typed.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - An answer you read on one device is read on all of them. The worker now remembers it, for the desktop app and the phone. A session left open while nobody is at the window stays unread elsewhere.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Run sessions on your own Linux server. Add worker installs Mainframe there over SSH, helps you set up Claude Code or Codex, and connects to it. If a step fails, you see why and can retry from that step. Setup goes on when you close its window, and Mainframe tells you when it needs you. Use Run on in a new session to choose where it runs. If a worker is offline, its sessions stay in the sidebar, greyed out.
  
  With Mainframe Cloud, a project owner can add a worker for a shared project. That server also needs an HTTPS proxy, and the setup explains how to add one.
  
  On a remote worker, you can send one text file from your Mac along with a message, up to 128 KB.
  
  A question that is still open when you switch to another worker closes without doing anything. It never removes a key, branch or task from the worker you went to.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Review comments now stay on their lines until you send them. You can edit or remove them and send them all to the agent in one message. They are still there if you close Review or a send fails.
  
  In a merge conflict, Ask agent to resolve writes a message with the conflicted files for you to check and send. Aborting a merge or rebase asks first. So does switching the branch of a folder where a delegated agent or a side chat works, also from a new session. The branch menu puts working in a new worktree first, marks branches that are not pushed and says why an action is unavailable. A push, merge, rebase, rename or new branch that fails after you closed the menu or opened another session still tells you. Creating and switching branches works with older Git versions, such as 2.39 and 2.43.
  
  Clicking + on a line outside the current selection comments on that line instead of the lines you selected earlier. Comments are no longer sent to a delegated task's read-only chat. Mainframe tells you and keeps them.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work on a project with other people through Mainframe Cloud. Sign in from the account menu and invite people with a single-use link. Members share tasks, project instructions and knowledge, and each person keeps their own private sessions, notes and drafts.
  
  You can share a session with chosen members or the whole project. They read it live while its worker is online, and they can continue from it in a private copy. The title bar shows who can read a session, and you can stop sharing at any time.
  
  This needs a version of Mainframe that is set up with a Mainframe Cloud address. Without one, private projects, bots and your own workers still work, and you don't need an account for them.
  
  A shared session is listed as Shared session until it has a title of its own.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Search conversations and changed files, read archived sessions before restoring them, and filter sessions across projects. Undo an idle session archive and check a worktree before deleting it. Search stays fast in projects with thousands of sessions. An update that waits for a restart keeps unsent drafts and starts no new work on the way. Files attached to a draft are named afterwards and have to be added again. A failed update says why and can be downloaded again. A project's bots are grouped into yours and shared ones. The card of a failed session says why it failed. Settings of a project on another worker open from its menu, after a switch to that worker. The sidebar also shows provider limits together, warns about the one that runs out first and keeps requests and connection notices out of the way.

- [#1428](https://github.com/qlan-ro/mainframe/pull/1428) [`d2a6de9`](https://github.com/qlan-ro/mainframe/commit/d2a6de90487059426b364287a29fe57c2f0696bd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A session that an agent starts now reports back to the chat that started it. The agent no longer has to keep checking on it: it gets one message when the work is done, failed or was stopped, and one when the session needs your answer.
  
  A project's coordinator and your personal assistant now start a separate session for work that takes more than a few minutes. They tell you which session does the work and report the result. Instructions you edited stay as they are.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The step of a test run says how the tests went, such as "2 of 128 failed" or "128 passed", even when the command says "exit 0". A run with failed tests stays open until the same tests pass.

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

### Patch Changes

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Commands an agent runs in your project no longer run in production mode when you use the desktop app. Installing packages in a Node project now includes the development tools.
  
  A resumed Claude chat keeps its full task list when Claude adds or updates a task.
  
  Claude chats keep their history and can be resumed and imported when CLAUDE_CONFIG_DIR points to another folder. Projects added through a linked folder list their Claude sessions for import and keep the chat history when a chat moves to a worktree.
  
  Claude replies stream live again after a slow or failed version check, without a restart.
  
  A permission request that arrives just after you leave your Mac reaches your phone once the Mac is idle, if it still needs an answer.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The next sub-agent you open takes the tab of the last one, as files already do. Double-click the tab, or choose "Keep open" in its right-click menu, to keep it. The Activity list puts running agents into one group.

- [#1494](https://github.com/qlan-ro/mainframe/pull/1494) [`4ac7a85`](https://github.com/qlan-ro/mainframe/commit/4ac7a852bbfee4275b1ff7e508d5ec9d4dbd72b1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The agent gets the answers its question card shows. Clicking back into an answer you typed chooses it again, and the text of a question you skipped is no longer sent. A card offers "Other" only when the agent can take it, a question that Antigravity needs can't be skipped on its own, and words where a number belongs are refused in the card. A question in the wrong format no longer breaks the chat. Feedback you were typing for a plan is still there after the background service restarts.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A press on Allow or Reject always lands: the number hints no longer move the buttons away under the pointer. A sent message no longer shows twice when the answer comes quickly. The text stays in place when earlier messages load above it, and the keyboard stays in the conversation when a turn starts by itself. A new task waits its turn when another program writes to the same database.

- [#1462](https://github.com/qlan-ro/mainframe/pull/1462) [`8a7ce2f`](https://github.com/qlan-ro/mainframe/commit/8a7ce2f5c58827d4c801f8c95579519655fefe4a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When Antigravity or Grok crashes or has to be stopped by force, the part of the answer you already saw stays in the chat.

- [#1461](https://github.com/qlan-ro/mainframe/pull/1461) [`0de40df`](https://github.com/qlan-ro/mainframe/commit/0de40dfde178a8d667c53db7b12cd376816685ba) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A click beside an artifact form no longer throws away your text. If you close a filled form, a notice offers to reopen it. A half-filled new draft asks before it goes. Escape in the find bar of a draft’s changes closes only the find bar.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The comment box under a line has "Ask now". The side chat answers right there while you read on, and you can still write a comment below the answer. With a comment open or added, the two sides of a change stay level.

- [#1454](https://github.com/qlan-ro/mainframe/pull/1454) [`66ace1f`](https://github.com/qlan-ro/mainframe/commit/66ace1f11f4f30e14fec75c49926aa6851bc76fb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The coordinator and the personal assistant have new default instructions. "Why is this broken?" or a screenshot of something broken now starts the fix, and other questions only get an answer. They ask when a message could belong to two sessions, send a claim without proof back once, answer a session's question when you already decided it, and keep replies short. With more than one provider installed, they spread sessions over them, match the effort to the task and have work reviewed by another provider. Instructions you edited stay as they are.

- [#1448](https://github.com/qlan-ro/mainframe/pull/1448) [`df547e5`](https://github.com/qlan-ro/mainframe/commit/df547e5301078052199f75e2ff5516f13a276d30) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A project's coordinator and your personal assistant now go back to the session that did the work. Ask about a line of its report, widen the scope or correct it, and they pass your words to that same session and tell you which one. They used to look it up themselves or start a second session. Instructions you edited stay as they are.

- [#1366](https://github.com/qlan-ro/mainframe/pull/1366) [`c7fcb53`](https://github.com/qlan-ro/mainframe/commit/c7fcb53a7d4890d4a1cf451ba722efb203679e4f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a batch of automation bugs. Two automations that trigger each other no longer run forever. Steps inside nested blocks can read values from the pass around them, and a loop's condition can use the steps in its own body. A loop that meets its condition on the last allowed pass no longer fails. Before and after conditions now work on dates. Cancelling a run also stops an agent chat that was still starting, stops everything a script launched, and closes the run's open forms on every client. HTTP request steps accept headers and a timeout, and "list my open pull requests" returns more than 30 results.

- [#1511](https://github.com/qlan-ro/mainframe/pull/1511) [`19f9533`](https://github.com/qlan-ro/mainframe/commit/19f95335469e7e0f27bcf32ce284eb9a5fc40b37) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Ask me steps now accept number answers. You can skip any question that isn't marked required, including questions in saved automations.

- [#1477](https://github.com/qlan-ro/mainframe/pull/1477) [`4c578aa`](https://github.com/qlan-ro/mainframe/commit/4c578aa44069db34071f995d5bba9dbc4f2a60ed) Thanks [@doruchiulan](https://github.com/doruchiulan)! - An automation that runs when a session finishes no longer starts after a side chat, a question to a bot, or a session that an automation opened itself. Sessions that an automation or a delegated task opened can't use Computer Use.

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

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - It is easier to see what an agent is doing. A group of running steps shows how long the current step has taken, and a turn that ends on a failed step keeps its steps open. The full output of a running command keeps updating, a delegated task's tab shows its answer, and side chats show when they need you.
  
  The composer says when a message will wait in the queue. A message that could not be sent stays above the message box with its files and quotes until you send, edit or remove it, also after you close its tab or restart the app. It says so when it could not be saved, and a message from a temporary chat is never saved. What you entered in a question or plan card is still there after a lost connection. Picking a model no longer closes the model picker, and text you select in a reply stays selected while the reply is being written. Find no longer freezes a very long chat, and it marks the right letters after a character such as "İ". A result whose preview holds the word several times marks the one it opens.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A task you handed to another agent shows how long it took, also when it finished after the agent that started it moved on. Pointing at a button with a cut-off name shows one tooltip with the whole name instead of two. Closing the tab of a running launch keeps it closed. In a diff, a changed word is one mark, not a row of beads.
  
  A changed file name in a merge window, a failed update, the warning under a branch name and the empty workspace each say what they need to without breaking over two lines.
  
  When you pick a folder on another of your computers, the list includes the folders you used there with Claude Code or Codex. Both computers need this version.

- [#1398](https://github.com/qlan-ro/mainframe/pull/1398) [`4039362`](https://github.com/qlan-ro/mainframe/commit/4039362329af47716e4612952d1869f64457516e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a freeze that could stop the whole app when you opened, stopped or wrote in a chat at the moment its agent reported something, such as Codex's token usage.

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex plan mode shows the finished plan and asks you to approve it, send feedback or reject it. The plan stays in the chat after a reload. A Codex fork moved to a worktree works in that worktree from its first message. Stop also stops the helper agents a Codex chat started. Turning Fast off returns the next message to standard speed.
  
  Refreshing usage no longer shows the previous account's limits after you sign out of Codex or switch to an API key.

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

- [#1498](https://github.com/qlan-ro/mainframe/pull/1498) [`e0a7cab`](https://github.com/qlan-ro/mainframe/commit/e0a7cab3d75773958f36f6004a875e175679ada9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The coordinator and the personal assistant now hand over finished work at once, also while other sessions still run. The coordinator merges it if you allowed that. Neither it nor its sessions wait for a slow full check. Instructions you edited stay as they are.

- [#1432](https://github.com/qlan-ro/mainframe/pull/1432) [`9d96d3d`](https://github.com/qlan-ro/mainframe/commit/9d96d3dd50c559d8ed518d78a8a3a7df7d1b425f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A project's coordinator is now called Coordinator instead of Atlas. A coordinator with a name of your own keeps it. One also stays Atlas while another of your bots there is already called Coordinator.
  
  You can tell whose coordinator you are looking at. Outside a project's own list, a bot is written with its project, such as "Northwind / Coordinator", on the desktop and on the phone. A project's page starts with the same two names, and Home with "Home / Personal assistant". Notifications on your phone and your Mac, and the panel that asks for a Mac app, use the same name.
  
  In the sidebar every project says "Coordinator" after its name and Home says "Personal assistant". The title of a running session shimmers in place of the ring. With reduced motion a still ring stays.

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The background service uses less memory after you work in several very long chats: the histories it keeps ready now have a size limit, not only a count. Chats on screen are never dropped.

- [#1450](https://github.com/qlan-ro/mainframe/pull/1450) [`9377567`](https://github.com/qlan-ro/mainframe/commit/9377567df5d1d7904a425284883a9eb3f4b7126f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Deleting a Claude command removes only that command. Before, it also removed every other command in the same folder. Deleting a skill that links to a shared folder now removes the link and keeps the shared files.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Retry slow lists, failed removals and rejected pushes where you started them. Review keeps every line of a comment visible, and the worktree panel shows the whole reason when it can’t load. Search the overflow menu when more than eight workspace tabs are hidden.
  
  Settings switches respond across the row. More controls explain why they’re unavailable and show their shortcuts. Task descriptions keep their size when you change the chat text size. Code and footnote numbers in messages are never smaller than the interface’s smallest text.
  
  Opening the changes of a deleted file shows the text that was removed instead of “Path outside project”.

- [#1483](https://github.com/qlan-ro/mainframe/pull/1483) [`4def7f4`](https://github.com/qlan-ro/mainframe/commit/4def7f446f43d679e52eb3d7492fce2506aca589) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Artifact drafts keep the selected file on reload and preserve Windows line endings. Undo says how many changes it removes. If the draft changes while you edit, you can compare every edited file and save the ones that remain. Edit reuses your draft of the latest version. You can review new changes without losing your version note. Publish confirms success even if the worker disconnects.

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

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switching, merging and rebasing with uncommitted files starts at once. After a switch the notice says how many changed files came along and has "Switch back". If Git refuses, the notice names the file in the way.

- [#1427](https://github.com/qlan-ro/mainframe/pull/1427) [`1c547a7`](https://github.com/qlan-ro/mainframe/commit/1c547a7990a278c7555be5cf92eb1c5878cf887e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Creating a chat no longer scans every saved chat twice to set up the first session.

- [#1464](https://github.com/qlan-ro/mainframe/pull/1464) [`ff45ff9`](https://github.com/qlan-ro/mainframe/commit/ff45ff99031a7a6d12d4de9dca69369c0c6b80ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - New sessions keep the permissions you chose when switching projects or providers. You can take a permission change back while the worker is still responding. Middle-clicking a link opens your browser, and a broken message leaves the rest of the chat usable.
  
  Web tabs remember the local address of a remote server. Review separates distant edits in long files and reuses the comparison while you type a comment.

- [#1497](https://github.com/qlan-ro/mainframe/pull/1497) [`1b3dc25`](https://github.com/qlan-ro/mainframe/commit/1b3dc2598726fccb6a54e8089db8d57958697771) Thanks [@doruchiulan](https://github.com/doruchiulan)! - GitHub sign-in in an automation now survives brief connection drops and keeps edits you make while waiting for approval.

- [#1486](https://github.com/qlan-ro/mainframe/pull/1486) [`075bd65`](https://github.com/qlan-ro/mainframe/commit/075bd65325f6d48e1d528851555fdcce8c5bf2ae) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Cloudflare tunnel token no longer shows in the list of running programs. The app stops reporting to a server once its SSH connection has closed. A device that a program on your computer paired by itself can't use voice, and devices you paired keep it. Automation file steps refuse a few more spellings of a path that lead into Mainframe's own folders.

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

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session tags stay on a session after its next update, and adding a second tag no longer removes the first. Renaming or deleting a tag reaches every open session.
  
  Changing the permission mode or plan mode right after you send a message no longer leaves the message unanswered.
  
  Archiving a session keeps the files and pasted text you sent in it, so they are there when you restore the session. Forks of an archived session keep them too.
  
  Approving a plan with Clear context no longer ends background agents and commands that are still running. Mainframe says that they are running and asks about the plan again.
  
  Archiving a session, changing its worktree or running a Git action finishes even if the device that started it loses its connection. Pinning or unpinning a session shows up right away on your other connected devices.
  
  Approving a plan with Clear context removes the plan card on every device and shows the Stop button while the plan runs. Forking a chat that was compacted while idle no longer shows a /compact message you didn't send.
  
  A side chat moves with its session when you change the session's worktree, so its edits no longer land in the old folder. While a plan or a permission request waits for your answer, Mainframe asks you to answer it before the session changes its worktree. Sending /clear first in an imported chat no longer hides its earlier messages after a restart.
  
  A session you start on the desktop leaves the sidebar when you archive or delete it on another device. Just before midnight, a session from a worker whose clock is slightly ahead stays under Today.

- [#1502](https://github.com/qlan-ro/mainframe/pull/1502) [`15bb02c`](https://github.com/qlan-ro/mainframe/commit/15bb02c4bf5ec50380b03b0e4ab6ef511f6e73f9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Large CSV previews, Review and the file tree draw nearby rows as you scroll. Find rows waits for a pause in typing on large tables. CSV columns stay in place as you scroll. Drag to select text in a cell or an open row without toggling it. In Preview, Select All and long drags only cover rows currently rendered. Switch to Source to copy the whole file.
  
  Files keeps linked folders under their own names and skips links back to a parent. The editor tells you when a file is read only, and Reveal in Finder reports failures.

- [#1470](https://github.com/qlan-ro/mainframe/pull/1470) [`3f792fb`](https://github.com/qlan-ro/mainframe/commit/3f792fba3ee8c4c77a8d7a9716daf84dce71d2e7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Text you type right before you quit or restart the app is there after the next start, in the message box, in an open file and in a quick task.
  
  The app no longer offers an update that needs a newer macOS than your Mac has.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The background service does less than half the work for each step while an agent runs, most of all in turns with many tool calls. With slow provider CLIs, the app gets its first answers in about half the time at launch, because every provider is asked at once.

- [#1478](https://github.com/qlan-ro/mainframe/pull/1478) [`ae6de00`](https://github.com/qlan-ro/mainframe/commit/ae6de00f457e12561fc554243dfe90ea9a8940ff) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Codex session can no longer start, message or interrupt sessions of other providers, because those run outside Codex's sandbox. A Codex session with full access still can, and other sessions can still start Codex ones.

- [#1449](https://github.com/qlan-ro/mainframe/pull/1449) [`572d3ca`](https://github.com/qlan-ro/mainframe/commit/572d3ca1984c042d471ee01be14a5e67970cb2a4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replies no longer fill up with screenshots nobody asked for. A picture shows in a reply only where the agent places it. One it only links stays a link, also with "Show files in the chat" on. Agents are told to leave out the screenshots they took to check their own work, and to show a picture when you ask for one or when a visible change is the point.

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A chat you keep open at its newest message no longer grows for as long as it stays open. When a turn ends, the oldest turns leave the window, but never the ones on screen, and scrolling up loads them again.
  
  A chat that loses its connection to a slow daemon loads again by itself. It used to stay frozen, and memory grew with everything that arrived meanwhile.
  
  Typing and animations stutter less while an agent answers in a turn with many steps. Only the text that grows is drawn again, not every step above it.
  
  A chat with many sub-agents uses less memory. Their rows are removed when the turn folds and come back when you open it.

- [#1433](https://github.com/qlan-ro/mainframe/pull/1433) [`e4988db`](https://github.com/qlan-ro/mainframe/commit/e4988db1b23faecfd4b7851f24849e8418a060e5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A turn with thousands of tool calls keeps up with the agent. Its answer used to arrive minutes late, and other chats slowed down until it finished.

- [#1512](https://github.com/qlan-ro/mainframe/pull/1512) [`1bed40c`](https://github.com/qlan-ro/mainframe/commit/1bed40cfb03f4125079ed5354c436f4c34eaba8e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Computer Use leaves your app in front when a Mac shortcut needs a menu command. Cmd+Z now means Undo even with a capital Z. Agents can read the rest of a crowded window to find controls such as Save.

- [#1455](https://github.com/qlan-ro/mainframe/pull/1455) [`5aa4f77`](https://github.com/qlan-ro/mainframe/commit/5aa4f7787255f80b4d17aa17405cbaa26c8d1421) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mouse movement alone no longer delays phone alerts on Mac. Alerts resume after five minutes without a key press, click or scroll, or on the next check after you lock the screen.

- [#1459](https://github.com/qlan-ro/mainframe/pull/1459) [`680f54f`](https://github.com/qlan-ro/mainframe/commit/680f54f2ed7443991c5f60a8e1c48199721036ab) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When you switch to another account on your Mac, activity in that account no longer delays phone alerts for the account you left.

- [#1440](https://github.com/qlan-ro/mainframe/pull/1440) [`58de669`](https://github.com/qlan-ro/mainframe/commit/58de669b391575c68fcddc6f3b7c8123e6e11d6c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - In Home you mention a project's coordinator by its full name, such as "@larder-web Coordinator". Type part of either name to find it. Each coordinator is listed once.
  
  Your message goes straight into that coordinator's own conversation, with its attachments, quotes, notes, tasks and references. Home keeps one line, "Sent to larder-web / Coordinator", that opens the conversation and gets a dot when the answer is there. If the message can't be sent, your draft stays in Home.
  
  The choice between Ask, Continue in project and Delegate is gone. Chats started that way stay readable.

- [#1442](https://github.com/qlan-ro/mainframe/pull/1442) [`e09ab4c`](https://github.com/qlan-ro/mainframe/commit/e09ab4c1f6b9440117a4c563a650f75fde9270fb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A message sent just as the connection dropped no longer comes back at the bottom of the chat hours later.

- [#1462](https://github.com/qlan-ro/mainframe/pull/1462) [`8a7ce2f`](https://github.com/qlan-ro/mainframe/commit/8a7ce2f5c58827d4c801f8c95579519655fefe4a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - After a restart, sending a new message removes the old permission card, so the agent's next request shows at once.

- [#1485](https://github.com/qlan-ro/mainframe/pull/1485) [`ad5e2d3`](https://github.com/qlan-ro/mainframe/commit/ad5e2d384df59b0d690f10d106a6995d6bbfe3aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A second copy of Mainframe on the same data folder no longer stops the servers, sessions and tasks of the first. It refuses to start and says which copy has the folder.
  
  Updating from 2.0.0-rc.10, rc.11 or rc.12 works again and keeps the tasks. If tasks or automations were changed in an older version after the update, Mainframe says so at the start and names the files that hold them.
  
  An automation no longer waits forever when its agent's session is archived or the worktree deleted. A run no longer fails with "database is locked" when another save lands at the same moment. Two runs that start together on the same new branch share it, and a run that gets no worktree leaves no empty session behind.

- [#1475](https://github.com/qlan-ro/mainframe/pull/1475) [`fba5af2`](https://github.com/qlan-ro/mainframe/commit/fba5af2e8d6b4da374c40456d76643381b679e5b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Computer Use connects when `dataDir` in `config.json` moves the data folder.
  
  Voice, provider setup and credential approvals work when your shell profile sets `AUTH_TOKEN_SECRET` and you open Mainframe from the Dock.
  
  Removed an unused desktop command that let a script in the app window read files from your home folder.

- [#1462](https://github.com/qlan-ro/mainframe/pull/1462) [`8a7ce2f`](https://github.com/qlan-ro/mainframe/commit/8a7ce2f5c58827d4c801f8c95579519655fefe4a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A small error inside the app no longer stops every running agent and the tunnel. Usage text with special characters no longer causes one.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Files unfolds to the file you have open and follows you to the next one, and what an agent adds or deletes appears by itself. Its search field finds file names first and the lines that contain the word below them, so the separate find window is gone. "Find in folder" limits the same field to one folder.
  
  A right-click in code offers "Go to definition" and "Find all references" only in the languages where they can work. "Quote reference" is gone, because "Add to message" already brings the file, the lines and their text.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - What you start, pin, hand off, share and archive is called a session everywhere. Chat is the place where you read and write, a side chat, or talking with a bot. A helper is a sub-agent, named after its provider when that is another one, such as "Codex sub-agent".
  
  Messages that say something failed name the worker, Mainframe, Claude Code or Codex, and say what you can do. They no longer speak of a daemon, a CLI or a project root. "Use CLI setting" is now "Use Claude Code's setting" or "Use Codex's setting".
  
  When a session's worktree or transcript was deleted, the card is shorter, and its last button says what it does: Archive, or Discard for a temporary session. Every permission request is refused with Deny.

- [#1486](https://github.com/qlan-ro/mainframe/pull/1486) [`075bd65`](https://github.com/qlan-ro/mainframe/commit/075bd65325f6d48e1d528851555fdcce8c5bf2ae) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A web page served from your own computer, such as a project's dev server, can no longer read your chats or start work in Mainframe. Only the app's own window may call Mainframe from a browser page. The phone, the command line and webhooks work as before.

- [#1472](https://github.com/qlan-ro/mainframe/pull/1472) [`ea9480b`](https://github.com/qlan-ro/mainframe/commit/ea9480b4ab33ceeee526ec6391e86b4cbe3ed1fd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - "Open externally" now opens only documents, pictures, media, source files and plain folders. A file that only looks like one of these, such as a link named like a PDF that leads to another type of file, is refused and Mainframe tells you why. Source files open in an editor, never in an app that could run them.

- [#1437](https://github.com/qlan-ro/mainframe/pull/1437) [`4c39b63`](https://github.com/qlan-ro/mainframe/commit/4c39b637d61016969a9041518ba0a4f796d8ba66) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Files that a chat without a project links to now open: pages, pictures, PDFs, CSVs and text, in older replies too. If Mainframe can't tell where a file is, it says so in a sentence. The session panel of such a chat now lists the files it mentions. Claude, Codex and Antigravity are now told to link files by full path.

- [#1452](https://github.com/qlan-ro/mainframe/pull/1452) [`3d03ba2`](https://github.com/qlan-ro/mainframe/commit/3d03ba25996eb96e7714bcbe163714197bd8e3ed) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A web page open in the workspace no longer stays on top of a window that opens over it, such as a task.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Find waiting sessions first, answer requests from the list and undo an archive. Open a project to start a session, manage workers in Settings and review queued messages one at a time. Pair by scanning a code from Remote access or `mainframe pair`, and choose whether request details appear in notifications. A short command can then be allowed or rejected from the lock screen.
  
  When two devices answer the same request, the one whose answer wasn't used now says so. A session that failed keeps saying so when the agent refuses the next message.
  
  A session archived on the phone leaves the list at once, and its worker archives it only when the time for Undo has passed and nothing new happened in it. An older worker is asked to update first. The phone asks first when archiving would stop work, and says when a side chat is deleted with the session. For a session with a worktree, the phone shows what the worker's safety check found and offers to delete the worktree only when nothing would be lost.
  
  When a launch asked something while the phone was away, the console on the phone now shows the question before you can type an answer.

- [#1485](https://github.com/qlan-ro/mainframe/pull/1485) [`ad5e2d3`](https://github.com/qlan-ro/mainframe/commit/ad5e2d384df59b0d690f10d106a6995d6bbfe3aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The permissions shown are the ones the agent works with. Codex can't change them while it replies, so the message box keeps showing the mode the reply started in, with the one you picked next to it, until the reply ends. Choosing to always allow edits now counts as switching to Auto-Edits, so going back to Interactive works. An agent that was refused plan mode is no longer shown as planning.
  
  A finished Codex plan keeps its card until you answer it, also when a message is queued, when Codex crashes or after a restart. Approving a plan with "Clear context" is refused, with the reason, while Codex still runs a command, when the plan has no text and when the bot was removed. It also clears what a forked session brought along, and queued messages go on by themselves afterwards.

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

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open a task to read it, start a session, and return to the session from the task. Quick task keeps a draft when you close it and can create several tasks from a pasted list. Teammates can save different fields without overwriting each other.
  
  Today can finish a task for the team. The Tasks board sorts by orders such as Newest first or Most urgent first. Project pages separate work in progress from open tasks, and you can add several folders at once.

- [#1427](https://github.com/qlan-ro/mainframe/pull/1427) [`1c547a7`](https://github.com/qlan-ro/mainframe/commit/1c547a7990a278c7555be5cf92eb1c5878cf887e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - File search and @-mentions answer faster while you type, because the daemon no longer walks the whole project again for every letter.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A new automation opens ready to write: every day at 09:00, with the cursor in the request. It takes its name from the request, and you can rename it in Edit.
  
  Add step is one list with a search for steps, actions and blocks. Repeat is one step, and you choose on its card how it repeats. Controls that did nothing are gone: attachments on Ask agent, and "Keep going" on Ask me and Notify me.
  
  Steps are quieter cards. What is missing stands beside the step's name, and the bar at the bottom names each unfinished step once.
  
  Settings part their groups with space instead of lines. New task and New bot start with a larger first field, and the boxes for a pairing code fill the window.

- [#1427](https://github.com/qlan-ro/mainframe/pull/1427) [`1c547a7`](https://github.com/qlan-ro/mainframe/commit/1c547a7990a278c7555be5cf92eb1c5878cf887e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - At startup, Mainframe skips scanning chats for pending forks when the snapshot directory is missing or empty.

- [#1427](https://github.com/qlan-ro/mainframe/pull/1427) [`1c547a7`](https://github.com/qlan-ro/mainframe/commit/1c547a7990a278c7555be5cf92eb1c5878cf887e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The desktop app releases older messages and tool results when you jump back to the latest messages in a chat.

- [#1436](https://github.com/qlan-ro/mainframe/pull/1436) [`9df677b`](https://github.com/qlan-ro/mainframe/commit/9df677becfafdd886667c849eeba805fa68e7a8a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Claude or Codex session that an agent started now frees its memory within about a minute of delivering its result, instead of after two hours. Send it a message and it starts again with its history. Until then its context card has no breakdown. Sessions you started or wrote in, and sessions whose last turn failed, still stay ready for two hours. Antigravity sessions are not released early.

- [#1481](https://github.com/qlan-ro/mainframe/pull/1481) [`890332a`](https://github.com/qlan-ro/mainframe/commit/890332a9b47bc68c64856b575700848bec9e89ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - If GitHub sync stops during a retry, the next successful sync reports the issue text or status it replaced.
  
  Replacing a coordinator now waits for background work, side chats and pending decisions before publishing the change.

- [#1462](https://github.com/qlan-ro/mainframe/pull/1462) [`8a7ce2f`](https://github.com/qlan-ro/mainframe/commit/8a7ce2f5c58827d4c801f8c95579519655fefe4a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remote access you turn off from another computer stays off after a restart. Settings says when the tunnel couldn't open and is being tried again, lets you stop that, and shows why a stop failed.

- [#1495](https://github.com/qlan-ro/mainframe/pull/1495) [`8c6758c`](https://github.com/qlan-ro/mainframe/commit/8c6758ca38301ec19afe112ddd9fa409993a483c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A removed bot can no longer ask for your credentials or use them, and its waiting requests go away. A declined request stays declined, also when the agent asked twice at once. An expired request no longer blocks the next one, and a chat whose agent crashed stops asking. For another Mac that approves its own requests, Mainframe now says “Approve this on” that Mac.

- [#1493](https://github.com/qlan-ro/mainframe/pull/1493) [`e8b12bc`](https://github.com/qlan-ro/mainframe/commit/e8b12bc9d6f42c9ff36e1e56006e4d4f9bb7cb9e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A session that writes its report while one of its helpers still runs, and then adds a short note, now sends the report with the note. Before, the session that started it received only the note. The same goes for delegated tasks.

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

- [#1366](https://github.com/qlan-ro/mainframe/pull/1366) [`c7fcb53`](https://github.com/qlan-ro/mainframe/commit/c7fcb53a7d4890d4a1cf451ba722efb203679e4f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pressing outside an open select list closes it when you let go, so you can move back into the list and keep it open.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The sessions list tells projects, sessions and forks apart at a glance. Project names are larger, a thin line runs along an open project's sessions, and forks are smaller and joined to their parent. Colour is left for sessions that want you, and a pencil marks one with a message you haven't sent.
  
  A session keeps its place while its agent works and rises when you write in it. Projects stay folded until you unfold them. Archiving the open session opens the next one with something new. Home no longer lists an old draft that you never changed.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Search Settings and choose defaults for new sessions. A credential request now also shows in the session that asks, and you can allow it once or in every session. A plugged-in Mac can stay awake while remote access is on. Project settings now show who can read each note and give each bot its own page.
  
  Setup Advisor says how to apply each suggestion. It can also put the steps you select in a new session's message for an agent to carry out. You run steps that need credentials yourself.

- [#1482](https://github.com/qlan-ro/mainframe/pull/1482) [`2efdd76`](https://github.com/qlan-ro/mainframe/commit/2efdd76a0f9a0d3cb227a9780259f19b76fb6577) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When someone loses access to a shared bot, the work and schedules they started with it now stop. A removed bot can finish the answer it is working on, and its schedules stop. Their chats stay readable for everyone else who can use the bot.
  
  The project owner can now stop any run of a shared bot, on the desktop and the phone.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Change the chat text size with ⌘+ and ⌘− and reset it with ⌘0, or choose it in Settings under Appearance. Long selection lists now offer search. Buttons, fields and confirmation dialogs can explain what went wrong where you acted. In a list with a search field, the arrow keys also show the full text of a name that is cut off.
  
  ⇧⌘H opens Home and ⌥⌘T opens Tasks.
  
  If the sidebar, the chat, the session panel or a page such as Settings breaks, the rest of the window keeps working. In a small window the sidebar gets narrower, so the chat keeps enough room.

- [#1393](https://github.com/qlan-ro/mainframe/pull/1393) [`101bbea`](https://github.com/qlan-ro/mainframe/commit/101bbea40de93fe4d6a282c39f15b4dbef8c60b4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon spends less time looking up individual chats when it reads several in a row.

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

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pasting a long text into a terminal that is busy with another program no longer freezes the app.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open the session menu from the chat title. Search the conversation you’re typing in, quote a numbered point or side chat reply, and add comments directly from an edit.
  
  The session panel groups agents started together. Press ⌘I to open it and use the arrow keys to move through its rows. Its header counts queued and scheduled work. Clicking a failed launch opens its output. Use the arrow beside it to start it again.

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

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A new worktree gets the files that Git ignores, such as `.env.local`. The worktree menu of a new session names them, and Change… picks others. The choice is kept in `.worktreeinclude`, which Claude Code reads too.
  
  A new worktree can run commands before the session starts, such as `pnpm install`. The menu suggests the install command for the project's lock file. Your message waits until the commands finish, you see their output, and Start now sends it at once.
  
  Launch lists the scripts of a project's package.json files and the services of its compose file when the project has no launch.json. When a script prints the address of its page, the page opens in the script's tab. The phone shows the same short list, with all scripts one tap away.
  
  Adding a second folder to a new session no longer drops the worktree you chose.
  
  A session imported from the terminal goes on in its worktree, on its branch and with its model. The import list also has sessions from worktrees outside the project's folder. A line in the chat shows where the terminal's part ends and how old it is.
  
  When you start a session from a task that is linked to a GitHub issue, the agent gets the issue's number and address.
- Updated dependencies [[`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`0de40df`](https://github.com/qlan-ro/mainframe/commit/0de40dfde178a8d667c53db7b12cd376816685ba), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`19f9533`](https://github.com/qlan-ro/mainframe/commit/19f95335469e7e0f27bcf32ce284eb9a5fc40b37), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`5a2f00e`](https://github.com/qlan-ro/mainframe/commit/5a2f00e6c0b0f1772f5fddb28723884219d04dc6), [`df7f9e4`](https://github.com/qlan-ro/mainframe/commit/df7f9e4112395b74c0a08e0adb88512733f8ec35), [`5171964`](https://github.com/qlan-ro/mainframe/commit/517196486d54f7613b65d42d48cfbf9c40e6bebf), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`8a7ce2f`](https://github.com/qlan-ro/mainframe/commit/8a7ce2f5c58827d4c801f8c95579519655fefe4a), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`070a28e`](https://github.com/qlan-ro/mainframe/commit/070a28e9970ab0bce7b66beb829e0d4e50aec120), [`9d96d3d`](https://github.com/qlan-ro/mainframe/commit/9d96d3dd50c559d8ed518d78a8a3a7df7d1b425f), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`4def7f4`](https://github.com/qlan-ro/mainframe/commit/4def7f446f43d679e52eb3d7492fce2506aca589), [`d4afed0`](https://github.com/qlan-ro/mainframe/commit/d4afed0bd8d191768aea3025ade32972bbd43c58), [`53623c7`](https://github.com/qlan-ro/mainframe/commit/53623c7b98cd775f5e8d109516babc967568dcfb), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`fbe9885`](https://github.com/qlan-ro/mainframe/commit/fbe9885e9c7ee5a6480f4ea1f2f4d9fb9480991a), [`ff45ff9`](https://github.com/qlan-ro/mainframe/commit/ff45ff99031a7a6d12d4de9dca69369c0c6b80ac), [`1b3dc25`](https://github.com/qlan-ro/mainframe/commit/1b3dc2598726fccb6a54e8089db8d57958697771), [`3ff64ff`](https://github.com/qlan-ro/mainframe/commit/3ff64ff1c63ac875bc8d8d8b36cebf08356b0fec), [`613e0e2`](https://github.com/qlan-ro/mainframe/commit/613e0e282c3f29ae4f8070da9519855a4536f2dc), [`8752500`](https://github.com/qlan-ro/mainframe/commit/8752500e5460fa7b49b39af576763ef2d520f36a), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`15bb02c`](https://github.com/qlan-ro/mainframe/commit/15bb02c4bf5ec50380b03b0e4ab6ef511f6e73f9), [`3f792fb`](https://github.com/qlan-ro/mainframe/commit/3f792fba3ee8c4c77a8d7a9716daf84dce71d2e7), [`572d3ca`](https://github.com/qlan-ro/mainframe/commit/572d3ca1984c042d471ee01be14a5e67970cb2a4), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`58de669`](https://github.com/qlan-ro/mainframe/commit/58de669b391575c68fcddc6f3b7c8123e6e11d6c), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`4c39b63`](https://github.com/qlan-ro/mainframe/commit/4c39b637d61016969a9041518ba0a4f796d8ba66), [`075bd65`](https://github.com/qlan-ro/mainframe/commit/075bd65325f6d48e1d528851555fdcce8c5bf2ae), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`2c482cd`](https://github.com/qlan-ro/mainframe/commit/2c482cd02c82bc45736fd1ffa471c3e1d07f2da7), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`6c64f15`](https://github.com/qlan-ro/mainframe/commit/6c64f15d61fa3cea5260b4572be47e6f8c95afb1), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`1c547a7`](https://github.com/qlan-ro/mainframe/commit/1c547a7990a278c7555be5cf92eb1c5878cf887e), [`890332a`](https://github.com/qlan-ro/mainframe/commit/890332a9b47bc68c64856b575700848bec9e89ec), [`8a7ce2f`](https://github.com/qlan-ro/mainframe/commit/8a7ce2f5c58827d4c801f8c95579519655fefe4a), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`8c6758c`](https://github.com/qlan-ro/mainframe/commit/8c6758ca38301ec19afe112ddd9fa409993a483c), [`80a513b`](https://github.com/qlan-ro/mainframe/commit/80a513bddea88543aa41dee23da445f37b069ca6), [`0de40df`](https://github.com/qlan-ro/mainframe/commit/0de40dfde178a8d667c53db7b12cd376816685ba), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`ede7602`](https://github.com/qlan-ro/mainframe/commit/ede76027021bcbb7ce2a6feae83cb9397962ce08), [`ad5e2d3`](https://github.com/qlan-ro/mainframe/commit/ad5e2d384df59b0d690f10d106a6995d6bbfe3aa), [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`01cb0bb`](https://github.com/qlan-ro/mainframe/commit/01cb0bb4f7c11c5f47810e2879913d2018b75621), [`c7fcb53`](https://github.com/qlan-ro/mainframe/commit/c7fcb53a7d4890d4a1cf451ba722efb203679e4f), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`2efdd76`](https://github.com/qlan-ro/mainframe/commit/2efdd76a0f9a0d3cb227a9780259f19b76fb6577), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`0b62e5f`](https://github.com/qlan-ro/mainframe/commit/0b62e5f7985743aa77c37e722b6cad99de733512), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`e11ef03`](https://github.com/qlan-ro/mainframe/commit/e11ef039577dcd11a6aee9595bd66b5b99c19728), [`35c2705`](https://github.com/qlan-ro/mainframe/commit/35c27052ee85a3df8ea219c3eab2307f637e8c5a), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd), [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3), [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd)]:
  - @qlan-ro/mainframe-ui@2.18.0

## 2.5.0

### Minor Changes

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Desktop, mobile and the daemon now talk ACP v2, and any standard ACP client can drive a Mainframe session. Stop gives unsent queued messages back to their composer, leaves background shells running, and says when it failed or had to force the turn to end. Approvals and questions arrive as standard permission requests and forms. Each one is answered once, and stale cards close when a chat disconnects. Session settings, slash commands, plans, sub-agents, renames and deletions stay in sync on every connected client. Update the desktop app, the mobile app and the daemon together: older clients cannot connect to this daemon.

- [#1352](https://github.com/qlan-ro/mainframe/pull/1352) [`86db8dd`](https://github.com/qlan-ro/mainframe/commit/86db8dd896c38a82b359422b04ff4e53f0362541) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the HTML pages and images an agent mentions. With the new "Show files in the chat" setting on, they appear under its reply. With it off, open one from its path; the phone now opens them too. File paths look and behave like other links: hovering one shows its full path with a Copy button instead of a preview. HTML previews load on the phone. Its menu can reveal the file in Finder.
  
  Links to a local server work on the phone, where a reply containing one used to blank the chat: a tap opens the server through a tunnel. On a remote daemon the tunnel link keeps its path, opens once its address is likely to resolve, and shows and copies the tunnel's address.
  
  On the phone, tap any file path to read the file over the chat. Hold a link, or a file named on a tool row, for its full address or path and the actions the desktop menu has: open it, stop its tunnel, or copy the link or path.
  
  Select text in a reply on the phone and the menu offers Quote again, next to Copy and Look Up.

- [#1075](https://github.com/qlan-ro/mainframe/pull/1075) [`c047cdd`](https://github.com/qlan-ro/mainframe/commit/c047cdd8bca84486ad675b4ff19f4c7ce9c9971f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Running turns show their output with one progress indicator and fold into "Worked for" once the model stops, even while agents or commands they started still run. A late result adds a "Completed" row to the turn that started the work, and the turn it wakes opens with "Agent finished" or "Command finished" instead of the hidden prompt. A notification that arrives mid-turn no longer splits that turn. Sub-agent transcripts, inline and in their tab, use the same running indicator and "Worked for" records. The indicator shows only when nothing else on screen shows the turn works (Thinking after send and after a quiet second), and a run of tool calls in a finished turn's record reads as one muted line by category ("Read files, ran commands"). A running turn shows one row per step by default; with "Show steps while a turn runs" off, a run of its calls is one live line with the running call's words.

- [#1265](https://github.com/qlan-ro/mainframe/pull/1265) [`f8c1286`](https://github.com/qlan-ro/mainframe/commit/f8c1286c1bce810d3035fc24a9daef3792959ec7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let agents choose the reasoning effort of the chats they start with `delegate_task` and `chat_launch`, and report the effort each delegated chat ran at. Codex chats with no effort chosen in Mainframe now run at the effort set in your Codex config instead of the model's default, and the desktop and mobile composers show it.

- [#934](https://github.com/qlan-ro/mainframe/pull/934) [`92d0e4f`](https://github.com/qlan-ro/mainframe/commit/92d0e4fe63fbfb43f78519234b90299a3e32167d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - External MCP clients can wait for a chat to finish or ask for input instead of polling, and a client you allow in Settings can answer its permission prompts, questions and plan approvals for hands-free use.

- [#1309](https://github.com/qlan-ro/mainframe/pull/1309) [`0a572cd`](https://github.com/qlan-ro/mainframe/commit/0a572cd47dceeb9afa439c9efcd03411577a60c6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use Google Antigravity in Mainframe. Sign in with `agy` on the daemon host. On macOS, Mainframe can use the copy bundled with Gemini for Mac. The picker shows the models and thinking levels available to your account. Permission requests and questions open in chat.

- [#1099](https://github.com/qlan-ro/mainframe/pull/1099) [`1d6a35b`](https://github.com/qlan-ro/mainframe/commit/1d6a35bf6b6a6ec7e9c5cebe120c70b95a9633d7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agents can publish a self-contained HTML page to the transcript with the `mainframe` MCP server's new `html_render` tool. Each preview is tied to the chat and the tool call that published it. The transcript shows the preview row and keeps only a reference, never the page itself. Supported web clients run the preview in a sandboxed iframe when its row is visible.

- [#946](https://github.com/qlan-ro/mainframe/pull/946) [`3724775`](https://github.com/qlan-ro/mainframe/commit/3724775b16b9e983ec6241ce800c71ddabd78c33) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer is one card that carries its context: project and branch above it in a new session, ongoing work above it after that, and where the session runs, its branch and its changes below. While a turn runs, a message can be queued or steered into the turn (Settings › Chat picks which one Enter does), Stop ends the turn and its sub-agents, and messages a stop held back wait in the composer. Requests from sub-agents and delegated tasks show above the composer on their own, oldest first, and Unattended asks once per session. Picking another provider's model switches the chat without a confirmation. “Always allow” lists everything it saves and says what it leaves out: a permission mode wider than Auto-Edits, or a suggestion the app cannot read, is never saved from a prompt, whichever client answers. The command a request runs shows whole, cannot be allowed before its end was shown, and what is approved keeps its stored order whatever its script.

- [#943](https://github.com/qlan-ro/mainframe/pull/943) [`7c97c6d`](https://github.com/qlan-ro/mainframe/commit/7c97c6d71adeb9b369538d1fa773051fc059437f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The title bar is split into segments that line up with the columns below it, workspace tabs move into it, and Chat and Workspace become two plain toggles. Session tabs show each session's status, both tab rows work from the keyboard, and the chat header no longer carries a tasks chip.

- [#950](https://github.com/qlan-ro/mainframe/pull/950) [`d6ff937`](https://github.com/qlan-ro/mainframe/commit/d6ff9379750381c7f046e6e9a07bd0e8dfe656c5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Forks, side chats, delegated tasks, sub-agents and any session you want beside the conversation now open as workspace tabs, and the chat column always holds one conversation. Closing a chat tab keeps the chat and its unsent message. Split views and open side chats become workspace tabs when you upgrade. The workspace slides in beside the chat, and closing its last tab closes it.

- [#1330](https://github.com/qlan-ro/mainframe/pull/1330) [`69e65a4`](https://github.com/qlan-ro/mainframe/commit/69e65a40ef0c3046b97b9571b5d45b75d622ae8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mainframe now stores tasks and automations in mainframe.db. The upgrade keeps the old databases for recovery. Deleting an automation stops its runs and removes their chats, including delegated chats.
  
  Typing stays responsive in long conversations. Desktop and mobile start with recent sessions and let you load older ones.
  
  In Settings → General, preview and delete old chat history, completed tasks or finished automation runs across projects. You can also find automation chats whose runs are missing. Cleanup runs only when you confirm.

- [#1100](https://github.com/qlan-ro/mainframe/pull/1100) [`8df1397`](https://github.com/qlan-ro/mainframe/commit/8df1397ba783c4c439428442c3290a16e1ee2c05) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open each agent of a Claude workflow in its own workspace Agent tab, from the unfolded workflow in Activity and from the run's panel in the transcript. The tab shows the agent's prompt, its steps from its own saved transcript, live while it runs, and its result, and says plainly when that history is missing or partial.

- [#1304](https://github.com/qlan-ro/mainframe/pull/1304) [`7201a16`](https://github.com/qlan-ro/mainframe/commit/7201a16b0f7d61c5e9dc44f514413442ed7891ea) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use buttons, inline SVG charts and local JavaScript in saved HTML reports inside Workspace. Reports can fetch data from the active daemon’s verified development tunnels. Other fetch destinations stay blocked.

### Patch Changes

- [#1351](https://github.com/qlan-ro/mainframe/pull/1351) [`31aef07`](https://github.com/qlan-ro/mainframe/commit/31aef07ba8e14f7b8358de61983240feb75ad0e6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix chat sync edge cases. Text typed into a question the daemon refuses no longer reaches its log, two questions can no longer share one answer field, and a client that reconnects after messages were regrouped gets the full window instead of a wrong partial update. Deleting a chat while a prompt is being sent no longer leaves an entry behind in the daemon.

- [#1022](https://github.com/qlan-ro/mainframe/pull/1022) [`779a2b8`](https://github.com/qlan-ro/mainframe/commit/779a2b8883764329411081d6326edb96ce523ac5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Apply a permission answer only once when a chat has several open permission prompts and two connected clients answer the same one.

- [#974](https://github.com/qlan-ro/mainframe/pull/974) [`ac23a6e`](https://github.com/qlan-ro/mainframe/commit/ac23a6e143cc45044fc900124a8d20ea86487308) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix pull request links detected from Azure DevOps. A PR created with `az repos pr create` now links to the pull request page instead of carrying the command's whole JSON output as its URL. The provider list now updates as soon as a CLI is found to be installed or removed, even when its model list can't be loaded.

- [#1329](https://github.com/qlan-ro/mainframe/pull/1329) [`cc9e663`](https://github.com/qlan-ro/mainframe/commit/cc9e66374afa3a32c3d4727824835bddbb5166ae) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Google Antigravity tool calls with the same cards as Claude and Codex on desktop and phone, live and after a reload. Commands, file reads, edits with their diff, new files, web searches and MCP calls get their own icons, verbs, group summaries and bodies, instead of a generic "Called …" row. A permission prompt names the command or file it asks about. A command you refuse reads as denied, and a command that exits non-zero shows its exit code. Calls Mainframe does not recognise keep their title, arguments and output.

- [#1357](https://github.com/qlan-ro/mainframe/pull/1357) [`5baac6f`](https://github.com/qlan-ro/mainframe/commit/5baac6f5b0b57ae39af9700dc26b82c7dcef9ff3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Enable Unattended mode for Google Antigravity. Mainframe approves new tool requests that offer an allow option outside Plan mode. Questions still reach the user.

- [#1328](https://github.com/qlan-ro/mainframe/pull/1328) [`73095a9`](https://github.com/qlan-ro/mainframe/commit/73095a950588cb7ed2cda37406db255cfa42f8e1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - See Google Antigravity usage in the desktop sidebar and mobile Settings. Google reports separate five-hour and weekly limits for Gemini and for Claude and GPT.

- [#1345](https://github.com/qlan-ro/mainframe/pull/1345) [`01c8f64`](https://github.com/qlan-ro/mainframe/commit/01c8f64c7f9980dd52a1c7a063c8cadff49eac82) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reopening a chat no longer adds pull requests that only appeared in unrelated tool output, such as a changelog or a file the agent read. On reload, a PR is now read only from the tool output the live session trusts: `gh pr`, `glab mr` and `az repos pr` commands and sub-agent results. After a CLI update, the provider's models and capabilities are read from the new version even when an earlier check was still running.

- [#1178](https://github.com/qlan-ro/mainframe/pull/1178) [`806849c`](https://github.com/qlan-ro/mainframe/commit/806849c3941c8955ef4144760076dbe31316724b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix several Claude session issues. Pressing Stop twice no longer sends a late interrupt into the next turn. Answering a permission prompt after the session's input closed now reports an error instead of clearing the prompt unanswered, and a permission-mode change that could not be sent no longer looks applied. A Claude transcript with one corrupted line now shows every row after it. A sub-agent's token count no longer replaces the session's context size. Editing a skill or agent no longer risks leaving a half-written file, a failed delete now reports the error, and a new agent shows the same description before and after a reload. The import picker shows a session's latest custom title.

- [#1116](https://github.com/qlan-ro/mainframe/pull/1116) [`d746c95`](https://github.com/qlan-ro/mainframe/commit/d746c95379b52a79435d5122126d1cf9c1c34866) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix several Codex session issues. Retrying an approval after its reply could not be sent now answers Codex instead of dismissing the request. A Codex app-server that rejects the handshake no longer stays registered as running. A sub-agent's plan text or context compaction no longer replaces the parent's. Commands that fail before they exit show as errors. Tool results from a finished, compressed Codex session expand again.

- [#1276](https://github.com/qlan-ro/mainframe/pull/1276) [`24466e2`](https://github.com/qlan-ro/mainframe/commit/24466e2534d5353523a9c769d7448f9712e0d744) Thanks [@doruchiulan](https://github.com/doruchiulan)! - An automation run that was waiting on an agent step when the daemon restarted now fails that step with a clear error instead of waiting forever. A schedule no longer fires right after you create, edit or re-enable it for a slot that had already passed, even one only a minute old.

- [#1266](https://github.com/qlan-ro/mainframe/pull/1266) [`b7a9449`](https://github.com/qlan-ro/mainframe/commit/b7a94493f969f2d979854428e0cb5a05940f5a53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix background commands in projects whose path contains a space, an underscore or another special character: their output can be opened, they come back after a daemon restart, and they end when their process does. Stopping a command now also stops child processes that outlive it. Recovering commands after a restart takes about a second instead of more than a minute when there are hundreds of them.

- [#1339](https://github.com/qlan-ro/mainframe/pull/1339) [`01a85d8`](https://github.com/qlan-ro/mainframe/commit/01a85d8c25d05ee9e80a78a2a336dfa4109549cb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Claude background task or agent moved to the background now keeps showing as running instead of switching to Stopped. A finished workflow run now shows its final phases, agents and totals right away, not only after the chat reloads. The history view and the live view now settle a finished run the same way. An agent whose saved prompt can't be read no longer fails the whole Agent tab.

- [#1258](https://github.com/qlan-ro/mainframe/pull/1258) [`4869a47`](https://github.com/qlan-ro/mainframe/commit/4869a47b4b9d97d8deac98c0347519bffc2ff3f9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Removing a project now also removes the delegated tasks of its chats. Before, those tasks stayed in the database: a running one still counted toward the delegation limit, and an owed result was queued for a deleted chat at every startup. Tasks left behind by earlier removals are cleaned up on the first start after this update. Deleting a chat and loading compaction history no longer scan whole tables. A corrupt JSON column on a chat no longer writes its contents into the daemon log.

- [#1232](https://github.com/qlan-ro/mainframe/pull/1232) [`efa3378`](https://github.com/qlan-ro/mainframe/commit/efa3378c3a68c0938520d000c020c0a68f4ce64b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix several git issues. While a rebase is stopped on a conflict, the branch picker shows the branch being rebased instead of a branch named "(no". Committing on a detached HEAD returns the commit's sha. The branch-diff and diff-since-main views list files with accented or other non-ASCII names correctly. Staging or unstaging a file whose name contains `*` or `[` no longer also stages similarly named files. Push without a remote goes to the branch's upstream remote, pushing to another remote keeps the local branch name, and pushing while HEAD is on no branch (during a rebase or bisect) is refused. Staging and committing no longer race other git actions on the same project. Git messages stay in English so conflict and "not merged" detection works with a translated git, and git never waits on a credential prompt.

- [#1307](https://github.com/qlan-ro/mainframe/pull/1307) [`fa07b3a`](https://github.com/qlan-ro/mainframe/commit/fa07b3a6ccdae042a9f197238e695fdee3455c19) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Signing in to GitHub from an automation no longer waits 5 seconds longer than GitHub asks after each "slow down" answer. When GitHub refuses the sign-in for a reason such as device flow being disabled, the message now gives GitHub's explanation instead of a bare error code. A GitHub issue deleted from a repository you can read now unlinks its todo pair, as a missing issue already did. Before, the pair kept retrying with an error.

- [#1326](https://github.com/qlan-ro/mainframe/pull/1326) [`5f23926`](https://github.com/qlan-ro/mainframe/commit/5f2392640978f30dd71998f165c339c3eb2b5217) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stopping a run configuration now also ends the processes it started that ignore the stop signal, so they no longer keep the port after the run shows Stopped. Restarting a configuration no longer shows the previous run's last output in the new console. After a crash, Mainframe now cleans up leftover dev servers started through npm and other tools that rename their process.

- [#1281](https://github.com/qlan-ro/mainframe/pull/1281) [`f802f0f`](https://github.com/qlan-ro/mainframe/commit/f802f0fbc8e90405f083a12e4c7130a8a85ac943) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Code intelligence in the editor recovers better when it reconnects. A worktree chat gets a language server rooted at its own checkout instead of sharing the main checkout's. Reloading while a slow server such as jdtls is still starting no longer sends it a second `initialize`, and the server still receives `initialized` when the first editor left before sending it. Requests a server sends while no editor is connected, or that a departing editor never answered, get a reply, so the server no longer waits for one forever. Documents a departing editor had open are closed, so reopening them after a reconnect works. The unused `LspServerConfig` type is removed.

- [#1343](https://github.com/qlan-ro/mainframe/pull/1343) [`fab49d3`](https://github.com/qlan-ro/mainframe/commit/fab49d3160950da8797a464270c73030e93d1299) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agent orchestration fixes. After you stop a chat that had a queued message, its next turn can use the Mainframe tools again. A lead agent no longer finishes its task with "waiting for…" text while a sub-agent's result is still on its way. Agents in chats without a project can delegate tasks. A message an agent sends to a chat that holds results from before a restart is now delivered. A chat whose first prompt fails, or whose caller was stopped while it was being created, is archived instead of left behind. Cancelling a delegated task reports an error when the cancel could not be saved. Waits no longer hand back a remaining time the next call rejects, and long chat reads with non-Latin text stay within the tool's size limit.

- [#1240](https://github.com/qlan-ro/mainframe/pull/1240) [`3e5acf4`](https://github.com/qlan-ro/mainframe/commit/3e5acf42e712e69c7d4401aa983f81b579c01a11) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon now keeps one week of `server.*.log` files while it runs. Before, it only pruned old logs at startup, so a daemon running for weeks kept every day. New data and log directories are now created readable only by you. At startup an existing `~/.mainframe` that other local users could read is restricted, because it holds the auth secret, the database and the logs. A directory chosen with `MAINFRAME_DATA_DIR` keeps its permissions; only its `config.json` is restricted, as before.

- [#1213](https://github.com/qlan-ro/mainframe/pull/1213) [`9fafe17`](https://github.com/qlan-ro/mainframe/commit/9fafe17ae837efa688b94d6b1404f452f39ec9c4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix several daemon issues. Content search in a folder now matches text such as `foo(` or `a[b` literally instead of returning nothing. A paired phone no longer looks signed out when the daemon's database is briefly busy, and `mainframe status` now shows when each device was last seen. A pairing code still works after a failed confirm. Stopping a chat or cancelling a delegated task finishes even if the request is dropped. Opening a very large file in a diff answers with a size error instead of loading it whole. Session review no longer shows an unreadable file as deleted, and the Agent tab no longer says a chat has no Claude session when a database read fails. Attaching a worktree now checks that it belongs to the project and is on the named branch. File watches stay active when the same file is opened under two paths. Global skill installs from two projects no longer run at the same time, and a skills list the CLI printed in an unexpected format shows an error instead of an empty list. An automation whose project was removed now fails instead of running in another project.

- [#1128](https://github.com/qlan-ro/mainframe/pull/1128) [`6c9c2a2`](https://github.com/qlan-ro/mainframe/commit/6c9c2a25075cb02fab16063ed0c3eb4b54fcb4f5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Claude task lists and a few protocol edge cases. Deleting the last task now clears the task list, a task created after an update to a later task no longer shows twice, and a task first seen through an update keeps its active wording. Sessions whose folder is under a project saved with a trailing slash appear in that project's import list. HTML previews whose title holds emoji or other wide characters open again. A Codex retry banner no longer reads its attempt count from a date or path in the error text. ACP frames with a JSON-RPC version other than 2.0, or a response carrying both a result and an error, are rejected instead of being half read.

- [#1063](https://github.com/qlan-ro/mainframe/pull/1063) [`d7c9599`](https://github.com/qlan-ro/mainframe/commit/d7c9599ee6ad94becf3d2d12d5153f07ebde290c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix several automation failures. An agent step inside a Retry block that errors or times out now starts the next attempt instead of failing the whole run. A run whose Repeat keeps going past a failed item no longer resumes that item later. A corrupt saved-credentials file is kept as a backup instead of being overwritten by the next credential you save. Deleting an automation now cancels all of its running runs, not just the 50 newest. An automation set to start when "any automation" finishes no longer restarts itself every time it finishes. GitHub, Notion and Azure DevOps steps now give up after 60 seconds instead of hanging when the service stops responding.

- [#1048](https://github.com/qlan-ro/mainframe/pull/1048) [`205dca5`](https://github.com/qlan-ro/mainframe/commit/205dca5b176fe43da8e9ac93fa0a5bc45d57e566) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stopping a background task now checks the writer's process start time before escalating to SIGKILL, so a replacement process with the same PID is skipped.

- [#1053](https://github.com/qlan-ro/mainframe/pull/1053) [`887692b`](https://github.com/qlan-ro/mainframe/commit/887692bcca59f6d7c94744e91b021efc6d109087) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Background task cleanup skips tasks recovered after a daemon restart, reports descendants it could not verify, and uses higher-precision process start times before signalling.

- [#996](https://github.com/qlan-ro/mainframe/pull/996) [`1ea1979`](https://github.com/qlan-ro/mainframe/commit/1ea19797234875cb0e003eae8c89e8868b457d5d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Load large sub-agent and older history pages faster: the daemon sends them as binary WebSocket frames that the app inflates natively, and updates are validated by tag.

- [#1006](https://github.com/qlan-ro/mainframe/pull/1006) [`5f48ba9`](https://github.com/qlan-ro/mainframe/commit/5f48ba95d4af635e232d53d646b16e5598f55019) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Start and reload now show one steady app frame and then the restored chat, instead of a cascade of intermediate screens. The window paints the app's ground colour from the first frame in both themes. The "Starting up" card only appears when the daemon takes longer than 200 ms. The New Session welcome, the "New Session" tab, "No sessions yet" and "quota unknown" stay out of sight until the last chat is back, and the session panel and side chat no longer open and close on the way. The usage capsule stays empty until the quota is known.

- [#1008](https://github.com/qlan-ro/mainframe/pull/1008) [`412c6ca`](https://github.com/qlan-ro/mainframe/commit/412c6cad802c04da39d613ddad1d1ccfad4fb058) Thanks [@doruchiulan](https://github.com/doruchiulan)! - In the plain transcript list (preview setting), the loaded history stays bounded: it shrinks to the newest page when you scroll back to the bottom. A jump to something not loaded (a Find match, an Activity row, a link) loads a window around it instead of everything in between, and scrolling on from it reaches the latest messages. Find in that list uses only daemon search. The daemon can now raise a connection's history floor (`_mainframe.dev/history_trim`), so a window cut back to the newest page still pages.

- [#1139](https://github.com/qlan-ro/mainframe/pull/1139) [`915ff40`](https://github.com/qlan-ro/mainframe/commit/915ff40b5a6f13ef03615bc38e853d6f0324f84d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix several chat edge cases. A message sent to a session whose worktree was deleted now fails instead of looking sent, and a refused slash command no longer stays in the transcript. A queued message that the agent picks up straight away no longer stays stuck in the queue. Approving a permission when the agent cannot restart now reports the failure, and a finished turn clears any approval prompts still showing. Archiving a session keeps shared launch processes and tunnels running when the session list cannot be read. Recreating a missing worktree reports a git failure instead of succeeding silently. Disabling a worktree no longer deletes the directory when saving the change fails. A failed fork into a new worktree no longer leaves an extra session behind, and a cancelled worktree switch no longer blocks later switches.

- [#1252](https://github.com/qlan-ro/mainframe/pull/1252) [`61c505a`](https://github.com/qlan-ro/mainframe/commit/61c505a610dfed241e571c15883810286d1bc8fd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The session list loads about twice as fast with thousands of chats. The daemon now looks up each project's path and the chats with queued input once per listing, instead of asking the database twice for every chat.

- [#1371](https://github.com/qlan-ro/mainframe/pull/1371) [`a372354`](https://github.com/qlan-ro/mainframe/commit/a372354c6f0abe5b0ecf707a6c0d5c8025d9fa74) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Check request origin and host on local requests, WebSocket connections included. Scripts that send a body to the daemon's HTTP API must now set `Content-Type: application/json`, and a reverse proxy on the same machine must add `X-Forwarded-For`, plus `X-Forwarded-Host` if it changes `Host`. Files in Mainframe's own data and settings folders no longer open as external files, except the files of chats. HTML previews have stricter network limits, and their links and history entries stay on the page.

- [#1283](https://github.com/qlan-ro/mainframe/pull/1283) [`4eb19a1`](https://github.com/qlan-ro/mainframe/commit/4eb19a1efb39e59cd5c1a949295bc2d684618fc9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude Code now uses a 200K context window for unrecognized CLIProxy models so long chats can compact before reaching the model's limit. Native Claude chats keep their existing window.

- [#1294](https://github.com/qlan-ro/mainframe/pull/1294) [`7c42c7d`](https://github.com/qlan-ro/mainframe/commit/7c42c7dd8c5eb45566594d8e55b6546166e53e86) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude chats now clear "Compacting" when Claude resumes work without adding a compaction marker.

- [#1288](https://github.com/qlan-ro/mainframe/pull/1288) [`c400109`](https://github.com/qlan-ro/mainframe/commit/c400109aed8ef1e485fe75c1d66bc7feb25a09d6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Fable 5.2 and its 1M context window when Claude's model list is unavailable. Reopened chats now show why a plugin command was disabled. Claude finds more local and linked plugin skills, and remote skills no longer point to missing local files.
  
  Give Claude extra time to finish plugin setup when generating titles or checking usage. Keep the reason for a failed title alongside sign-in warnings, and show configuration notices without marking the chat as failed.

- [#1066](https://github.com/qlan-ro/mainframe/pull/1066) [`bfda272`](https://github.com/qlan-ro/mainframe/commit/bfda272c0fb0b9e64e555b34237918643f4fd051) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore disabled Claude commands and their explanations when reopening a chat.

- [#1296](https://github.com/qlan-ro/mainframe/pull/1296) [`bd733d6`](https://github.com/qlan-ro/mainframe/commit/bd733d6a92684118edfa9ed1f50fa82e87a76ed5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a Claude fork's launch and result only once when reopening a chat.

- [#1125](https://github.com/qlan-ro/mainframe/pull/1125) [`a5066ae`](https://github.com/qlan-ro/mainframe/commit/a5066aec35f42fcac50bbc9122fde7acbc9b15e4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let Claude reply after a tool request is rejected. Show turns stopped by a permission rejection without an unexpected-session error, including in reopened chats.

- [#1295](https://github.com/qlan-ro/mainframe/pull/1295) [`d7f8916`](https://github.com/qlan-ro/mainframe/commit/d7f8916768c9ee7aae97601666330d49c9a37f85) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Resumed Claude chats now use the current Mainframe and orchestration instructions, even after you turn either one off. Earlier replies stay in the conversation.

- [#1297](https://github.com/qlan-ro/mainframe/pull/1297) [`203b08e`](https://github.com/qlan-ro/mainframe/commit/203b08e0c4c7aec807d7d828011849e4ca8a73db) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Count Claude spending once across turns and resumed sessions. When a completion notification shows a cost, it now shows the amount added by that turn.

- [#1243](https://github.com/qlan-ro/mainframe/pull/1243) [`33ece00`](https://github.com/qlan-ro/mainframe/commit/33ece00379d491972f93207ca6077e6c85fe5cf6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switching a Claude chat's model no longer reports a failure when the CLI takes longer than 5 seconds to confirm. Mainframe now waits up to 20 seconds for the switch.

- [#1290](https://github.com/qlan-ro/mainframe/pull/1290) [`b28dec8`](https://github.com/qlan-ro/mainframe/commit/b28dec8f7c572b56a4b468621ba641dcee95322e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude quota now uses structured usage data so changes to the wording of `/usage` no longer hide subscription limits. Mainframe still reads `/usage` when Claude Code can't return structured data.

- [#1004](https://github.com/qlan-ro/mainframe/pull/1004) [`f17ae53`](https://github.com/qlan-ro/mainframe/commit/f17ae53e138ef0effdadc601c51ee8f74a0c254b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open an uncached Claude chat faster: the first transcript window now comes from the end of the transcript file, read backwards until it holds enough whole turns, instead of waiting for the whole file to parse. The full load still follows, and an ambiguous cut (other transcripts for the session, copied history, a tool result whose call is earlier) keeps the full read.

- [#1141](https://github.com/qlan-ro/mainframe/pull/1141) [`47a991b`](https://github.com/qlan-ro/mainframe/commit/47a991bf630214fbda92d4305a23cdfd3221009a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep delegated task results distinct from user instructions when steering a running Claude session, and clear the queued result when Claude takes it.

- [#975](https://github.com/qlan-ro/mainframe/pull/975) [`c7815b4`](https://github.com/qlan-ro/mainframe/commit/c7815b4a5d4339987ea903b8a39213aad29dff1d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Queue Claude and Codex prompts until the current turn finishes. Keep steered messages inside their turn, including after reloading history.

- [#939](https://github.com/qlan-ro/mainframe/pull/939) [`64fa6df`](https://github.com/qlan-ro/mainframe/commit/64fa6df161d14493fda5da5353ede712f153af9c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Free a chat's Claude workflow run details from daemon memory when the chat or its project is deleted, instead of keeping them until the daemon restarts.

- [#1124](https://github.com/qlan-ro/mainframe/pull/1124) [`f4279f7`](https://github.com/qlan-ro/mainframe/commit/f4279f7a4108a6e610678898fce562a5625e96f1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Report failed delegated child turns to the parent chat.

- [#1291](https://github.com/qlan-ro/mainframe/pull/1291) [`a636425`](https://github.com/qlan-ro/mainframe/commit/a636425be67bf0f91ebe3d5d0df66cc5169c6317) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude Code now uses each known CLIProxy model's context window for the context gauge and automatic compaction. Models with unknown limits keep the 200K fallback.
  
  If switching between CLIProxy models with different context windows would erase a temporary chat's context, Mainframe keeps the chat running and asks you to start a new one.

- [#1353](https://github.com/qlan-ro/mainframe/pull/1353) [`4eaf234`](https://github.com/qlan-ro/mainframe/commit/4eaf2342c87c49ee2e908945e658a7eabfc1f03a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Close a tunnel opened from a chat link after 30 minutes without visits. It used to stay public until someone stopped it, the last chat in its folder was archived, or the server quit. A tunnel a Workspace tab is showing stays open.

- [#1245](https://github.com/qlan-ro/mainframe/pull/1245) [`1a8c136`](https://github.com/qlan-ro/mainframe/commit/1a8c136e3077f354163e5241afddb500bd19346e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Codex context ring is accurate again when Codex omits the context window from a usage update. Mainframe's fallback windows now come from codex-cli 0.169.1. They add GPT-6.2 Sol and GPT-6.2 Astra and raise GPT-6.1 Sol to its 500K window. The ring's fallback uses the 95% usable share that Codex itself reports; the model picker still shows each model's full window.

- [#995](https://github.com/qlan-ro/mainframe/pull/995) [`004879d`](https://github.com/qlan-ro/mainframe/commit/004879d1627a557c09b8e66461e5203224610309) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open an uncached Codex chat faster: the first transcript window now comes from the newest turns (`thread/turns/list`) instead of waiting for the whole thread to load. CLIs without that method keep the full read.

- [#1284](https://github.com/qlan-ro/mainframe/pull/1284) [`df5a7c2`](https://github.com/qlan-ro/mainframe/commit/df5a7c266bab7f3eea0a6302df656345c6524671) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Locally saved Codex images now reappear when you reopen a chat, including images from subagents and the original chat in a fork. If an image is unavailable, the chat keeps its revised prompt without showing a broken image.

- [#1060](https://github.com/qlan-ro/mainframe/pull/1060) [`79b024b`](https://github.com/qlan-ro/mainframe/commit/79b024b430d4a2bf61cfcccfa8abdb502f0090a6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the Codex history load error with a working Retry when the transcript still exists.

- [#971](https://github.com/qlan-ro/mainframe/pull/971) [`b2ef44f`](https://github.com/qlan-ro/mainframe/commit/b2ef44f7974b0003461c731573461460fd7f7a1e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Release idle Codex sessions and their app-server helpers while preserving the chat for later resume.

- [#1270](https://github.com/qlan-ro/mainframe/pull/1270) [`78eb68c`](https://github.com/qlan-ro/mainframe/commit/78eb68cc3d796cbba192883e6fed89e184761ade) Thanks [@doruchiulan](https://github.com/doruchiulan)! - With file-based Codex credentials, new Mainframe Codex chats stay out of the ChatGPT and Codex app history. To continue one in a terminal, point Codex at the same home and its SQLite state: `CODEX_HOME=~/.mainframe/codex-home CODEX_SQLITE_HOME=~/.mainframe/codex-home codex resume`. If your Codex config sets `sqlite_home`, also add `-c sqlite_home="\"$HOME/.mainframe/codex-home\""`, because that setting overrides the environment variable. Use the `codex-home` directory under your configured Mainframe data directory if you changed its location. Existing and imported chats keep using their original Codex home.

- [#1002](https://github.com/qlan-ro/mainframe/pull/1002) [`fa4af14`](https://github.com/qlan-ro/mainframe/commit/fa4af14651c0e9970f1e7064cba42c831583753f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Cut the memory the Codex PR-link scan needs on long chats: it keeps only the messages that can contain a PR link instead of every message.

- [#1289](https://github.com/qlan-ro/mainframe/pull/1289) [`e31d724`](https://github.com/qlan-ro/mainframe/commit/e31d724094977cd75bcacd24a9eb64e4c08bff8e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Find compressed Codex sessions in Resume external session. Show terminal input approvals separately from their parent commands and cancel the turn when input is denied. Page complete Codex history, child threads and fork points while preserving full tool arguments and output.

- [#1059](https://github.com/qlan-ro/mainframe/pull/1059) [`583e79f`](https://github.com/qlan-ro/mainframe/commit/583e79f2e14dc9bc202b73cf82814b3328f63bd1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show when a running Codex turn has gone 10 minutes without provider activity. Stop waits for the turn to end and closes the Codex process if that same turn stays active. Saved threads resume on the next send, and temporary threads show a context-loss notice as soon as the process stops.

- [#1081](https://github.com/qlan-ro/mainframe/pull/1081) [`25bbf52`](https://github.com/qlan-ro/mainframe/commit/25bbf52509db29f6732f49b247ef864672ecabea) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the delegation brief in Codex sub-agent tabs.

- [#1271](https://github.com/qlan-ro/mainframe/pull/1271) [`6b9559a`](https://github.com/qlan-ro/mainframe/commit/6b9559a146d44e011f340d6e45f1eb384522d0e3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex 0.177 models show up again. An effort name Mainframe does not know, such as Codex 0.177's `persistent`, used to fail the whole model list; now Mainframe skips that name, logs a warning, and keeps the model and its other efforts. The same applies to Claude's model probe and to the effort in Codex's own configuration.

- [#997](https://github.com/qlan-ro/mainframe/pull/997) [`3aa71ec`](https://github.com/qlan-ro/mainframe/commit/3aa71ecc955c09ad86ae37d7b34420fcbe0d6d53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open the last chat sooner after launch: the app asks for it as soon as the daemon answers, the daemon replies to the first resume before indexing the whole chat, and the adapter list and git reads no longer compete with the chat opening.

- [#1014](https://github.com/qlan-ro/mainframe/pull/1014) [`0fac516`](https://github.com/qlan-ro/mainframe/commit/0fac516b11678e2bb52db9a9959f39caf11e027c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Opening a chat the daemon has not cached (the first open after a start, an update or a turn it never saw) now shows the newest turns from the end of the transcript, or from Codex's turn pages, instead of reading the whole history first. The rest of the history still loads right after.

- [#1091](https://github.com/qlan-ro/mainframe/pull/1091) [`cef1aec`](https://github.com/qlan-ro/mainframe/commit/cef1aece24cd4d0eb3ad59bb05d9f3538f08846f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show context usage in a composer card with a progress bar and a compact action near the limit. For Claude sessions the card breaks the window down the way Claude Code's `/context` does: system prompt, system tools, MCP tools, custom agents, memory files, skills, messages, the autocompact buffer and free space, each with its tokens and share of the window. Codex sessions keep the used / limit view.

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer's model control now names the model and effort the next prompt uses. After a Codex model switch that no turn has run yet, the control no longer shows the previous model. Its tooltip names the provider and the next turn's model and effort, idle or during a turn. The tooltip and the menu add what the provider last reported when that differs. A live chat that started on a provider default keeps that model selected, and "Use CLI setting" switches it to the CLI's configured model for the next prompt and after the chat reopens. If Mainframe cannot read which model that chat holds, the control says "Model unknown" and no model is checked.

- [#1076](https://github.com/qlan-ro/mainframe/pull/1076) [`b3fae02`](https://github.com/qlan-ro/mainframe/commit/b3fae02503ee991285ca601d6538374e2f138763) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the standalone `mainframe` commands. `mainframe status` reports a failed device listing instead of showing "Paired devices: none", and `status` and `pair` stop waiting after 5 seconds on a daemon that accepts connections but never answers. `mainframe update --version 2.11.1` finds the `v2.11.1` release instead of failing with a GitHub 404, a missing flag value is an error, and the update checks that the download is a complete standalone archive before unpacking it over the install.

- [#1242](https://github.com/qlan-ro/mainframe/pull/1242) [`c33b629`](https://github.com/qlan-ro/mainframe/commit/c33b629e78723755edecda7c1fd9c740a8ee26a7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - `mainframe-daemon --help` and `-h` now print usage and exit, listing the commands, the daemon flags and the `MAINFRAME_DATA_DIR` and `DAEMON_PORT` variables. An unknown argument now prints an error and exits instead of starting a daemon on the default data directory and port.

- [#1367](https://github.com/qlan-ro/mainframe/pull/1367) [`c456915`](https://github.com/qlan-ro/mainframe/commit/c4569155a97f2d6489a1db8bc0eaa01c9339ee7e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Load the session list faster, open very large chats with about half the memory, and rewrite their history cache less often while they are busy.

- [#1088](https://github.com/qlan-ro/mainframe/pull/1088) [`56819ba`](https://github.com/qlan-ro/mainframe/commit/56819ba71bd385feb40de06fd5aa9dc5e7e3ce31) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Raise the daemon's open-file limit and show recovery steps when chat startup runs out of files or pipes, including when retrying a held message. Keep Codex available while a chat is being viewed and resume the stored thread when reopening an idle chat.

- [#1085](https://github.com/qlan-ro/mainframe/pull/1085) [`3f7e715`](https://github.com/qlan-ro/mainframe/commit/3f7e71570fa9e0597a7eb1296e013d2966d03d3f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Deliver delegated task results into the parent's running turn when possible, and show the latest child steps in the expanded task row. A steered result counts as delivered only once the provider reports reading it, and a result whose steer was cut short by a crash or restart is checked against the provider's own transcript before it is sent again. A task stays active while its child has background work, including a Codex background terminal, or a follow-up turn.

- [#1331](https://github.com/qlan-ro/mainframe/pull/1331) [`12a49c9`](https://github.com/qlan-ro/mainframe/commit/12a49c972cd58d8cc4c27ed7881744e0aa25ef6f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the open chat sooner when the desktop app starts. Code blocks now highlight with Shiki's WebAssembly engine, which WebKit runs about nine times faster than the JavaScript one, so the newest messages paint about 0.8 s earlier on a warm start. The newest rows paint before older ones fill in above them. The terminal code loads when the first terminal opens, and views that load tags at the same moment share one request.

- [#1348](https://github.com/qlan-ro/mainframe/pull/1348) [`acb33f5`](https://github.com/qlan-ro/mainframe/commit/acb33f5efa811f2eeb8d813f1e6b6ea7758e992a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep assistant replies whole when they mention the `<mainframe-command` tag; everything after the mention used to disappear from the transcript. A prompt that quotes `<command-name>` tags now shows as typed instead of vanishing. A question a sub-agent asked stays visible once answered. Large tool output in non-Latin scripts is shortened to the preview size instead of being shown twice.

- [#1333](https://github.com/qlan-ro/mainframe/pull/1333) [`240c759`](https://github.com/qlan-ro/mainframe/commit/240c75957375b43197561cd88a1de7f74cbd7c5c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Desktop startup now warms the recent conversation while WebKit starts. The chat opens directly in its usual layout, with the same formatting and tool cards throughout.

- [#1334](https://github.com/qlan-ro/mainframe/pull/1334) [`9bdf61e`](https://github.com/qlan-ro/mainframe/commit/9bdf61ea77078ba513db5f07dfab60dd7fe67ac1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open the last chat sooner after switching providers. Mainframe can now reuse verified history from Antigravity and read recent Codex turns back to the last handoff. The desktop app requests only the first page of sessions and can open local chats while the remote tunnel connects.

- [#1358](https://github.com/qlan-ro/mainframe/pull/1358) [`46fa1be`](https://github.com/qlan-ro/mainframe/commit/46fa1beb6c702eb76ccf89367ba63921373559da) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix nine Git bugs. Pushing a branch created from a remote branch such as `origin/main` sends its commits to a remote branch of its own name instead of onto `main`, and the message names the branch that received them. The first push of a branch sets its upstream, so Pull works and unpushed commits are counted. A push goes to the branch's configured push remote, `remote.pushDefault` or tracked remote, so a pull request checked out from a fork's URL is pushed to that fork and not to origin. Git errors leave out credentials from remote URLs. Renaming a pushed branch drops its upstream of the old name. Commits leave linked worktrees out, refuse files with unresolved conflicts and name them, and say when the only changes are inside a submodule. The Branch scope in Review compares with the repository's real default branch, on origin or locally, whichever is closer, and ignores a default branch that origin has since renamed. New files in a repository without commits show their line counts. When git refuses to abort a merge or rebase, the dialog stays open and shows the reason. A changed submodule shows the commits it moved between.

- [#1144](https://github.com/qlan-ro/mainframe/pull/1144) [`7fdaa7a`](https://github.com/qlan-ro/mainframe/commit/7fdaa7a57cdc79d026a28cdc281fa29e216a146e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep new turns after the final provider divider in forks of chats that switched providers. Repair existing forks and avoid repeating earlier turns when the provider copies the full transcript.

- [#928](https://github.com/qlan-ro/mainframe/pull/928) [`19ecfc3`](https://github.com/qlan-ro/mainframe/commit/19ecfc369c8c06dcdf01beb4fcbeba6c52611c72) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop a stalled GitHub request from leaving todo sync stuck as running, report GitHub's secondary rate limit as a rate limit instead of a credential failure, and keep the GitHub token from following pagination links off the API host.

- [#1140](https://github.com/qlan-ro/mainframe/pull/1140) [`df962f1`](https://github.com/qlan-ro/mainframe/commit/df962f1d59535a7062e67281c60fe89babb72852) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automation task chats stay out of the sidebar, session search, session mentions, and startup selection. Open them from the automation run and its delegate task cards.

- [#984](https://github.com/qlan-ro/mainframe/pull/984) [`54208b2`](https://github.com/qlan-ro/mainframe/commit/54208b26f8d22056913159213ab4d926ed51e8f9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reopen recently used chats faster after a restart: the daemon now refreshes a chat's saved history shortly after each turn and at shutdown, keeps plan and skill results with it, and caches Codex chats whose sub-agent transcripts are compressed.

- [#999](https://github.com/qlan-ro/mainframe/pull/999) [`4bddadb`](https://github.com/qlan-ro/mainframe/commit/4bddadb6cd691ffaf18ab1d26f8a433ec31d152c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - History windows are sized by whole turns. A chat opens on its last N turns and each older page adds N more, so the transcript never starts mid-turn. N is set in Settings, Chat, "Turns to load at a time" (default 10, 2 to 50). The daemon drops whole turns from the top of a window that would send more than about 1 MB. Requests without `turns` behave as before.

- [#1020](https://github.com/qlan-ro/mainframe/pull/1020) [`866cb00`](https://github.com/qlan-ro/mainframe/commit/866cb007e1c1f3fd1c8f36b9d4d2beb7ece3f2ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Chats nobody has open now free their display data after 10 minutes idle, instead of keeping it until the two-hour idle cleanup. The chat's messages stay in memory, so nothing is reloaded from disk or lost, and the display is rebuilt when you return. Settings › General › Chats › Free memory of idle chats chooses 5, 10 or 30 minutes, 1 hour, or never. The two-hour idle cleanup now also frees the last copy of a chat's history it used to leave behind.

- [#1079](https://github.com/qlan-ro/mainframe/pull/1079) [`811d08e`](https://github.com/qlan-ro/mainframe/commit/811d08e7f2304fd699a4a9f58338362e71bccc13) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Earlier messages now load above an idle compaction marker. If paging still fails after an automatic retry, the transcript shows an error and offers Retry.

- [#1247](https://github.com/qlan-ro/mainframe/pull/1247) [`bd7a8a9`](https://github.com/qlan-ro/mainframe/commit/bd7a8a9832fd54303814f7304c915a3a44753586) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a paused Claude workflow open in the background tasks list. Claude resumes paused workflows, for example after a quota reset, and the task now finishes with its real final status instead of showing as Stopped while paused.

- [#937](https://github.com/qlan-ro/mainframe/pull/937) [`9adb26f`](https://github.com/qlan-ro/mainframe/commit/9adb26ff87933d160afd1b0cf9e959ee213d4539) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop a port tunnel request that the client abandons mid-start from blocking that port's tunnels until the daemon restarts. Stop a launch configuration from staying "starting" forever when its start request is dropped while the port is awaited, and stop opening a preview tunnel for a launch that was stopped or crashed before its port came up. Keep reading cloudflared's output after a non-UTF-8 log line instead of losing the tunnel. Reject a `launch.json` port outside 1–65535 instead of waiting on a truncated port, and stop a fast-exiting launch process from leaving a stale entry in the crash-recovery pidfile.

- [#1065](https://github.com/qlan-ro/mainframe/pull/1065) [`54aa25b`](https://github.com/qlan-ro/mainframe/commit/54aa25b5d1129d9da6f4a6e12301d4ac25146e18) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep Unicode characters intact when launch output splits them across reads. Partial lines still appear as the process writes them.

- [#1012](https://github.com/qlan-ro/mainframe/pull/1012) [`10abcba`](https://github.com/qlan-ro/mainframe/commit/10abcbadf1f1992b9cc81540ab0c271267385062) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The desktop window now opens straight away on launch instead of waiting up to 5 s for your login shell, and the "waiting for daemon" screen clears much sooner. The app reads your shell environment in the background and starts the daemon from the environment it saved on the previous launch. The daemon uses that environment instead of starting your shell a second time, so a slow shell profile no longer delays either of them. A daemon you start yourself (standalone or from the CLI) still reads your shell as before. Only what your shell profile adds is saved. Values Mainframe inherits from your login, such as the system SSH agent socket, come from the current session. An agent socket your profile sets itself (1Password, Secretive, gpg-agent) is kept, unless it no longer exists after a restart. If you edit a shell start-up file (`.zshrc`, `.zprofile`, `/etc/paths`, and so on), the next launch waits for a fresh read instead of using the saved one. Other changes to the environment reach the daemon on the following launch, and reach new terminals as soon as they are read.

- [#1052](https://github.com/qlan-ro/mainframe/pull/1052) [`26dd25b`](https://github.com/qlan-ro/mainframe/commit/26dd25bb731e0ab677d588a67d93d0b373cc3f1b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep long questionnaire replies readable in ACP and carry the position of a custom answer in the structured result.

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open Find from the mobile chat header or edit a queued message without losing your draft, images or quote. Find keeps your place in the results when the transcript reloads. Collapse active tasks and queued messages above the keyboard, expand long commands to read them in full, and keep reconnect controls clear of the composer. An open queue list shrinks above the keyboard so the composer stays in reach, and the image viewer keeps light status bar icons.
  
  See a brief notice when a task finishes in the open chat. Retry or hide stalled results from a collapsible list. Task cards can now show results that quote their own markup, while questions pasted between results stay in the conversation.

- [#1138](https://github.com/qlan-ro/mainframe/pull/1138) [`9c1a850`](https://github.com/qlan-ro/mainframe/commit/9c1a850eafeb7be510ce1a89053e490b87871599) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep chats without a project visible in the sidebar while one or more projects are selected.

- [#1032](https://github.com/qlan-ro/mainframe/pull/1032) [`f37cc7f`](https://github.com/qlan-ro/mainframe/commit/f37cc7f7385eb77261067bbbdce94f6e04fc46d3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open running sub-agents and tasks from the activity strip above the composer with a click, Enter, or Space.

- [#1241](https://github.com/qlan-ro/mainframe/pull/1241) [`ddc8207`](https://github.com/qlan-ro/mainframe/commit/ddc82070acc1b54a885a281a93d298582f7838e2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop offering fast mode for Opus 4.8 and Opus 4.7. Anthropic removed Opus 4.8 fast mode on 2026-11-30, and the Claude CLI no longer lists it for Opus 4.7. A chat that still has fast mode saved for either model now starts with it off instead of failing every turn.

- [#956](https://github.com/qlan-ro/mainframe/pull/956) [`3cfc624`](https://github.com/qlan-ro/mainframe/commit/3cfc6242e90a49537e1616d3ea2b40d2fb701118) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix delegated tasks and agent messages. A message to a chat whose CLI can't start is kept for its next turn instead of being retried in an endless loop. A delegation or delivery no longer stops halfway when the calling agent disconnects or cancels. Results dropped by a Stop stay dropped after a restart, and a database error no longer drops a result or ends a task. A stopped task is reported as interrupted even when its parent is waiting on it, and a task cancelled while it starts stays cancelled. Stopping an idle chat no longer blocks its agent's tools for the next turn.

- [#1074](https://github.com/qlan-ro/mainframe/pull/1074) [`bfdf7cb`](https://github.com/qlan-ro/mainframe/commit/bfdf7cbe7f46cc0a7102b8eaeb05eaa4547484bd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A chat opened from the adapter's newest history pages keeps its live stream once its full history loads: the next update no longer asks the app to replay the transcript, and older pages and trims line up with the full history.

- [#986](https://github.com/qlan-ro/mainframe/pull/986) [`4a0be63`](https://github.com/qlan-ro/mainframe/commit/4a0be63fb09fdd1a284cceefb50a4079963a4cc4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix tasks GitHub sync getting stuck as "already running" after a sync request was interrupted. A repository link deleted during a sync no longer comes back when the sync ends. Creating or importing a task can no longer leave a half-written task behind. Task attachments record their real size.

- [#1083](https://github.com/qlan-ro/mainframe/pull/1083) [`53dcb3e`](https://github.com/qlan-ro/mainframe/commit/53dcb3e8f436f59dd6f67259754c591dafc6354b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agent questions use shadcn Questionnaire. The question gate has native radios and checkboxes, number shortcuts, arrow keys, an always-shown "Other" field (where a note for the agent goes), and a per-question Skip beside Skip all. A question may use all the room above the composer, so three options and "Other" show whole in a 500 px window; a taller question scrolls with a fade at the cut edge and never sits behind the composer. Once answered, the same Questionnaire stays in the transcript, frozen, as a full-width card. It shows the options, the chosen answers, your own words and "Not answered" for a question left open; with several questions it pages through them with the same "N of M" counter, Back and Next. A note saved with an older answer still shows. After a reload it is rebuilt from the saved answers, the CLI's answer map or the reply text; a result none of those can read says "Answer not recorded". Codex questions get the frozen card too, kept across reloads. When Codex asks several questions, each one now receives the answer given to it, and a skipped question receives none, even when two questions share the same text. Consecutive Codex questions come back after a reload in the order they were asked.

- [#1047](https://github.com/qlan-ro/mainframe/pull/1047) [`c9fec37`](https://github.com/qlan-ro/mainframe/commit/c9fec372f5a221060177e46ae4f008f3a466e575) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Resume for a queue paused after a provider error even when saving the pause fails.

- [#1021](https://github.com/qlan-ro/mainframe/pull/1021) [`1dc6f05`](https://github.com/qlan-ro/mainframe/commit/1dc6f05361cae548736938f51a02bf38bc6fd945) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A queued message now waits until the agent is really idle, not just until its turn ends. While a background agent or sub-agent is still running, or Claude is running a follow-up turn because a background agent finished, the message stays queued and then starts a turn of its own. Before, it could land inside that follow-up turn and steer it. Background shell commands, such as a dev server or a watcher, do not hold the queue. This applies to every path that queues a message: the composer, mobile, the outbox, MCP and automations. A message sent to a chat that only looks idle waits the same way. If the wait lasts more than 30 seconds, the queue shows "Paused · Waiting for background agents" with Send now, which sends the message right away and warns that it may join the work still running. The same row appears when a turn's end is never reported. Resume after Stop still waits for the agent to be idle. Steer still goes straight into the running turn. Removing a queued message that has already gone to the agent now says so instead of doing nothing. When the daemon cannot tell whether it went out, or the message is no longer in the queue, the notice says that instead.

- [#1234](https://github.com/qlan-ro/mainframe/pull/1234) [`11dd234`](https://github.com/qlan-ro/mainframe/commit/11dd234475446c2c33ac9b6bf81da4034eb4ad17) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a completed Codex chat idle when a background command finishes, so delegated tasks can report back to their parents.

- [#1039](https://github.com/qlan-ro/mainframe/pull/1039) [`27c40c7`](https://github.com/qlan-ro/mainframe/commit/27c40c78357ba969037c5073a8d686c7f31c507b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Report uncertain queued-message cancellations accurately, surface failed Stop saves, and retry stalled task-result recovery after a storage error.

- [#972](https://github.com/qlan-ro/mainframe/pull/972) [`668790d`](https://github.com/qlan-ro/mainframe/commit/668790d76fc0597aa280886e2d41995d757554ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep the desktop responsive while its daemon shuts down and log host, daemon and attributed WebKit memory usage.

- [#1040](https://github.com/qlan-ro/mainframe/pull/1040) [`1351b66`](https://github.com/qlan-ro/mainframe/commit/1351b66c65ab21550e882e54fb82026a83ff3b15) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Recovered Claude background commands show their original title when available and use the output file's creation time for elapsed time. Recovered commands no longer offer a Stop control.

- [#1001](https://github.com/qlan-ro/mainframe/pull/1001) [`853190d`](https://github.com/qlan-ro/mainframe/commit/853190d507e50e9bea4f328b316747e597756732) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The turn-end history refresh now parses with at most 2 workers, so a chat opened right after a turn ends no longer finds the shared parse budget spent and reads serially.

- [#1082](https://github.com/qlan-ro/mainframe/pull/1082) [`c01c05c`](https://github.com/qlan-ro/mainframe/commit/c01c05cb56fb55203b007b76a519e197e7fd501d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Files sidebar remembers open folders and scroll position for each project or worktree. Use Collapse all in the Files header context menu to reset the tree.

- [#1023](https://github.com/qlan-ro/mainframe/pull/1023) [`2d57592`](https://github.com/qlan-ro/mainframe/commit/2d575929dfbe08afde6dfa0b06c47fd715c43b1b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Claude sub-agent tab no longer has a Find bar. Pressing Cmd+F inside that tab now does nothing. It no longer opens the chat's Find on another transcript. Find in the main chat and in delegated chats works as before.

- [#1143](https://github.com/qlan-ro/mainframe/pull/1143) [`b65fc89`](https://github.com/qlan-ro/mainframe/commit/b65fc89ed7a400b86b32ecd1c55b1124748a7c51) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore the transcript and clear unread when reopening an offloaded chat created during the current app run.

- [#1109](https://github.com/qlan-ro/mainframe/pull/1109) [`a593e4b`](https://github.com/qlan-ro/mainframe/commit/a593e4bf464b57d7b36ebb83179e1aa70bbdd5c1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore diffs on Codex edit rows when the patch ends with a newline. Completed edits with only an OK acknowledgement now say the diff is unavailable.

- [#1334](https://github.com/qlan-ro/mainframe/pull/1334) [`9bdf61e`](https://github.com/qlan-ro/mainframe/commit/9bdf61ea77078ba513db5f07dfab60dd7fe67ac1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore the Mac window at the saved size on displays with different scale factors. Start loading the last chat while the desktop interface loads and keep permission updates that arrive while the sidebar opens. Keep session details from briefly squeezing the transcript when reopening a split workspace.

- [#1282](https://github.com/qlan-ro/mainframe/pull/1282) [`5f64595`](https://github.com/qlan-ro/mainframe/commit/5f64595229ed4afd42ba0537378974cba2b916eb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore earlier messages when reopening a No project chat after switching providers.

- [#1332](https://github.com/qlan-ro/mainframe/pull/1332) [`58e2f7b`](https://github.com/qlan-ro/mainframe/commit/58e2f7b238f8ef307932f494445abe8d889eb6c0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reopen a chat that switched providers or reset its context as fast as a single-session chat. Its newest messages now come from the saved first window, checked against every session transcript and the chat's segments, instead of a full reread of every transcript at startup. Any change to one of them makes the next open read the history again.

- [#1311](https://github.com/qlan-ro/mainframe/pull/1311) [`b8e36d4`](https://github.com/qlan-ro/mainframe/commit/b8e36d4f1801af8b323f7127e6820996711caf28) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mobile push notifications keep arriving after the daemon restarts: a paired phone's push token is now saved with the device instead of only in memory, so the phone no longer has to reopen the app before it gets notified again. Removing a server on the phone now asks that daemon to stop pushing to it, and a token Expo rejects is also removed from the saved copy. A provider setting this build cannot read, such as an effort level saved by a newer version, no longer discards the other provider settings (executable path, system prompt, default model). When two quota updates arrive together, the newer one is the one saved and shown. A timer that fires just as it is replaced no longer undoes a desktop activity report or sends a file change twice.

- [#936](https://github.com/qlan-ro/mainframe/pull/936) [`6f2c49f`](https://github.com/qlan-ro/mainframe/commit/6f2c49f24c332a7578e08af5c42511996549d4da) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop disabling or archiving a chat's worktree from deleting a directory that is not a linked worktree, such as the project checkout itself. Fix a file-watch race that could hang the daemon or silently stop file change events when a watch was shared or closed mid-change. Stop sending mobile pushes to tokens Expo reports as unregistered, give each push request a deadline, and stop the worktree backfill from making two projects each other's parent.

- [#1360](https://github.com/qlan-ro/mainframe/pull/1360) [`cbd81c8`](https://github.com/qlan-ro/mainframe/commit/cbd81c837d236b3ba6171f66b633f0e82fb89ae4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings tells you what really happened. A setting that could not be saved goes back to its old value and says why, and paired devices or a tunnel that could not be loaded show an error with Retry. The provider header says whether your own executable path works and checks it again after you change it. Removing a paired device and clearing the tunnel configuration ask first. Pairing is always visible with the reason when it is off, General rows explain themselves, and Reset appears only on changed shortcuts. In the folder picker, a pasted path can be selected at once.

- [#1293](https://github.com/qlan-ro/mainframe/pull/1293) [`b26a367`](https://github.com/qlan-ro/mainframe/commit/b26a367a17f829949b0b01b383705c7725eb3dd6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Resuming a stopped chat no longer starts a new turn for task results that were already delivered, read, or dropped. Unread results in the same batch still arrive.

- [#1025](https://github.com/qlan-ro/mainframe/pull/1025) [`5a4534f`](https://github.com/qlan-ro/mainframe/commit/5a4534f9ab032fa7d0915c1f9d1be4eca99c5724) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use less memory for open chats with many file edits: the daemon keeps one copy of each Edit and Write result's file text and diff instead of one per internal history copy.

- [#1018](https://github.com/qlan-ro/mainframe/pull/1018) [`9e73d8c`](https://github.com/qlan-ro/mainframe/commit/9e73d8c53cf7154afe2d4004be0da3e605177aa0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use less memory for open chats, most of all chats with images: the daemon keeps one copy of each image instead of one per internal history copy, and one copy of each displayed message instead of two.

- [#1056](https://github.com/qlan-ro/mainframe/pull/1056) [`c5872d5`](https://github.com/qlan-ro/mainframe/commit/c5872d519eb948e7bb08cc474016b7dfb917ccbf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Steer running Claude and Codex turns with attachments. Mainframe shows a toast when an attachment steer is queued instead. Codex image prompts remain visible after reloading the chat.

- [#994](https://github.com/qlan-ro/mainframe/pull/994) [`abd524e`](https://github.com/qlan-ro/mainframe/commit/abd524ecf329786cdb0bb56c71d33998a68f3dd1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open a sub-agent tab faster: it fetches only its own tool call and its steps instead of paging the parent conversation back to it, and restoring a sub-agent tab on reload no longer loads parent history. The history request can now return an item's descendants.

- [#1072](https://github.com/qlan-ro/mainframe/pull/1072) [`5d654e1`](https://github.com/qlan-ro/mainframe/commit/5d654e1c6b423f1e1cc686a79274aebe0a34e52e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A sub-agent's steps now carry facts read from that sub-agent's own transcript: its answer, failed and retried steps, skill loads, nested agents and each round's duration. A card's live steps get the same facts as the Agent tab.

- [#1248](https://github.com/qlan-ro/mainframe/pull/1248) [`ea96b52`](https://github.com/qlan-ro/mainframe/commit/ea96b529158ddfe7d2a2a0fb1b0963a0a688332f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When a Claude turn fails with a reason, such as Auto mode being unable to check an action, the chat now shows that reason as an error and the paused queue shows it instead of "Turn failed".

- [#1269](https://github.com/qlan-ro/mainframe/pull/1269) [`6cec33f`](https://github.com/qlan-ro/mainframe/commit/6cec33f5e87ff6d64955d9ad8b7d01f81575584b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Deliver delegated task results to an idle parent that was stopped earlier, also after a restart, and record a result as delivered only once the parent's provider takes it. A stalled result waiting in the parent's queue can now be retried from its notice, which also restarts a released parent.

- [#1215](https://github.com/qlan-ro/mainframe/pull/1215) [`ea04346`](https://github.com/qlan-ro/mainframe/commit/ea043464cdf6a7ab8d53d15b7c35184c69b6f94b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show delegated task outcomes in toasts, with a retry action when delivery stalls.

- [#1070](https://github.com/qlan-ro/mainframe/pull/1070) [`5230a10`](https://github.com/qlan-ro/mainframe/commit/5230a10f82223f2f017780fcf46088133863dc7d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep delivered background task results and the assistant's follow-up in the same transcript turn.

- [#933](https://github.com/qlan-ro/mainframe/pull/933) [`6b906f6`](https://github.com/qlan-ro/mainframe/commit/6b906f6102d91235ef6b1d801728a3749279949d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Update the desktop shell to Tauri 2.12.

- [#1279](https://github.com/qlan-ro/mainframe/pull/1279) [`80bde3b`](https://github.com/qlan-ro/mainframe/commit/80bde3b62db4a245f8a09a4b1bd7bbfaaf6f6fd9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Never reissue a todo number after the todo is deleted. A todo that depended on the deleted one no longer points at the next todo created, and `sqlite3` scripts that still compute `MAX(number) + 1` now fail with an error instead of reusing the number. Numbers stop at 2^53 − 1, so the board never shows two todos with the same number.

- [#1102](https://github.com/qlan-ro/mainframe/pull/1102) [`3ba3e11`](https://github.com/qlan-ro/mainframe/commit/3ba3e11316b93f9fe129ba597de9d5c43efb8191) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A tool call you reject, or one a permission rule refuses, now reads "Denied …" instead of failed, for Claude and Codex, live and in history. Opening one shows why it never ran, not the edit or output it proposed. A group counts it apart from failures ("Ran 2 commands, 1 denied"), and the turn no longer counts it as a failure. While a call waits for your approval, its row simply runs, and the question stays in the request card above the composer, now built on shadcn's Item.

- [#1278](https://github.com/qlan-ro/mainframe/pull/1278) [`f52e55b`](https://github.com/qlan-ro/mainframe/commit/f52e55b2158b86f009440fd0d3a8d62c040cc518) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix three ways a chat could get stuck or lose input around a turn. Idle compaction no longer reserves a chat while a turn runs, so a turn's result is never dropped and the chat no longer stays "Working" forever. A turn Claude starts on its own, for example after a background task, now keeps its messages and result when it starts while idle compaction is preparing or running. Pressing Stop with nothing queued no longer holds the messages you queue later; the leftover pause ends at your next message. Idle compaction now runs only on Claude CLIs that report command lifecycles, and a compaction waiting behind a turn no longer blocks input after Stop or a timeout. An interrupt's SIGINT fallback no longer reaches the next turn, including when the stopped message is cancelled before it starts and Claude confirms that late.

- [#1064](https://github.com/qlan-ro/mainframe/pull/1064) [`69d7406`](https://github.com/qlan-ro/mainframe/commit/69d74065c11ad4112589a6194f63e78b623d00c3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a reopened session closer to how it looked live. A reopened sub-agent card shows its latest steps. A Claude sub-agent resumed with SendMessage keeps each round under the call that ran it. A Codex sub-agent card is titled by its task, with the agent's nickname beside it, and its steps keep their ids after a reload, as do Codex prompts.

- [#1097](https://github.com/qlan-ro/mainframe/pull/1097) [`0e44150`](https://github.com/qlan-ro/mainframe/commit/0e4415088f319260733ade1a8d41c5c1b4d725db) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tool output and markdown code use the whole shadcn Code Block: a header with the file, its language, wrap, Open in editor and Copy; full syntax highlighting, with each side of an edit highlighted on its own; line numbers from the file's own line; and the component's Show More and spacing. Fences without a language in the markdown preview render as code blocks too.

- [#1244](https://github.com/qlan-ro/mainframe/pull/1244) [`f813510`](https://github.com/qlan-ro/mainframe/commit/f8135103a70165d042951c39397f290978682e22) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude quota now shows for accounts whose `/usage` output has extra lines, such as a gateway spend limit. Once a usage window has been read, lines Mainframe does not recognise are skipped instead of hiding the whole quota.

- [#1003](https://github.com/qlan-ro/mainframe/pull/1003) [`1d46c16`](https://github.com/qlan-ro/mainframe/commit/1d46c16673e31e1eab290181360b9e6e6387fdb0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The transcript jumps to the bottom only when a message really went out: a send into a chat whose working directory is gone, an empty send, a Send now that finds nothing to send and a failed Resume no longer move the view. Retry on a "Failed to send" message now jumps to the bottom like any other send.

- [#1304](https://github.com/qlan-ro/mainframe/pull/1304) [`7201a16`](https://github.com/qlan-ro/mainframe/commit/7201a16b0f7d61c5e9dc44f514413442ed7891ea) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore styles in desktop HTML previews and keep unstyled pages readable in dark mode.

- [#1298](https://github.com/qlan-ro/mainframe/pull/1298) [`c7dee5a`](https://github.com/qlan-ro/mainframe/commit/c7dee5aa72d33004cbd82dd2a701ac258359400b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open .html and .htm files up to 10 MiB in the workspace, including read-only files outside the project. Other text files keep their 2 MiB limit.

- [#1302](https://github.com/qlan-ro/mainframe/pull/1302) [`eff48b9`](https://github.com/qlan-ro/mainframe/commit/eff48b94c50abbebf325ad6dd8d14a63f9b56769) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open HTML files in Workspace browser tabs with local styles and images. Reload the saved file without losing edits, or choose Open source to edit the markup. External files open read-only.

- [#1277](https://github.com/qlan-ro/mainframe/pull/1277) [`304b594`](https://github.com/qlan-ro/mainframe/commit/304b5949b5091086e33c174c7780a52c23d158d9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Archiving a session with "Delete worktree" no longer removes a worktree that another open session uses, including one that attached while the archive ran, or that holds work: uncommitted changes, commits no branch, tag or remote has, a nested worktree or repository, submodule content, a paused rebase or a lock. Its branch goes only when no commit on it would be lost, and only at the commit that was checked. The app says what it kept. Deleting a worktree from the branch menu names everything the delete would lose. "Delete anyway" covers exactly the staged and working-file contents and commits it named, and the app asks again if any of them change. The app does not offer it for repositories nested in the worktree, tracked or not, submodules or a paused rebase. The delete removes the exact worktree you picked, only when it belongs to this project, and refuses a path that two registrations share. It stops every session running in the worktree, including sessions of other projects inside it, and tells them. If a session will not stop, the delete keeps the worktree, and the archive is refused and says why, so the session stays open and its worktree stays protected until it stops. A session still shutting down counts as running, on every retry. While an archive runs, neither the session nor its side chat can start again: a message, including one that would wait behind queued messages, a queue resume or an agent's result sent to it then is refused at once instead of hanging the archive or being dropped by it, and the agent's result waits to be delivered again. Each one's session stops its own background tasks before it is stopped. Discarding a temporary session whose session will not stop is refused and keeps it. Removing a project with such a session is refused too, and keeps the project and all its sessions. While a project is removed, none of its sessions can start again. A branch that moved during the delete, or that another checkout has, is rebasing or is bisecting, is kept, and the app says so. A branch replaced by a link to another branch never takes that other branch with it. No "Failed to load branches" toast follows a successful delete. When git refuses, the app says so instead of reporting success. "Delete chat" on a session whose transcript is missing, and closing a new session before it starts, no longer delete a worktree. A session launched by an agent into a worktree that has no branch now runs in that worktree instead of the project folder.
- Updated dependencies [[`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3), [`178ff9e`](https://github.com/qlan-ro/mainframe/commit/178ff9e066d3c823e5a95dbdf56fe3d02a56e55e), [`1671731`](https://github.com/qlan-ro/mainframe/commit/167173179c8881b3c1f1b4a8a87f0cbf153ee77b), [`73095a9`](https://github.com/qlan-ro/mainframe/commit/73095a950588cb7ed2cda37406db255cfa42f8e1), [`86db8dd`](https://github.com/qlan-ro/mainframe/commit/86db8dd896c38a82b359422b04ff4e53f0362541), [`fa21528`](https://github.com/qlan-ro/mainframe/commit/fa21528a17ceec2acf71696645b80713fe5eb394), [`1ea1979`](https://github.com/qlan-ro/mainframe/commit/1ea19797234875cb0e003eae8c89e8868b457d5d), [`5f48ba9`](https://github.com/qlan-ro/mainframe/commit/5f48ba95d4af635e232d53d646b16e5598f55019), [`412c6ca`](https://github.com/qlan-ro/mainframe/commit/412c6cad802c04da39d613ddad1d1ccfad4fb058), [`9bacc78`](https://github.com/qlan-ro/mainframe/commit/9bacc7815df59eca50168ca33bc2ba1ad501fd97), [`2e85b7f`](https://github.com/qlan-ro/mainframe/commit/2e85b7ff10b76ffaca16373a2faba5d8a48b165c), [`7c42c7d`](https://github.com/qlan-ro/mainframe/commit/7c42c7dd8c5eb45566594d8e55b6546166e53e86), [`0482f7e`](https://github.com/qlan-ro/mainframe/commit/0482f7eeea55f41b8d5f2de407ba0e69ac70224c), [`179f40e`](https://github.com/qlan-ro/mainframe/commit/179f40ea81452566ca6d0f5c461b7b85df1b0f51), [`283176e`](https://github.com/qlan-ro/mainframe/commit/283176e083c72f2c8be06ba3487b51ae005d9978), [`b273ffc`](https://github.com/qlan-ro/mainframe/commit/b273ffcd8ad8686e0826fff024a748108cd8de8a), [`f85d15c`](https://github.com/qlan-ro/mainframe/commit/f85d15cd5763a3c38bd70f0229a1c2591bc0e80c), [`bf3fcf5`](https://github.com/qlan-ro/mainframe/commit/bf3fcf568a2bbd19046ed32e7e5ee7caf6040859), [`7b53e65`](https://github.com/qlan-ro/mainframe/commit/7b53e65b7bf5e61fe74ee0fb03d51b2f2c68a880), [`23f458e`](https://github.com/qlan-ro/mainframe/commit/23f458e84667a30fb6ae19ea2cb2cb0d7563f816), [`2cbaf48`](https://github.com/qlan-ro/mainframe/commit/2cbaf4813725c4aab7dc3437c30aba03d0f23cba), [`68861ce`](https://github.com/qlan-ro/mainframe/commit/68861ce84eb5528041e4675b02f61a06d576f6a6), [`fdb7de0`](https://github.com/qlan-ro/mainframe/commit/fdb7de03519ec6f509a7a97f139d48d18e07dbff), [`79b024b`](https://github.com/qlan-ro/mainframe/commit/79b024b430d4a2bf61cfcccfa8abdb502f0090a6), [`205e0d9`](https://github.com/qlan-ro/mainframe/commit/205e0d904e24b7df8e396faeacf8127f2a50fd1d), [`c047cdd`](https://github.com/qlan-ro/mainframe/commit/c047cdd8bca84486ad675b4ff19f4c7ce9c9971f), [`ebab8a4`](https://github.com/qlan-ro/mainframe/commit/ebab8a4a1f51f76c2160c5df0bb9679dd7bde856), [`3aa71ec`](https://github.com/qlan-ro/mainframe/commit/3aa71ecc955c09ad86ae37d7b34420fcbe0d6d53), [`251a750`](https://github.com/qlan-ro/mainframe/commit/251a75065dfdc64df272561aabbe296cff4cca23), [`cef1aec`](https://github.com/qlan-ro/mainframe/commit/cef1aece24cd4d0eb3ad59bb05d9f3538f08846f), [`0b22d9a`](https://github.com/qlan-ro/mainframe/commit/0b22d9a81131f8ee81f28b0eb2d63652adaf14c4), [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3), [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3), [`bbd8505`](https://github.com/qlan-ro/mainframe/commit/bbd8505d12ed406559e226936235e00a4d836220), [`e65ea9b`](https://github.com/qlan-ro/mainframe/commit/e65ea9ba81bb03e98045579f37577353db4dae3e), [`f8c1286`](https://github.com/qlan-ro/mainframe/commit/f8c1286c1bce810d3035fc24a9daef3792959ec7), [`3f7e715`](https://github.com/qlan-ro/mainframe/commit/3f7e71570fa9e0597a7eb1296e013d2966d03d3f), [`5bd7666`](https://github.com/qlan-ro/mainframe/commit/5bd76663240d1ac6a5fc9485aef3ab4cf3b8a6e3), [`12a49c9`](https://github.com/qlan-ro/mainframe/commit/12a49c972cd58d8cc4c27ed7881744e0aa25ef6f), [`240c759`](https://github.com/qlan-ro/mainframe/commit/240c75957375b43197561cd88a1de7f74cbd7c5c), [`c4cfa47`](https://github.com/qlan-ro/mainframe/commit/c4cfa473f051515bbca8382576fae920e206ff43), [`9bdf61e`](https://github.com/qlan-ro/mainframe/commit/9bdf61ea77078ba513db5f07dfab60dd7fe67ac1), [`e1eea91`](https://github.com/qlan-ro/mainframe/commit/e1eea9141c43992acce9be0ba90102b7d1cf3039), [`46fa1be`](https://github.com/qlan-ro/mainframe/commit/46fa1beb6c702eb76ccf89367ba63921373559da), [`e4d4a96`](https://github.com/qlan-ro/mainframe/commit/e4d4a961ce4363609069877d49234c72e071fc9a), [`aa9ba2b`](https://github.com/qlan-ro/mainframe/commit/aa9ba2b149b42abee4ea8592b79e715c41d34cba), [`deade40`](https://github.com/qlan-ro/mainframe/commit/deade407943cda0d54a35dea341f214c8c92823f), [`6b4551c`](https://github.com/qlan-ro/mainframe/commit/6b4551c843f43de95d074aad2fba97623c1a8cde), [`bcc07cd`](https://github.com/qlan-ro/mainframe/commit/bcc07cd11ab61a9a483be26acfc35367b6d6ad39), [`df962f1`](https://github.com/qlan-ro/mainframe/commit/df962f1d59535a7062e67281c60fe89babb72852), [`c21675e`](https://github.com/qlan-ro/mainframe/commit/c21675ec1b50d0c761fb4615dc227a35b65a31fa), [`4bddadb`](https://github.com/qlan-ro/mainframe/commit/4bddadb6cd691ffaf18ab1d26f8a433ec31d152c), [`1d6a35b`](https://github.com/qlan-ro/mainframe/commit/1d6a35bf6b6a6ec7e9c5cebe120c70b95a9633d7), [`866cb00`](https://github.com/qlan-ro/mainframe/commit/866cb007e1c1f3fd1c8f36b9d4d2beb7ece3f2ac), [`811d08e`](https://github.com/qlan-ro/mainframe/commit/811d08e7f2304fd699a4a9f58338362e71bccc13), [`9c67a4e`](https://github.com/qlan-ro/mainframe/commit/9c67a4eeaf36595d0cc55a8f1b75de8974a8f043), [`a96c1a9`](https://github.com/qlan-ro/mainframe/commit/a96c1a910262c6db10968bd5af369bc70f1a50d6), [`c47b1d8`](https://github.com/qlan-ro/mainframe/commit/c47b1d89903a5cfebf525f75bdb288372a933a73), [`9271e0c`](https://github.com/qlan-ro/mainframe/commit/9271e0c0466f9262d4b58a2dcec05955a11ef991), [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3), [`f2cd38b`](https://github.com/qlan-ro/mainframe/commit/f2cd38bfd01e201b00c6beba12ffe931bfca4c92), [`fc47d8b`](https://github.com/qlan-ro/mainframe/commit/fc47d8bae5cf6dbc7c08563c785b3c87dce3047c), [`afbaa63`](https://github.com/qlan-ro/mainframe/commit/afbaa63d98631fdb445bc4d62f288172bfae5f5e), [`a27b8c9`](https://github.com/qlan-ro/mainframe/commit/a27b8c91781b241856e70886a172475636e0178d), [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3), [`de3dd07`](https://github.com/qlan-ro/mainframe/commit/de3dd070aa61f5caa6e6f3a3482a0a48903dd9c0), [`467f2e1`](https://github.com/qlan-ro/mainframe/commit/467f2e18c9bdf21dbbdce51995caeaff7949befe), [`06e763a`](https://github.com/qlan-ro/mainframe/commit/06e763a6bd7a4bce1b188f69c0095badca245b90), [`9c1a850`](https://github.com/qlan-ro/mainframe/commit/9c1a850eafeb7be510ce1a89053e490b87871599), [`6c4ff70`](https://github.com/qlan-ro/mainframe/commit/6c4ff70d982634f209e253550bbbc50e75bbac08), [`ed1cf6a`](https://github.com/qlan-ro/mainframe/commit/ed1cf6a50ab890103e15e5944a3add850dd0500a), [`f37cc7f`](https://github.com/qlan-ro/mainframe/commit/f37cc7f7385eb77261067bbbdce94f6e04fc46d3), [`8cb9342`](https://github.com/qlan-ro/mainframe/commit/8cb9342290ac1fef00feb9579d0cd767245edf4a), [`17b7db5`](https://github.com/qlan-ro/mainframe/commit/17b7db5d490d94f52bdf15078d1669341f1713e0), [`3897844`](https://github.com/qlan-ro/mainframe/commit/3897844670122d84de4e0ef996f352e558fe447a), [`9a19211`](https://github.com/qlan-ro/mainframe/commit/9a1921188efaec373708b96515f84964f0ad405c), [`20747e0`](https://github.com/qlan-ro/mainframe/commit/20747e083290ee95f7e5ce35301130f610311b6a), [`ce216f7`](https://github.com/qlan-ro/mainframe/commit/ce216f7e20be0e794caba8ca4521e73c32e70de0), [`97cc859`](https://github.com/qlan-ro/mainframe/commit/97cc8594fc6851868b4388f8fcb1b3559777f70f), [`47bcbc3`](https://github.com/qlan-ro/mainframe/commit/47bcbc341ff4e0078dc5e8b0f020367da8fe9fde), [`5e4012e`](https://github.com/qlan-ro/mainframe/commit/5e4012ed40a836678b05c5ba5a08f4386f1cb7a6), [`09f0438`](https://github.com/qlan-ro/mainframe/commit/09f043827210c080bb7bf932cf88ea71e7ffe471), [`874cdfd`](https://github.com/qlan-ro/mainframe/commit/874cdfd0eded7e031b3df42c003b3d141d4eab44), [`a4da0b0`](https://github.com/qlan-ro/mainframe/commit/a4da0b060d669fc17be95752ef8c8aa2502c5df4), [`0ddf245`](https://github.com/qlan-ro/mainframe/commit/0ddf245643731b9d3548bb9079a6e047420e7db5), [`d3ee8eb`](https://github.com/qlan-ro/mainframe/commit/d3ee8eb34ea53857208904f5c1e3aa428a08a198), [`e9a2c24`](https://github.com/qlan-ro/mainframe/commit/e9a2c24fa8fb9de1cd97edbfb54eaa40d4dc7cea), [`53dcb3e`](https://github.com/qlan-ro/mainframe/commit/53dcb3e8f436f59dd6f67259754c591dafc6354b), [`72caea5`](https://github.com/qlan-ro/mainframe/commit/72caea55893ed66d91204b42e3cfb4366fb3a7b4), [`33a906d`](https://github.com/qlan-ro/mainframe/commit/33a906d5790e132c373d43fcefc2b7190a560885), [`b7f0fd4`](https://github.com/qlan-ro/mainframe/commit/b7f0fd49d58692efb1fbecf707f9292bac8b4c8b), [`0d811c0`](https://github.com/qlan-ro/mainframe/commit/0d811c0be0b9b946edcc34bb78065533c83cb21c), [`bca9fc4`](https://github.com/qlan-ro/mainframe/commit/bca9fc4014371801204ffd5c0c67d8e990bdc4bd), [`7d7d4ae`](https://github.com/qlan-ro/mainframe/commit/7d7d4ae403e13487b52060b368cdde08527af545), [`4231b4a`](https://github.com/qlan-ro/mainframe/commit/4231b4a623829b48fcbbb4a3c6eddea896925fcd), [`0e0a297`](https://github.com/qlan-ro/mainframe/commit/0e0a29760dedb3685af09e310986501bea179fc4), [`0adc422`](https://github.com/qlan-ro/mainframe/commit/0adc422e8e31b2036af7050185c2a1c5fa9b7d78), [`0bdca2b`](https://github.com/qlan-ro/mainframe/commit/0bdca2b1a5d084b5737ccd22805ad365aaf182b1), [`3fd73e6`](https://github.com/qlan-ro/mainframe/commit/3fd73e6143e23b308512c438aa29dd2f6fb235af), [`b7c426e`](https://github.com/qlan-ro/mainframe/commit/b7c426e2cb3bbf876b0b8eba930c0ea7ca15c512), [`e403c0a`](https://github.com/qlan-ro/mainframe/commit/e403c0a6bb8c73f3f70b1f97646c9617811ecd2b), [`db0b753`](https://github.com/qlan-ro/mainframe/commit/db0b753d7702f4e147a037304ad77e84d8fb53a8), [`76e2d12`](https://github.com/qlan-ro/mainframe/commit/76e2d1262ab0b623998747fa9606aecd0d266467), [`04d923f`](https://github.com/qlan-ro/mainframe/commit/04d923ff0c9613a887c04cc9ffb592c3f4b20b6d), [`3724775`](https://github.com/qlan-ro/mainframe/commit/3724775b16b9e983ec6241ce800c71ddabd78c33), [`92aa1d2`](https://github.com/qlan-ro/mainframe/commit/92aa1d2a48273bd7ff9d44852dce44633a51de15), [`0ab667e`](https://github.com/qlan-ro/mainframe/commit/0ab667e4a7c7d40b7bb23c5c145088792d999e95), [`3f1cb14`](https://github.com/qlan-ro/mainframe/commit/3f1cb14f07b3531f4f6c794c36d439e66d670004), [`320e396`](https://github.com/qlan-ro/mainframe/commit/320e3962060077c7d6626675edde383456a24b31), [`9bbd816`](https://github.com/qlan-ro/mainframe/commit/9bbd816975579c954ab2d03cff199d2158201ba1), [`38640de`](https://github.com/qlan-ro/mainframe/commit/38640de9fca8fb8892623596269ea6a41dba2aa7), [`7de33a7`](https://github.com/qlan-ro/mainframe/commit/7de33a7418e4773e4614cc173a07f4c9310fe032), [`5457605`](https://github.com/qlan-ro/mainframe/commit/545760530e6929d699f305dcf959ed244fd6119e), [`60dd51a`](https://github.com/qlan-ro/mainframe/commit/60dd51a800cd139b167cdfdf32abc0ef94e96ee2), [`c01c05c`](https://github.com/qlan-ro/mainframe/commit/c01c05cb56fb55203b007b76a519e197e7fd501d), [`0dc2af9`](https://github.com/qlan-ro/mainframe/commit/0dc2af9b16b61ad8a83689007b7635d83cdeded5), [`2d57592`](https://github.com/qlan-ro/mainframe/commit/2d575929dfbe08afde6dfa0b06c47fd715c43b1b), [`b65fc89`](https://github.com/qlan-ro/mainframe/commit/b65fc89ed7a400b86b32ecd1c55b1124748a7c51), [`c333ddc`](https://github.com/qlan-ro/mainframe/commit/c333ddc5c23be2f1fe8ef8aedf353b2df31a77c9), [`9bdf61e`](https://github.com/qlan-ro/mainframe/commit/9bdf61ea77078ba513db5f07dfab60dd7fe67ac1), [`8559634`](https://github.com/qlan-ro/mainframe/commit/85596345e5db970266784886370c62b7c99f1355), [`b298d81`](https://github.com/qlan-ro/mainframe/commit/b298d81a6e1938298e60e49858ec2bc42f8b30ec), [`7225a77`](https://github.com/qlan-ro/mainframe/commit/7225a776a582a9fe739eba6e76954c9cdd3264a7), [`0769118`](https://github.com/qlan-ro/mainframe/commit/07691181b9eef76e051fb7963af96f66d7546aab), [`f450975`](https://github.com/qlan-ro/mainframe/commit/f450975c1c68b7f6d40a6b0cf967da51d32c0d80), [`8821e24`](https://github.com/qlan-ro/mainframe/commit/8821e248e597bd557cb24c91a346a6069bd2f392), [`cab6dfc`](https://github.com/qlan-ro/mainframe/commit/cab6dfc2b77656e15419375cc1903c433d424912), [`69e65a4`](https://github.com/qlan-ro/mainframe/commit/69e65a40ef0c3046b97b9571b5d45b75d622ae8c), [`726858f`](https://github.com/qlan-ro/mainframe/commit/726858f15f26e25b7d5661153c3e1090f8a8bd2c), [`cbd81c8`](https://github.com/qlan-ro/mainframe/commit/cbd81c837d236b3ba6171f66b633f0e82fb89ae4), [`f31d7f8`](https://github.com/qlan-ro/mainframe/commit/f31d7f802f239c8af364346ff8381150b5b1abd0), [`688a77f`](https://github.com/qlan-ro/mainframe/commit/688a77f2bda139c2edc05d339d6de29b98c8ca68), [`38640de`](https://github.com/qlan-ro/mainframe/commit/38640de9fca8fb8892623596269ea6a41dba2aa7), [`c118f4b`](https://github.com/qlan-ro/mainframe/commit/c118f4bd95a20bdc3d905f1ac05d163db7450957), [`cc9de95`](https://github.com/qlan-ro/mainframe/commit/cc9de95c8b53568d2d313158d2ec23369706bbb5), [`518f667`](https://github.com/qlan-ro/mainframe/commit/518f667667f7dc8dd01a37375ed0356f525bee6e), [`b9bbdcb`](https://github.com/qlan-ro/mainframe/commit/b9bbdcba213684a8ab9a083e1658878eadeca4f0), [`43f1765`](https://github.com/qlan-ro/mainframe/commit/43f176537928265cc8b5990f54dc4c93e6b9fba8), [`210adeb`](https://github.com/qlan-ro/mainframe/commit/210adeb92391e04088195c3fd36d9ec91cdaaae5), [`bfc3f2e`](https://github.com/qlan-ro/mainframe/commit/bfc3f2e8367c6037e53607bb24e84a56270d695d), [`acf8463`](https://github.com/qlan-ro/mainframe/commit/acf84635bc301118100c4613d15a21291950a917), [`b7b576a`](https://github.com/qlan-ro/mainframe/commit/b7b576a976a862719c63c61fb7774e69441c297d), [`ea04346`](https://github.com/qlan-ro/mainframe/commit/ea043464cdf6a7ab8d53d15b7c35184c69b6f94b), [`6e9a432`](https://github.com/qlan-ro/mainframe/commit/6e9a43251c2ad0574147797da75da2250619def6), [`2d50512`](https://github.com/qlan-ro/mainframe/commit/2d50512223bfb49b1992517e6ede260a58cba6b8), [`3ab39b9`](https://github.com/qlan-ro/mainframe/commit/3ab39b9f06471904dccabc854e72ddc2ac0f201c), [`ece3fe1`](https://github.com/qlan-ro/mainframe/commit/ece3fe17cde0664117912fa03823225aab7dbfdc), [`d950652`](https://github.com/qlan-ro/mainframe/commit/d950652bfb3289b288f5f47ac6b1d9d86a964de6), [`cf1aa2c`](https://github.com/qlan-ro/mainframe/commit/cf1aa2c0777ffeda564f2840e00eb253d34fe933), [`4beca3c`](https://github.com/qlan-ro/mainframe/commit/4beca3cd32a248ad959e46bf30535377339a2d40), [`4173474`](https://github.com/qlan-ro/mainframe/commit/4173474473f0b480ae885ea44612aa9a098c340f), [`3ba3e11`](https://github.com/qlan-ro/mainframe/commit/3ba3e11316b93f9fe129ba597de9d5c43efb8191), [`6d6c178`](https://github.com/qlan-ro/mainframe/commit/6d6c17857f4dc131f902899767bf3711a6408996), [`f08416f`](https://github.com/qlan-ro/mainframe/commit/f08416f1eb70d36989d129ae15eebc6b3b965214), [`9edd5f5`](https://github.com/qlan-ro/mainframe/commit/9edd5f5da852bdf1aa07379bca18c040425a23a0), [`3ba3e11`](https://github.com/qlan-ro/mainframe/commit/3ba3e11316b93f9fe129ba597de9d5c43efb8191), [`a7b71f9`](https://github.com/qlan-ro/mainframe/commit/a7b71f9729358c3985fd78ddf193288b01d0084c), [`f9d26b8`](https://github.com/qlan-ro/mainframe/commit/f9d26b83e8378a010ed3f707ba38969c790306ea), [`69d7406`](https://github.com/qlan-ro/mainframe/commit/69d74065c11ad4112589a6194f63e78b623d00c3), [`7439758`](https://github.com/qlan-ro/mainframe/commit/7439758bc59ac292ff99b5242c31cbb4e4f7abdf), [`9ec306d`](https://github.com/qlan-ro/mainframe/commit/9ec306d9ad01c89195e422374c6c4bbe2c1991ce), [`ab16bd6`](https://github.com/qlan-ro/mainframe/commit/ab16bd66a6f105d423b8db561a003506d2d7fcfd), [`4c922b2`](https://github.com/qlan-ro/mainframe/commit/4c922b2ab404ff4786f1755c5de120b8c170e08e), [`a8baaab`](https://github.com/qlan-ro/mainframe/commit/a8baaab84af530871a2536b50bc82475f536d830), [`8df1397`](https://github.com/qlan-ro/mainframe/commit/8df1397ba783c4c439428442c3290a16e1ee2c05), [`e6b3e81`](https://github.com/qlan-ro/mainframe/commit/e6b3e819e058f1628c6b552ee5ef929596a98d4e), [`304b594`](https://github.com/qlan-ro/mainframe/commit/304b5949b5091086e33c174c7780a52c23d158d9)]:
  - @qlan-ro/mainframe-ui@2.17.0

## 2.4.0

### Minor Changes

- [#922](https://github.com/qlan-ro/mainframe/pull/922) [`0d9af35`](https://github.com/qlan-ro/mainframe/commit/0d9af357a7432986576b91ee9b3284ebf895e936) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Connect local MCP clients to selected projects with revocable credentials and read-only or chat-control access. Manage clients in Settings, choose a maximum permission level, and let external clients read, launch, message, stop, or configure chats.

### Patch Changes

- [#914](https://github.com/qlan-ro/mainframe/pull/914) [`c358e55`](https://github.com/qlan-ro/mainframe/commit/c358e55b54b6f17d22d4090bf0670215476d04ee) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix missing final answers after tool calls, including replay of existing chats after compaction. Give transcript items separate stable identities and preserve native tool references for result expansion.

- [#919](https://github.com/qlan-ro/mainframe/pull/919) [`a68e751`](https://github.com/qlan-ro/mainframe/commit/a68e75129c2fb5b287d22283d5a7c0064096962d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop a background task from being reported as ended twice when the CLI's notification races the liveness sweep or a kill.

- [#909](https://github.com/qlan-ro/mainframe/pull/909) [`223a96f`](https://github.com/qlan-ro/mainframe/commit/223a96f3fb13ff6ef9bc7ef94836178f36ef8bba) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep Claude proxy model diagnostics and connector warnings from marking an active chat as failed or hiding compaction progress. Show connector availability as a short transcript notice.

- [#925](https://github.com/qlan-ro/mainframe/pull/925) [`7f216cd`](https://github.com/qlan-ro/mainframe/commit/7f216cde73591601fbb8f0ebc0677b7841318b08) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep editor language features working after the editor reconnects, and let idle language servers actually stop.

- Updated dependencies [[`1879723`](https://github.com/qlan-ro/mainframe/commit/187972381c4d539fc88a07579126e498c0393355), [`d5b3207`](https://github.com/qlan-ro/mainframe/commit/d5b320755ad40d8bea65a03ff281290fd1c24d29)]:
  - @qlan-ro/mainframe-ui@2.16.0

## 2.3.10

### Patch Changes

- [#898](https://github.com/qlan-ro/mainframe/pull/898) [`0a18c70`](https://github.com/qlan-ro/mainframe/commit/0a18c70253784973268f63b6711f641fcef143dd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Close pending Codex approval and question cards when the server withdraws their requests, without sending a stale reply.

- Updated dependencies [[`17b6701`](https://github.com/qlan-ro/mainframe/commit/17b6701512fc0de0bb7afd2d7489b540ceab3cc1), [`5ccc00f`](https://github.com/qlan-ro/mainframe/commit/5ccc00fbc49f0fa76f339e8aaa2e5885f3f6d83d), [`3b56cda`](https://github.com/qlan-ro/mainframe/commit/3b56cda55305bc431f970a6d4b753f96b02b64b3), [`9df004a`](https://github.com/qlan-ro/mainframe/commit/9df004adb8c3eda727f6b60f764be905da3f764e), [`49be5bb`](https://github.com/qlan-ro/mainframe/commit/49be5bb914500206ad90d3cb81caf40ebb0a1e7a), [`3cbdb43`](https://github.com/qlan-ro/mainframe/commit/3cbdb4340d14160e26fe962b7268fbf813439722), [`b20f932`](https://github.com/qlan-ro/mainframe/commit/b20f932f77dab33b74637c0e01a19c8640475baa), [`b9b257c`](https://github.com/qlan-ro/mainframe/commit/b9b257cf3dd2db3e454050e88e8bb9a9838f285d), [`57dd00a`](https://github.com/qlan-ro/mainframe/commit/57dd00a8f81f991acf562e41e0e437cf316f940d), [`3921ca1`](https://github.com/qlan-ro/mainframe/commit/3921ca159f1392a5a0070e3be23e81878490c8a5), [`fdac402`](https://github.com/qlan-ro/mainframe/commit/fdac402ee425172f8b074af9c35948972ee72acb)]:
  - @qlan-ro/mainframe-ui@2.15.0

## 2.3.9

### Patch Changes

- [#888](https://github.com/qlan-ro/mainframe/pull/888) [`86fd1b5`](https://github.com/qlan-ro/mainframe/commit/86fd1b515e10a957f1554cfb4fac1c42892a4972) Thanks [@doruchiulan](https://github.com/doruchiulan)! - If a message can't start a turn, the chat no longer stays stuck as working. The message shows as failed, with the actual reason and a Retry option. When the cause is a Codex thread that was archived in Codex, the failed message also has an Unarchive button: it unarchives the thread and sends the message again, so you don't need to open the Codex app.

- [#886](https://github.com/qlan-ro/mainframe/pull/886) [`11de55e`](https://github.com/qlan-ro/mainframe/commit/11de55e654791debe38bd8117a20272b1baa36b4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - `~/.mainframe/config.json`, which holds the device auth secret and tunnel token, is now readable only by your user, and existing files are tightened at the next daemon start. Removing a named tunnel in Settings now deletes its saved token and URL. Saving settings no longer writes environment overrides such as `TUNNEL_TOKEN` to disk, keeps keys it does not recognise, and moves an unreadable config aside as `config.json.invalid.<timestamp>` instead of overwriting it. Trusting a workspace no longer widens the permissions of `~/.claude.json`. The daemon finds your `PATH` when shell start-up files print a banner and no longer hangs at start-up on a stuck shell. Automation `run_command` steps finish when a background job outlives the script, and the job keeps running, and Codex and CLI updates keep running after a non-UTF-8 output line.

- Updated dependencies [[`024caae`](https://github.com/qlan-ro/mainframe/commit/024caae520817cdb220816f6e972ba192bc17a9a)]:
  - @qlan-ro/mainframe-ui@2.14.0

## 2.3.8

### Patch Changes

- [#880](https://github.com/qlan-ro/mainframe/pull/880) [`764e4b8`](https://github.com/qlan-ro/mainframe/commit/764e4b81173dca2bb85cea52f2d61d6244c85fed) Thanks [@doruchiulan](https://github.com/doruchiulan)! - An automation's Ask agent step with a fixed worktree branch now runs again after its first run instead of failing with "a branch named … already exists". It continues in the worktree that has the branch checked out, or checks the existing branch out into a new worktree.

- Updated dependencies [[`b433082`](https://github.com/qlan-ro/mainframe/commit/b43308210a2e190c191d063a97e9583d03613af7)]:
  - @qlan-ro/mainframe-ui@2.13.0

## 2.3.7

### Patch Changes

- Updated dependencies [[`208ca81`](https://github.com/qlan-ro/mainframe/commit/208ca81bf1a0f3d0955d3e27f34aa524ba2836d1), [`b9f32b3`](https://github.com/qlan-ro/mainframe/commit/b9f32b3581f9e15dd4be8af5e6aca6124b20f4c7), [`6ea55df`](https://github.com/qlan-ro/mainframe/commit/6ea55dfeb584a181fc7ac0dd5970e7f14fae9e6d)]:
  - @qlan-ro/mainframe-ui@2.12.5

## 2.3.6

### Patch Changes

- Updated dependencies [[`580495e`](https://github.com/qlan-ro/mainframe/commit/580495ee8fa7ce86cf81b2a86fbccce7a2d3f5d3), [`c1fa157`](https://github.com/qlan-ro/mainframe/commit/c1fa157ece9e955824ba6d5d417f9e75570bc9f4), [`de42046`](https://github.com/qlan-ro/mainframe/commit/de4204619f74d0b201ff741cb50cf609f745de63), [`1af004d`](https://github.com/qlan-ro/mainframe/commit/1af004daa70ecae6e681eccc1a29de64652eafea)]:
  - @qlan-ro/mainframe-ui@2.12.4

## 2.3.5

### Patch Changes

- Updated dependencies [[`7435f8e`](https://github.com/qlan-ro/mainframe/commit/7435f8e6c496dd93374754be13f064cf376b140e), [`b1cc1ba`](https://github.com/qlan-ro/mainframe/commit/b1cc1ba06743a31d7a5567aa0ab09339d0c2d7ee)]:
  - @qlan-ro/mainframe-ui@2.12.3

## 2.3.4

### Patch Changes

- [#861](https://github.com/qlan-ro/mainframe/pull/861) [`459500d`](https://github.com/qlan-ro/mainframe/commit/459500de39267ebff81765500ecc379cee17e0cf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Aborting a merge or rebase from the branch menu now works in a project's main checkout, the branch list shows the merge or rebase in progress there, and a rebase that stops on conflicts reports them instead of failing. Committing with no changes now says "Nothing to commit". Branch and remote names that look like git options are passed to git as names, never as options.

- Updated dependencies [[`02a46d9`](https://github.com/qlan-ro/mainframe/commit/02a46d9a23f1535dae0a983f1c54f76b0e676a86)]:
  - @qlan-ro/mainframe-ui@2.12.2

## 2.3.3

### Patch Changes

- Updated dependencies [[`3d14767`](https://github.com/qlan-ro/mainframe/commit/3d14767ea72127e3dee26eb74c0a7d48c4b8ae41), [`eb3df82`](https://github.com/qlan-ro/mainframe/commit/eb3df82b5a00efc93a695e0ec39ee366c814124b), [`38e20a9`](https://github.com/qlan-ro/mainframe/commit/38e20a97b30b1a8bd41b33cfac116695f82d1dcb), [`23991c6`](https://github.com/qlan-ro/mainframe/commit/23991c61d32b05a62b9865d8031ef963f545467b), [`257f7a0`](https://github.com/qlan-ro/mainframe/commit/257f7a01049ba757eb9b040d3df8c987c6719b32)]:
  - @qlan-ro/mainframe-ui@2.12.1

## 2.3.2

### Patch Changes

- [#847](https://github.com/qlan-ro/mainframe/pull/847) [`851d617`](https://github.com/qlan-ro/mainframe/commit/851d61787f5fb6915328e8f8a538bf28bc5c953a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Codex usage limit that Codex stops reporting (for example the 5-hour window after a plan change) no longer stays on screen at its last value. Codex snapshots now replace the stored limits, Refresh clears a dropped one, and limits from Codex's other metered buckets no longer overwrite the plan's.

- Updated dependencies [[`e35d109`](https://github.com/qlan-ro/mainframe/commit/e35d109ed9b9f46df6e105ca37eb6f5a2b96d859), [`851d617`](https://github.com/qlan-ro/mainframe/commit/851d61787f5fb6915328e8f8a538bf28bc5c953a)]:
  - @qlan-ro/mainframe-ui@2.12.0

## 2.3.1

### Patch Changes

- [#844](https://github.com/qlan-ro/mainframe/pull/844) [`92d5b7c`](https://github.com/qlan-ro/mainframe/commit/92d5b7cf955acb5c18b5b6c98f816ea6b04bdd66) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude models show their names again (for example "Opus 5.5") in the model picker with Claude Code 2.1.302 and later, instead of their taglines.

- Updated dependencies [[`9255a1a`](https://github.com/qlan-ro/mainframe/commit/9255a1a409e02822a50a5f96d7d411a9ac02efc6)]:
  - @qlan-ro/mainframe-ui@2.11.1

## 2.3.0

### Minor Changes

- [#842](https://github.com/qlan-ro/mainframe/pull/842) [`fbde27f`](https://github.com/qlan-ro/mainframe/commit/fbde27ff17d90cabf83e495439027663bf3755aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a Reveal in Finder button to every file preview tab, including files outside the project. HTML files now open with a Preview/Source toggle and an Open in browser button. The PDF and unsupported-file "Open externally" buttons now open the file in its default app.

- [#841](https://github.com/qlan-ro/mainframe/pull/841) [`6395e48`](https://github.com/qlan-ro/mainframe/commit/6395e487e0276f1a03586a7d55a43aaedae83575) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings → Providers now shows the installed and latest version of the Claude Code and Codex CLIs, and can update them in place. Mainframe works out how each CLI was installed (Homebrew, npm, pnpm, Bun, or Claude Code's native installer) and runs the matching upgrade on the daemon host, showing its output as it goes. When the install method is unknown, or the update fails on permissions, it shows the command to run in a terminal. After an update the provider's model list refreshes without restarting Mainframe; running sessions keep the previous version until they restart. Available updates also show on the update button in the left rail, next to Mainframe's own: it lists every pending update and can start each one, and a dot next to each provider in Settings marks which have one. Version checks run in the background every few hours and stay quiet when offline.

### Patch Changes

- [#834](https://github.com/qlan-ro/mainframe/pull/834) [`0fc7eac`](https://github.com/qlan-ro/mainframe/commit/0fc7eac85a5bf878ab1648191a08f5e69d1dd680) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex errors from OpenAI now read as plain sentences instead of raw JSON. When Codex rejects every model because the ChatGPT subscription ended, the error says when it ended and asks you to renew and run `codex logout && codex login`. Rate limits, login failures, context-length overflows and OpenAI outages each say what to do next, and any other OpenAI error shows OpenAI's message with its status code.

- [#831](https://github.com/qlan-ro/mainframe/pull/831) [`48d7e42`](https://github.com/qlan-ro/mainframe/commit/48d7e4262090bf1d75578e4782201cb4d85ea802) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reloaded Claude chats keep each reply to a hidden prompt, such as a background-task notification, on its own line instead of running it into the previous reply. Codex history likewise keeps replies from different turns apart when no user message separates them.

  Late tool results remain attached to their original calls across turn boundaries, and streaming updates preserve the same reply containers as reloaded history.

- [#839](https://github.com/qlan-ro/mainframe/pull/839) [`3370b36`](https://github.com/qlan-ro/mainframe/commit/3370b365fd304daacb919fd928a7e68e770cdf82) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the Review panel's change scopes. Branch now diffs each file against the branch's merge base instead of HEAD, so changes already committed on the branch show up, and renamed files read their original from the old path. Session now lists every file the session wrote or edited, committed or not, marked added, modified or deleted, and diffs each one from the session's own edits. When later work stops those edits from replaying, the diff compares the file with the last commit before the session started and says so. Switching scopes no longer opens the previous scope's first file. Uncommitted now lists new files inside new directories. Scopes that report no line counts no longer show `+0 −0`.

- Updated dependencies [[`4a49009`](https://github.com/qlan-ro/mainframe/commit/4a490092925d9561d02a47c5bda98d920b989d9b), [`0d32eae`](https://github.com/qlan-ro/mainframe/commit/0d32eaea63eb1253277fb428157edf4a39238ddc), [`6fd747a`](https://github.com/qlan-ro/mainframe/commit/6fd747a3edd87cee26c86c3df10ddca9bb1b9034), [`fbde27f`](https://github.com/qlan-ro/mainframe/commit/fbde27ff17d90cabf83e495439027663bf3755aa), [`6395e48`](https://github.com/qlan-ro/mainframe/commit/6395e487e0276f1a03586a7d55a43aaedae83575), [`3370b36`](https://github.com/qlan-ro/mainframe/commit/3370b365fd304daacb919fd928a7e68e770cdf82), [`6e736ce`](https://github.com/qlan-ro/mainframe/commit/6e736cea8ec49dae48165d28e43b6c2cf5368cc2), [`6fc4cb8`](https://github.com/qlan-ro/mainframe/commit/6fc4cb87e4932f24af6cca14a5bb1f4be1d22da6), [`9e18ed7`](https://github.com/qlan-ro/mainframe/commit/9e18ed736dd3bcb29abe6f099cf7c4661ca41245), [`04d1f18`](https://github.com/qlan-ro/mainframe/commit/04d1f18ef1d3b99d12e3d1d0a1f2fbfcf8b79ed8)]:
  - @qlan-ro/mainframe-ui@2.11.0

## 2.2.10

### Patch Changes

- Updated dependencies [[`1bec111`](https://github.com/qlan-ro/mainframe/commit/1bec11112ff7d373974a5571797f5a5fca5b73c1), [`cdde79a`](https://github.com/qlan-ro/mainframe/commit/cdde79a21b6b7e5e4cab0d1804e644bb3adb4ef7), [`1ac8410`](https://github.com/qlan-ro/mainframe/commit/1ac84108714aec8f416af38d728e65bca5269939), [`801c1fc`](https://github.com/qlan-ro/mainframe/commit/801c1fc1bb3179df4dcf97a2bdbce19d9eaceb02)]:
  - @qlan-ro/mainframe-ui@2.10.0

## 2.2.9

### Patch Changes

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The automation run view now refreshes as soon as an agent step fails on its deadline, the same way it does when the agent itself fails.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations now fill in `$name` variables inside Loop, Retry and Parallel blocks. Before, steps there showed the literal `$name` text instead of the value.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Quitting the desktop app now gives the daemon up to 10 seconds to shut down cleanly instead of killing it at once. While shutting down, and whenever a tunnel or Run-panel preview is stopped, the daemon waits for the cloudflared process to exit, including tunnels still starting, and force-kills any that ignore the stop request after 2 seconds. Language servers get the same fallback.

  Child cleanup starts when shutdown is requested, even if a tunnel-start request is still waiting for registration or DNS. New launch, tunnel, and language-server starts are rejected during shutdown. Pending language-server discovery is cancelled without delaying shutdown.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Newly created and forked chats now carry the same fields as later updates to them, so a chat looks the same to the app before and after its first update.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Forking a chat to a worktree now keeps its `acceptEdits` permission mode.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep chat completion, send, and teardown events flowing when storage fails, and restart chats on failed worktree or configuration changes. Report a created worktree's path when attaching it fails; keep notifications ordered with the turn that produced them.

  Stop launches and tunnels before deleting worktrees, including unbound path aliases, then publish status from the live chat. Imported chat creation and title updates now both include display status, running state, and missing-directory fields. Chat list/get requests return 500 on storage failure, failed creation returns an error instead of a stub, and fork snapshot cleanup stops on a database failure.

  Cache notification preferences at boot and refresh them after general settings updates. Keep accepted live settings, working state, plan mode, and generated titles visible during storage failures. If a worktree binding write fails after moving a Claude transcript, restart with the new live binding so resume uses the moved transcript.

- [#784](https://github.com/qlan-ro/mainframe/pull/784) [`4f0046b`](https://github.com/qlan-ro/mainframe/commit/4f0046b62124b8b859a3f06623d6eb76ca72dc3a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex's Default permission mode no longer asks before every command. Reads and searches now run without a prompt inside a read-only sandbox, while edits, commands that write, and network access still ask first. Before, Default asked about almost every command and "Accept for session" rarely stuck, because it only remembers that exact command. Delegated tasks also inherit the parent chat's permission mode unless the agent deliberately picks a stricter one, so a task started from an Unattended chat no longer floods you with approval prompts.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex chats no longer store a Claude transcript path. Claude chats keep their existing transcript path.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The configured `dataDir` now applies to the database and to both the daemon's and the desktop app's logs. An existing database in the previous default location moves to the configured directory on startup, including to another volume; if the move fails, Mainframe keeps using the existing database and tries again on the next start.

  Startup claims the daemon port before opening the database, and migration retains SQLite exclusion until the move finishes so another connection cannot write during relocation.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings reads go through one shared contract. A damaged stored value (an unknown update channel, a malformed notification group) is reported with its safe default and logged instead of failing silently, and a notification update with a null value is rejected with a 400 instead of being ignored.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Daemon errors now answer with the right HTTP status: a missing chat or project is a 404 instead of a 400 or 500, a refused request such as deleting the hidden scratch project or an invalid attachment chat id is a 400, a busy chat is a 409, and internal failures while moving a chat into a worktree (transcript move, adapter, disk) are 500s instead of 400s. Unexpected storage failures no longer leak database text in tag responses. Error messages are unchanged.

- [#786](https://github.com/qlan-ro/mainframe/pull/786) [`d3e4516`](https://github.com/qlan-ro/mainframe/commit/d3e4516eeebefcb98b82fbec3efd1375ee6b5743) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Asking an agent to "spawn a Codex agent" or "ask Claude to" do something now starts a Mainframe task you can see, instead of a Claude Code plugin's hidden subagent. Delegated task results and other messages from agents now show as full-width cards on the left, like assistant replies, not on the right like your own messages. Their headers show the chat's title instead of a raw chat id. A delegated task's "Delegated by" link no longer reads "Untitled session" for a parent chat started in the same app session.

- [#820](https://github.com/qlan-ro/mainframe/pull/820) [`6e0f573`](https://github.com/qlan-ro/mainframe/commit/6e0f5731bf4d349ce3d50736104dd2aef9dbb092) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Delegated tasks now appear in the parent chat's Activity panel with their current status and a link to the child chat. The parent session stays marked as working while a delegated task runs, including after the parent's own turn ends.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Moving a running chat into a new worktree no longer leaves the chat stopped when its session history cannot be moved; the chat restarts where it was and the error is shown.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Creating or forking a chat, opening a side chat and deleting a todo now either complete fully or leave nothing behind. Todo attachment ids must be a single safe file name, and a damaged value stored in a chat, todo or tag column is logged and shown with a safe default instead of failing the whole list; todo statuses, types and priorities written by other tools are kept as they are.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Return not-found responses for missing chat/project inputs and deleted chat worktrees. Report plugin storage failures instead of returning empty or unpersisted results.

  Preserve workflow history and Run panel controls after a worktree is deleted. Deleting a worktree now stops its launch processes and preview tunnels.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Consolidate daemon process handling into one module: Codex app-server shutdown now asks politely (SIGTERM, 800 ms) before SIGKILL, CLI exits are reported only after their last output was delivered, and writes to a CLI that stopped reading its stdin fail instead of buffering without limit (a Codex approval reply that cannot be delivered now shows as an error). Restarting a launch config right after it exits no longer marks the new process stopped or closes its preview tunnel, and an LSP server that stopped reading its input is still shut down.

- [#812](https://github.com/qlan-ro/mainframe/pull/812) [`2463aef`](https://github.com/qlan-ro/mainframe/commit/2463aefc3dd59fc072a8efe7f8b360a3aa13666a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When chat title generation fails, the daemon log now shows what the Claude CLI printed (for example "Not logged in" or a usage-limit notice) instead of "<no stderr>".

- Updated dependencies [[`8d026ac`](https://github.com/qlan-ro/mainframe/commit/8d026ac714f54b99072b2b4b16b64859afa5dc6e), [`4f0046b`](https://github.com/qlan-ro/mainframe/commit/4f0046b62124b8b859a3f06623d6eb76ca72dc3a), [`d3e4516`](https://github.com/qlan-ro/mainframe/commit/d3e4516eeebefcb98b82fbec3efd1375ee6b5743), [`6e0f573`](https://github.com/qlan-ro/mainframe/commit/6e0f5731bf4d349ce3d50736104dd2aef9dbb092), [`1fb8e87`](https://github.com/qlan-ro/mainframe/commit/1fb8e87fe1a32fa899b944aa6c0351c4de53f180), [`5466ea6`](https://github.com/qlan-ro/mainframe/commit/5466ea6bcb38c809983aa3d3a44ee7a6ee377d1b)]:
  - @qlan-ro/mainframe-ui@2.9.0

## 2.2.8

### Patch Changes

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex's Default permission mode now asks before every edit and every command, matching what "Interactive" already promises in the permission menu. It used to edit files and run commands without asking, just like Accept Edits. Existing Codex chats left in Default mode will start seeing approval prompts; pick Accept Edits for the old auto-edit behavior. This also lets a Claude chat in Default mode delegate to a Codex chat, since both now carry the same real privilege.

- Updated dependencies [[`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c), [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c), [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c), [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c), [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c), [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c)]:
  - @qlan-ro/mainframe-ui@2.8.0

## 2.2.7

### Patch Changes

- Updated dependencies [[`e555846`](https://github.com/qlan-ro/mainframe/commit/e555846e431243b6c0739efbdc964847d75a26be), [`068b588`](https://github.com/qlan-ro/mainframe/commit/068b58865965328d92eb6c2ad1a875c95dfc3705), [`2e36c0d`](https://github.com/qlan-ro/mainframe/commit/2e36c0d3b5c0837a05b62c8d59d5481377ab8572), [`372508d`](https://github.com/qlan-ro/mainframe/commit/372508d4a318ca52c1a51b4c054ab38c9ecde4e3), [`af59284`](https://github.com/qlan-ro/mainframe/commit/af592849b2f5b6ef7a29210f934ef344086f74df)]:
  - @qlan-ro/mainframe-ui@2.7.2

## 2.2.6

### Patch Changes

- Updated dependencies [[`640c3be`](https://github.com/qlan-ro/mainframe/commit/640c3becdb0422f353981fc307fc90f9a21112b0)]:
  - @qlan-ro/mainframe-ui@2.7.1

## 2.2.5

### Patch Changes

- Updated dependencies [[`976d347`](https://github.com/qlan-ro/mainframe/commit/976d347c0745f88b8f7a6daefc7f57acba52bebc)]:
  - @qlan-ro/mainframe-ui@2.7.0

## 2.2.4

### Patch Changes

- Updated dependencies [[`f50f0d4`](https://github.com/qlan-ro/mainframe/commit/f50f0d40cb8ec3fffffb167468df85744a885c99), [`b9db838`](https://github.com/qlan-ro/mainframe/commit/b9db838926ebc3a2c63382db60cedbedef63f9f3), [`59df276`](https://github.com/qlan-ro/mainframe/commit/59df27603b5bbdd4c4ead3ca58c78a5ea73c32ff), [`b9db838`](https://github.com/qlan-ro/mainframe/commit/b9db838926ebc3a2c63382db60cedbedef63f9f3), [`9932c25`](https://github.com/qlan-ro/mainframe/commit/9932c25e2fad32d128acc64d8179939401e072f3)]:
  - @qlan-ro/mainframe-ui@2.6.2

## 2.2.3

### Patch Changes

- [#757](https://github.com/qlan-ro/mainframe/pull/757) [`8684aa5`](https://github.com/qlan-ro/mainframe/commit/8684aa51f75c2bf95d3ece2e96a8a25ec99591b9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix new chats showing no transcript at all. A session resume that read the display snapshot before the chat's first prompt seeded the incremental display projector with empty history; every message appended afterward was then silently skipped instead of being folded into the chat, so the daemon never sent any transcript items.

- Updated dependencies [[`2f933a8`](https://github.com/qlan-ro/mainframe/commit/2f933a8ecabfa64cd13e27d5d946dcde241330b2)]:
  - @qlan-ro/mainframe-ui@2.6.1

## 2.2.2

### Patch Changes

- [#753](https://github.com/qlan-ro/mainframe/pull/753) [`b20f3c0`](https://github.com/qlan-ro/mainframe/commit/b20f3c081609f462c6673b33aab712ffb864500f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - An ordinary streaming update now costs work proportional to the active turn and the containers it touches, not to a chat's settled history length. Each chat keeps a stateful display projector that turns a raw-cache mutation plus the live partial overlay into a container-level delta, and the ACP facade hub encodes, diffs, and records only the changed containers instead of re-encoding and re-diffing the whole transcript on every partial. Full history load, an explicit transcript replacement, and resume replay are unaffected and still produce a full snapshot; the wire protocol and resume-cursor behavior are unchanged.

- [#749](https://github.com/qlan-ro/mainframe/pull/749) [`94dbd98`](https://github.com/qlan-ro/mainframe/commit/94dbd98fb680657ea564348be066939f835f1d67) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a chat that was created but never sent, a failed spawn, or a REST `/resume` that never started keeping its cached message history and registry slot pinned in memory indefinitely. These unspawned chats now become eligible for the same idle offload spawned sessions already get, releasing their cache and registry cell after the normal idle threshold while leaving the chat and its transcript intact for the next load or send.

- Updated dependencies [[`e128085`](https://github.com/qlan-ro/mainframe/commit/e12808556ac959912fa162bf0382a1be3db49947), [`08590a2`](https://github.com/qlan-ro/mainframe/commit/08590a2fc9125678f34b52a023ab798795c5e01b), [`e6af2bf`](https://github.com/qlan-ro/mainframe/commit/e6af2bfa381750702f750605c95f3d4dbbbb44eb), [`3aef705`](https://github.com/qlan-ro/mainframe/commit/3aef70599f909b529eae5394287e4dda1a047fef), [`f6cf803`](https://github.com/qlan-ro/mainframe/commit/f6cf803d2aa8e5213042af7d4352e4c0168c0113), [`f60b797`](https://github.com/qlan-ro/mainframe/commit/f60b797c0130dde91c15b673089e219120c137c3), [`88d633c`](https://github.com/qlan-ro/mainframe/commit/88d633cbb33e20b8da9a4d84dd8cff8c7b3d79f3), [`54a31fb`](https://github.com/qlan-ro/mainframe/commit/54a31fbbcdfdf26c78a377f1830affdf6cb416da), [`4f82774`](https://github.com/qlan-ro/mainframe/commit/4f82774d99c10f583ba28c44ccf73af116e0ca76), [`8145d30`](https://github.com/qlan-ro/mainframe/commit/8145d3051b656a7fe5df7bc3fcb02ba3052376f9), [`3831add`](https://github.com/qlan-ro/mainframe/commit/3831add8548e86b1872ecacff5f1527bde24b439), [`8326219`](https://github.com/qlan-ro/mainframe/commit/83262198f29e426ccd408ca3f879371b001e8437), [`e3730c8`](https://github.com/qlan-ro/mainframe/commit/e3730c8e51bffb0249938010d67f86ac0f3181d8), [`d1b5d72`](https://github.com/qlan-ro/mainframe/commit/d1b5d721f19eab8f0e8356d6b75b749984d672cc), [`ba53b7b`](https://github.com/qlan-ro/mainframe/commit/ba53b7b4363ae48ff8c36d0e9adc4f7a3d0b9c7b), [`08590a2`](https://github.com/qlan-ro/mainframe/commit/08590a2fc9125678f34b52a023ab798795c5e01b), [`0ea3eb8`](https://github.com/qlan-ro/mainframe/commit/0ea3eb85d956abb2e126561970ee54337a8f918e), [`488b79c`](https://github.com/qlan-ro/mainframe/commit/488b79cbcc31a0f1e29aff5210d4583baefe3a02), [`4be487f`](https://github.com/qlan-ro/mainframe/commit/4be487f95e41ab0d59d9d890461626f2289016b8)]:
  - @qlan-ro/mainframe-ui@2.6.0

## 2.2.1

### Patch Changes

- Updated dependencies [[`d10242a`](https://github.com/qlan-ro/mainframe/commit/d10242ae502717bb504c292feaa3d13956b158a0)]:
  - @qlan-ro/mainframe-ui@2.5.1

## 2.2.0

### Minor Changes

- [#723](https://github.com/qlan-ro/mainframe/pull/723) [`42247b2`](https://github.com/qlan-ro/mainframe/commit/42247b286a41e12d8c0cbc988d0ed19e48fe1c0c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex chats can now fork through the same Fork menu item, REST route and `parentChatId` lineage [#343](https://github.com/qlan-ro/mainframe/issues/343) built for Claude ([#368](https://github.com/qlan-ro/mainframe/issues/368)). Forking calls the app-server's `thread/fork` RPC with the parent's thread id and its last completed turn, so the new chat inherits the parent's history up to the fork point while the parent's own thread and turns stay untouched; the new thread's `forkedFromId` records the lineage. The capability is version-gated on Codex CLI 0.143.0 or newer (the first release with `thread/fork`'s turn-level pinning) — on an older CLI the Fork menu item and the REST route's 422 both show a version-specific reason instead of the generic "isn't available" copy, and the adapter registry now recomputes capabilities after every refresh so the UI never gets stuck on a stale pre-refresh snapshot.

- [#726](https://github.com/qlan-ro/mainframe/pull/726) [`3b3f733`](https://github.com/qlan-ro/mainframe/commit/3b3f733836c9092148a7b095041c97d5d1839be4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Adds daemon support for side chats ([#344](https://github.com/qlan-ro/mainframe/issues/344)): a temporary, parented chat opened from any chat's own project, adapter and working directory, always empty and never listed as a session. `POST /api/chats/{id}/side-chat` opens or reveals a parent's one side chat; discarding it, archiving its parent, or removing its parent's project all tear it down. When the parent's adapter reports the no-persistence capability, the side chat's spawn carries that option through the existing temporary-chat spawn seam ([#346](https://github.com/qlan-ro/mainframe/issues/346)) with no new adapter code — after a daemon restart its row and parent relationship survive but its conversation does not, and the next message starts a fresh vendor session.

### Patch Changes

- Updated dependencies [[`42247b2`](https://github.com/qlan-ro/mainframe/commit/42247b286a41e12d8c0cbc988d0ed19e48fe1c0c), [`ca40380`](https://github.com/qlan-ro/mainframe/commit/ca40380a1ce06958d2ded441c0a6c3ece16b42e7), [`3b3f733`](https://github.com/qlan-ro/mainframe/commit/3b3f733836c9092148a7b095041c97d5d1839be4), [`e81b98b`](https://github.com/qlan-ro/mainframe/commit/e81b98be207c5b713d1d0b7e7ee9e7b14852100f), [`e81b98b`](https://github.com/qlan-ro/mainframe/commit/e81b98be207c5b713d1d0b7e7ee9e7b14852100f)]:
  - @qlan-ro/mainframe-ui@2.5.0

## 2.1.0

### Minor Changes

- [#718](https://github.com/qlan-ro/mainframe/pull/718) [`43f6d74`](https://github.com/qlan-ro/mainframe/commit/43f6d740d68927362728b8054fa5802e60f37dc5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Chats can now be created without a project (a hidden scratch project owns their per-chat scratch cwd under the data dir) or marked temporary at creation (excluded from default listings, refuses pin/tag/archive/unarchive, and removed only by an explicit discard or by removing its project). `Chat` gains `temporary`, `noProject` and `contextLostAt`; `POST /api/chats` accepts `noProject` and `temporary`, and a new `POST /api/chats/{id}/discard` removes a temporary chat and its scratch directory. Forking a temporary or no-project chat is refused (409), and the Fork action is disabled for them with the reason shown.

### Patch Changes

- Updated dependencies [[`30f931e`](https://github.com/qlan-ro/mainframe/commit/30f931ecf0e0d2cfad03417c3bf79444448bfab6), [`af46807`](https://github.com/qlan-ro/mainframe/commit/af4680785904e846caf96340af0ab2c22d5d669b), [`d26d714`](https://github.com/qlan-ro/mainframe/commit/d26d71418066fbdec7e0bc68bdf9a5340036e1dd), [`21b5fd8`](https://github.com/qlan-ro/mainframe/commit/21b5fd88eac0ab541527d23dd8747d3c7d7e725e), [`962e505`](https://github.com/qlan-ro/mainframe/commit/962e505bcc7c23b922cc61fd0c5f0fa279d02614), [`d0e8fbd`](https://github.com/qlan-ro/mainframe/commit/d0e8fbd17fe6889782c9f11de89efbd58f826756), [`ac60006`](https://github.com/qlan-ro/mainframe/commit/ac6000670e3f797bb3aa27bfbdd91783d07a4640), [`fbae001`](https://github.com/qlan-ro/mainframe/commit/fbae0010f9747cc96eb215779117898e31afcd9d), [`43f6d74`](https://github.com/qlan-ro/mainframe/commit/43f6d740d68927362728b8054fa5802e60f37dc5), [`43f6d74`](https://github.com/qlan-ro/mainframe/commit/43f6d740d68927362728b8054fa5802e60f37dc5), [`e97842e`](https://github.com/qlan-ro/mainframe/commit/e97842e818cae36dbca0ccca79f622a8c67cf6d9)]:
  - @qlan-ro/mainframe-ui@2.4.0

## 2.0.6

### Patch Changes

- Updated dependencies [[`0b68c88`](https://github.com/qlan-ro/mainframe/commit/0b68c889995bdda629e76cab1f96940d5707248e), [`d5f0ec8`](https://github.com/qlan-ro/mainframe/commit/d5f0ec8bf8bfaa90204f81d102ff3c26623e9ffa), [`f0bbf3c`](https://github.com/qlan-ro/mainframe/commit/f0bbf3c7b2beb6adc25f6243a9107c7f55b6494c), [`49dc81f`](https://github.com/qlan-ro/mainframe/commit/49dc81f45a1fd87b35462240c5271eeb45c84ebc), [`dc5f441`](https://github.com/qlan-ro/mainframe/commit/dc5f441fdc934942e7ce65255a2ba192163fad4e), [`dfad3c4`](https://github.com/qlan-ro/mainframe/commit/dfad3c43f2405067f2371406d5ad1dc5914b5614), [`e3c528d`](https://github.com/qlan-ro/mainframe/commit/e3c528d9c4ee24868b8de5e1aca2186f8c35044f), [`c3593e8`](https://github.com/qlan-ro/mainframe/commit/c3593e80ccff547b1ba4a8254193569cde08a2ea), [`0ba4b2f`](https://github.com/qlan-ro/mainframe/commit/0ba4b2f94f03e7ce39cc53711cdc520931aa965d), [`b3d6a2d`](https://github.com/qlan-ro/mainframe/commit/b3d6a2d95b394e604346167777ccf7cd835f9ba9)]:
  - @qlan-ro/mainframe-ui@2.3.2

## 2.0.5

### Patch Changes

- Updated dependencies [[`e1bb693`](https://github.com/qlan-ro/mainframe/commit/e1bb693cef9c180e802f2df107e11f81f6ddcd6f)]:
  - @qlan-ro/mainframe-ui@2.3.1

## 2.0.4

### Patch Changes

- Updated dependencies [[`8b54f69`](https://github.com/qlan-ro/mainframe/commit/8b54f69a3dacafdc05e29e517342918f9c589399), [`d702fa2`](https://github.com/qlan-ro/mainframe/commit/d702fa242d1484416e40e98ec74b3750e3bd32f6)]:
  - @qlan-ro/mainframe-ui@2.3.0

## 2.0.3

### Patch Changes

- Updated dependencies [[`23e3669`](https://github.com/qlan-ro/mainframe/commit/23e3669f5b2e0c11ac24d2ca7d51283519446e97), [`7a888f5`](https://github.com/qlan-ro/mainframe/commit/7a888f5b9aa40dfb403a8734466f55b6eb557af9), [`23e3669`](https://github.com/qlan-ro/mainframe/commit/23e3669f5b2e0c11ac24d2ca7d51283519446e97), [`8b36033`](https://github.com/qlan-ro/mainframe/commit/8b3603326612e354422ed51b1dd0c68a351a302f)]:
  - @qlan-ro/mainframe-ui@2.2.0

## 2.0.2

### Patch Changes

- Updated dependencies [[`7bc0ef3`](https://github.com/qlan-ro/mainframe/commit/7bc0ef3a1db69ee19d26e4abf0b128492832e98e)]:
  - @qlan-ro/mainframe-ui@2.1.1

## 2.0.1

### Patch Changes

- Updated dependencies [[`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`91c18fe`](https://github.com/qlan-ro/mainframe/commit/91c18fe23da189f5d76cd76acdcb1a469cb10d1f), [`ae77a83`](https://github.com/qlan-ro/mainframe/commit/ae77a839f28b4a9c18f830bc3ca9be72c370b10d)]:
  - @qlan-ro/mainframe-ui@2.1.0
