---
"@qlan-ro/mainframe-app-tauri": patch
"@qlan-ro/mainframe-types": patch
"@qlan-ro/mainframe-client-core": patch
---

Agents can read a private artifact draft and change it with the `artifact_read` and `artifact_update` tools. The previous files stay until a person undoes or keeps the change, and an agent can't write over an edit it hasn't read. Private drafts can be renamed and deleted. Each version of an interactive page has its own network, saved data and actions permissions, all off until a person turns them on. Resolved comments on published artifacts can be reopened. A lost answer to a Cloud session refresh no longer signs the person out.
