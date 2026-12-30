---
version: 1
slug: "src-features-automations"
primary_target: "src/features/automations"
related_targets: []
---

# Automations

Every time uses the clock of the person’s locale, as in chat.

Browse automations in the sidebar. Questions, requests for permission or plan approval, failures and active runs come first. Fold the groups for next runs, automations without a set time and those turned off. The worker supplies the next time. A run more than six days away shows its date. Run or stop on hover or focus. The context menu also offers Edit, Turn on or off, and Delete.

The selected automation shows Overview and five recent runs under its name. Older runs live on Overview. A run shows the steps to come, unless the automation was edited after the run started. Finished steps fold to one line and finished passes to one row; failed ones stay open. Results read as text or a list, and Details holds the recorded output only when the lines leave part of it out. What waits for the person is named Question, Permission or Plan, never “Needs you”. A question uses the chat’s question card. Skip shows for optional fields and drops what was entered. Stop replaces Run now while viewing a live run. A failed action shows what it sent or ran with the values of that run. A value that was missing says “empty” and names the step it should have come from. Stored credential values are masked there, in errors and in results. Open a failed step in the editor to see the reason until the step changes.

The first visit to a worker without automations opens the form once, also across restarts. Later that page only offers New automation. The form starts with “Every day at 09:00” and an open Ask agent step, the cursor in its request. Nothing is marked as missing until the person changes something.

A new automation has no name field. Create names it after the start of its request, or after its first step. Edit has the name and the description.

Add step is one list with a search over all of it: steps, actions without an agent, structure. An action that can’t run on this worker is grey, says why and can’t be picked, but the arrow keys reach it. Change on an action opens the same list. Choosing the same action again keeps what is filled in. Repeat is one row, and its card chooses between For each item, Until and While. Stop the loop shows only inside a loop that can stop.

Build the automation from top to bottom. One trigger and the project read as one sentence: “Runs every day at 09:00 in atlas-web”. Several triggers stand under it, joined by “or”. Each trigger can start it independently. A schedule that was missed because the Mac was off or asleep runs once when it is back, unless its switch is off. The switch is on in a new automation. A late run says so in the list and names its due time and the reason at its top. New session triggers start with the automation’s project. Existing triggers without a project still match any project, once per session. A one-off must be in the future, except one that is saved already and has not changed. A schedule says when it runs next, and one of every few hours says the run after it too.

Click a trigger or step to open and close it. A new step opens ready for typing. Drag the step to reorder it or use its menu to move it, insert a step above it or remove it.

- The top bar says New automation or Edit automation. A step shows its summary while it is closed. Open, its fields say the same. A closed block shows its condition and how many problems wait inside.
- Create stays off until every step and trigger is filled in. What is missing follows the card’s name, after one triangle. The bar at the bottom names each unfinished card once, from top to bottom. A name opens that card and focuses its first empty part.
- An agent step, a command, or a file step with a short path needs a project. With "All projects" selected, the bar says so and Create stays off. The project picker also shows when the only project is not selected, and calls a removed project “Unknown project”.
- "Looks good" shows only when nothing is missing. Red blocks Create and Save. Amber asks for a look and lets the person save.
- Removing a block or branch that holds steps asks first and gives the number of steps, nested ones included. An empty one goes at once. The editor has no undo.
- Disconnecting a login in a step asks first and says who else uses it.
- An automation saved with empty steps keeps running. In the editor those steps are amber until the person changes them, then red. A step that is added empty is red.
- The editor and the daemon follow the same rules, in the same words. A complaint from the daemon shows on the card it is about.
- A choice an action needs starts with a saved option. A choice nobody made shows "Choose", never an option that is not saved.
- An agent step shows the model and permission mode its run will use. Where the step names none, that is the provider's default from Settings, and "unknown" until the settings have loaded. Moving a step from Auto to a provider without Auto sets Interactive.
- Create opens the new automation on its Overview. Until it has run, the Overview says when it runs for the first time and offers Try it now, in place of Run now in the bar.
- A finished run starts with what its last agent wrote, above its steps. While every run was started by hand, Change the request stands under it and opens that step in the editor.
- When a run fails, the phone gets one notice with the step and the reason, without a sound. An agent that a step waits for sends no notice of its own to the phone. A tap opens the run there: every step in one list, the reason under the failed one, Run now, or Stop while it runs. An agent step opens its session. Editing and answering a question stay on the computer.
- A new webhook automation connects on that page. Show the address and the secret, each with Copy. Saving a webhook added to an existing automation does the same.
- If connecting fails, the automation stays. Its page and its editor say the webhook isn’t connected yet, give the reason and offer Try again. If the daemon cannot say whether it is connected, show a load error with Retry instead.
- The secret shows after connecting and after Show secret. Leaving the page hides it. Keep it out of messages, stores and the saved automation.
- Before the first save a webhook says when its address comes. It has no button that cannot work yet.
