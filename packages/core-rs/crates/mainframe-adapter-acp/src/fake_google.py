"""Google Antigravity's tool frames, as CLI 1.5.31 sent them over a synthetic project."""


def agy_frame(frame, call_id, name, args, title, status, **more):
    call("session/update", update={"sessionUpdate": frame, "toolCallId": call_id, "name": name, "args": args,
                                   "rawInput": args, "title": title, "status": status, **more})


def agy_ask(call_id, name, args, title, **more):
    """The call turns `pending`, asks, then runs; returns the option the client chose."""
    agy_frame("tool_call_update", call_id, name, args, title, "pending", **more)
    tool = {"sessionUpdate": "tool_call", "toolCallId": call_id, "name": name, "args": args,
            "rawInput": args, "title": title, "status": "pending", **more}
    send(id=f"{call_id}-ask", method="session/request_permission", params={
        "sessionId": "session-one", "toolCall": tool, "options": [
            {"optionId": "allow", "name": "Allow", "kind": "allow_once"},
            {"optionId": "deny", "name": "Deny", "kind": "reject_once"}]})
    answer = read()
    assert answer["id"] == f"{call_id}-ask"
    agy_frame("tool_call_update", call_id, name, args, title, "in_progress", **more)
    return answer["result"]["outcome"]["optionId"]


def said(text):
    return [{"type": "content", "content": {"type": "text", "text": text}}]


def shell(command, summary):
    return {"CommandLine": command, "WaitMsBeforeAsync": 5000, "toolSummary": summary}


def exited(code, output):
    text = f"Command exited with code {code}.\n\nCommand output:\n{output}"
    return {"kind": "execute", "rawOutput": {"output": text, "exit_code": code}, "content": said(text)}


def at(path):
    return {"kind": "edit", "locations": [{"path": path}]}


def agy_turn():
    notes = os.path.join(os.getcwd(), "notes.txt")
    ls = shell("echo probe-output && ls", "Run echo and ls")
    agy_frame("tool_call", "cmd", "run_command", ls, ls["CommandLine"], "in_progress", kind="execute")
    assert agy_ask("cmd", "run_command", ls, ls["CommandLine"], kind="execute") == "allow"
    agy_frame("tool_call_update", "cmd", "run_command", ls, ls["CommandLine"], "completed",
              **exited(0, "probe-output\r\nnotes.txt\r\n"))
    path = {"Path": notes}
    agy_frame("tool_call", "read", "read_file", path, "File notes.txt", "in_progress", kind="read")
    shown = "Showing lines 1-2 of 2\n1: apple banana cherry\n2: second line"
    agy_frame("tool_call_update", "read", "read_file", path, "File notes.txt", "completed",
              kind="read", rawOutput=shown, content=said(shown))
    web = {"query": "agent client protocol"}
    agy_frame("tool_call", "web", "search_web", web, '"agent client protocol" on Web', "in_progress", kind="search")
    mcp = {"Arguments": {"name": "kiwi"}, "ServerName": "fruitbox", "ToolName": "lookup_fruit"}
    agy_frame("tool_call", "mcp", "call_mcp_tool", mcp, "MCP Tool lookup_fruit", "in_progress", kind="execute")
    agy_frame("tool_call_update", "mcp", "call_mcp_tool", mcp, "MCP Tool lookup_fruit", "completed",
              kind="execute", rawOutput="kiwi is green", content=said("kiwi is green"))
    agy_frame("tool_call_update", "web", "search_web", web, '"agent client protocol" on Web', "completed")
    edit = {"Path": notes, "Target": "apple banana cherry", "Replacement": "pear banana cherry"}
    agy_frame("tool_call", "edit", "edit_file", edit, "File notes.txt", "in_progress", **at(notes))
    assert agy_ask("edit", "edit_file", edit, "File notes.txt", **at(notes)) == "allow"
    change = {"type": "diff", "path": notes, "oldText": "apple banana cherry\nsecond line\n",
              "newText": "pear banana cherry\nsecond line\n"}
    agy_frame("tool_call_update", "edit", "edit_file", edit, "File notes.txt", "completed",
              rawOutput={}, content=[change], **at(notes))
    hello = os.path.join(os.getcwd(), "hello.txt")
    write = {"Content": "hello probe\n", "Path": hello}
    agy_frame("tool_call", "write", "write_file", write, "File hello.txt", "completed", rawOutput={},
              content=[{"type": "diff", "path": hello, "newText": "hello probe\n"}], **at(hello))
    touch = shell("touch denied.txt", "Create denied.txt")
    agy_frame("tool_call", "deny", "run_command", touch, "touch denied.txt", "in_progress", kind="execute")
    assert agy_ask("deny", "run_command", touch, "touch denied.txt", kind="execute") == "deny"
    refusal = "permission check failed: user denied permission to run command"
    agy_frame("tool_call_update", "deny", "run_command", touch, "touch denied.txt", "failed",
              kind="execute", rawOutput=refusal, content=said(refusal))
    missing = shell("ls missing", "List missing")
    agy_frame("tool_call", "fail", "run_command", missing, "ls missing", "completed",
              **exited(1, "ls: missing: No such file or directory\r\n"))
    # A peer that names its arguments after the call, then leaves them out.
    for frame in ({"sessionUpdate": "tool_call", "title": "Find files", "kind": "search", "status": "pending"},
                  {"sessionUpdate": "tool_call_update", "rawInput": {"pattern": "*.py"}},
                  {"sessionUpdate": "tool_call_update", "status": "completed", "content": said("src/main.py")}):
        call("session/update", update={"toolCallId": "late", **frame})
    chunk("agent_message_chunk", "Done")
    return {"stopReason": "end_turn"}


def agy_stop():
    wait = shell("sleep 25 && echo late", "Wait")
    agy_frame("tool_call", "sleep", "run_command", wait, "sleep 25 && echo late", "in_progress", kind="execute")
    assert read()["method"] == "session/cancel"
    update("tool_call_update", toolCallId="sleep", name="run_command", status="failed", title="sleep 25 && echo late")
    return {"stopReason": "cancelled"}


def agy_history():
    chunk("user_message_chunk", "Run it")
    ls = shell("echo probe-output", "Print")
    agy_frame("tool_call", "cmd", "run_command", ls, ls["CommandLine"], "completed", **exited(0, "probe-output\r\n"))
    readme = os.path.join(os.getcwd(), "README.md")
    edits = {"Path": readme, "Edits": [{"Target": "Fruit demo", "Replacement": "Fruit sample"},
                                       {"Target": "fictional", "Replacement": "synthetic"}]}
    middle = "".join(f"line {n}\n" for n in range(2, 12))
    change = {"type": "diff", "path": readme, "oldText": f"# Fruit demo\n{middle}A fictional list.\n",
              "newText": f"# Fruit sample\n{middle}A synthetic list.\n"}
    agy_frame("tool_call", "edit", "edit_file", edits, "File README.md", "completed",
              rawOutput={}, content=[change], **at(readme))
    touch = shell("touch denied.txt", "Create denied.txt")
    refusal = "permission check failed: user denied permission to run command"
    agy_frame("tool_call", "deny", "run_command", touch, "touch denied.txt", "failed",
              kind="execute", rawOutput=refusal, content=said(refusal))
    chunk("agent_message_chunk", "Done")
