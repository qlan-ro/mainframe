"""Small line-oriented ACP peer for the adapter contract tests."""
import json
import os
import sys


def send(**fields):
    print(json.dumps({"jsonrpc": "2.0", **fields}), flush=True)


def read():
    return json.loads(input())


def call(method, **params):
    send(method=method, params={"sessionId": "session-one", **params})


def update(kind, **fields):
    call("session/update", update={"sessionUpdate": kind, **fields})


def chunk(kind, text):
    update(kind, content={"type": "text", "text": text})


def form():
    send(id="q", method="elicitation/create", params={
        "sessionId": "session-one", "mode": "form", "message": "Setup",
        "requestedSchema": {"type": "object", "required": ["size", "debug"], "properties": {
            "size": {"type": "string", "title": "Size", "oneOf": [
                {"const": "s", "title": "Small"}, {"const": "l", "title": "Large"}]},
            "debug": {"type": "boolean", "title": "Debug?"}
        }}
    })


def turn(params):
    assert params["sessionId"] == "session-one"
    if params["prompt"][0]["text"] == "stuck":
        form()
        assert read()["method"] == "session/cancel"
        assert read()["result"] == {"action": "cancel"}
        read()
    if params["prompt"][0]["text"] == "stop":
        form()
        assert read()["method"] == "session/cancel"
        assert read()["result"] == {"action": "cancel"}
        form()
        assert read()["result"] == {"action": "cancel"}
        return {"stopReason": "cancelled"}
    if params["prompt"][0]["text"] == "exit":
        sys.exit(7)
    if params["prompt"][0]["text"] == "agy":
        return agy_turn()
    if params["prompt"][0]["text"] == "agy-stop":
        return agy_stop()
    assert params["prompt"][1]["mimeType"] == "image/png"
    update("plan", entries=[
        {"content": "Read", "priority": "high", "status": "completed"},
        {"content": "Edit", "priority": "_ranked", "status": "in_progress"},
        {"content": "Skip", "priority": "low", "status": "_blocked"}])
    chunk("agent_message_chunk", "One")
    chunk("agent_message_chunk", " two")
    tool = {"title": "List files", "toolCallId": "t", "rawInput": {"command": "ls"}}
    update("tool_call", status="pending", **tool)
    send(id=42, method="session/request_permission", params={
        "sessionId": "session-one", "toolCall": tool, "options": [
            {"kind": "allow_once", "optionId": "first", "name": "First"},
            {"kind": "allow_once", "optionId": "second", "name": "Second"},
            {"kind": "reject_once", "optionId": "no", "name": "Deny"}]})
    answer = read()
    assert answer["id"] == 42
    assert answer["result"]["outcome"] == {"outcome": "selected", "optionId": "second"}
    update("tool_call_update", toolCallId="t", status="completed", rawOutput="file")
    form()
    answer = read()
    assert answer["id"] == "q"
    assert answer["result"] == {"action": "accept", "content": {"size": "s", "debug": False}}
    chunk("agent_message_chunk", "Done")
    return {"stopReason": "end_turn"}


def settings(model, effort):
    return [
        {"id": "model", "currentValue": model, "type": "select", "options": [
            {"name": "Google", "options": [
                {"name": "Gemini 4 Neon", "value": "gemini-4-neon"},
                {"name": "Gemini 4 Hydrogen", "value": "account-hydrogen"}]}]},
        {"id": "thought_level", "currentValue": effort, "options": [
            {"name": "Low", "value": "low"}, {"name": "High", "value": "high"}]}
    ]


def handle(method, p):
    if method == "initialize":
        assert p["protocolVersion"] == 1 and p["clientCapabilities"]["elicitation"]["form"] == {}
        return {"protocolVersion": 1, "agentCapabilities": {
            "loadSession": True, "sessionCapabilities": {"resume": {}},
            "promptCapabilities": {"image": True}}}
    if method in ("session/new", "session/resume", "session/load"):
        assert os.path.samefile(os.getcwd(), p["cwd"]) and p["mcpServers"] == []
        if method != "session/new":
            assert p["sessionId"] == "session-one"
        if method == "session/load" and os.path.isfile("agy-history"):
            agy_history()
            return {}
        if method == "session/load":
            chunk("user_message_chunk", "Hi")
            update("plan", entries=[{"content": "Old", "priority": "low", "status": "pending"}])
            chunk("agent_message_chunk", "Wel")
            chunk("agent_message_chunk", "come")
            return {}
        if os.path.isfile("commands"):
            update("available_commands_update", availableCommands=[
                {"name": "memory", "description": "Manage memory", "input": {"hint": "show | add"}},
                {"description": "Unnamed"},
                {"name": "about", "description": "Version info"}])
        if sys.argv[1:] == ["serve"]:
            return {"sessionId": "session-one"}
        if os.path.isfile("unavailable"):
            return {"sessionId": "session-one", "configOptions": [
                {"id": "model", "currentValue": "other", "type": "select", "options": [
                    {"name": "Other", "value": "other"}]}]}
        return {"sessionId": "session-one", "configOptions": settings("gemini-4-neon", "high")}
    if method == "session/set_config_option":
        if p["configId"] == "model":
            assert p["value"] == "account-hydrogen"
            return {"configOptions": settings("account-hydrogen", "high")}
        assert p["configId"] == "thought_level" and p["value"] in ("low", "high")
        return {"configOptions": settings("account-hydrogen", p["value"])}
    if method == "session/set_mode":
        assert p["modeId"] in ("default", "accept-edits", "plan")
        return {}
    if method == "session/prompt":
        return turn(p)
    raise AssertionError(method)


if sys.argv[1:] == ["--version"]:
    print("1.5.5")
    sys.exit(0)

if sys.argv[1:] == ["usage", "--json"]:
    groups = [
        {"buckets": [
            {"id": "3p-weekly", "window": "weekly", "remaining_fraction": 1},
            {"id": "3p-5h", "window": "5h", "remaining_fraction": 0},
        ]},
        {"buckets": [
            {"id": "gemini-weekly", "window": "weekly", "remaining_fraction": 0.5},
            {"id": "gemini-5h", "window": "5h", "remaining_fraction": 0.75, "reset_time": "2030-01-01T00:00:00Z"},
        ]},
    ]
    print(json.dumps({"command": {"data": {"groups": groups}}}))
    sys.exit(0)

if sys.argv[1:] == ["models"]:
    for level in ("High", "XHigh", "Medium", "Low"):
        print(f"gemini-4-hydrogen-{level.lower()}\tGemini 4 Hydrogen ({level})")
    print("gemini-4-carbon\tGemini 4 Carbon")
    print("future\tFuture model")
    sys.exit(0)

assert sys.argv[1:] in (["acp"], ["serve"])
for line in sys.stdin:
    frame = json.loads(line)
    send(id=frame["id"], result=handle(frame["method"], frame["params"]))
