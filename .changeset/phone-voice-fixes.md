---
"@qlan-ro/mainframe-mobile": patch
"@qlan-ro/mainframe-client-core": patch
---

While phone voice is on, a message typed in a chat gets its answer read, and one typed before voice is ready is sent instead of lost. Read aloud no longer cuts into a voice session, and a double tap on the voice button starts one session that still mutes for calls. A message waiting in the queue when voice ends is no longer reported as unanswered, and other unanswered ones can be dismissed. The voice bar also says when a worker is offline, including a shared bot's.
