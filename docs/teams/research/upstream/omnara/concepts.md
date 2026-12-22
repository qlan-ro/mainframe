<!-- Copied from https://github.com/omnara-ai/omnara/blob/cf78a06b07d6205b22088e5142ef151062ab5a3d/docs/concepts.mdx (Omnara, Apache-2.0 License, copyright holder not named in LICENSE or NOTICE). Relative links point back to that commit. -->

---
title: Concepts
description: Key concepts to understand when using Omnara
icon: "hand-wave"
---

Omnara provides a stateful API for interacting with agents. This page provides an overview of the core entities you should understand when interacting with the dashboard or API.

## Organizations and Projects

When you join Omnara, you join or create an **organization**. Organizations manage [memberships](https://docs.omnara.com/organization/members), own shared team resources, and contain **projects**. Projects contain [agents](https://docs.omnara.com/agents/overview), their [configs and profiles](https://docs.omnara.com/agents/configuration), and the grants that control which shared resources those agents may use.

## Resources

Shared resources are owned at the org, project, or user scope:

- **[Machines and machine pools](https://docs.omnara.com/machines/overview)** (org owned): existing computers you [connect](https://docs.omnara.com/machines/connect) (BYO) or [pools](https://docs.omnara.com/machines/pools) of ephemeral sandboxes that agents run commands on.
- **[Model providers and models](https://docs.omnara.com/organization/model-providers)** (org owned): the model endpoints and configured models agents can use.
- **[Skills](https://docs.omnara.com/tools/skills)** (org, project, or user owned): reusable instructions and tools for agents.
- **[Secrets](https://docs.omnara.com/organization/secrets)** (org, project, or user owned): credentials referenced by model providers, machine and their environments, and [MCP servers](https://docs.omnara.com/tools/mcp).

## Grants

A project can use a resource only if it owns it or holds an explicit **grant**. Org and user ownership alone don't make a resource visible to a project — granting is the deliberate step that shares a model, pool, machine, secret, or skill with a project. Own each resource at the narrowest scope that needs it, and grant outward.

In the web app, this step is called **sharing**: sharing a resource with a project creates a grant, which is the term the API and CLI use.

## Agents

[Agents](https://docs.omnara.com/agents/overview) are the core feature of Omnara. Define an agent's model, [tools](https://docs.omnara.com/tools/permissions), and instructions in a [config or profile](https://docs.omnara.com/agents/configuration). Then Omnara runs the agent loop and runtime.

Once an agent has started, interact with it by:
* Reading or [streaming](https://docs.omnara.com/events/streaming) it's event log
* [Sending inputs](https://docs.omnara.com/events/sending-input), such as messages or file attachments
* Resolving [questions and approvals](https://docs.omnara.com/events/interactions)

## Integrations

[Integrations](https://docs.omnara.com/integrations/overview) connect one project to a provider such as Slack, Discord
or GitHub. Create an integration from the project's Integrations page, configure its credentials,
and optionally choose which profiles it launches from provider events.

An integration can supply tools for taking actions, a subscription capability for
receiving activity, and an interaction handler for presenting questions and approvals. Agent configs
select tools and handlers; launch requests or the integration subscriptions API attach
conversations to agents. Changing config or removing a sending tool does not
change subscriptions. Stop incoming forwarding from the integration's **Conversations**
list or delete the subscription through the API.

## Continue

<CardGroup cols={2}>
  <Card title="Quickstart" icon="rocket" href="https://docs.omnara.com/quickstart">
    Write a config, create the grants, and launch an agent with the dashboard, the API, or the CLI
  </Card>
  <Card title="API reference" icon="code" href="https://docs.omnara.com/api/overview">
    Conventions, authentication, errors, and every endpoint
  </Card>
</CardGroup>
