# @qlan-ro/mainframe-mobile

## 0.3.0

### Minor Changes

- [#1444](https://github.com/qlan-ro/mainframe/pull/1444) [`5a2f00e`](https://github.com/qlan-ro/mainframe/commit/5a2f00e6c0b0f1772f5fddb28723884219d04dc6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Every bot has a face now, on your computer and on your phone. It replaces the letter beside a bot's name at the top of its chat, and it also stands in the @ list, beside each answer from a bot and in the list of bots in a project's settings. Bots in one project get different faces, and so do the coordinators of different projects. To give a bot another one, open its settings and press the face.

- [#1441](https://github.com/qlan-ro/mainframe/pull/1441) [`5171964`](https://github.com/qlan-ro/mainframe/commit/517196486d54f7613b65d42d48cfbf9c40e6bebf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A bot that belongs to no project is now one bot with one chat, instead of a copy in every project. A new bot asks where it belongs: this project or no project. In Projects they have their own group on the desktop. On the phone they are under Personal, next to your assistant.
  
  You can still mention such a bot from Home and from any project's chat. It keeps working in its own folder, and learns the project's name, instructions and folder from your question.
  
  The chats you had with these bots in your projects stay readable. The bot starts one new chat of its own.

- [#1377](https://github.com/qlan-ro/mainframe/pull/1377) [`070a28e`](https://github.com/qlan-ro/mainframe/commit/070a28e9970ab0bce7b66beb829e0d4e50aec120) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Computer Use lets an agent see and control one Mac app you approve, such as the one your project builds. It is off until you switch it on in Settings, and it needs a Mac of your own. Mainframe then starts a small helper app that comes with it. The helper asks you to confirm, and the settings page leads you through the two macOS permissions the helper needs.
  
  An agent asks for one app at a time, in a panel on the Mac's screen. You choose whether it may only look or also click and type, and whether to always allow that app. Pressing a button or a key that may send, delete, publish or buy something needs its own approval, each time. Mainframe itself, other coding agents, terminals, code editors, automation, launcher and remote desktop apps, password managers and System Settings are always blocked.
  
  Each chat uses the app with its own model. In Settings you can choose one model for all of them, for example a quick one. The chat then hands it a goal, and the panel names the provider that gets the pictures and the one that gets the report. Temporary and side chats always use their own model.
  
  The strip above the message field says what waits for your approval or which app is in use, and has a Stop button. Each look and action is one line in the chat, without pictures or typed text. The phone shows the same state and can stop it, but not approve it.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sessions that a usage limit stopped say when they continue and do so by themselves at the reset, or go on with another agent that has room. Several stops send one notification. After a restart, one notice continues the sessions it cut off, and each chat says when that was. A command the restart cut off no longer comes back as a permission request, while a request you had not answered does. A session whose agent is signed out offers Sign in and then goes on. When you stop one delegated task, the main agent hears of it at once. A server left running no longer keeps an answered session spinning: its card names the command and the port. A message sent into running work says so until the agent has read it, and Take back returns it to the message box. In Unattended a question waits ten minutes and then the agent goes on with its recommended answer, or decides itself. Wait for me or beginning to answer stops that, and a list shows what was decided without you, where Change sends another answer.

- [#1447](https://github.com/qlan-ro/mainframe/pull/1447) [`f699209`](https://github.com/qlan-ro/mainframe/commit/f6992090df8e8722c064ebdc8bb66d550ae2a24c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - You can now run sessions with Grok. Install xAI's Grok Build 2 or newer, sign in with `grok login`, and pick Grok beside Claude Code, Codex and Google Antigravity. Its models and effort levels come from your account, including Grok 5 Beta if xAI has given you access.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep keys out of your chats. A key you paste into a message is held back, and you can save it as a credential whose name takes its place. When a service refuses a saved key, the step says so, and you can replace the key on the spot. The agent then tries again once. When a program needs a key, the agent asks with one field, and Mainframe writes it to `.env.local`, which Git ignores.
  
  Pair… in Connections opens a temporary address by itself and shows it with a code that renews itself. Cancel, or leaving the page, closes that address again. When you sign in to a provider on a worker, Mainframe sees that you are done. Settings no longer explain CLIProxyAPI before you have used it, and ask for a default provider only when you have more than one.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mainframe has a new icon: three panes that form an M. It is orange on black on the Mac and the phone. The start and welcome screens of the phone show it too.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings → Notifications lists each kind of request once, with separate choices for In Mainframe and Push to phone. The notification switches on the phone now work. Before, they changed nothing. The phone's Show Live Activity switch is gone, because nothing used it.
  
  The phone keeps unsent text when you leave a chat or close the app, and unsent photos until you close it. A message that failed to send goes back to the composer when the conversation has to reload or the app restarts. The phone tells you when something failed to load, save or send, instead of showing an empty list or nothing at all. The sandbox screen no longer loads forever when a project has no launch configurations. More buttons and menus work with VoiceOver and TalkBack.
  
  A new session on the phone starts on the provider set on its worker, or on the first one installed there. If a worker can't be reached while pairing, the phone says why in plain words. VoiceOver can reach the pairing code, sessions with the same name show their project, and the tab bar fits with larger text.
  
  Every worker paired with the phone can now send it notifications, from the moment you pair it. Before, only the worker in use when the app started could. The phone asks for permission once, after your first worker connects.
  
  The phone app now follows the phone's light or dark setting, unless you chose a look in Settings.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The phone app shows the projects, bots and sessions of all your paired workers in one list. If a worker is offline, only its own chats are unavailable. You can talk to your bots, approve or decline what a coordinator suggests, and read the drafts an agent saved.
  
  With Mainframe Cloud, you can also sign in on the phone and use shared bots. To join a project or take over a chat, use Mainframe on your computer.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Talk to your sessions, bots and personal assistant on the desktop and the phone, with your own OpenAI key. In Live, a voice talks with you and sums up the agent's answers. In Exact, you press to talk and hear the answer word for word. You can talk to a shared bot once the project's owner allows it.
  
  You can also have any reply read aloud in your device's own voice, which needs no key. On the desktop, Settings has a Voice page for keys, the voice and its speed.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Home says under Activity what automations did since yesterday: first what failed, then what did not run and why, then the results. A row goes once you open or dismiss it. An automation whose agent asks something stands in Needs you.
  
  A new automation runs once when your Mac is back after it was off or asleep, however many times it missed. The run says when it was due and why it is late. Automations you already have keep their setting.
  
  Create opens the new automation, which offers Try it now. The run starts with what the agent wrote, and Change the request leads back to it.
  
  A failed step shows what it sent or ran, with the values of that run filled in. A missing value is marked “empty” and names the step it should have come from. Stored tokens never appear there.
  
  When an automation fails, your phone gets one silent notice with the step and the reason, and no “Task Complete” from the agent inside it. A tap opens the run with its steps, where you can run it again or stop it.
  
  A file you take out of the message box is also removed from the worker that had it already.
  
  What a session asks about is named from its own folder: “Edit src/app.ts” in place of the whole path.
  
  Each current Claude model says in a few words what it is good for, on one line of the phone’s list.

### Patch Changes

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

- [#1449](https://github.com/qlan-ro/mainframe/pull/1449) [`572d3ca`](https://github.com/qlan-ro/mainframe/commit/572d3ca1984c042d471ee01be14a5e67970cb2a4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replies no longer fill up with screenshots nobody asked for. A picture shows in a reply only where the agent places it. One it only links stays a link, also with "Show files in the chat" on. Agents are told to leave out the screenshots they took to check their own work, and to show a picture when you ask for one or when a visible change is the point.

- [#1427](https://github.com/qlan-ro/mainframe/pull/1427) [`1c547a7`](https://github.com/qlan-ro/mainframe/commit/1c547a7990a278c7555be5cf92eb1c5878cf887e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When a worker is offline or returns an incomplete list, the phone retries only that worker. Pull to refresh if you want to see changes on the other workers right away.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - What you start, pin, hand off, share and archive is called a session everywhere. Chat is the place where you read and write, a side chat, or talking with a bot. A helper is a sub-agent, named after its provider when that is another one, such as "Codex sub-agent".
  
  Messages that say something failed name the worker, Mainframe, Claude Code or Codex, and say what you can do. They no longer speak of a daemon, a CLI or a project root. "Use CLI setting" is now "Use Claude Code's setting" or "Use Codex's setting".
  
  When a session's worktree or transcript was deleted, the card is shorter, and its last button says what it does: Archive, or Discard for a temporary session. Every permission request is refused with Deny.

- [#1437](https://github.com/qlan-ro/mainframe/pull/1437) [`4c39b63`](https://github.com/qlan-ro/mainframe/commit/4c39b637d61016969a9041518ba0a4f796d8ba66) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Files that a chat without a project links to now open: pages, pictures, PDFs, CSVs and text, in older replies too. If Mainframe can't tell where a file is, it says so in a sentence. The session panel of such a chat now lists the files it mentions. Claude, Codex and Antigravity are now told to link files by full path.

- [#1491](https://github.com/qlan-ro/mainframe/pull/1491) [`bacf1c7`](https://github.com/qlan-ro/mainframe/commit/bacf1c747dd49307b14e43d2dc3ff2dbcc4c25e4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Photos, quotes, chat mentions and edits of waiting messages are still there after you leave a chat or the phone closes the app.
  A quote stays in its own chat, text you add while a new session starts follows into that session, and opening another waiting message asks before it drops your changes.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Search long project and model lists on your phone. Pairing now shows progress and explains what to fix. You can retry failed worker removal and Cloud sign-out from the alert.

- [#1486](https://github.com/qlan-ro/mainframe/pull/1486) [`075bd65`](https://github.com/qlan-ro/mainframe/commit/075bd65325f6d48e1d528851555fdcce8c5bf2ae) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On the phone, an HTML preview in a chat can no longer open a website by itself or put a false error or state in the chat. The app listens only to the chat page, not to what runs inside a preview.

- [#1492](https://github.com/qlan-ro/mainframe/pull/1492) [`3cc3568`](https://github.com/qlan-ro/mainframe/commit/3cc356835a33a04c2ba268a5fd7a350668157eb2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The phone says when a waiting message was not sent, or may have been, and why the messages behind it wait. Send now or Mark as sent gets the queue going again.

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

- [#1460](https://github.com/qlan-ro/mainframe/pull/1460) [`32aaa71`](https://github.com/qlan-ro/mainframe/commit/32aaa71df2f2f76cd6dc458b821d50c96560cda7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The phone retries once if it loses the reply while renewing your Cloud sign-in. If Cloud ends your session, sign back in to recover your shared bot drafts. The phone now warns you before removing a worker with unsent messages.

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

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On the phone, a table of sentences now reads as one block for each row, and a table of numbers keeps its first column in place while you slide the rest. Diagrams and folder trees made of characters keep their shape, use the full width of the screen and show Copy when you tap them.
  
  Find in a chat lists the matches above the field while you type. The keyboard goes away once you choose a match, step to one or press Search, so you can read. When you quote something while Find is open, the message box comes back with the quote in it, and Find remembers your word.
  
  Tap a spot in a picture and it opens right there, about as large as on your Mac. Move it with one finger, or press Whole picture to see all of it.
  
  An opened file has one bar with its name, and the message box steps aside while you read. Quote something from the page, and a short note says it was added to your message. Back and the edge swipe go one step back, from a linked file to the same line of the report and then to the chat. × goes straight to the chat. Reports show the pictures stored beside them and open the files they link to. A picture that didn't load gives its name and has Try again.
  
  On the phone, a sub-agent, a delegated task and a workflow's agent each keep two lines in the chat: the name, and what it does now or what it found. Tap one to open its page with what it was asked and its steps. Stop is at the bottom of the page, where that agent can be stopped alone. Going back returns you to the same place in the chat. The name of the file in a running step shows again.

- [#1485](https://github.com/qlan-ro/mainframe/pull/1485) [`ad5e2d3`](https://github.com/qlan-ro/mainframe/commit/ad5e2d384df59b0d690f10d106a6995d6bbfe3aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work that still runs is no longer ended without a word. A session with background agents, commands or planned wake-ups is not closed for being idle. While agents or commands run in it, it can't move to another worktree, computer or provider, and the message says why. If only scheduled work would end, switching the provider lists it and asks first. Removing a project or discarding a session leaves the commands of other sessions in the same folder alone.
  
  Servers and links stop when their session goes. That covers a session that moves to another folder, a discarded session, a server whose first process had already ended, and the link of a server tab once no app has been connected for 30 minutes. Your own terminals stay open when a session changes folder, and emoji no longer shift the text in them.

- [#1453](https://github.com/qlan-ro/mainframe/pull/1453) [`01cb0bb`](https://github.com/qlan-ro/mainframe/commit/01cb0bb4f7c11c5f47810e2879913d2018b75621) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a chat's history whole when you jump to an old message and scroll down past the point where it was compacted. Before, the chat stopped there. A sub-agent's steps also stay in order when a page you retried answers late.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The label on Review shows only its shortcut while the button already says the rest. On a phone, Always allow stays on one line when it saves several rules.

- [#1482](https://github.com/qlan-ro/mainframe/pull/1482) [`2efdd76`](https://github.com/qlan-ro/mainframe/commit/2efdd76a0f9a0d3cb227a9780259f19b76fb6577) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When someone loses access to a shared bot, the work and schedules they started with it now stop. A removed bot can finish the answer it is working on, and its schedules stop. Their chats stay readable for everyone else who can use the bot.
  
  The project owner can now stop any run of a shared bot, on the desktop and the phone.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Search conversations and changed files, read archived sessions before restoring them, and filter sessions across projects. Undo an idle session archive and check a worktree before deleting it. Search stays fast in projects with thousands of sessions. An update that waits for a restart keeps unsent drafts and starts no new work on the way. Files attached to a draft are named afterwards and have to be added again. A failed update says why and can be downloaded again. A project's bots are grouped into yours and shared ones. The card of a failed session says why it failed. Settings of a project on another worker open from its menu, after a switch to that worker. The sidebar also shows provider limits together, warns about the one that runs out first and keeps requests and connection notices out of the way.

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

## 0.2.0

### Minor Changes

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Desktop, mobile and the daemon now talk ACP v2, and any standard ACP client can drive a Mainframe session. Stop gives unsent queued messages back to their composer, leaves background shells running, and says when it failed or had to force the turn to end. Approvals and questions arrive as standard permission requests and forms. Each one is answered once, and stale cards close when a chat disconnects. Session settings, slash commands, plans, sub-agents, renames and deletions stay in sync on every connected client. Update the desktop app, the mobile app and the daemon together: older clients cannot connect to this daemon.

- [#1352](https://github.com/qlan-ro/mainframe/pull/1352) [`86db8dd`](https://github.com/qlan-ro/mainframe/commit/86db8dd896c38a82b359422b04ff4e53f0362541) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the HTML pages and images an agent mentions. With the new "Show files in the chat" setting on, they appear under its reply. With it off, open one from its path; the phone now opens them too. File paths look and behave like other links: hovering one shows its full path with a Copy button instead of a preview. HTML previews load on the phone. Its menu can reveal the file in Finder.
  
  Links to a local server work on the phone, where a reply containing one used to blank the chat: a tap opens the server through a tunnel. On a remote daemon the tunnel link keeps its path, opens once its address is likely to resolve, and shows and copies the tunnel's address.
  
  On the phone, tap any file path to read the file over the chat. Hold a link, or a file named on a tool row, for its full address or path and the actions the desktop menu has: open it, stop its tunnel, or copy the link or path.
  
  Select text in a reply on the phone and the menu offers Quote again, next to Copy and Look Up.

### Patch Changes

- [#1328](https://github.com/qlan-ro/mainframe/pull/1328) [`73095a9`](https://github.com/qlan-ro/mainframe/commit/73095a950588cb7ed2cda37406db255cfa42f8e1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - See Google Antigravity usage in the desktop sidebar and mobile Settings. Google reports separate five-hour and weekly limits for Gemini and for Claude and GPT.

- [#1212](https://github.com/qlan-ro/mainframe/pull/1212) [`50fd0a0`](https://github.com/qlan-ro/mainframe/commit/50fd0a0bbf319da1faf8131922954854c248464f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make the iOS shared transcript composer more compact with a borderless toolbar and a small context gauge.

- [#1206](https://github.com/qlan-ro/mainframe/pull/1206) [`c5ea619`](https://github.com/qlan-ro/mainframe/commit/c5ea619039f54e3443c681c6fc2b4b03f3892081) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Explain why the shared transcript is unavailable and show an explicit Retry button.

- [#1265](https://github.com/qlan-ro/mainframe/pull/1265) [`f8c1286`](https://github.com/qlan-ro/mainframe/commit/f8c1286c1bce810d3035fc24a9daef3792959ec7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let agents choose the reasoning effort of the chats they start with `delegate_task` and `chat_launch`, and report the effort each delegated chat ran at. Codex chats with no effort chosen in Mainframe now run at the effort set in your Codex config instead of the model's default, and the desktop and mobile composers show it.

- [#1323](https://github.com/qlan-ro/mainframe/pull/1323) [`bcc07cd`](https://github.com/qlan-ro/mainframe/commit/bcc07cd11ab61a9a483be26acfc35367b6d6ad39) Thanks [@doruchiulan](https://github.com/doruchiulan)! - While a turn runs, its commands and tool calls now fold into one summary row by default, on desktop and on the phone. Tap or click the row to see each step. "Show steps while a turn runs" lists every step as it runs instead: it stays in Settings → Chat on desktop and is new in the phone's Settings. A choice you already saved on desktop is kept. The phone sends its choice to the open chat right away, without reloading it.

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open Find from the mobile chat header or edit a queued message without losing your draft, images or quote. Find keeps your place in the results when the transcript reloads. Collapse active tasks and queued messages above the keyboard, expand long commands to read them in full, and keep reconnect controls clear of the composer. An open queue list shrinks above the keyboard so the composer stays in reach, and the image viewer keeps light status bar icons.
  
  See a brief notice when a task finishes in the open chat. Retry or hide stalled results from a collapsible list. Task cards can now show results that quote their own markup, while questions pasted between results stay in the conversation.

- [#1249](https://github.com/qlan-ro/mainframe/pull/1249) [`39f4910`](https://github.com/qlan-ro/mainframe/commit/39f4910c84313df6007c600474b8e026c3ceaafc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Slide the warm transcript with the chat header and composer when opening a chat or swiping back.

- [#1251](https://github.com/qlan-ro/mainframe/pull/1251) [`909b8b8`](https://github.com/qlan-ro/mainframe/commit/909b8b8f0376589bb777c213cf61cac9a73f3d25) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Upgrade the mobile app to Expo SDK 58 and use Expo's built-in iOS scene lifecycle. Move the native UI to Uniwind and Tailwind 4 while keeping the desktop-derived light and dark palettes. The minimum supported iOS version rises from 16.0 to 16.4.

- [#1219](https://github.com/qlan-ro/mainframe/pull/1219) [`258210e`](https://github.com/qlan-ro/mainframe/commit/258210e12ff6f38c097772d9960f47f9acf36453) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep native screen backgrounds and text in the selected mobile appearance, including when it differs from the device appearance.

- [#1217](https://github.com/qlan-ro/mainframe/pull/1217) [`589e4df`](https://github.com/qlan-ro/mainframe/commit/589e4df19f8c24c24c27b9d2bd6e077b545bb050) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use desktop session grouping, sorting, and visibility rules on mobile. Show unread and needs-you status, keep forks with their parent, and offer project, status, and tag filters.

- [#1229](https://github.com/qlan-ro/mainframe/pull/1229) [`61cfa5a`](https://github.com/qlan-ro/mainframe/commit/61cfa5ac4d564e15bcd58bb3f9bb1b9304518c4c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open existing chats in the shared transcript by default in mobile builds that include it. Turn off Shared transcript in Settings to switch back to the native transcript.

- [#1216](https://github.com/qlan-ro/mainframe/pull/1216) [`49ac79c`](https://github.com/qlan-ro/mainframe/commit/49ac79cf87377a32a57d6a9c70b9dd4c48bd7d25) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Match the iOS transcript and composer dock backgrounds, and use desktop theme colours across mobile controls. Keep queued messages and the dark composer card distinct from the dock, and follow system appearance on launch.

- [#1317](https://github.com/qlan-ro/mainframe/pull/1317) [`a27b8c9`](https://github.com/qlan-ro/mainframe/commit/a27b8c91781b241856e70886a172475636e0178d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The phone loads the transcript bundled with each update, so cached pages can no longer bring back long command rows or the separate search bar. Text fades smoothly as it scrolls past the top and bottom edges.

- [#1319](https://github.com/qlan-ro/mainframe/pull/1319) [`ce216f7`](https://github.com/qlan-ro/mainframe/commit/ce216f7e20be0e794caba8ca4521e73c32e70de0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On the phone, a command without a description now shows what it does, such as "Check Git status and run tests", instead of its raw command line. Inline Python or Node.js code reads as "Run a Python script" or "Run a Node.js script". Opening the row shows the exact command while it runs, after it stops and once its full output loads. Approval and denied rows keep the command line. Desktop is unchanged.
  
  On the phone, the transcript fades just above the composer and below the top edge no longer let a thin line of text show through at larger or smaller text sizes.

- [#1194](https://github.com/qlan-ro/mainframe/pull/1194) [`8063d2b`](https://github.com/qlan-ro/mainframe/commit/8063d2b78d2d2e48eb48637cc0bd95ceb963376c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Match the mobile shell, session list, settings, and sheets to the desktop palette in light and dark mode. Give chat header actions 44-point touch targets.

- [#1225](https://github.com/qlan-ro/mainframe/pull/1225) [`0adc422`](https://github.com/qlan-ro/mainframe/commit/0adc422e8e31b2036af7050185c2a1c5fa9b7d78) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Improve the shared mobile transcript with in-chat find, native navigation to forks and task chats, and live text-size updates.

- [#1311](https://github.com/qlan-ro/mainframe/pull/1311) [`b8e36d4`](https://github.com/qlan-ro/mainframe/commit/b8e36d4f1801af8b323f7127e6820996711caf28) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mobile push notifications keep arriving after the daemon restarts: a paired phone's push token is now saved with the device instead of only in memory, so the phone no longer has to reopen the app before it gets notified again. Removing a server on the phone now asks that daemon to stop pushing to it, and a token Expo rejects is also removed from the saved copy. A provider setting this build cannot read, such as an effort level saved by a newer version, no longer discards the other provider settings (executable path, system prompt, default model). When two quota updates arrive together, the newer one is the one saved and shown. A timer that fires just as it is replaced no longer undoes a desktop activity report or sends a file change twice.

- [#1330](https://github.com/qlan-ro/mainframe/pull/1330) [`69e65a4`](https://github.com/qlan-ro/mainframe/commit/69e65a40ef0c3046b97b9571b5d45b75d622ae8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mainframe now stores tasks and automations in mainframe.db. The upgrade keeps the old databases for recovery. Deleting an automation stops its runs and removes their chats, including delegated chats.
  
  Typing stays responsive in long conversations. Desktop and mobile start with recent sessions and let you load older ones.
  
  In Settings → General, preview and delete old chat history, completed tasks or finished automation runs across projects. You can also find automation chats whose runs are missing. Cleanup runs only when you confirm.

- [#1233](https://github.com/qlan-ro/mainframe/pull/1233) [`a058830`](https://github.com/qlan-ro/mainframe/commit/a058830086f843ef43b59306e314fa792a1f887f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use shared daemon clients on mobile and refresh the composer when the daemon reports new provider models.

- [#1231](https://github.com/qlan-ro/mainframe/pull/1231) [`bfac629`](https://github.com/qlan-ro/mainframe/commit/bfac6292651d5083d4de4dc61411c9bcba993fb9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use the shared transcript in every mobile build. Drafts still start in the native composer, and existing chats use the same transcript, history search and permission controls as desktop.

- [#1277](https://github.com/qlan-ro/mainframe/pull/1277) [`304b594`](https://github.com/qlan-ro/mainframe/commit/304b5949b5091086e33c174c7780a52c23d158d9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Archiving a session with "Delete worktree" no longer removes a worktree that another open session uses, including one that attached while the archive ran, or that holds work: uncommitted changes, commits no branch, tag or remote has, a nested worktree or repository, submodule content, a paused rebase or a lock. Its branch goes only when no commit on it would be lost, and only at the commit that was checked. The app says what it kept. Deleting a worktree from the branch menu names everything the delete would lose. "Delete anyway" covers exactly the staged and working-file contents and commits it named, and the app asks again if any of them change. The app does not offer it for repositories nested in the worktree, tracked or not, submodules or a paused rebase. The delete removes the exact worktree you picked, only when it belongs to this project, and refuses a path that two registrations share. It stops every session running in the worktree, including sessions of other projects inside it, and tells them. If a session will not stop, the delete keeps the worktree, and the archive is refused and says why, so the session stays open and its worktree stays protected until it stops. A session still shutting down counts as running, on every retry. While an archive runs, neither the session nor its side chat can start again: a message, including one that would wait behind queued messages, a queue resume or an agent's result sent to it then is refused at once instead of hanging the archive or being dropped by it, and the agent's result waits to be delivered again. Each one's session stops its own background tasks before it is stopped. Discarding a temporary session whose session will not stop is refused and keeps it. Removing a project with such a session is refused too, and keeps the project and all its sessions. While a project is removed, none of its sessions can start again. A branch that moved during the delete, or that another checkout has, is rebasing or is bisecting, is kept, and the app says so. A branch replaced by a link to another branch never takes that other branch with it. No "Failed to load branches" toast follows a successful delete. When git refuses, the app says so instead of reporting success. "Delete chat" on a session whose transcript is missing, and closing a new session before it starts, no longer delete a worktree. A session launched by an agent into a worktree that has no branch now runs in that worktree instead of the project folder.
- Updated dependencies [[`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3), [`f802f0f`](https://github.com/qlan-ro/mainframe/commit/f802f0fbc8e90405f083a12e4c7130a8a85ac943), [`6c9c2a2`](https://github.com/qlan-ro/mainframe/commit/6c9c2a25075cb02fab16063ed0c3eb4b54fcb4f5), [`86db8dd`](https://github.com/qlan-ro/mainframe/commit/86db8dd896c38a82b359422b04ff4e53f0362541), [`1ea1979`](https://github.com/qlan-ro/mainframe/commit/1ea19797234875cb0e003eae8c89e8868b457d5d), [`412c6ca`](https://github.com/qlan-ro/mainframe/commit/412c6cad802c04da39d613ddad1d1ccfad4fb058), [`7c42c7d`](https://github.com/qlan-ro/mainframe/commit/7c42c7dd8c5eb45566594d8e55b6546166e53e86), [`c047cdd`](https://github.com/qlan-ro/mainframe/commit/c047cdd8bca84486ad675b4ff19f4c7ce9c9971f), [`cef1aec`](https://github.com/qlan-ro/mainframe/commit/cef1aece24cd4d0eb3ad59bb05d9f3538f08846f), [`f8c1286`](https://github.com/qlan-ro/mainframe/commit/f8c1286c1bce810d3035fc24a9daef3792959ec7), [`92d0e4f`](https://github.com/qlan-ro/mainframe/commit/92d0e4fe63fbfb43f78519234b90299a3e32167d), [`46fa1be`](https://github.com/qlan-ro/mainframe/commit/46fa1beb6c702eb76ccf89367ba63921373559da), [`2edaf21`](https://github.com/qlan-ro/mainframe/commit/2edaf210a2fee9e4beea698d4be6b89ffce6512d), [`4bddadb`](https://github.com/qlan-ro/mainframe/commit/4bddadb6cd691ffaf18ab1d26f8a433ec31d152c), [`1d6a35b`](https://github.com/qlan-ro/mainframe/commit/1d6a35bf6b6a6ec7e9c5cebe120c70b95a9633d7), [`866cb00`](https://github.com/qlan-ro/mainframe/commit/866cb007e1c1f3fd1c8f36b9d4d2beb7ece3f2ac), [`26dd25b`](https://github.com/qlan-ro/mainframe/commit/26dd25bb731e0ab677d588a67d93d0b373cc3f1b), [`0ddf245`](https://github.com/qlan-ro/mainframe/commit/0ddf245643731b9d3548bb9079a6e047420e7db5), [`53dcb3e`](https://github.com/qlan-ro/mainframe/commit/53dcb3e8f436f59dd6f67259754c591dafc6354b), [`db0b753`](https://github.com/qlan-ro/mainframe/commit/db0b753d7702f4e147a037304ad77e84d8fb53a8), [`3724775`](https://github.com/qlan-ro/mainframe/commit/3724775b16b9e983ec6241ce800c71ddabd78c33), [`7de33a7`](https://github.com/qlan-ro/mainframe/commit/7de33a7418e4773e4614cc173a07f4c9310fe032), [`0dc2af9`](https://github.com/qlan-ro/mainframe/commit/0dc2af9b16b61ad8a83689007b7635d83cdeded5), [`b8e36d4`](https://github.com/qlan-ro/mainframe/commit/b8e36d4f1801af8b323f7127e6820996711caf28), [`cbd81c8`](https://github.com/qlan-ro/mainframe/commit/cbd81c837d236b3ba6171f66b633f0e82fb89ae4), [`43f1765`](https://github.com/qlan-ro/mainframe/commit/43f176537928265cc8b5990f54dc4c93e6b9fba8), [`abd524e`](https://github.com/qlan-ro/mainframe/commit/abd524ecf329786cdb0bb56c71d33998a68f3dd1), [`6cec33f`](https://github.com/qlan-ro/mainframe/commit/6cec33f5e87ff6d64955d9ad8b7d01f81575584b), [`3ba3e11`](https://github.com/qlan-ro/mainframe/commit/3ba3e11316b93f9fe129ba597de9d5c43efb8191), [`f9d26b8`](https://github.com/qlan-ro/mainframe/commit/f9d26b83e8378a010ed3f707ba38969c790306ea), [`7046b45`](https://github.com/qlan-ro/mainframe/commit/7046b4565f463d880fe6a1413895e9a3815097d7), [`3d89b38`](https://github.com/qlan-ro/mainframe/commit/3d89b389a054e29338efd5df470290d46aeefcf0), [`8df1397`](https://github.com/qlan-ro/mainframe/commit/8df1397ba783c4c439428442c3290a16e1ee2c05), [`304b594`](https://github.com/qlan-ro/mainframe/commit/304b5949b5091086e33c174c7780a52c23d158d9)]:
  - @qlan-ro/mainframe-types@2.17.0
  - @qlan-ro/mainframe-client-core@0.1.0
