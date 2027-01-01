"""What the fake Grok does in a turn, by the prompt's text. `fake_grok.py` follows it in one file."""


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
    other = Call("other", "spawn_subagent", "other", "Subagent", "Task", "Look around", {"description": "Look around"})
    assert allowed(other.permission())
    other.done(content=said("Started"))
    Call("list", "glob", "other", "List Files", "ListDir", "List `src`", {"target_directory": "src"}).done(
        content=said("- a.js"))
    Call("todo", "todo_write", "think", "Plan", "TodoWrite", "Updating plan", {"todos": [{"content": "Ship"}]}).done()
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
    answer = ask("_x.ai/exit_plan_mode", toolCallId=call.id, planContent="---\nname: Plan\nisProject: false\n---\n\n# Plan\n\n1. Ship it")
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
    call = Call("ask", "ask_user_question", "other", "Ask User", "AskUserQuestion", "Ask",
                {"questions": [{k: v for k, v in q.items() if k != "id"} for q in asked]})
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


def child_call():
    child = Call.__new__(Call)
    child.id, child.kind, child.title, child.raw = "theirs", "execute", "Execute `ls`", {"command": "ls"}
    child.meta = {"x.ai/tool": {"name": "run_terminal_command"}}
    return child


def plan_then_deaf():
    """Grok stops listening with its plan unanswered, and later asks to edit a file."""
    put("_x.ai/exit_plan_mode", toolCallId="plan-1", planContent="# Plan")
    os.close(0)
    while not os.path.exists(os.path.join(HOME, "go")):
        time.sleep(0.01)
    write("in", at("hello.txt"))[0].request()
    time.sleep(60)


def own_plan():
    """Grok plans without being asked to, then asks for a command and for its plan."""
    Call("enter", "enter_plan_mode", "other", "Enter Plan Mode", "EnterPlanMode", "Plan: Enter",
         {"target_mode_id": "plan"}).done(content=said("Planning"))
    update("current_mode_update", currentModeId="plan")
    command("look", "ls").permission()
    plan()


def turn(text):
    Call.turn = f"-{turn.count}" if turn.count else ""
    turn.count += 1
    turn.id = f"prompt-{turn.count}"
    note("_x.ai/queue/changed", entries=[], runningPromptId=turn.id)
    try:
        return run_turn(text)
    finally:
        event("turn_completed", prompt_id=turn.id, stop_reason="end_turn")
        note("_x.ai/queue/changed", entries=[])
        if text == "overlap":
            note("_x.ai/queue/changed", entries=[], runningPromptId="overlap")
            chunk("agent_message_chunk", "Right after")
            command("next", "ls").request()


def run_turn(text):
    if text == "deny":
        run = command("cmd", "ls")
        answer = run.permission()
        reason = answer.get("_meta", {}).get("followup_message")
        run.done("failed", content=said(reason or "Refused"), rawOutput={"rejected": True})
        if not reason:
            return {"stopReason": "cancelled", "_meta": {"cancellationCategory": "PermissionRejected"}}
    elif text == "background":
        event("subagent_spawned", subagent_id="child", child_session_id="child")
        chunk("agent_message_chunk", "I started an agent")
        update("agent_message_chunk", "child", content={"type": "text", "text": "not ours"})
        assert allowed(child_call().permission(asking="child"))
        note("_x.ai/session_notification", "child", update={"sessionUpdate": "subagent_spawned", "subagent_id": "deep"})
        assert allowed(child_call().permission(asking="deep"))
        note("_x.ai/session_notification", "child", update={"sessionUpdate": "subagent_finished", "subagent_id": "deep"})
        for asking, session in (("deep", None), ("stranger", None), ("stranger", SESSION), (SESSION, "stranger")):
            assert not allowed(child_call().permission(asking=asking, session=session))
    elif text in ("asks later", "promise"):
        event("subagent_spawned", subagent_id="child", child_session_id="child")
    elif text == "still asks":
        event("subagent_spawned", subagent_id="child", child_session_id="child")
        child_call().request(asking="child")
    elif text == "deaf":
        plan_then_deaf()
    elif text == "server":
        note("_x.ai/task_backgrounded", update={"task_id": "server"})
    elif text in ("overlap", "server ends"):
        pass
    elif text == "wait":
        command("cmd", "sleep 15")
        assert read()["method"] == "session/cancel"
        return {"stopReason": "cancelled"}
    else:
        {"tools": tools, "edits": edits, "plan": plan, "own plan": own_plan, "questions": questions}[text]()
    return {"stopReason": "end_turn",
            "_meta": {"promptId": turn.id, "totalTokens": 64000, "modelId": config["model"]}}


def after(text):
    """What Grok goes on with once it has answered the prompt."""
    if text == "asks later":
        assert allowed(child_call().permission(asking="child"))
    if text == "still asks":
        assert allowed(read()["result"])
    if text in ("background", "asks later", "still asks"):
        own_turn()
    elif text == "overlap":
        assert allowed(read()["result"])
        event("turn_completed", prompt_id="other", stop_reason="end_turn")
        note("_x.ai/queue/changed", entries=[])
    elif text == "promise":
        event("subagent_finished", subagent_id="child", status="completed", will_wake=True)
    elif text == "server ends":
        note("_x.ai/task_completed", update={"task_snapshot": {"task_id": "server"}, "will_wake": False})


turn.count = 0
