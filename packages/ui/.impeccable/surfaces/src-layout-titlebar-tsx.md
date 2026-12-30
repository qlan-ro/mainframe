---
version: 1
slug: "src-layout-titlebar-tsx"
primary_target: "src/layout/TitleBar.tsx"
related_targets: ["src/app/AppShell.tsx","src/layout/UpdateButton.tsx","src/features/quota"]
---

# Shell & title bar

Reserve 80 px for native traffic lights and keep the sidebar switch beside them. Keep More, Search and the theme in the title bar. While the sidebar is hidden, show only the update button beside the switch. The workspace button is always the last button of the chat’s header, open or closed. The other views have none, and the shortcut still works there. Toggle Chat from the workspace. Highlight visible panes and keep the last visible pane open.

- Show all providers together at the bottom of the sidebar. Keep percentages still when collapsed. Expand to see limits, reset times and estimated pace. Show usage in the model picker too.
- Offer one pending request at a time, away from the title bar. Skip requests already visible in a session. Later leaves the request unanswered. Answer simple questions inline using the question ID, falling back to text only when the ID is absent.
- Muting Worktree offers removes only the offers from request groups. Keep restart progress, confirmation and errors visible. Show unresolved offers again when the user turns them back on.
- Move to worktree in an offer asks first when files in the session’s folder have unsaved edits.

## Boot and theme

Match the native window's initial colour to the light `--sidebar` value. Keep both backgrounds in `index.html` aligned with that token. `public/boot-theme.js` applies the stored theme before the bundle loads. See `boot-ground.test.ts`.

- Let the transcript paint before mounting request notifications and toasts. If there is no transcript, show them after 800 ms.
- Delay the startup card by 200 ms and show it for at least 300 ms once visible.
- On macOS, restore the saved window size and position using the destination display’s scale before showing the window.
- Load the remembered chat while the shell loads. Show its messages only in the chat pane.
- Keep the rail, covered card and sidebar title row stable. Mount the pane actions without painting them. The cover must be opaque and marked as a preview overlay. Keep content focusable underneath to preserve WebKit autofocus.
- Show the cover spinner after 400 ms. Lift the cover after history loads, the transcript mounts and the first tail pin lands, or after the 1.5 s fallback. Focus the composer unless another control has focus.
- Wait for confirmed data before showing an empty list, a new session or unknown quota.
- When restoring a tab or switching chats, show the Plan steps from that chat’s session. Keep the section hidden until the session supplies steps. Project todos have their own view.
- Switch mode with `.dark` on the root. Recolour code through CSS variables without retokenising.

## Account and workers

Keep the avatar last in the footer. Describe account problems above it. Open a short menu to switch or pair workers and reach Settings. During a disconnect, disable Send and show Reconnecting… with a spinner in place of usage. After ten seconds put one line above the composer. Leave the conversation visible.

## Quitting

On a Mac, ⌘Q asks only when sessions would stop or an automation due within twelve hours would not run. Name up to five sessions, then “and 3 more”. Close window is the blue button and has the focus: it closes only the window, as the red button does, and the Dock brings it back. An update, a log-out and a shutdown never wait for the question.

## Updates

Mainframe downloads updates automatically. Show progress and offer retry on failure. Allow restart now or after local sessions finish, each as its own row that says what it costs. CLI updates always need a click and do not make the button urgent.

A restart goes ahead only if the sessions it would stop are still the ones it named, and nothing new starts between that check and the restart. A message sent then is refused with the reason, and stays where it was written. When running sessions can't be checked, say that quitting and reopening Mainframe finishes the update. A failed update points to Settings, General, Updates.

After the restart, each unsent draft is back in its own session once, with its files. One that a closed window left behind comes back the same way.
