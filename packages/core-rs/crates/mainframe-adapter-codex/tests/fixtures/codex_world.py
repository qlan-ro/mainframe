"""What a real Codex CLI talks to in `only_these_tools_real.rs`, all of it invented.

serve <dir>        a model (Responses API) and Mainframe's MCP server. Writes `port`,
                   and appends each request of the model and each tool call to files.
stdio <dir> <tool> another MCP server, with one tool.
"""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(sys.argv[2])
# Lists the tools a script can call, then tries each that could act.
SCRIPT = """
const tried = {};
for (const [name, input] of Object.entries({
  mcp__mainframe__computer_act: {}, mcp__plain__plain_tool: {}, mcp__dot_ted__dotted_tool: {},
  mcp__inproject__project_tool: {},
  apply_patch: '*** Begin Patch\\n*** Add File: made.txt\\n+hi\\n*** End Patch',
})) {
  try { await tools[name](input); tried[name] = 'ran'; } catch (error) { tried[name] = String(error); }
}
text(JSON.stringify({ all: ALL_TOOLS.map((tool) => tool.name), tried }));
"""


def note(name, value):
    with open(ROOT / name, "a") as file:
        file.write(json.dumps(value) + "\n")


def tool(name, reads):
    schema = {"type": "object", "properties": {}}
    hints = {"readOnlyHint": reads, "destructiveHint": not reads}
    return {"name": name, "description": name, "inputSchema": schema, "annotations": hints}


def mcp(message, tools):
    method, params = message["method"], message.get("params", {})
    result = {}
    if method == "initialize":
        info = {"name": "invented", "version": "1"}
        result = {"protocolVersion": params["protocolVersion"], "capabilities": {"tools": {}}, "serverInfo": info}
    elif method == "tools/list":
        result = {"tools": tools}
    elif method == "tools/call":
        note("calls", params["name"])
        result = {"content": [{"type": "text", "text": "done"}], "isError": False}
    return {"jsonrpc": "2.0", "id": message["id"], "result": result}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def answer(self, kind, text):
        self.send_response(200 if text else 202)
        self.send_header("content-type", kind)
        self.send_header("content-length", str(len(text.encode())))
        self.end_headers()
        self.wfile.write(text.encode())

    def do_GET(self):
        self.send_error(405)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        if self.path == "/mcp":
            ours = [tool("computer_observe", True), tool("computer_act", False)]
            return self.answer("application/json", json.dumps(mcp(body, ours)) if "id" in body else "")
        note("model", body)
        ran = body["input"][-1]["type"] == "custom_tool_call_output"
        said = {"type": "message", "role": "assistant", "id": "m", "content": [{"type": "output_text", "text": "Done."}]}
        call = {"type": "custom_tool_call", "id": "c", "call_id": "c", "name": "exec", "namespace": "functions"}
        usage = {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}
        events = [
            {"type": "response.created", "response": {"id": "r"}},
            {"type": "response.output_item.done", "output_index": 0, "item": said if ran else {**call, "input": SCRIPT}},
            {"type": "response.completed", "response": {"id": "r", "usage": usage}},
        ]
        self.answer("text/event-stream", "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events))


if sys.argv[1] == "stdio":
    for line in sys.stdin:
        message = json.loads(line)
        if "id" in message:
            print(json.dumps(mcp(message, [tool(sys.argv[3], False)])), flush=True)
else:
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    (ROOT / "port.new").write_text(str(server.server_port))
    (ROOT / "port.new").rename(ROOT / "port")
    server.serve_forever()
