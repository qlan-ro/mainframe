# Projects delivery tracker

[Plan and decisions](PLAN.md) · Integration branch `feat/projects-integration` · base `1bf6756bc`

## December 19 validation

Of 53 [journeys](#journey-checks), 50 have at least one result from a running app or service. “Live subset” covers only the steps described in each row. J34, J36 and J37 belong to the prototype’s later release. The delegation settings in J35 cover Manual and Ask first.

| Surface | Evidence | Limits |
| --- | --- | --- |
| Desktop | Browser renderer with two accounts, three personal workers and two isolated project workspaces. Native macOS project creation, bot setup, consult restore and child navigation. | Browser checks covered typing mentions. Native automation could not type in the rich-text editor. |
| Cloud and provider | Local Cloud service, device sign-in, membership, invitations, grants, bot audience changes and artifact versions. Inspected turn inputs using synthetic data. | Test identity service and mock AI provider. No production sign-in, hosted routing or provider billing checks. |
| Workers | Strict personal pairing, separate private files, running and queued turns during revocation, fresh grants and offline recovery. [Operator instructions](WORKERS.md) checked against four private workspace routes and one bot route. | One machine with isolated data directories. Real Linux SSH installation, host isolation and public ingress are unverified. Live branch viewing passed on loopback. The LAN attempt timed out. |
| Pocket | Release builds on iOS Simulator. See J29 for the worker switching checks. | No physical device, production Cloud bot or separate job approval check. |

These test counts come from successive integration checkpoints. The last full desktop suite passed 7,561 tests at `4c1cdc0c3`. Later changes ran affected suites, including 40 move checks and 75 Home and mention checks. Pocket passed 724 tests with the React compiler after `66e21131b`. The last full Rust workspace run passed 5,131 tests with three ignored. Later checks passed all 786 server library tests, 111 Git tests and 105 Cloud tests. The Tauri shell passed 203 tests. The schema upgrade and backup restore are recorded below.

## Work assignments

| Ticket | Work | Provider and effort | Task | Branch | Progress and evidence |
| --- | --- | --- | --- | --- | --- |
| #630 | Create named projects with optional, reusable folders | Opus 5.5 high | `task_9w8Rxy6oWMyTGm2fekwnf` | `feat/projects-registry` | Integrated `5692d64cc`. 119 DB and 1,223 server checks passed together with #631 |
| #630 | Preserve the working directory after a project changes | Astra high | `task_BAi_JjRAJpnBFEjRYtlQg` | `feat/projects-roots` | Integrated `3e5634396`. 2,320 Rust and 2,033 TypeScript checks on branch |
| #631 | Keep independent private artifact drafts on their worker | Astra 6.3 high | `task_OyY4RwAWMAwzMQlMdquFR` | `feat/projects-drafts` | Integrated `d92132b90`. 114 DB and 1,214 server tests passed on branch |
| #632 | Make global New session choose a project explicitly | Neon medium | `task_GjSNIusKANZnptt5AjEYQ` | `feat/projects-picker` | Integrated `3a5bb4f71`. 296 relevant tests passed on branch |
| #633 | Address a project bot with an inline mention chip | Sol 6.2 medium | `task_POaVyERuxN0XRWOq96Pu0` | `feat/projects-mentions` | Integrated `c2159e0c4`. 628 tests passed on branch. Inline chip verified in Home |
| #634 | Integrate Project Home, sidebar, bot conversations and My Work | Coordinator, Opus 5.5 high and Sol medium | `task_0MoBxeZMUfuEnDQTLoOpq`, `task_WLcwpixduZSBgkgfpvV5-` | `feat/projects-bots`, `feat/projects-mywork` and integration | Desktop `ab1cb6b38`, Today `84168cd3e`. 285 integrated desktop tests passed. API and session folder bindings `3e5634396`. 127 database and five bot route tests passed |
| #634 | Fork a Home topic into a named session | Sol medium | `task_uIS1uBK1N8Hx3avryIjnh` | `feat/projects-fork` | Integrated `2ab1656a7`. 32 focused and 409 related checks on branch |
| #635 | Create and edit private artifacts from chats and files | Neon medium | `task_xpt9ioAkuWtrBEqx4lcDC` | `feat/projects-library` | Integrated `8fa29292e`. 28 branch checks passed. Live alias fix `76756ff67`. 17 file route tests passed |
| #635 | Let a project agent capture a draft and open it from its transcript | Opus high | `task_n0ygn-L6e3Nf44VEkFwqm` | `feat/projects-capture` | Integrated `c06c3073b`. 16 server MCP tests passed on branch |
| #636 | Run sessions on personal workers and resume in Pocket | Astra high | `task_Yr3uUBfe1d_7araqyBw3f` | `feat/projects-pocket` | Integrated `eb8035ba3`. 704 mobile tests passed. Two-worker directory and conversation switching below |
| #636 | Choose a paired worker from New session | Opus high | `task_aWBuqdemDMFWoAJQsBZbd` | `feat/projects-run-on` | `87072e50b`. 7,263 tests on branch. Verified checkout review with two workers |
| #637 | Collaborate in a Cloud project through membership and issues | Opus high | `task_uJtQyCvwPJJ4xCq0AKUDP` | `feat/projects-membership` | Service `8f2abe9aa`, device sign-in `b8514bd55`, retired IDs `ec6ccf1bd`. 18 Rust and 52 UI checks passed with a test identity service. Client `a43be5d7a` checks promotion privacy and revision conflicts |
| #637 | Manage people and shared issues from desktop | Neon medium | `task_5tBaaPlG9M6xG505lq5m1` | `feat/projects-collab` | `36db941a1`. Two-worker invitation and issue walkthrough below |
| #638 | Publish and review immutable artifact versions | Astra high | `task_jqQLM0QboHDYA2GYBnpFa` | `feat/projects-versions` | Integrated `7c483e2e2`. 29 Cloud and 1,215 client tests on branch |
| #637 | Share reviewed templates | Neon medium | `task_ss6upFw5VvT8mq9Ah3Oce` | `feat/projects-templates` | `b36bc2cc2`. Owner published and member copied in the real renderer |
| #638 | Publish and review in the desktop app | Sol medium | `task_ZLP1n-qFzoy-PDixHWSf-` | `feat/projects-published` | Integrated `552f874e8`. 21 tests on branch |
| #638 | Import a shared version into a worker draft | Opus high | `task_O2fBQFwNmkakVqLi5SCTC` | `feat/projects-import` | Integrated `2d92f71a5`. Real imports and publication tested on two workers |
| #639 | Follow, fork and revoke a single shared branch | Astra high | `task_YePRO00g8YoLuGU5_CEGL` | `feat/projects-grants` | `8294f4169`. Cloud grants only, 44 Cloud integration tests passed |
| #633 | Restore consults and include a selected draft | Astra high | `task_oWYkJ-wtppAt6Ur7oZnXV` | `feat/projects-consults` | Integrated `4f8eed6cc`. Both QA workers upgraded to v56 |
| #636 | List bot conversations on multiple Pocket workers | Sol medium | `task_YKroiBYcgG1sbCOjHyENe` | `feat/projects-mobile-workers` | Integrated `3796e62fd`. 707 tests on branch. Device check pending |
| #637 | Share owner instructions and explicit project knowledge | Opus high | `task_F9dLGICEs9iD7rxUouIgj` | `feat/projects-knowledge` | Integrated `7eea643e5`. 49 Cloud tests and binary test passed |
| #636 | Compare exact revisions and handle folders without Git | Neon medium | `task_nTa-KT9Iho140NKXC5E0-` | `feat/projects-checkout` | Integrated `0630131b9`. 34 UI tests on branch. Both Git endpoints returned 200 in a managed folder |
| #636 | Pin private bot homes to personal workers | Opus high | `task_gVK839Icv4WvYnqBsHnV6` | `feat/projects-placement` | Integrated `3a3cfdd8e`. Signed-out worker choices in Bots checked in browser |
| #634 | Deliver private context for the current turn | Opus high | `task_BFPrDfWnIkrA1cxIzEp-p` | `feat/projects-turn-context` | Integrated `b6a0baab3`. All 10 worker bot tests passed |
| #639 | Follow a reviewed conversation read-only | Neon medium | `task_GWixjl2weEe1jcqBQ0GNc` | `feat/projects-share-ui` | Integrated `c265a7a97`. Live read-only view and removal checked |
| #639 | Authorize live view connections | Astra high | `task_vWkaIjxj1hK9xfz5wmIXf` | `feat/projects-share-signals` | Integrated `3521cfc9c`. Both desktop renderers connected |
| #640 | Manage project worker grants and revoke shares | Astra high | `task_p5JckkEP0SXdPNVYAQnUH` | `feat/projects-worker-grants` | Integrated `d44503b22`. 62 Cloud checks on branch. No worker provisioning yet |
| #639 | Import completed turns as an independent private chat | Opus high | `task_T_tnTxNCN8VmIu0I5n8hQ` | `feat/projects-shared-fork` | Integrated `dc84f28a2`. Live fork survived revocation and reload |
| #640 | Grant, revoke and retire in project settings | Sol medium | `task_HwCs_RuuFZ2Qo7bXRykRh` | `feat/projects-worker-ui` | Integrated `060926116`. Owner saw the empty worker list in Settings |
| #633 | Mention a private specialist on a paired worker | Opus high | `task_qsZkay73yHG0xnIubQZ39` | `feat/projects-remote-consult` | Integrated `4025f4819`. 646 branch checks |
| #636 | Choose a working folder from linked folders | Neon high | `task_-o1Gjmbwj-nJFl9WE8jxT` | `feat/projects-folder-choice` | Integrated `bac1a7865`. Folder binding, setup and named project integration tests passed |
| #640 | Recheck access for each workspace | Astra high | `task_uhQsB8wXCuuBHouhlAPbe` | `feat/projects-worker-access` | Staged patch integrated as `334d1c947`. 78 Cloud checks on branch |
| #640 | Enforce workspace access on the worker | Opus high | `task_5KgJHI2tTXF7yl9Ne0pvb` | `feat/projects-gateway` | Integrated `93fff1427`. All 11 gateway checks pass including ACP and health |
| #634 | Review a bot's proposed handoff | Opus high | `task_9W5O6m5GXLohSWyYNbhxg` | `feat/projects-handoffs` | Integrated `f9fd53064` at schema 58. Decision and retry tests passed |
| #636 | Set up a personal worker on a trusted SSH server | Opus high | `task_ZTHZfJpx726d9Avo9Ks6B` | `feat/projects-personal-install` | Integrated `ccd71ec1b`. Native setup tested with simulated hosts |
| #634 | Choose a project from My Work | Opus high | `task_nT7cULkk0GrGvRSK7UsiR` | `feat/projects-personal-handoffs` | Integrated `e150344f9` at schema 60. All three modes exercised on one worker |
| #640 | Restrict shared bots to worker members | Opus high | `task_UPDHGoqRQC7dx-j-v-WWr` | `feat/projects-shared-directory` | Integrated `30012715c`. Cloud schema 7 and 85 integration tests on branch |
| #640 | Isolate the shared specialist from private workers | Opus high | `task_jzAJLxxj-i2b2O8BO0OXh` | `feat/projects-shared-runtime` | Integrated `8038c2e36` at schema 59 |
| #640 | Open a shared bot and follow teammates | Opus high | `task_0ASLlef2EW6chWKn3YpPP` | `feat/projects-shared-bot-ui` | Integrated `f6a68e2dd`. Created Shared Designer on Studio Server as James |
| #640 | Control own shared bot runs | Opus high | `task_R9XTabEWPEWrgnyLTpHVY` | `feat/projects-shared-control` | Integrated `9df407ac4`. 10 server and 23 UI checks with private tool review |
| #636 | Use selected Git root before Send | Neon high | `task_dnaTcuQCG2uwd3UUnK67l` | `feat/projects-folder-git` | Integrated `d4c9affa8` and `285bebdbc`. Rechecked the second folder in the app |
| #636 | Authenticate forwarded personal workers | Opus high | `task_sUfmP0Rg5aFR_IES2ijn-` | `feat/projects-ssh-auth` | Integrated `496b15ece`. Three strict authentication tests passed. Desktop bridge enabled in `285bebdbc` |
| #636 | Prepare a reviewed Git transfer | Opus high | `task_9xo3v1sAw_1DhdTdzJ24V` | `feat/projects-move-git` | Integrated `842a4101e`. Eleven tests passed including cancellation after an edit |
| #636 | Freeze source turn admission during moves | Opus high | `task_X_mO50monKjFxnlp9uQv_` | `feat/projects-move-lock` | Integrated `91cc15f5e`. Idle and read-only gates covered on the branch |
| #639 | Review worker shares and forks | Opus high | `task_tiuD_OXJR5RrdlNcn9Iv7` | `c96b8ab66` | Source and viewer fixes in `237dda02f` and `088c37d9b`. Verified archival and rejoin live. Network interruption hides the view by design. |
| #633 | Review personal placement and mentions | Opus high | `task_WaB_gk_nKMRHa5rJc6Sve` | `c96b8ab66` | Fixed routing and cancellation in `5787c4b2f`, `6946a6834` and `8d3d72dd7`. Rechecked both restored audiences live |
| #633 | Restore the intended bot through remounts | Opus high | `task_olYUKJ881Jjug0vsf8B9n` | `feat/projects-chip-restore` | Integrated 6946a6834 and 8d3d72dd7. Verified private and shared chips after switching sessions |
| #639 | End permanently unavailable shares | Opus high | `task_FeXJjgwgiYyXRn05mVquv` | `feat/projects-branch-end` | Integrated `088c37d9b`, synchronization test fixed in `da4d636cb`. Archiving a chat ended a share with no viewers. |
| #641 | Keep later prototype journeys separate from first release | — | — | — | Later |
| #636 | Review and confirm a move | Opus high | `task_C9RdPdfPWEa4VN3vA5V4G` | `feat/projects-move-ui` | Integrated `e8b34fe22`. Recovery checks passed between isolated worker databases |
| #636 | Open drafts on another personal worker | Opus high | `task_RbJ45Gc_MBHclF1EfKIRG` | `feat/projects-worker-drafts` | Integrated `280c48245`. 99 checks on branch |
| #636 | Resume shared conversations in Pocket | Opus high | `task_8Pp5G8oVAG4ti5lZP00-L` | `feat/projects-pocket-shared` | Integrated `c8d532064`. 719 mobile tests on branch. No device check |
| #636 | Set up worker providers | Opus high | `task_Xx_l99iMLOj7oAeMBHeBG` | `feat/projects-worker-providers` | Integrated `ceac7be45`. 194 native and 103 desktop tests on branch |
| #636 | Delegate an explicit build to a Mac specialist | Opus high | `task_cZrs34H-LNgBrKHZEZlJs` | `feat/projects-mac-build` | Integrated `d03ec89fe`. 722 branch checks |
| #636 | Confirm additional folders on the chosen worker | Opus high | `task_pRbERiIwMrTCjbzcDQxGu` | `feat/projects-extra-folders` | Integrated `043baf8cc` as worker schema 64 |
| #636 | One Mac file in a worker job | Opus high | `task_AlrwRtIpD7mDnXCtfjPLd` | `feat/projects-file-ref` | Integrated `6ced045cf`. Verified private context removal with simultaneous extra folders |
| #636 | Share one bot protocol between Pocket and desktop | Opus medium | `task_IxzUojp2pYViBOlshg_Mn` | `feat/projects-bot-transport` | Integrated `b07d49730`. 1,250 client, 240 mobile and 86 UI tests on branch |
| #639 | Worker sends a live branch view | Opus high | `task_yhGDEqgEDXd3IJ7jlyJzU` | `feat/projects-live-channel` | Integrated `caa80947e` with coordinator fixes. Eight channel tests. Stopped the redundant probe after integrated loopback interoperability passed |
| #634 | Control private specialist handoffs | Opus medium | `task_gRhfW9y5KN5_h_vOZbZ6g` | `feat/projects-specialist-settings` | Integrated `4b5b80ee2`. Settings, stale saves and Manual approval tests passed on branch |
| #636 | Discover newly installed SSH worker providers | Opus medium | `task_PQExR6J_bRpxOK3EARX-y` | `feat/projects-provider-path` | Integrated `c96b8ab66`. 85 runtime and 42 shell tests on branch |
| #636 | Check Pocket on iOS with a separate worker | Opus high | `task_i0DPct4OU3bMFg2Sg2W8l` | `feat/projects-pocket-qa` | Simulator passed. Offline recovery needed a return to Bots |
| #636 | Retry the same Pocket bot on reconnect | Opus medium | `task_ev2LQjZLlBSEf-8BXchoN` | `feat/projects-pocket-reconnect` | Integrated `ebd6b6c0f`. 723 mobile tests passed. Reconnect change checked in components. |
| #641 | Review shared bot and worker integration | Opus high | `task_C1TjQN2Gai5aPnDywkX_S` | `6946a6834` | Addressed in `2109ed8b7` and `c50af2933`. Rechecked audience change with two members. |
| #640 | Recheck transient errors and outbound worker matches | Opus high | `task_lXrkexum30ECs4D_ZpPkC` | `feat/projects-workspace-reconnect` | Integrated `c50af2933`. 54 tests on branch. |
| #641 | Review draft editing and publication | Opus high | `task_WuSqSg8RyGDYIRh7xpBOT` | `a2aca7888` | Addressed in `285a37e49`, `b1c76f155` and `4c1cdc0c3`. Checked offline edits, interrupted linking and removal with two accounts. |
| #638 | Recover an interrupted publication link | Opus high | `task_0fQDTFPop7cTYG18tKULo` | `feat/projects-publish-recovery` | Integrated `285a37e49`. Reopened and linked the original version after reload |
| #638 | Distinguish original drafts from imports | Opus medium | `task_2BiXS5IpvADxeIZ1YrMpZ` | `feat/projects-draft-origin` | Integrated `b1c76f155` at worker schema 66. Tested both origins after removal |
| #641 | Review worker failure handling | Opus high | `task_tPL-WJlkBRgYhZhcSNWN7` | `b1c76f155` | Fixed in `844b4a780`. Checked offline list and recovery on Home |
| #640 | Cancel queued prompts across grant loss | Opus high | `task_GO-Leq2mDtZIGhIaB4d28` | `feat/projects-queue-grants` | Integrated `3c9389775` and `ee3e293b5`. Verified J32 with two members and a held prompt. 818 chat, 782 server unit and 504 integration checks passed. |
| #640 | Report worker availability and denied actions | Opus medium | `task_2FK_BXzkn6vhBcxZBobfZ` | `feat/projects-shared-availability` | Integrated `844b4a780`. 169 desktop checks passed. Verified sidebar status at normal width. |
| #636 | Reconnect and switch between two workers in Pocket | Opus high | `task_IXqhgltAfeYbDjSV4Tp79` | `feat/projects-pocket-two` | First tap failed on all five switches. Draft isolation, same-worker reconnect and offline handling passed. |
| #636 | Open the exact Pocket conversation on the first attempt | Opus high | `task_sr-aOAC6KXsZtJAx7BfTu` | `feat/projects-pocket-first` | Integrated `66e21131b`. Mobile suite and typecheck passed. Fresh simulator run passed in both directions. Offline Retry restored the correct draft. |
| #640 | Choose who can use a worker from the avatar | Opus medium | `task_xv5JRWFd3OCPa-UmttN4D` | `feat/projects-worker-choice` | Integrated `aa217353c`. Checked personal and project choices from the avatar. |
| #640 | Grant each current and future member their own workspace | Opus high and coordinator | `task_mSmZYh_5hbVShRvfK5iD9` | `feat/projects-worker-defaults` | Integrated `883f080e2`, Cloud v9 and registration option. 92 Cloud integration, 109 desktop and 3 client checks passed. Verified fresh grant on joining. |
| #641 | Review coding session moves | Opus high | `task_B4-KlQFiSmEcmGakXvFrY` | `5a1a78b25` | Four findings on routing, recovery and unfinished turns. Fixed in `a10952edb` and independently rechecked. |
| #636 | Identify a moved session’s destination across desktops | Opus high | `task_v19ElQKRNEbZA2HAf711v` | `feat/projects-move-identity` | Integrated `481032ebe` with recovery changes. Re-pairing reopened the same chat. Six server route tests and 71 focused UI tests passed |
| #641 | Recheck session moves | Opus high | `task_FmHW3RfrKd2lKB7Y6U-lz` | `883f080e2..a10952edb` | Normal desktop flow approved by source review. Follow-up `a1f528f7f` removed the transfer limit on local reviews, refreshed stale reviews and clarified old links. Seven route tests, 111 Git tests and 40 desktop checks passed. |

## Journey checks

| ID | Stage | User outcome | State | Verified head and evidence |
| --- | --- | --- | --- | --- |
| J01 | S2 | Create a project and return to it | Live subset | Created Northwind without signing in. Reload restored the same Home ID |
| J02 | S1 | Start a session and find it tomorrow | Live subset | Global New session asked for a project. No project opened an unscoped composer |
| J03 | S2 | Mention a specialist in the coordinator conversation | Live subset | James mentioned Designer privately in Home. A single worker reply appeared without confirmation. Shared request count stayed at one. |
| J04 | S1 | Turn a file into a private artifact | Live subset | Captured brief.md with the picker after alias fix. Source edit left first draft intact. After `255988431` Home showed the MCP-created Show invitation in 838 ms. The draft opened with the expected text. A second draft from outside Home also appeared. |
| J05 | S2 | Continue a Home topic in a separate session | Live subset | Cancelled once, then created Launch copy, returned to Home and opened the fork marker with Enter. Mock fork returned extra recorded rows. Provider history boundary still needs verification. |
| J06 | S2 | Choose between repositories | Live subset | Selected layout-print, the second Git folder. The sent session used its branch and reopened there after reload. After fixing the pre-send header, choosing layout-print showed its branch in the header and composer. |
| J07 | S2 | Chat with a bot from the sidebar | Live subset | Created and reopened Iris twice. No duplicate conversation |
| J08 | S2 | Update instructions in the same Home chat | Live subset | In the same two Home chats, the mock provider received v1 on the first turn and v2 on the next. The earlier team rule was absent on both second turns. |
| J09 | S2 | Approve a bot handoff | Live subset | James approved one Finch handoff and declined the other. The mock provider received one request and Home credited Finch. |
| J10 | S2 | Manage personal memory | Live subset | Olivia saved a project preference and reopened it after reload. Signing out showed an empty field in that project. Signing back in restored her text. |
| J11 | S2 | Save a color choice for the project | Live subset | Cloud received one explicit note. Both mock providers received the map pin preference on the first turn. |
| J12 | S2 | Complete a personal todo | Live subset | Added, reopened and completed a private todo |
| J13 | S2 | Ask the personal assistant | Live subset | My Work sent the same question to Layout using Ask, Delegate and Continue. The worker saved one chat per mode. Continue opened its chat and all three links survived reload. |
| J14 | S3 | Switch Cloud accounts | Live subset | Device sign-in with two fictional accounts. Real identity provider untested |
| J15 | S3 | Invite Olivia to a local project | Live subset | Cancelled migration review then promoted Northwind and invited Olivia |
| J16 | S3 | Accept a project invitation | Live subset | Separate worker created a private Home after acceptance. No inherited Iris or drafts |
| J17 | S3 | Assign and discuss an issue | Live subset | Assigned an issue to Olivia. She opened it from My Work, commented and James read it |
| J18 | S3 | Remove and reinvite a member | Live subset | Removal closed the issue. Reinviting Olivia created a new private workspace and membership, leaving the old one local |
| J19 | S3 | Transfer ownership and leave | Live subset | James transferred Editorial to Olivia and left with his private Home intact. Her invitation preview identified the Cloud project. The roster refreshed after a join. |
| J20 | S3 | Share a bot template | Live subset | James published Iris. Olivia had no publish controls and copied it privately as Finch. James still saw only Iris |
| J21 | S4 | Publish into a shared folder | Live subset | James published Design brief to Launch. In a separate publication a failed worker link, edit and reload left one Cloud version. Retry linked it and the subsequent edit required review. |
| J22 | S4 | Find and link a fixed version | Live subset | Olivia followed two links from a transcript in another project. The fixed link showed the original note at v1 and identified v3 as latest. The current link opened v3. |
| J23 | S4 | Edit, compare and restore | Live subset | Olivia imported v1, edited it and published v2. James restored v1 into a separate draft |
| J24 | S4 | Request a review on a version | Live subset | Linked an issue, requested a review, commented, resolved and reviewed v2. A new publication left v3 unreviewed |
| J25 | S4 | Preview a multi-file artifact | Live subset | Field notes loaded bundled CSS and suppressed the script. Both viewers saw binary file details. Version-specific permission controls remain open. |
| J26 | S4 | Overwrite a newer version or keep the draft | Live subset | Olivia saved offline. Keep v4 left her changes private. A concurrent v5 required another decision. Overwrite created v6 and preserved all five earlier versions. |
| J27 | S5 | Connect a personal worker | Live subset | Signed out, paired a second strict daemon using the CLI and created Printing there. Anonymous projects request returned 401. Linux SSH install pending. |
| J28 | S5 | Edit a file on a remote worker | Live subset | Opened Stock instructions on the Mac through a confirmed project link. Stopped the personal worker before saving. Retry kept the unsaved edit and saved revision 2 only on the worker. |
| J29 | S5 | Resume a bot or approve a job in Pocket | Live subset | On iOS Simulator, Pocket paired to a strict worker, reopened two existing threads, sent in one and allowed a Write request once. Switching to a bot on another worker failed on the first tap five times in five attempts. After the fix, both directions opened within one second. Retry restored the right draft after an outage. Chat IDs stayed unchanged on both workers. A separate job approval was not tested. |
| J30 | S6 | Watch a reply arrive on another Mac | Live subset | James shared two rows with Olivia and sent a follow-up. Both new rows arrived live. Stop sharing cleared her view |
| J31 | S7 | Create two files with the same name on one server | Live subset | James and Olivia opened notes.txt through separate gateways on Studio Server. James read Blue and Olivia read Green. Both ran a session with the mock provider. Check setup reported Mock CLI without switching workers. The v8 upgrade preserved both Studio Server grants. Olivia joined Wayfinder after Atlas compute registration. She saw Atlas compute, and the two members had distinct workspace IDs. |
| J32 | S7 | Revoke and restore worker access | Live subset | Revocation returned Olivia to This Mac. After a new grant she reopened her worker session and file. Two 503s kept the unsent prompt. During revocation a 30-second turn finished, the queued follow-up was cancelled, and after restoration Olivia saw only the first turn. |
| J33 | S7 | Retire a worker | Live subset | Cancel kept Proof server registered. Retirement cleared the list and Olivia still opened the published Field notes bundle. No provider reauthentication check yet. |
| J34 | S8 | Ask two specialists in one thread | Later | — |
| J35 | S8 | Specialist delegation preferences | Live subset | Manual blocked the next coordinator proposal. James could still send directly to Finch. Automatic limits remain outside this release. |
| J36 | S8 | Connect a personal tracker | Later | — |
| J37 | S8 | Plan the day from an issue | Later | — |
| J38 | S5 | Check the remote revision | Live subset | Run on compared 68165c9 on the Mac with 28a2e7e on the worker and identified one uncommitted file. Back kept the prompt and folder choices. Send stayed blocked until the checkout decision. |
| J39 | S5 | Ask for a folder the session cannot see | Live subset | Selected paper.txt in a paired worker draft. The tile named the destination and disappeared after Send. The rendered history contained only the question and mock reply. |
| J40 | S5 | Build from multiple sources | Live subset | Send and Enter stayed blocked without the second folder. Back kept both inputs. Mapped layout-print to stock and verified the worker saved its own path. Removing stock blocked the next message and Retry succeeded after restoration. |
| J41 | S7 | Delegate with one personal file | Live subset | Referenced paper.txt from the Mac for one message on Studio Server. The active worker received a new private session, the other workspace received none. The name disappeared after Send and the footer kept the worker label. Provider was a fixture. |
| J42 | S5 | Run a Mac build from the server | Live subset | Linked Printing to Layout, selected Finch from the server coordinator and saw both commits. Cancel retained the draft. Retry recorded the chosen Mac commit in the receipt. Mock provider only. |
| J43 | S5 | Move a coding session | Live subset | Cancel created no import. Moved six messages to Studio Server. Verified v2 at HEAD, v3 staged, v4 unstaged, a new file and an excluded log. Following the source link reopened the same worktree. A later edit stayed on the server. On a paired worker, lost the commit response and first status check. The original switched to read-only. Rechecked a second edit with the same file count and opened one chat with the latest files. A dropped request left no worktree after cleanup. Retried with a fresh ID and verified the session title, a second review warning and the latest contents. See [recovery](MOVES.md) |
| J44 | S7 | Work with a shared Designer | Live subset | James and Olivia opened separate Shared Designer threads on Studio Server. James read Olivia’s thread without a composer or controls. A 503 hid all five rows and showed the bot’s name. The rows returned when the worker answered again. |
| J45 | S7 | Mention a shared bot from Home | Live subset | James sent a question to Shared Designer. Olivia read both rows. Changing the worker audience after selection held the draft and created no chat. After restoring access, a fresh selection sent once. |
| J46 | S6 | View one branch without worker access | Live subset | Olivia viewed the selected branch from her own worker without pairing to James. No input controls |
| J47 | S6 | When the source goes offline | Live subset | With James’s desktop closed Olivia saw four rows. Stopping the worker hid them. Restart restored exactly four. James revoked from a separate profile while offline. After restart the grant was gone. Loopback passed. Direct LAN connection timed out. |
| J48 | S6 | Fork during a reply | Live subset | During a delayed second response Olivia saw four rows. Her worker saved only the completed first two, and opened that copy. An interrupted fork cannot save after reconnect in the regression test. |
| J49 | S7 | Share from a project worker | Live subset | James read two rows from Olivia’s Studio Server session. Revoking her worker grant ended the share. Restoring her access left his shared sessions list empty. |
| J50 | S6 | What can Olivia reopen after she rejoins? | Live subset | Rejoining restored only the whole-project branch. The selected share stayed closed and the private fork remained readable. Archiving the source with no viewers ended the share. Removal hid an imported draft but kept Olivia’s own edited original without Publish. |
| J51 | S7 | Keep the outcome available tomorrow | Live subset | With James’s worker stopped, Olivia opened the published HTML bundle and inspected its binary file. Independent server streaming is still open. |
| J52 | S3 | Add personal coordinator instructions | Live subset | Only Olivia’s mock provider received her private preference. It remained present after the team instructions changed. |
| J53 | S2 | Navigate projects, bots and sessions | Live subset | Checked session filters with four idle sessions. Home showed Design brief v6 separately from four private drafts, and clicking v6 opened the published text. |

Live subset checks used the isolated desktop renderer and Rust workers on December 19, starting with `36db941a1` and the integration changes for account sync. James and Olivia used different browser profiles, worker databases and a real Cloud router with a local test identity provider. Provider turns used a mock adapter. The Pocket checks used iOS Simulator. No physical device or production service was used.

On macOS, the Tauri build at `a10952edb` created North star without a folder and added a private specialist, Finch. The global new session opened with no project selected. Personal worker setup offered SSH and URL pairing. The native driver could enter form fields but could not type in the rich-text composer. With New session open, the test called the isolated worker’s consult API. Returning to Home showed the credited answer and opening it showed the question and answer in the same child chat. The desktop browser checks covered the typed mention flows.

A disposable schema 50 database upgraded to 67 and reopened. Restoring the backup returned schema 50. Both checks preserved the original project and chat and passed integrity and foreign key checks.
