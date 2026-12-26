# @qlan-ro/mainframe-mobile

## 0.3.0

### Minor Changes

- [#1377](https://github.com/qlan-ro/mainframe/pull/1377) [`070a28e`](https://github.com/qlan-ro/mainframe/commit/070a28e9970ab0bce7b66beb829e0d4e50aec120) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Computer Use lets an agent see and control one Mac app you approve, such as the one your project builds. It is off until you switch it on in Settings, and it needs a Mac of your own. Mainframe then starts a small helper app that comes with it. The helper asks you to confirm, and the settings page leads you through the two macOS permissions the helper needs.
  
  An agent asks for one app at a time, in a panel on the Mac's screen. You choose whether it may only look or also click and type, and whether to always allow that app. Pressing a button or a key that may send, delete, publish or buy something needs its own approval, each time. Mainframe itself, other coding agents, terminals, code editors, automation, launcher and remote desktop apps, password managers and System Settings are always blocked.
  
  Each chat uses the app with its own model. In Settings you can choose one model for all of them, for example a quick one. The chat then hands it a goal, and the panel names the provider that gets the pictures and the one that gets the report. Temporary and side chats always use their own model.
  
  The strip above the message field says what waits for your approval or which app is in use, and has a Stop button. Each look and action is one line in the chat, without pictures or typed text. The phone shows the same state and can stop it, but not approve it.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings → Notifications lists each kind of request once, with separate choices for In Mainframe and Push to phone. The notification switches on the phone now work. Before, they changed nothing. The phone's Show Live Activity switch is gone, because nothing used it.
  
  The phone keeps unsent text when you leave a chat or close the app, and unsent photos until you close it. A message that failed to send goes back to the composer when the conversation has to reload or the app restarts. The phone tells you when something failed to load, save or send, instead of showing an empty list or nothing at all. The sandbox screen no longer loads forever when a project has no launch configurations. More buttons and menus work with VoiceOver and TalkBack.
  
  A new session on the phone starts on the provider set on its worker, or on the first one installed there. If a worker can't be reached while pairing, the phone says why in plain words. VoiceOver can reach the pairing code, sessions with the same name show their project, and the tab bar fits with larger text.
  
  Every worker paired with the phone can now send it notifications, from the moment you pair it. Before, only the worker in use when the app started could. The phone asks for permission once, after your first worker connects.
  
  The phone app now follows the phone's light or dark setting, unless you chose a look in Settings.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The phone app shows the projects, bots and sessions of all your paired workers in one list. If a worker is offline, only its own chats are unavailable. You can talk to your bots, approve or decline what a coordinator suggests, and read the drafts an agent saved.
  
  With Mainframe Cloud, you can also sign in on the phone and use shared bots. To join a project or take over a chat, use Mainframe on your computer.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Talk to your sessions, bots and personal assistant on the desktop and the phone, with your own OpenAI key. In Live, a voice talks with you and sums up the agent's answers. In Exact, you press to talk and hear the answer word for word. You can talk to a shared bot once the project's owner allows it.
  
  You can also have any reply read aloud in your device's own voice, which needs no key. On the desktop, Settings has a Voice page for keys, the voice and its speed.

### Patch Changes

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open folder in the worktree menu opens the worktree's folder.
  
  A new session sends its first message even when the chosen model does not have your default effort level. It uses the level the picker shows.
  
  A permission mode you choose in a new session while another provider is loading is kept.
  
  The Compact conversation button in the context card works for Claude sessions.
  
  When a session refuses a change of permission mode, effort or feature, the app says so and shows the reason.
  
  Antigravity chats without a chosen model keep the thinking level of the model they run on, and start even if your preferred level isn't available there.
  
  The context meter no longer shows an old number after you switch a chat to another provider or approve a plan with Clear context. It fills in again when the new session reports its usage.
  
  SVG, HEIC and other images an agent cannot read directly are now passed to it as files, so the message no longer fails.

- [#1382](https://github.com/qlan-ro/mainframe/pull/1382) [`2c482cd`](https://github.com/qlan-ro/mainframe/commit/2c482cd02c82bc45736fd1ffa471c3e1d07f2da7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A new session on the phone runs with the settings you chose. Retrying a failed first message, or changing the defaults on the computer, no longer swaps them. A quick double tap on the permission button no longer picks a mode, and a new session you left and reopened keeps its plan mode and model.
  
  The phone no longer loses a message without telling you. If the conversation reloads or the app restarts before a message is delivered, the message goes back to the message box. This also holds when you write something else while it is being sent. The phone says when it may have arrived anyway, and when its photos are gone. Sending it again unchanged does not deliver it twice or start a second session, and another first message does not land in a session that already started. A message that comes back keeps its quote and the sessions it names. A message that did arrive no longer comes back as unsent, and leaves the message box when the conversation shows it.
  
  A message you send, or a Stop, right after the connection returns goes out at once, also when an earlier attempt to connect hangs. Other chats open while photos still upload. A held message shows again if the phone closed the conversation while sending it.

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
  
  Removing a paired device now also closes the connections it has open.
  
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
- Updated dependencies [[`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c), [`070a28e`](https://github.com/qlan-ro/mainframe/commit/070a28e9970ab0bce7b66beb829e0d4e50aec120), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`3ff64ff`](https://github.com/qlan-ro/mainframe/commit/3ff64ff1c63ac875bc8d8d8b36cebf08356b0fec), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`2c482cd`](https://github.com/qlan-ro/mainframe/commit/2c482cd02c82bc45736fd1ffa471c3e1d07f2da7), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`80a513b`](https://github.com/qlan-ro/mainframe/commit/80a513bddea88543aa41dee23da445f37b069ca6), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`ede7602`](https://github.com/qlan-ro/mainframe/commit/ede76027021bcbb7ce2a6feae83cb9397962ce08), [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`0b62e5f`](https://github.com/qlan-ro/mainframe/commit/0b62e5f7985743aa77c37e722b6cad99de733512), [`e11ef03`](https://github.com/qlan-ro/mainframe/commit/e11ef039577dcd11a6aee9595bd66b5b99c19728), [`35c2705`](https://github.com/qlan-ro/mainframe/commit/35c27052ee85a3df8ea219c3eab2307f637e8c5a), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9)]:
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
