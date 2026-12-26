---
version: 1
slug: "src-features-projects"
primary_target: "src/features/projects"
related_targets: ["src/features/my-work","src/features/needs-you","src/features/shared-bots","src/features/cloud-team","src/features/session-moves","src/features/project-workers","src/features/artifact-library","src/features/published-artifacts"]
---

# Projects & Home

Home and every project's page are built alike: Overview and Chat in the header, and one message box under both. Text that wasn't sent is the same on both tabs and is still there after a visit elsewhere. Sending from Overview shows the answer in Chat.

## Home

- Overview starts with Needs you, which is left out while nothing waits. Then come News, Today, Assigned to me and the latest artifacts of every project. The sidebar counts what Needs you lists.
- A row under Needs you says why it waits and which project it belongs to, and opens the question itself.
- News holds what teammates did that asks nothing: a session shared, an artifact published, access that ended. Each row stays until it is opened or dismissed, and none of them count. It is left out while empty.
- Today is a private list. A checked item stays, struck through, under the open ones.
- Chat is the personal assistant. It never shows as a session.

## A project's page

- A project with nothing in it starts on Chat, one with content on Overview.
- Overview lists what needs you, news, open tasks, artifacts, shared sessions once the project is shared, and activity. All open leads to Tasks, narrowed to the project.
- Chat is the person's own conversation with the coordinator. The line under the message box says it is private and where it runs.
- Creating a project takes a name, or a folder that gives it one. Join with a link sits in the same dialog.
- Settings open over the page as General, Members and Bots, with Workers once the project is shared. What each tab holds is in the Settings brief.

## Bots

- The Bots button opens a menu beside the project: Your bots, then Shared bots, then Bot settings, which opens the project's settings on Bots. A row only says what differs: another worker, Offline, or In all projects. A shared bot's one-line purpose is its tooltip. New bot starts private to the person.
- Each bot has one conversation per person. The open conversation has its own row even when the project is folded.
- A bot's chat stays on its worker, so Hand off is off there and says so.
- A shared bot's conversation is read by everyone in its audience. Name the readers before Send. Only the person who started a conversation can write in it, answer its requests and stop it. Others read along.
- A removed bot's conversations stay readable and take no message. While its worker or access can't be checked, the conversation is hidden.

On the phone, a shared bot's conversation follows the same rules on a screen of its own. It uses the app's normal transcript. A message that couldn't be sent stays in the box, and the box gives way to one line that says why when the person can't write.

## Artifacts

- One row per artifact, on Overview and in the library. A published one says its version, who published it and when, and adds "Draft changed" when the person's own draft has edits nobody else has.
- A draft that was never published says it is private. Publishing first shows the files that go out. If someone published a newer version meanwhile, it shows the differences and offers Overwrite.
- A page stays still until the person runs it and chooses what it may do. Unsaved text can't run. Leave Run out on a worker that can't run pages.
- Leaving with unsaved edits or an unsent comment asks first.

## A shared project

- Signing in shows a short code to enter in the browser. Local projects and personal workers need no account.
- A cloud marks the shared project in the sidebar. The owner invites with a link. An owner makes someone else the owner before leaving.
- Team tasks stand on the Tasks board beside personal ones, marked with the people icon and their assignee. Their dialog has title, description, status, assignee and comments. When someone else saved first, offer to load their version or overwrite it.
- Losing access removes the shared work from the app and says so once. Own sessions, forks and files stay.

## Hand off

- Hand off moves an idle chat once, to another worker of the person or to a member of the project. Without a place to go, the button says what is missing.
- Choose the worker, the project there and the provider. Then review: the branch, edits, new files and conversation that go along, and what stays. Warn about files that can hold secrets. Nothing moves before the last button.
- An unsent message doesn't go along. A warning above the review says so.
- A reason it can't go stands above the choices, with what to do about it.
- After a move to another worker only the new chat is listed. Its transcript says where it came from. A chat given to a person stays in the sender's list, marked with their name.
- An offer to a person stands above the message box until it is accepted, declined or taken back.
