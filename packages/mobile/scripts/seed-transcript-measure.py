"""Import the Phase 0 inventory text into a fresh local measurement daemon."""

import argparse
import json
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener
from uuid import uuid4

FIXTURE = Path(__file__).resolve().parents[1] / "gallery/transcript-bench/inventory-history.json"


def inventory_rows():
    for frame in json.loads(FIXTURE.read_text()):
        update = frame.get("params", {}).get("update", {})
        role = {"user_message": "user", "agent_message": "assistant"}.get(update.get("sessionUpdate"))
        if role:
            yield role, "\n".join(part["text"] for part in update["content"] if part["type"] == "text")


def write_session(project, home, rows, repeats):
    session = str(uuid4())
    directory = home / ".claude" / "projects" / str(project).replace("/", "-")
    directory.mkdir(parents=True, exist_ok=True)
    parent = None
    with (directory / f"{session}.jsonl").open("x") as output:
        for index, (role, content) in enumerate(rows * repeats, start=1):
            entry_id = str(uuid4())
            message = {"role": role, "content": content}
            if role == "assistant":
                message = {
                    "role": role, "id": f"msg_inventory_{index}", "model": "claude-opus-4-6",
                    "content": [{"type": "text", "text": content}], "stop_reason": "end_turn",
                }
            output.write(json.dumps({
                "type": role, "uuid": entry_id, "parentUuid": parent,
                "sessionId": session, "cwd": str(project), "timestamp": "2026-12-05T12:00:00Z",
                "version": "2.1.0", "isSidechain": False, "message": message,
            }) + "\n")
            parent = entry_id
    return session


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scratch", type=Path, help="isolated daemon scratch directory under /tmp")
    parser.add_argument("port", type=int)
    args = parser.parse_args()
    scratch = args.scratch.resolve(strict=True)
    if scratch.parent != Path("/tmp").resolve() or not scratch.name.startswith("mf-582-"):
        parser.error("use a dedicated /tmp/mf-582-* scratch directory")
    if not 1024 <= args.port <= 65535 or args.port == 31415:
        parser.error("choose a separate lab port")
    project = scratch / "fictional"
    project.mkdir()
    opener = build_opener(ProxyHandler({}))

    def post(path, body):
        req = Request(
            f"http://127.0.0.1:{args.port}/api/{path}", json.dumps(body).encode(),
            {"Content-Type": "application/json"},
        )
        with opener.open(req, timeout=15) as response:
            return json.load(response)["data"]

    project_id = post("projects", {"path": str(project), "name": "Inventory lab"})["id"]
    rows = list(inventory_rows())
    for name, count, repeats in [("Short control", 2, 1), ("Phase 0 inventory", len(rows), 1),
                                 ("Paging stress", len(rows), 16)]:
        session = write_session(project, scratch / "home", rows[:count], repeats)
        post(f"projects/{project_id}/external-sessions/import", {
            "sessionId": session, "adapterId": "claude", "title": name,
        })
        print(f"{name}: {count * repeats} source messages")


if __name__ == "__main__":
    main()
