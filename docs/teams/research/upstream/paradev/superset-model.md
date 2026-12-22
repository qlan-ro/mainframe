<!-- Copied from https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/superset-model.mdx (Paradev, MIT License, Copyright (c) 2025-2026 Superset Inc.). Relative links point back to that commit. -->

---
title: The Paradev Model
description: Five concepts everything else builds on. Learn how projects, workspaces, terminals, agents, and devices work together to delegate work and bring it back as PRs.
---

Paradev has one mental model: **delegate in workspaces, integrate through branches and PRs**. Five concepts make it work.

## Projects

A project is a repo you've registered with Paradev, from a local folder or a Git URL. Everything else happens inside a project. A project can define [project lifecycle scripts](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/setup-teardown-scripts.mdx) for setup, teardown, and Run-button behavior in `.paradev/config.json` so every new workspace comes up ready to work.

## Workspaces

A workspace is a separate [git worktree](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/workspaces.mdx) on its own branch: its own directory and its own terminal sessions. Processes still share the machine's ports and network, and Paradev shows the ports each workspace opens. Only git-tracked files are copied in; lifecycle setup scripts handle the rest (dependencies, env files).

Workspaces are cheap and disposable by design. Create one per task with **⌘N**, delete it when the branch merges. The workspace is where you delegate; the branch and PR are how the work comes back.

![Workspaces in the sidebar, each with its own branch and diff stats](https://raw.githubusercontent.com/ParadevAI/Paradev/53f4b348e03c081871cdf672e44d1b520c948521/images/workspaces-branches.png)

## Terminals

Every workspace gets [persistent terminals](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/terminal-integration.mdx). Sessions survive app restarts: running processes continue, output history and scrollback are preserved. This is what makes it safe to have five agents running: closing the app doesn't kill their work.

## Agents

Any CLI agent runs in any workspace: Claude Code, Codex, Amp, Gemini, and [the rest](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/agent-integration.mdx), plus a built-in chat. To power [status and notifications](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/agent-status.mdx), Paradev wraps agent launch commands and installs lifecycle hooks into their configs. It never touches model traffic: prompts and tokens go directly from the agent CLI to your provider, on your own accounts.

## Devices

A workspace lives on the machine that hosts its files, terminals, and ports; that doesn't have to be the machine you're looking at. [Remote access](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/remote-access.mdx) reaches workspaces hosted on another device (a Mac mini under the desk, a shared sandbox), and [Automations](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/automations.mdx) dispatch agent runs, on a schedule or when an event comes in, to whichever device you pick.

## How They Compose

Every workflow in the [recipes](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/recipes/race-agents.mdx) is these five pieces arranged differently: racing is N workspaces with the same prompt; the nightly audit is an automation dispatching to a device that creates a workspace; a fanned-out refactor is one workspace per slice, integrated as PRs.
