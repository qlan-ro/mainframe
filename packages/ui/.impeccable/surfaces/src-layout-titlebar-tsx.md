---
version: 1
slug: "src-layout-titlebar-tsx"
primary_target: "src/layout/TitleBar.tsx"
related_targets: ["src/app/AppShell.tsx","src/layout/UpdateButton.tsx","src/features/quota"]
---

# Shell & title bar

Reserve 80 px for native traffic lights in the sidebar header. Chat and Workspace toggle independently. Keep the last visible pane open. Both panes work in the same folder, also before the first message. The sidebar's title row holds both, More, Search and the theme. The chat header names the project and the chat, and holds Hand off, Share, side chats and Info.

- Keep usage at the bottom of the open sidebar with an inline refresh icon in its header. Each provider row shows its monochrome icon, name, inline progress bar and percentage over a muted subtitle row with the window label (`5-hour` or `Weekly`, plus `· Stale` when stale) on the left and `Resets in …` right-aligned. Google appears once Antigravity reports usage. Keep Gemini and Claude & GPT limits separate. Show each provider's fullest five-hour window until weekly usage reaches 75%. When both reach 75%, show the higher value. Selecting a provider reveals all its windows. Collapse Usage to cycle through each provider's main limit every five seconds (five-hour, falling back to the fullest weekly window). When any limit reaches 75%, focus the rotation on those near-exhaustion limits only, highest usage first. Hover to pause.
- Keep request toasts clear of the title bar. Answer simple questions inline using the question ID, falling back to text only when the ID is absent.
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

Keep the avatar last in the sidebar's footer. It is monochrome while signed out and coloured when signed in, and opens Account and workers in Settings.

## Updates

The update button shows only while Mainframe or a provider's CLI has an update. Alone, a Mainframe update downloads on the first press and restarts on the next, and the button's hint says which. With a CLI update it opens a menu with one row each and a link to the provider settings. A failed app update shows in Settings, About.
