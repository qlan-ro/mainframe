# Projects delivery tracker

[Plan and decisions](PLAN.md) · Integration branch `feat/projects-integration` · base `1bf6756bc`

## Work assignments

| Ticket | Work | Provider and effort | Task | Branch | Progress and evidence |
| --- | --- | --- | --- | --- | --- |
| #630 | Create named projects with optional, reusable folders | Opus 5.5 high | `task_9w8Rxy6oWMyTGm2fekwnf` | `feat/projects-registry` | Integrated `5692d64cc`. 119 DB and 1,223 server checks passed together with #631 |
| #630 | Preserve the working directory after a project changes | Astra high | `task_BAi_JjRAJpnBFEjRYtlQg` | `feat/projects-roots` | `3562732ac`. 2,320 Rust and 2,033 TypeScript checks on branch |
| #631 | Keep independent private artifact drafts on their worker | Astra 6.3 high | `task_OyY4RwAWMAwzMQlMdquFR` | `feat/projects-drafts` | Integrated `d92132b90`. 114 DB and 1,214 server tests passed on branch |
| #632 | Make global New session choose a project explicitly | Neon medium | `task_GjSNIusKANZnptt5AjEYQ` | `feat/projects-picker` | Integrated `3a5bb4f71`. 296 relevant tests passed on branch |
| #633 | Address a project bot with an inline mention chip | Sol 6.2 medium | `task_POaVyERuxN0XRWOq96Pu0` | `feat/projects-mentions` | Integrated `c2159e0c4`. 628 tests passed on branch. Home test pending |
| #634 | Integrate Project Home, sidebar, bot conversations and My Work | Coordinator, Opus 5.5 high and Sol medium | `task_0MoBxeZMUfuEnDQTLoOpq`, `task_WLcwpixduZSBgkgfpvV5-` | `feat/projects-bots`, `feat/projects-mywork` and integration | Desktop `ab1cb6b38`, Today `84168cd3e`. 285 integrated desktop tests passed. Worker API pending |
| #635 | Create and edit private artifacts from chats and files | Neon medium | `task_xpt9ioAkuWtrBEqx4lcDC` | `feat/projects-library` | Integrated `8fa29292e`. 28 branch checks passed. Live review pending |
| #635 | Let a project agent capture a draft and open it from its transcript | Opus high | `task_n0ygn-L6e3Nf44VEkFwqm` | `feat/projects-capture` | In progress |
| #636 | Run sessions on personal workers and resume in Pocket | Astra high | `task_Yr3uUBfe1d_7araqyBw3f` | `feat/projects-pocket` | Integrated `eb8035ba3`. 704 mobile tests passed. Single active server only |
| #637 | Collaborate in a Cloud project through membership and issues | Opus high | `task_uJtQyCvwPJJ4xCq0AKUDP` | `feat/projects-membership` | Service library `8f2abe9aa`. 17 branch tests passed. Client `a43be5d7a` checks promotion privacy and revision conflicts |
| #637 | Manage people and shared issues from desktop | Neon medium | `task_5tBaaPlG9M6xG505lq5m1` | `feat/projects-collab` | In progress |
| #638 | Publish and review immutable artifact versions | Astra high | `task_jqQLM0QboHDYA2GYBnpFa` | `feat/projects-versions` | In progress |
| #639 | Follow, fork and revoke a single shared branch | — | — | — | Open |
| #640 | Run isolated project workers and shared bots | — | — | — | Open |
| #641 | Keep later prototype journeys separate from first release | — | — | — | Later |

## Journey checks

| ID | Stage | User outcome | State | Verified head and evidence |
| --- | --- | --- | --- | --- |
| J01 | S2 | Create a project and return to it | Integrated in part | Named projects and existing folders. Session binding pending |
| J02 | S1 | Start a session and find it tomorrow | Integrated `3a5bb4f71`. 296 relevant tests passed on branch | Foundation #632 |
| J03 | S2 | Mention a specialist in the coordinator conversation | In progress | Foundation #633 |
| J04 | S1 | Turn a file into a private artifact | Integrated `d92132b90`. 114 DB and 1,214 server tests passed on branch | Foundation #631 |
| J05 | S2 | Continue a Home topic in a separate session | Open | — |
| J06 | S2 | Choose between repositories | Open | — |
| J07 | S2 | Chat with a bot from the sidebar | In progress | Integrated UI. Live check pending |
| J08 | S2 | Update instructions in the same Home chat | In progress | Integrated UI. Live check pending |
| J09 | S2 | Approve a bot handoff | Open | — |
| J10 | S2 | Manage personal memory | Open | — |
| J11 | S2 | Save a color choice for the project | Open | — |
| J12 | S2 | Complete a personal todo | In progress | Today editor integrated |
| J13 | S2 | Ask the personal assistant | In progress | Assistant view integrated |
| J14 | S3 | Switch Cloud accounts | Open | — |
| J15 | S3 | Invite Olivia to a local project | Open | — |
| J16 | S3 | Accept a project invitation | Open | — |
| J17 | S3 | Assign and discuss an issue | Open | — |
| J18 | S3 | Remove and reinvite a member | Open | — |
| J19 | S3 | Transfer ownership and leave | Open | — |
| J20 | S3 | Share a bot template | Open | — |
| J21 | S4 | Publish into a shared folder | Open | — |
| J22 | S4 | Find and link a fixed version | Open | — |
| J23 | S4 | Edit, compare and restore | Open | — |
| J24 | S4 | Request a review on a version | Open | — |
| J25 | S4 | Preview a multi-file artifact | Open | — |
| J26 | S4 | Overwrite a newer version or keep the draft | Open | — |
| J27 | S5 | Connect a personal worker | In progress | Integrated UI. Live check pending |
| J28 | S5 | Edit a file on a remote worker | Open | — |
| J29 | S5 | Resume a bot or approve a job in Pocket | In progress | Integrated UI. Live check pending |
| J30 | S6 | Watch a reply arrive on another Mac | Open | — |
| J31 | S7 | Create two files with the same name on one server | Open | — |
| J32 | S7 | Revoke and restore worker access | Open | — |
| J33 | S7 | Retire a worker | Open | — |
| J34 | S8 | Ask two specialists in one thread | Later | — |
| J35 | S8 | Defer delegation limits | Later | — |
| J36 | S8 | Connect a personal tracker | Later | — |
| J37 | S8 | Plan the day from an issue | Later | — |
| J38 | S5 | Check the remote revision | Open | — |
| J39 | S5 | Ask for a folder the session cannot see | Open | — |
| J40 | S5 | Build from multiple sources | Open | — |
| J41 | S7 | Delegate with one personal file | Open | — |
| J42 | S5 | Run a Mac build from the server | Open | — |
| J43 | S5 | Move a coding session | Open | — |
| J44 | S7 | Work with a shared Designer | Open | — |
| J45 | S7 | Mention a shared bot from Home | Open | — |
| J46 | S6 | View one branch without worker access | Open | — |
| J47 | S6 | When the source goes offline | Open | — |
| J48 | S6 | Fork during a reply | Open | — |
| J49 | S7 | Share from a project worker | Open | — |
| J50 | S6 | What can Olivia reopen after she rejoins? | Open | — |
| J51 | S7 | Keep the outcome available tomorrow | Open | — |
| J52 | S3 | Add personal coordinator instructions | Open | — |
| J53 | S2 | Navigate projects, bots and sessions | In progress | Integrated UI. Live check pending |
