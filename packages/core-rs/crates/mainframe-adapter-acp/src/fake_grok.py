#!/usr/bin/env python3
"""xAI's Grok CLI over ACP, with the frames the unified 2.0 CLI sends, over a synthetic project.

`state.json` beside it picks the account and version; `calls.json` keeps what the client set."""
import json
import os
import sys

HOME = os.path.dirname(os.path.abspath(sys.argv[0]))
SESSION = "grok-session"


def state(key, default=None):
    path = os.path.join(HOME, "state.json")
    return json.load(open(path)).get(key, default) if os.path.isfile(path) else default


def send(**fields):
    print(json.dumps({"jsonrpc": "2.0", **fields}), flush=True)


def read():
    return json.loads(input())


def note(method, session=SESSION, /, **params):
    send(method=method, params={"sessionId": session, **params})


def update(name, session=SESSION, /, **fields):
    note("session/update", session, update={"sessionUpdate": name, **fields})


def event(name, /, **fields):
    note("_x.ai/session_notification", update={"sessionUpdate": name, **fields})


def chunk(kind, text, **fields):
    update(kind, content={"type": "text", "text": text}, **fields)


def ask(method, **params):
    """Ids start at 0, as Grok's do."""
    ask.last += 1
    send(id=ask.last, method=method, params={"sessionId": SESSION, **params})
    answer = read()
    assert answer["id"] == ask.last, answer
    return answer["result"]


ask.last = -1


def said(text):
    return [{"type": "content", "content": {"type": "text", "text": text}}]


def at(name):
    return os.path.join(os.getcwd(), name)


class Call:
    """A call: its raw name first, then its kind and place, then how it ended."""
    turn = ""

    def __init__(self, call_id, name, kind, label, variant, title, raw, **seen):
        self.id, self.kind, self.title, self.raw = call_id + Call.turn, kind, title, {**raw, "variant": variant}
        self.meta = {"x.ai/tool": {"version": 1, "name": name, "namespace": "grok_build", "label": label}}
        update("tool_call", toolCallId=self.id, title=name, rawInput=raw, _meta=self.meta)
        update("tool_call_update", toolCallId=self.id, kind=kind, title=title, rawInput=self.raw,
               _meta=self.meta, **seen)

    def permission(self, always="always-allow", asking=SESSION):
        tool = {"toolCallId": self.id, "kind": self.kind, "title": self.title, "rawInput": self.raw,
                "_meta": {**self.meta, "x.ai/requestingSessionId": asking}}
        return ask("session/request_permission", toolCall=tool, options=[
            {"optionId": always, "name": "always allow", "kind": "allow_always"},
            {"optionId": "allow-once", "name": "allow once", "kind": "allow_once"},
            {"optionId": "reject-once", "name": "reject once", "kind": "reject_once"}])

    def done(self, status="completed", **fields):
        update("tool_call_update", toolCallId=self.id, status=status, _meta=self.meta, **fields)


def command(call_id, line):
    return Call(call_id, "run_terminal_command", "execute", "Run Command", "Bash", f"Execute `{line}`",
                {"command": line, "description": "Say it"}, content=said("Say it"))


def output(text, code=0):
    return {"rawOutput": {"type": "Bash", "output": list(text.encode()), "output_for_prompt": text,
                          "exit_code": code}, "content": said(text)}


def write(call_id, path):
    diff = {"type": "diff", "path": path, "newText": "hi\n"}
    return Call(call_id, "write", "edit", "Write", "Write", f"Write `{path}`", {"file_path": path, "content": "hi\n"},
                content=[{**diff, "oldText": ""}], locations=[{"path": path}]), {"content": [{**diff, "oldText": None}]}


def allowed(answer):
    return answer["outcome"].get("optionId") in ("allow-once", "always-allow", "allow-edits-session")


def tools():
    chunk("agent_thought_chunk", "Thinking")
    run = command("cmd", "printf 'é\\n'")
    assert allowed(run.permission())
    run.done("in_progress", **output(""))
    run.done(**output("é\n"))
    command("fail", "false").done(**output("no\n", 1))
    notes = at("notes.txt")
    shown = "1→first\n2→second\n"
    Call("read", "read_file", "read", "Read", "ReadFile", f"Read `{notes}`", {"target_file": notes},
         locations=[{"path": notes}]).done(content=said(shown), rawOutput={"type": "ReadFile"})
    edit = {"file_path": notes, "old_string": "old", "new_string": "new"}
    detail = {**edit, "old_line": 7, "new_line": 7, "line_prefix": "  ", "context_before": "", "context_after": ""}
    Call("edit", "search_replace", "edit", "Edit", "SearchReplace", f"Edit `{notes}`", edit,
         locations=[{"path": notes}]).done(
        content=[{"type": "diff", "path": notes, "oldText": "old", "newText": "new"}],
        rawOutput={"type": "SearchReplace", "EditsApplied": {**edit, "edits": {"details": [detail]}}})
    call, diff = write("write", at("hello.txt"))
    call.done(**diff)
    Call("mcp", "use_tool", "other", "Use Tool", "MCPTool", "fruit__lookup",
         {"tool_name": "fruit__lookup", "tool_input": {"name": "kiwi"}}).done(content=said("green"))
    Call("other", "spawn_subagent", "other", "Subagent", "Task", "Look around", {"description": "Look around"}).done(
        content=said("Started"))
    update("plan", entries=[{"content": "Ship", "priority": "high", "status": "in_progress"}])


def edits():
    """One edit in the project, one outside it, one command; each says what it was told."""
    for call_id, path in (("in", at("new/hello.txt")), ("out", "/grok-outside.txt")):
        call, diff = write(call_id, path)
        call.done(**diff) if allowed(call.permission("allow-edits-session")) else call.done("failed")
    run = command("cmd", "ls")
    run.done(**output("ok\n")) if allowed(run.permission()) else run.done("failed")


def plan():
    update("current_mode_update", currentModeId="plan")
    call = Call("plan-1", "exit_plan_mode", "other", "Exit Plan Mode", "ExitPlanMode", "Plan", {})
    answer = ask("_x.ai/exit_plan_mode", toolCallId=call.id, planContent="# Plan\n\n1. Ship it")
    call.done(content=said(answer["outcome"]))
    if answer["outcome"] == "approved":
        update("current_mode_update", currentModeId="default")
        edits()
    else:
        chunk("agent_message_chunk", answer["feedback"])


def questions():
    options = [{"id": "a", "label": "Small", "description": "One"}, {"id": "b", "label": "Large", "description": "Two"}]
    asked = [{"id": f"q{i}", "question": text, "multiSelect": multi, "options": options}
             for i, (text, multi) in enumerate((("Size?", False), ("Which?", True), ("Else?", False), ("Skip?", False)))]
    call = Call("ask", "ask_user_question", "other", "Ask User", "AskUserQuestion", "Ask", {"questions": asked})
    told = ask("_x.ai/ask_user_question", toolCallId=call.id, mode="default", questions=asked)
    call.done(content=said("Told"))
    chunk("agent_message_chunk", json.dumps(told))


def own_turn():
    event("subagent_finished", subagent_id="child", status="completed", will_wake=True)
    note("_x.ai/queue/changed", entries=[], runningPromptId="remote-turn-1")
    chunk("user_message_chunk", "<system_notification>", _meta={"hideFromScrollback": True})
    chunk("agent_message_chunk", "The agent is done")
    event("turn_completed", prompt_id="subagent-completed-1", stop_reason="end_turn")
    note("_x.ai/queue/changed", entries=[])


def turn(text):
    Call.turn = f"-{turn.count}" if turn.count else ""
    turn.count += 1
    if text == "deny":
        run = command("cmd", "ls")
        answer = run.permission()
        reason = answer.get("_meta", {}).get("followup_message")
        run.done("failed", content=said(reason or "Refused"), rawOutput={"rejected": True})
        if not reason:
            return {"stopReason": "cancelled", "_meta": {"cancellationCategory": "PermissionRejected"}}
    elif text == "background":
        event("subagent_spawned", subagent_id="child", child_session_id="child")
        update("agent_message_chunk", "child", content={"type": "text", "text": "not ours"})
        child = Call.__new__(Call)
        child.id, child.kind, child.title, child.raw = "theirs", "execute", "Execute `ls`", {"command": "ls"}
        child.meta = {"x.ai/tool": {"name": "run_terminal_command"}}
        assert allowed(child.permission(asking="child"))
    elif text == "wait":
        command("cmd", "sleep 15")
        assert read()["method"] == "session/cancel"
        return {"stopReason": "cancelled"}
    else:
        {"tools": tools, "edits": edits, "plan": plan, "questions": questions}[text]()
    return {"stopReason": "end_turn", "_meta": {"totalTokens": 64000, "modelId": config["model"]}}


turn.count = 0
EFFORTS = ["low", "medium", "high", "max"]
MODELS = [
    {"modelId": "default", "name": "Auto"},
    {"modelId": "grok-5-beta", "name": "Grok 5 Beta", "_meta": {
        "totalContextTokens": 256000, "reasoningEfforts": [
            {"id": e, "value": e, "label": e, "default": e == "medium"} for e in reversed(EFFORTS)]}},
    {"modelId": "grok-4.7", "name": "Grok 4.7", "_meta": {"totalContextTokens": 200000, "reasoningEfforts": ["low", "high"]}},
    {"modelId": "plain", "name": "Plain", "_meta": {"totalContextTokens": 100000}}]
config = {"model": "grok-5-beta", "reasoning_effort": "medium"}


def options():
    choices = [{"id": "model", "category": "model", "type": "select", "currentValue": config["model"],
                "options": [{"value": m["modelId"], "name": m["name"]} for m in MODELS]}]
    if config["model"] != "plain":
        choices.append({"id": "reasoning_effort", "category": "thought_level", "type": "select",
                        "currentValue": config["reasoning_effort"],
                        "options": [{"value": e, "name": e} for e in EFFORTS]})
    return choices


def models():
    return {"currentModelId": config["model"], "availableModels": MODELS}


def initialize():
    account = [] if state("signedOut") else [{"id": "cached_token"}]
    return {"protocolVersion": 1, "authMethods": [*account, {"id": "grok.com", "name": "Grok Build"}],
            "agentCapabilities": {"loadSession": True, "promptCapabilities": {"image": True},
                                  "sessionCapabilities": {"list": {}, "resume": {}, "close": {}}},
            "_meta": {"agentVersion": state("version", "2.0.31"), "modelState": models()}}


def reissue():
    """A plan nobody answered before Grok closed is asked about again, with no turn running."""
    send(id="again", method="_x.ai/exit_plan_mode", params={
        "sessionId": SESSION, "toolCallId": "plan-old", "planContent": "# Old plan"})


def handle(method, p):
    record = {"method": method, **{k: p[k] for k in ("modeId", "configId", "value", "_meta") if k in p}}
    with open(os.path.join(HOME, "calls.json"), "a") as log:
        log.write(json.dumps(record) + "\n")
    if method == "initialize":
        return initialize()
    if method in ("session/new", "session/resume", "session/load"):
        assert os.path.samefile(os.getcwd(), p["cwd"])
        if method == "session/load":
            chunk("user_message_chunk", "Hi")
            chunk("agent_message_chunk", "Hello")
            chunk("user_message_chunk", "<system_notification>", _meta={"hideFromScrollback": True})
            command("old", "ls").done(**output("old\n"))
        return {"sessionId": SESSION, "models": models(), "configOptions": options(),
                "modes": {"currentModeId": "default"}}
    if method == "session/set_config_option":
        config[p["configId"]] = p["value"]
        return {"configOptions": options()}
    if method == "session/set_mode":
        assert p["modeId"] in ("default", "plan", "ask")
        return {}
    return turn(p["prompt"][0]["text"])


if sys.argv[1:] == ["--version"]:
    print("grok 2.0.31 (c886b8920efa, public 1.0.124) [unified]")
    sys.exit(0)

assert sys.argv[1:] == ["--no-auto-update", "--permission-mode", "default", "agent", "--no-leader", "stdio"]
for request in sys.stdin:
    frame = json.loads(request)
    if "method" not in frame:
        assert frame["id"] == "again"
        note("_x.ai/queue/changed", entries=[], runningPromptId="remote-turn-2")
        chunk("agent_message_chunk", frame["result"]["outcome"])
        event("turn_completed", prompt_id="plan", stop_reason="end_turn")
        continue
    if state("signedOut") and frame["method"] != "initialize":
        send(id=frame["id"], error={"code": -32000, "message": "Authentication required"})
        continue
    if state("limit") and frame["method"] == "session/prompt":
        send(id=frame["id"], error={"code": -32003, "message": "Too many requests"})
        continue
    send(id=frame["id"], result=handle(frame["method"], frame["params"]))
    if frame["method"] in ("session/resume", "session/load") and state("reissue"):
        reissue()
    if frame["method"] == "session/prompt" and frame["params"]["prompt"][0]["text"] == "background":
        own_turn()
