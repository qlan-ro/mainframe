use super::*;

fn project(fixture: &Fixture, file: &str) -> String {
    let root = std::fs::canonicalize(fixture.root.path()).unwrap();
    root.join(file).display().to_string()
}
fn pick(value: &Value, keys: &[&str]) -> Value {
    keys.iter()
        .map(|k| value.get(*k).cloned().unwrap_or_default())
        .collect()
}
fn choose(gate: &Value, option: &str) -> ControlResponse {
    let behavior = if option == "allow" { "allow" } else { "deny" };
    serde_json::from_value(
        json!({"requestId":gate["requestId"],"toolUseId":gate["toolUseId"],
        "behavior":behavior,"updatedInput":{"acpOptionId":option}}),
    )
    .unwrap()
}

struct Turn {
    s: Arc<dyn AdapterSession>,
    rx: UnboundedReceiver<Value>,
}
impl Turn {
    async fn start(fixture: &Fixture, prompt: &str) -> Self {
        let s = fixture.session(false);
        let rx = start(s.as_ref()).await;
        s.send_message(prompt.into(), vec![], None).await.unwrap();
        Self { s, rx }
    }
    async fn next(&mut self) -> Value {
        event(&mut self.rx).await
    }
    async fn row(&mut self, name: &str, input: Value) -> Value {
        let row = self.next().await;
        assert_eq!(
            pick(&row, &["type", "name", "input"]),
            json!(["tool_use", name, input])
        );
        row
    }
    async fn ask(&mut self, row: &Value, option: &str) {
        let gate = self.next().await;
        assert_eq!(
            pick(&gate, &["toolName", "toolUseId", "input"]),
            pick(row, &["name", "id", "input"])
        );
        let options: Vec<_> = gate["options"]
            .as_array()
            .unwrap()
            .iter()
            .map(|o| &o["optionId"])
            .collect();
        assert_eq!(options, [&json!("allow"), &json!("deny")]);
        self.s
            .respond_to_permission(choose(&gate, option))
            .await
            .unwrap();
    }
    async fn result(&mut self, row: &Value) -> Value {
        let result = self.next().await;
        assert_eq!(result["toolUseId"], row["id"], "{result}");
        result
    }
}

#[tokio::test]
async fn google_tools_use_the_shared_cards_and_keep_each_outcome() {
    let fixture = Fixture::new();
    let notes = project(&fixture, "notes.txt");
    let mut t = Turn::start(&fixture, "agy").await;
    let command = json!({"command":"echo probe-output && ls","description":"Run echo and ls"});
    let shell = t.row("Bash", command).await;
    t.ask(&shell, "allow").await;
    let ran = t.result(&shell).await;
    assert_eq!(
        pick(&ran, &["content", "isError"]),
        json!(["probe-output\nnotes.txt\n", false])
    );
    let read = t.row("Read", json!({"file_path":notes})).await;
    assert_eq!(
        t.result(&read).await["content"],
        "1\tapple banana cherry\n2\tsecond line"
    );
    let web = t
        .row("WebSearch", json!({"query":"agent client protocol"}))
        .await;
    let mcp = t
        .row("mcp__fruitbox__lookup_fruit", json!({"name":"kiwi"}))
        .await;
    assert_eq!(t.result(&mcp).await["content"], "kiwi is green");
    assert_eq!(t.result(&web).await["isError"], false);
    file_changes(&mut t, &fixture).await;
    refusal_failure_and_late_arguments(&mut t).await;
    assert_eq!(t.next().await["partial"], "Done");
    assert_eq!(t.next().await["text"], "Done");
    assert_eq!(t.next().await, "success");
    t.s.kill().await.unwrap();
}

async fn file_changes(t: &mut Turn, fixture: &Fixture) {
    let notes = project(fixture, "notes.txt");
    let replace = json!({"file_path":notes,"old_string":"apple banana cherry","new_string":"pear banana cherry"});
    let edit = t.row("Edit", replace).await;
    t.ask(&edit, "allow").await;
    let edited = t.result(&edit).await;
    let hunk = json!([{"oldStart":1,"oldLines":2,"newStart":1,"newLines":2,
        "lines":["-apple banana cherry","+pear banana cherry"," second line"]}]);
    let before = "apple banana cherry\nsecond line\n";
    assert_eq!(
        pick(&edited, &["structuredPatch", "content", "originalFile"]),
        json!([hunk, "", before])
    );
    let file = json!({"file_path":project(fixture, "hello.txt"),"content":"hello probe\n"});
    let write = t.row("Write", file).await;
    let created = t.result(&write).await;
    let added =
        json!([{"oldStart":0,"oldLines":0,"newStart":1,"newLines":1,"lines":["+hello probe"]}]);
    assert_eq!(
        pick(&created, &["structuredPatch", "originalFile"]),
        json!([added, null])
    );
}

async fn refusal_failure_and_late_arguments(t: &mut Turn) {
    let touch = t
        .row(
            "Bash",
            json!({"command":"touch denied.txt","description":"Create denied.txt"}),
        )
        .await;
    t.ask(&touch, "deny").await;
    assert_eq!(
        pick(&t.result(&touch).await, &["denied", "isError"]),
        json!([true, true])
    );
    let missing = t
        .row(
            "Bash",
            json!({"command":"ls missing","description":"List missing"}),
        )
        .await;
    let failed = t.result(&missing).await;
    let exit = "Exit code 1\nls: missing: No such file or directory\n";
    assert_eq!(
        pick(&failed, &["content", "isError", "denied"]),
        json!([exit, true, null])
    );
    let late = t.row("Find files", json!({"pattern":"*.py"})).await;
    assert_eq!(t.result(&late).await["content"], "src/main.py");
}

#[tokio::test]
async fn a_command_the_user_stops_ends_interrupted() {
    let fixture = Fixture::new();
    let mut t = Turn::start(&fixture, "agy-stop").await;
    let row = t
        .row(
            "Bash",
            json!({"command":"sleep 25 && echo late","description":"Wait"}),
        )
        .await;
    t.s.interrupt().await.unwrap();
    let stopped = t.result(&row).await;
    assert_eq!(
        pick(&stopped, &["interrupted", "denied"]),
        json!([true, null])
    );
    assert_eq!(t.next().await, "interrupted");
    t.s.kill().await.unwrap();
}

#[tokio::test]
async fn reloaded_google_history_draws_the_same_cards() {
    let fixture = Fixture::new();
    std::fs::write(fixture.root.path().join("agy-history"), "").unwrap();
    let history = fixture.session(true).load_history().await.unwrap();
    let blocks: Vec<Value> = history
        .iter()
        .map(|m| json!(m.content)[0].clone())
        .collect();
    let kinds: Vec<_> = history.iter().map(|m| m.r#type).collect();
    use ChatMessageType::{Assistant, ToolResult, User};
    let expected = [
        User, Assistant, ToolResult, Assistant, ToolResult, Assistant, ToolResult, Assistant,
    ];
    assert_eq!(kinds, expected);
    assert_eq!(
        json!([blocks[1]["name"], blocks[2]["content"]]),
        json!(["Bash", "probe-output\n"])
    );
    let edits = json!([{"old_string":"Fruit demo","new_string":"Fruit sample"},
        {"old_string":"fictional","new_string":"synthetic"}]);
    assert_eq!(
        json!([blocks[3]["name"], blocks[3]["input"]["edits"]]),
        json!(["Edit", edits])
    );
    let hunks: Vec<_> = blocks[4]["structuredPatch"]
        .as_array()
        .unwrap()
        .iter()
        .map(|h| pick(h, &["oldStart", "oldLines"]))
        .collect();
    assert_eq!(hunks, [json!([1, 4]), json!([9, 4])]);
    // Only the live session saw the refusal; history reads it as the failure the agent reported.
    assert_eq!(
        pick(&blocks[6], &["isError", "denied"]),
        json!([true, null])
    );
    assert_eq!(blocks[7]["text"], "Done");
}
