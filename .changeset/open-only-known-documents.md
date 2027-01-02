---
"@qlan-ro/mainframe-app-tauri": patch
---

"Open externally" now opens only documents, pictures, media, source files and plain folders. A file that only looks like one of these, such as a link named like a PDF that leads to another type of file, is refused and Mainframe tells you why. Source files open in an editor, never in an app that could run them.
