These NDJSON files are hand-authored recordings of fictional ACP traffic. They contain no captured chats or provider output. Each line is a daemon-to-client JSON-RPC notification in delivery order. The test opens the appropriate resume stage before replaying the recording.

- `continued-turn` starts inside a turn whose prompt sits above the retained window. Its second frame continues the row, and the standard `replay_complete` update publishes it.
- `cursor-replay` sends item creates and an appended text chunk through an incremental resume.
