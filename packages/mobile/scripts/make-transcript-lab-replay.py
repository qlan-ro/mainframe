"""Convert the fictional live fixture into a paced mock-cli stream."""

import argparse
import json
from pathlib import Path
from uuid import uuid4

FIXTURE = Path(__file__).resolve().parents[1] / "gallery/transcript-bench/inventory-live.json"


def event(direction, method, args, delay=0):
    return {"dir": direction, "method": method, "args": args, "delayMs": delay}


def replay(delay):
    text = ""
    for frame in json.loads(FIXTURE.read_text()):
        update = frame["params"]["update"]
        match update["sessionUpdate"]:
            case "user_message":
                yield event("in", "sendMessage", [update["content"][0]["text"]])
                yield event("out", "onInit", [str(uuid4())])
            case "agent_message":
                text = update["content"][0]["text"]
                yield partial(text, delay)
            case "agent_message_chunk":
                text += update["content"]["text"]
                yield partial(text, delay)
    yield event("out", "onMessage", [[{"type": "text", "text": text}], None], delay)
    yield event("out", "onResult", [{"subtype": "success", "is_error": False}])


def partial(text, delay):
    return event("out", "onMessagePartial", ["inventory-stream", [{"type": "text", "text": text}]], delay)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--delay-ms", type=int, choices=[17, 33, 100], default=33)
    args = parser.parse_args()
    for entry in replay(args.delay_ms):
        print(json.dumps(entry))
