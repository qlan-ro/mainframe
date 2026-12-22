<!-- Copied from https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/move-session-to-machine.mdx (OpenChamber, MIT License, Copyright (c) 2025 Bohdan Triapitsyn). Relative links point back to that commit. -->

---
title: Move a Session to Another Machine
description: Continue a session and its uncommitted work on another computer.
---

# Move a Session to Another Machine

Move an idle project session to a [machine you've added](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/remote-instances.mdx).

1. Open the session's menu and select **Move to ›**. Pick a computer under **Other machines**. If the project is missing there, [set it up](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/projects-on-machines.mdx) when prompted.
2. Review the destination checkout and the files that will go along. If the branch isn't on the remote yet, check **Push to origin first** in the dialog, which names the branch.
3. Select **Move**. OpenChamber opens the moved session on the other computer, and you continue there.

The conversation and uncommitted changes to tracked files come along. New, untracked files go only over a private connection such as HTTPS, SSH or the [Private Relay](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/private-relay.mdx). If those files can't go over the current connection, the dialog lists them and blocks the move. Use a supported connection and try again. The original files and changes stay on the source computer.

The original conversation leaves **In work**. Opening it later takes you to the session on the other computer; when that computer can't be reached from here, a notice says **This session moved to** it instead.
