#!/usr/bin/python3
import json
import pathlib
import signal
import sys
import time


def emit(value):
    print(json.dumps(value), flush=True)


if "--version" in sys.argv:
    print("2.1.280 (Claude Code)")
    sys.exit(0)

root = pathlib.Path.cwd()
args = sys.argv[1:]
settings = root / "configured-model"
configured = settings.read_text().strip() if settings.exists() else None
inherited = (root / "transcript-model").read_text().strip() if "--resume" in args else configured
requested = args[args.index("--model") + 1] if "--model" in args else inherited
if requested is None:
    sys.exit(1)
aliases = {"opus": "claude-opus-5-5", "default": "claude-opus-5-5"}
model = aliases.get(requested, requested)
with (root / "launches.jsonl").open("a") as log:
    log.write(json.dumps(args) + "\n")


def clean_up(*_):
    time.sleep(0.2)
    (root / "cleaned-up").touch()
    sys.exit(0)


if (root / "slow-exit").exists() and "--no-session-persistence" not in args:
    signal.signal(signal.SIGTERM, clean_up)

question = root / "question-request"
if question.exists() and "--resume" in args and "--no-session-persistence" not in args:
    emit({
        "type": "control_request",
        "request_id": question.read_text(),
        "request": {
            "subtype": "can_use_tool",
            "tool_name": "AskUserQuestion",
            "tool_use_id": "toolu_format",
            "input": {"questions": [{"question": "Which format?", "options": [{"label": "GIF"}]}]},
        },
    })

for line in sys.stdin:
    request = json.loads(line)
    if request.get("type") == "control_response" and question.exists():
        (root / "question-reply.json").write_text(json.dumps(request["response"]))
    if request.get("type") != "control_request":
        continue
    control = request["request"]
    response = {"request_id": request["request_id"], "subtype": "success", "response": {}}
    if control["subtype"] == "get_settings":
        response["response"] = {"applied": {"model": model}}
    elif control["subtype"] == "set_model":
        selected = control["model"]
        refused = root / "refused-model"
        if selected == "rejected-model" or (refused.exists() and selected == refused.read_text()):
            response = {"request_id": request["request_id"], "subtype": "error", "error": "Model unavailable"}
        else:
            model = aliases.get(selected, selected)
    elif control["subtype"] == "apply_flag_settings":
        (root / "flag-settings.json").write_text(json.dumps(control["settings"]))
    emit({"type": "control_response", "response": response})
