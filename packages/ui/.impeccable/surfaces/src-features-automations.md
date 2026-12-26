---
version: 1
slug: "src-features-automations"
primary_target: "src/features/automations"
related_targets: []
---

# Automations

Browse automations in the sidebar. Questions, requests for permission or plan approval, failures and active runs come first. Fold the groups for next runs, automations without a set time and those turned off. The worker supplies the next time. Run or stop on hover or focus. The context menu also offers Edit, Turn on or off, and Delete.

The selected automation shows Overview and five recent runs under its name. Older runs live on Overview. A run shows the steps to come. Finished steps fold to one line, with raw results under Details. Answer a question as in chat. Stop replaces Run now while viewing a live run. Open a failed step in the editor to see the reason until the step changes.

Build the automation from top to bottom. Choose when and where it runs together, then add steps. Each trigger can start it independently. New session triggers start with the automation’s project. Existing triggers without a project still match any project, once per session. A one-off must be in the future.

Click a trigger or step to open and close it. A new step opens ready for typing. Drag the step to reorder it or use its menu to move it, insert a step above it or remove it.

- The title bar says New automation or Edit automation, and the name stands once, in its own field. A step shows its summary while it is closed. Open, its fields say the same.
- Create stays off until every step and trigger is filled in. The bar at the bottom lists what is missing, one line each, with the name of the step or trigger. A line opens that card and focuses its first empty part.
- An agent step, a command, or a file step with a short path needs a project. With "All projects" selected, the bar says so and Create stays off. The project picker also shows when the only project is not selected.
- "Looks good" shows only when nothing is missing. Red blocks Create and Save. Amber asks for a look and lets the person save.
- Removing a block or branch that holds steps asks first and gives the number of steps, nested ones included. An empty one goes at once. The editor has no undo.
- Disconnecting a login in a step asks first and says who else uses it.
- An automation saved with empty steps keeps running. In the editor those steps are amber until the person changes them, then red. A step that is added empty is red.
- The editor and the daemon follow the same rules, in the same words. A complaint from the daemon shows on the card it is about.
- A choice an action needs starts with a saved option. A choice nobody made shows "Choose", never an option that is not saved.
- An agent step shows the model and permission mode its run will use. Where the step names none, that is the provider's default from Settings, and "unknown" until the settings have loaded. Moving a step from Auto to a provider without Auto sets Interactive.
- Create opens a new webhook automation on its own page and connects it there. Show the address and the secret, each with Copy. Saving a webhook added to an existing automation does the same.
- If connecting fails, the automation stays. Its page and its editor say the webhook isn’t connected yet, give the reason and offer Try again. If the daemon cannot say whether it is connected, show a load error with Retry instead.
- The secret shows after connecting and after Show secret. Leaving the page hides it. Keep it out of messages, stores and the saved automation.
- Before the first save a webhook says when its address comes. It has no button that cannot work yet.
