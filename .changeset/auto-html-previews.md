---
"@qlan-ro/mainframe-ui": minor
"@qlan-ro/mainframe-client-core": minor
"@qlan-ro/mainframe-app-tauri": minor
"@qlan-ro/mainframe-mobile": minor
---

Show the HTML pages and images an agent mentions. With the new "Show files in the chat" setting on, they appear under its reply. With it off, open one from its path; the phone now opens them too. File paths look and behave like other links: hovering one shows its full path with a Copy button instead of a preview. HTML previews load on the phone. Its menu can reveal the file in Finder.

Links to a local server work on the phone, where a reply containing one used to blank the chat: a tap opens the server through a tunnel. On a remote daemon the tunnel link keeps its path, opens once its address is likely to resolve, and shows and copies the tunnel's address.

On the phone, tap any file path to read the file over the chat. Hold a link, or a file named on a tool row, for its full address or path and the actions the desktop menu has: open it, stop its tunnel, or copy the link or path.

Select text in a reply on the phone and the menu offers Quote again, next to Copy and Look Up.
