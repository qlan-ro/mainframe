# App Privacy questionnaire (nutrition labels)

Answers for App Store Connect → App Privacy. The honest position: chats,
projects, and code stay on the user's own daemon, but the Expo push
token and device identifier transit Expo's push service, which counts as
"collected" under Apple's definition (transmitted off device to a party
acting for the developer). Voice sends audio to OpenAI under the person's
own OpenAI account. OpenAI keeps Live conversations for up to 30 days to
check for abuse, so we declare it. The one part of a chat that Mainframe
Cloud stores is the title of a session its owner shares with teammates.
Signing in to Cloud is optional and stores the person's name and IDs.

## Data collection: YES (minimal)

| Data type | Collected? | Linked to identity? | Used for tracking? | Purpose |
|-----------|-----------|--------------------|--------------------|---------|
| Identifiers → Device ID | Yes (Expo push token + app-generated device UUID) | No | No | App Functionality |
| Contact Info → Name | Yes (the GitHub profile name or login, only after signing in to Mainframe Cloud) | Yes (the person's Cloud account) | No | App Functionality |
| Identifiers → User ID | Yes (the numeric GitHub user ID and a Cloud account ID, only after signing in) | Yes (the person's Cloud account) | No | App Functionality |
| User Content → Audio Data | Yes (only while voice is on) | Yes (the person's own OpenAI account) | No | App Functionality |
| User Content → Other User Content | Yes (in Live voice, the agent's answers) | Yes (the person's own OpenAI account) | No | App Functionality |
| User Content → Other User Content | Yes (the title of a session shared with teammates, stored in Mainframe Cloud until sharing stops) | Yes (the owner's Cloud account) | No | App Functionality |
| All other categories (contacts, location, photos*, usage data, diagnostics, …) | No | — | — | — |

\* Photos attached in chat go only to the user's own paired daemon, not
to the developer — that is not "collection" under Apple's definition.
Same for chat content outside Live voice, titles of sessions that aren't shared, project names, and the daemon URL/token (stored
in the iOS Keychain on device).

## Statements that must stay true

- No analytics or crash-reporting SDKs.
- The microphone is asked for only after the person starts voice, and it
  is off in the background. The app declares no background audio mode.
- Before the first session the app says that OpenAI receives the audio,
  and waits for Start.
- The OpenAI key stays on the paired worker. The phone never stores it.
- Exact voice recordings are deleted from the phone once sent or
  discarded. "Read aloud" uses the phone's own voice and sends nothing.
- The phone lists no shared sessions and never sends a title to Cloud
  itself. Renaming a shared session on the phone tells its worker, and
  the worker sends the new title to Cloud. Messages, file names and
  paths never go to Cloud.
- No ads, no data sale, no tracking across apps.
- Push notification content (e.g. "Session finished") transits Expo's push
  service and APNs to reach the device; it is not stored by the
  developer.

If an analytics or crash SDK is ever added, both this questionnaire and
the privacy policy must be updated in the same release.
