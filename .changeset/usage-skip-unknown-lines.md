---
"@qlan-ro/mainframe-app-tauri": patch
---

Claude quota now shows for accounts whose `/usage` output has extra lines, such as a gateway spend limit. Once a usage window has been read, lines Mainframe does not recognise are skipped instead of hiding the whole quota.
