# Raycast Agents and the Mainframe sidebar

This comparison uses Raycast's public examples. It does not cover a live team account.

## Navigation

The [Raycast Agents demo](https://www.raycast.com/agents) groups work by project and shows a separate list of recent threads. Its launch example puts the documentation update and link checks under the same parent task. The orchestration example shows the progress of each delegated task.

In [J53](../../JOURNEYS.md#project-sidebar), try expanding a session under its project and opening a delegated session from either the sidebar or the transcript. Both routes should open the same child. Keep the parent and unsent draft open when changing the project filter. Keep sessions without a project reachable by title.

Try the existing [session groups](../../../../packages/client-core/src/sessions/view-model/group-sessions.ts) for recent activity. Apply the [Running, Needs you and tag filters](../../../../packages/ui/src/features/sessions/SessionsFilterMenu.tsx) to one project's sessions at a time.

## Team access

Raycast's [launch article](https://www.raycast.com/blog/introducing-raycast-agents) describes threads visible to teammates in shared projects. Its [collaboration demo](https://www.raycast.com/agents#collaboration) shows teammates contributing to a thread. These examples leave open what a viewer can read when the originating Mac sleeps.

In the [Mainframe design](../../OVERVIEW.md#collaborative-work), ordinary sessions start private. A member can share one reviewed branch with selected members or the whole project. A viewer needs the [source worker](../../workers.md#viewing-a-shared-branch) online. A shared bot's sessions are visible to members with project and worker access from the first message.

Test the navigation with a viewer who can open the parent but has no access to its child. Neither the child's name nor its activity should appear in that viewer's sidebar or search results.
