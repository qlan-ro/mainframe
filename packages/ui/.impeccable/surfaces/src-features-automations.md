---
version: 1
slug: "src-features-automations"
primary_target: "src/features/automations"
related_targets: []
---

# Automations

Build one automation from When and Do, top to bottom. The sidebar list is the only place to browse. A new automation is never created half finished.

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
