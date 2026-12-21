<!-- Copied from https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts/remote-hosts.mdx (Traycer, MIT License, Copyright (c) 2026 Traycer AI). Relative links point back to that commit. -->

---
title: "Remote hosts"
description: "Add another computer to run agents and work with files on it."
---

import { FeatureVideo } from "/snippets/feature-video.jsx";

<FeatureVideo src="https://assets.traycer.ai/docs/videos/remote-host-add.mp4" label="Connect a remote host" />

A computer you connect to Traycer runs agents and works with files on that computer. To add one, open **Settings**, open the computer picker, and choose **Add host…**.

## Add A Host

The **Add host** dialog lists the commands to run on the other machine:

<Steps>
  <Step title="Install the Traycer CLI">
    ```bash
    npm install -g @traycerai/cli
    ```

    The npm package needs Node.js 22.13 or newer. On macOS and Linux you can use Homebrew instead, which needs no Node.js:

    ```bash
    brew install traycerai/traycer/traycer
    ```
  </Step>
  <Step title="Sign in">
    ```bash
    traycer login
    ```

    Open the link on any device, enter the code, and approve sign-in.
  </Step>
  <Step title="Install and start the host">
    ```bash
    traycer host ensure
    ```

    This installs, registers and starts the host. It is safe to run again.
  </Step>
</Steps>

The dialog notices the host when it joins your account:

| Card | Meaning |
|---|---|
| **Host connected** | "It registered itself and is ready to run agents." Choose **Set up host** to open its settings. |
| **Host registered** | The host is in your account, but this window has no live connection to it. You can still manage it from Settings. |

On Linux, the host runs as a systemd user service. If `traycer host ensure` can't register it, run `traycer host doctor` on that machine, or see [Doctor](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/reference/troubleshooting.mdx#doctor).

To run an agent on the other computer, choose it in the host picker when you [start a Task](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/guides/work-across-machines.mdx).

## Remove A Host

To take a host off your account, open its **Overview**, go to **Installation**, and use **Remove from account** in the **Danger zone**. Nothing on that machine is uninstalled. See [Danger Zone](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/settings/host.mdx#danger-zone).
