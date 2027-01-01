"""xAI's Grok CLI over ACP, with the frames the unified 2.0 CLI sends, over a synthetic project.

`state.json` beside it picks the account and version; `calls.json` keeps what the client set."""
import json
import os
import sys
import time

HOME = os.path.dirname(os.path.abspath(sys.argv[0]))
SESSION = "grok-session"
# A person's Claude settings can start Grok in its Auto mode, which only this turns off.
AUTO = os.environ.get("GROK_AUTO_PERMISSION_MODE") != "0"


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


def replay(at, name, /, **fields):
    note("session/update", update={"sessionUpdate": name, **fields},
         _meta={"isReplay": True, "agentTimestampMs": at})


def event(name, /, **fields):
    note("_x.ai/session_notification", update={"sessionUpdate": name, **fields})


def chunk(kind, text, **fields):
    update(kind, content={"type": "text", "text": text}, **fields)


def put(method, **params):
    """Ids start at 0, as Grok's do."""
    put.last += 1
    send(id=put.last, method=method, params={"sessionId": SESSION, **params})
    return put.last


put.last = -1


def answered(request):
    answer = read()
    assert answer["id"] == request, answer
    return answer["result"]


def ask(method, **params):
    return answered(put(method, **params))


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

    def permission(self, always="always-allow", asking=SESSION, session=None):
        if AUTO:
            return {"outcome": {"optionId": "allow-once"}}
        return answered(self.request(always, asking, session))

    def request(self, always="always-allow", asking=SESSION, session=None):
        tool = {"toolCallId": self.id, "kind": self.kind, "title": self.title, "rawInput": self.raw,
                "_meta": {**self.meta, "x.ai/requestingSessionId": asking}}
        if self.meta["x.ai/tool"]["name"] == "spawn_subagent":
            del tool["rawInput"]
        return put("session/request_permission", sessionId=session or asking, toolCall=tool, options=[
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


EFFORTS = ["low", "medium", "high", "max"]
MODELS = [
    {"modelId": "default", "name": "Auto"},
    {"modelId": "grok-5-beta", "name": "Grok 5 Beta", "_meta": {
        "totalContextTokens": 256000, "reasoningEfforts": [
            {"id": e, "value": e, "label": e, "default": e == "medium"} for e in reversed(EFFORTS)]}},
    {"modelId": "plain", "name": "Plain", "_meta": {"totalContextTokens": 100000}},
    {"modelId": "grok-4.7", "name": "Grok 4.7", "_meta": {"totalContextTokens": 200000, "reasoningEfforts": ["low", "high"]}}]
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
            replay(1798800000000, "user_message_chunk", content={"type": "text", "text": "Hi"})
            replay(1798800060000, "agent_message_chunk", content={"type": "text", "text": "Hel"})
            replay(1798800110000, "agent_message_chunk", content={"type": "text", "text": "lo"})
            chunk("user_message_chunk", "<system_notification>", _meta={"hideFromScrollback": True})
            chunk("agent_message_chunk", "The agent is done")
            command("old", "ls").done(**output("old\n"))
            replay(1798800120000, "tool_call", toolCallId="planned", title="CreatePlan", kind="think",
                   status="completed", rawInput={"name": "Plan"}, content=said("# Plan"))
            replay(1798800180000, "user_message_chunk", content={"type": "image", "mimeType": "image/png", "data": "AA=="})
        if state("commands"):
            update("available_commands_update", availableCommands=[
                {"name": name, "description": name} for name in ("compact", "always-approve")])
        return {"sessionId": SESSION, "models": models(), "configOptions": options(),
                "modes": {"currentModeId": "default"}}
    if method == "session/set_config_option":
        config[p["configId"]] = p["value"]
        if state("takenBackLate"):
            send(method="$/cancel_request", params={"requestId": "again"})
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
    if frame.get("method") == "session/cancel":
        chunk("agent_message_chunk", "Stopped")
        continue
    if "method" not in frame:
        assert frame["id"] == "again"
        if state("takenBack") or frame["result"]["outcome"] == "cancelled":
            continue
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
    reopens = frame["method"] in ("session/resume", "session/load")
    if reopens and state("takenBack"):
        reissue()
        send(method="$/cancel_request", params={"requestId": "again"})
    send(id=frame["id"], result=handle(frame["method"], frame["params"]))
    if reopens and state("reissue"):
        reissue()
    if frame["method"] == "session/prompt":
        after(frame["params"]["prompt"][0]["text"])
