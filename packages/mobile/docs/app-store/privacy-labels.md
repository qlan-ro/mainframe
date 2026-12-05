# App Privacy questionnaire (nutrition labels)

Answers for App Store Connect → App Privacy. The honest position: chats,
projects, and code stay on the user's own daemon, but the Expo push
token and device identifier transit Expo's push service, which counts as
"collected" under Apple's definition (transmitted off device to a party
acting for the developer).

## Data collection: YES (minimal)

| Data type | Collected? | Linked to identity? | Used for tracking? | Purpose |
|-----------|-----------|--------------------|--------------------|---------|
| Identifiers → Device ID | Yes (Expo push token + app-generated device UUID) | No | No | App Functionality |
| All other categories (contacts, location, photos*, usage data, diagnostics, …) | No | — | — | — |

\* Photos attached in chat go only to the user's own paired daemon, not
to the developer — that is not "collection" under Apple's definition.
Same for chat content, project names, and the daemon URL/token (stored
in the iOS Keychain on device).

## Statements that must stay true

- No analytics or crash-reporting SDKs.
- No ads, no data sale, no tracking across apps.
- Push notification content (e.g. "Task complete") transits Expo's push
  service and APNs to reach the device; it is not stored by the
  developer.

If an analytics or crash SDK is ever added, both this questionnaire and
the privacy policy must be updated in the same release.
