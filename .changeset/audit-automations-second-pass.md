---
"@qlan-ro/mainframe-app-tauri": patch
---

Fix a batch of automation bugs. Two automations that trigger each other no longer run forever. Steps inside nested blocks can read values from the pass around them, and a loop's condition can use the steps in its own body. A loop that meets its condition on the last allowed pass no longer fails. Before/after conditions now work on dates. Cancelling a run also stops an agent chat that was still starting, stops everything a script launched, and closes the run's open forms on every client. HTTP request steps accept headers and a timeout, "list my open pull requests" returns more than 30 results, and a keychain that refuses access no longer replaces a webhook secret.
