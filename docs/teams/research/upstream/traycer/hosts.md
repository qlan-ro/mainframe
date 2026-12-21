<!-- Copied from https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts.mdx (Traycer, MIT License, Copyright (c) 2026 Traycer AI). Relative links point back to that commit. -->

---
title: "Hosts"
description: "Understand the Traycer process that runs agents, terminals and file access on each of your machines."
---

A **host** is the Traycer process that connects the app to workspace folders, files, terminals, git state and coding agents on one machine. Each machine you use runs its own host. The app can use a host on the same computer or on another machine you've added to your account.

Traycer connects automatically to the host on this computer. If it can't reach that host, it tries another of your online hosts. If no computer is online, it connects to Traycer Cloud.

You can still draft a new Task or agent in Traycer Cloud. When the picker suggests **New Personal sandbox**, check the rate below the draft. Opening the composer costs nothing.

After you start typing, choose **Start once** to load models and commands for this draft, or **Always start when I type** to start automatically on future drafts for your account on this device. To change your mind, choose **Turn off automatic startup** below the composer. You can also start from **Select model** before typing.

The sandbox uses credits while awake, even if you never send the draft. **Send** uses the same sandbox. To mention project files with `@`, add a folder containing the files on that sandbox.

## What The Host Owns

The host owns live work that depends on the machine it runs on:

- workspace-folder access
- file previews
- git diffs
- terminal sessions
- agents, and the provider and coding-agent setup that depends on tools installed on that machine
- in-app browser sessions and [port forwards](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts/port-forwarding.mdx)

Cloud sync carries your Tasks and their history across machines, but live work still runs on the host that started it. See [Sync and offline](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/sync-and-offline.mdx).

## Multiple Hosts

You can have more than one host. For example, your laptop and a workstation can each run a host, and each works with the folders and tools on its own machine.

To add one, open the host picker in Settings and choose **Add host…**. See [Remote hosts](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts/remote-hosts.mdx).

The picker shows each host's status and any updates in progress.

<Note>
Traycer on native Windows and Traycer inside WSL are separate hosts, each with its own folders, tools and agents.
</Note>

## Choosing A Host

| Place | What the host picker does |
|---|---|
| The start-page composer | Chooses where a new Task's first agent runs. |
| The **Start a new bot** dialog | Chooses where the new bot runs. |
| **New terminal** | Chooses the host and folder where the terminal opens. |
| The fork dialog | Chooses where the forked agent runs. |
| Settings | Chooses which host's settings you view and change. |

## Tabs And Their Host

Agents, terminals, files and diffs stay on the host where you opened them, even when Traycer connects to another host.

| Tab | Behavior |
|---|---|
| **Agent** | If its host is offline, you can clone the agent on the computer Traycer is connected to. The original stays on its host. |
| **Terminal** | Wait for the computer to reconnect. If the terminal is permanently closed, start a new one. |
| **File preview** and **Git diff** | Load again when their host comes back online. |

When a tab's host is unreachable, the tab says so. See [Host-Bound Tabs](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/reference/troubleshooting.mdx#host-bound-tabs).

## Hosts And Agent-To-Agent Work

Agents can work with agents on other hosts in the same Task. What works across hosts depends on each agent's owner; see [Agent-to-Agent](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/agent-to-agent.mdx).

## Where To Manage Hosts

- [Settings › Host › Overview](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/settings/host.mdx): status, updates, data, ports, installation and Doctor for each host.
- [Troubleshooting](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/reference/troubleshooting.mdx): status words, startup messages, logs and reporting an issue.
- [Resource monitor](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts/resource-monitor.mdx): CPU and memory for each host's agents and shells.
- [Port forwarding](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts/port-forwarding.mdx): reaching a port on one machine from another.
