//! `assistant` and `user` events, at the top level and under the call that
//! launched a sub-agent: which callbacks each reaches, and with what.

use super::*;

const PARENT: &str = "toolu_parent_agent";
/// The CLI's own note after a `Read` of an image. It carries `isSynthetic`,
/// not `isMeta`, and must never show as CLI feedback.
const COORDINATE_NOTE: &str = "[Image: original 1206x2622, displayed at 920x2000. Multiply coordinates by 1.31 to map to original image.]";
fn skill_load() -> (String, String) {
    let dir = crate::skills::home_dir().join(".claude/skills/brainstorming");
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("SKILL.md");
    std::fs::write(&path, "Think broadly.").unwrap();
    let raw = format!(
        "<command-name>brainstorming</command-name>\n<skill-format>true</skill-format>\nBase directory for this skill: {}\n# brainstorming\n\nThink broadly.",
        dir.display()
    );
    (
        raw,
        path.canonicalize().unwrap().to_str().unwrap().to_owned(),
    )
}

fn user(content: Value, fields: Value) -> Value {
    with(
        json!({"type": "user", "message": {"role": "user", "content": content}}),
        fields,
    )
}

fn child(event: Value) -> Value {
    with(event, json!({"parent_tool_use_id": PARENT}))
}

fn text(text: &str) -> Value {
    json!([{"type": "text", "text": text}])
}

fn tool_result(content: &str, is_error: bool) -> Value {
    json!([{"type": "tool_result", "tool_use_id": "tu_1", "content": content, "is_error": is_error}])
}

#[test]
fn top_level_user_events_reach_only_their_callbacks() {
    let unknown = "Unknown command: /inisights. Did you mean /insights?";
    let relayed = "<mainframe-task-result task=\"orchard\" chat=\"child\" status=\"completed\">Done.</mainframe-task-result>";
    let compacted = "<local-command-stdout>Compacted </local-command-stdout>";
    let quoting = format!("Explain {compacted} in the transcript.");
    let caveat = "<local-command-caveat>skill content</local-command-caveat>";
    let preamble = "This session is being continued from a previous conversation that ran out of context. Summary: ...";
    let (load, path) = skill_load();
    let plugin = crate::skills::home_dir()
        .join(".claude/plugins/cache/marketplace/work-logger/2.0.0/skills/slack-status-writer");
    std::fs::create_dir_all(&plugin).unwrap();
    std::fs::write(plugin.join("SKILL.md"), "Body.").unwrap();
    let typed_skill = format!(
        "Base directory for this skill: {}\n\n# Slack Status Writer\n\nBody.",
        plugin.display()
    );
    let plugin_path = plugin.canonicalize().unwrap().join("SKILL.md");
    let feedback = |text: &str| vec![("on_cli_message", json!(text))];
    let skill = |name: &str, path: &str, content: &str| {
        let loaded = json!({"skillName": name, "path": path, "content": content});
        let file = json!({"path": path, "displayName": name});
        vec![("on_skill_loaded", loaded), ("on_skill_file", file)]
    };
    let no_fields = json!({});
    #[rustfmt::skip]
    let cases = [
        ("feedback", text(unknown), no_fields.clone(), feedback(unknown)),
        ("null parent", text(unknown), json!({"parent_tool_use_id": null}), feedback(unknown)),
        ("transcript-only feedback", json!("Unknown skill: /unknown"), json!({"isVisibleInTranscriptOnly": true}), feedback("Unknown skill: /unknown")),
        ("meta text", text("Skill content"), json!({"isMeta": true}), vec![]),
        ("synthetic note", json!(COORDINATE_NOTE), json!({"isSynthetic": true}), vec![]),
        ("caveat", text(caveat), no_fields.clone(), vec![]),
        ("compaction preamble", json!(preamble), no_fields.clone(), vec![]),
        ("compact echo", json!(compacted), no_fields.clone(), vec![]),
        ("compact echo block", text(compacted), no_fields.clone(), vec![]),
        ("prompt quoting the echo", json!(quoting), no_fields.clone(), feedback(&quoting)),
        ("replay", text("Hello from user"), json!({"isReplay": true, "uuid": "some-uuid"}), vec![("on_queued_processed", json!("some-uuid"))]),
        ("replayed task result", json!(relayed), json!({"isReplay": true, "isSynthetic": true, "uuid": "mid-turn", "origin": {"kind": "unclassified"}}),
            vec![("on_queued_processed", json!("mid-turn"))]),
        ("tool result", tool_result("done", false), json!({"uuid": "entry-uuid"}),
            vec![("on_tool_result", json!({"id": "entry-uuid", "content": [{"type": "tool_result", "toolUseId": "tu_1", "content": "done", "isError": false}]}))]),
        ("skill load", text(&load), no_fields, skill("brainstorming", &path, "# brainstorming\n\nThink broadly.")),
        ("skill load without its tag", text(&typed_skill), json!({"isMeta": true}),
            skill("slack-status-writer", plugin_path.to_str().unwrap(), "# Slack Status Writer\n\nBody.")),
    ];
    for (case, content, fields, expected) in cases {
        assert_eq!(reached(user(content, fields)), expected, "{case}");
    }
}

#[test]
fn child_user_events_reach_only_their_parents_call() {
    let (load, path) = skill_load();
    let prompt = "Run `echo hi` via Bash and report the output.";
    let prompt_block = json!({"type": "text", "text": prompt, "parentToolUseId": PARENT});
    #[rustfmt::skip]
    let cases = [
        ("prompt", json!(prompt), prompt_block.clone()),
        ("prompt block", text(prompt), prompt_block),
        ("tool result", tool_result("hi", false),
            json!({"type": "tool_result", "toolUseId": "tu_1", "content": "hi", "isError": false, "parentToolUseId": PARENT})),
        ("skill load", text(&load),
            json!({"type": "skill_loaded", "skillName": "brainstorming", "path": &path, "content": "# brainstorming\n\nThink broadly.", "parentToolUseId": PARENT})),
    ];
    for (case, content, block) in cases {
        let expected = json!({"parent": PARENT, "blocks": [block]});
        let calls = reached(child(user(content, json!({}))));
        assert_eq!(calls, [("on_subagent_child", expected)], "{case}");
    }
    let note = user(json!(COORDINATE_NOTE), json!({"isSynthetic": true}));
    assert_eq!(reached(child(note)), []);
}

#[test]
fn assistant_events_reach_their_message_and_what_their_tools_call_for() {
    let todos = json!([
        {"content": "Write tests", "status": "in_progress", "activeForm": "Writing tests"},
        {"content": "Implement feature", "status": "pending", "activeForm": "Implementing feature"}
    ]);
    let notify = |message| tool("tu_1", "PushNotification", json!({"message": message}));
    let asked = ("on_attention_request", json!("need your input"));
    #[rustfmt::skip]
    let cases = [
        ("text", json!({"type": "text", "text": "hi"}), None),
        ("notification", notify(json!("need your input")), Some(asked.clone())),
        ("notification without text", notify(json!(42)), None),
        ("todo list", tool("tu_1", "TodoWrite", json!({"todos": todos})), Some(("on_todo_update", todos))),
        ("other tool", tool("tu_1", "Read", json!({"file_path": "/foo.ts"})), None),
        ("nameless skill", tool("tu_1", "Skill", json!({})), None),
    ];
    for (case, block, call) in cases {
        for uuid in [Value::Null, json!("entry-uuid")] {
            let event = with(assistant(json!([block])), json!({"uuid": uuid}));
            let mut expected: Vec<_> = call.clone().into_iter().collect();
            expected.push(("on_message", json!({"id": uuid, "content": [block]})));
            assert_eq!(reached(event), expected, "{case}");
        }
    }

    let blocks = json!([
        {"type": "thinking", "thinking": "subagent inner thought"},
        {"type": "text", "text": "Let me run a command."},
        notify(json!("need your input"))
    ]);
    let tagged = blocks.as_array().unwrap().iter().cloned();
    let tagged = tagged.map(|block| with(block, json!({"parentToolUseId": PARENT})));
    let under_parent = json!({"parent": PARENT, "blocks": tagged.collect::<Vec<_>>()});
    assert_eq!(
        reached(child(assistant(blocks))),
        [asked, ("on_subagent_child", under_parent)]
    );
}

/// The daemon stores the page once (todo #437), so the call keeps only its
/// title and size.
#[test]
fn an_html_render_call_drops_its_document() {
    let page = json!({"html": "<p>page</p>", "title": "Chart"});
    let call = assistant(json!([tool("tu_1", "mcp__mainframe__html_render", page)]));
    assert_eq!(
        run([call]).all("on_message")[0]["content"][0]["input"],
        json!({"title": "Chart", "htmlBytes": 11})
    );
}

#[test]
fn a_skill_name_resolves_to_the_installed_file_else_the_home_convention() {
    let project = tempfile::tempdir().unwrap();
    let installed = project.path().join(".claude/skills/pencil/SKILL.md");
    std::fs::create_dir_all(installed.parent().unwrap()).unwrap();
    std::fs::write(&installed, "\u{feff}---\nname: draw\n---\n# Pencil\nbody").unwrap();
    let in_project = |event| {
        let path = project.path().to_str().unwrap();
        let sink = RecordingSink::default();
        feed(&session_at(path, Arc::default()), &sink, event);
        sink
    };
    let nested = project
        .path()
        .join("apps/web/.claude/skills/deploy/SKILL.md");
    std::fs::create_dir_all(nested.parent().unwrap()).unwrap();
    std::fs::write(&nested, "# Deploy").unwrap();
    let installed = installed.canonicalize().unwrap();
    let nested = nested.canonicalize().unwrap();
    let missing = "__definitely-not-installed";
    let home = crate::skills::home_dir().join(".claude/skills");
    for (name, path) in [
        ("pencil", installed.clone()),
        ("apps/web:deploy", nested),
        ("draw", installed.clone()),
        (missing, home.join(missing).join("SKILL.md")),
    ] {
        let call = assistant(json!([tool("tu_1", "Skill", json!({"skill": name}))]));
        let file = json!({"path": path, "displayName": name});
        assert_eq!(in_project(call).all("on_skill_file"), [file]);
    }
    let typed = user(json!("<command-name>pencil</command-name>"), json!({}));
    let sink = in_project(child(typed));
    assert_eq!(
        sink.all("on_subagent_child"),
        [json!({"parent": PARENT, "blocks": [{
            "type": "skill_loaded", "skillName": "pencil", "path": installed,
            "content": "# Pencil\nbody", "parentToolUseId": PARENT
        }]})]
    );
    assert!(sink.all("on_skill_loaded").is_empty());
}

#[test]
fn an_artifact_publish_is_reported_for_the_session_and_its_subagents() {
    let url = "https://claude.ai/artifact/V1LAdjrXoKC7jVLpHnV1D2";
    #[rustfmt::skip]
    let cases = [
        (format!("Created a new Artifact at {url} (version 1) from the Artifact type x."), false, true),
        (format!("Updated the Artifact at {url} (Version 2, version id 1-a) with a.json"), false, true),
        (format!("Published /tmp/page.html at {url}."), false, true),
        (format!("An earlier attempt of this call already created the Artifact at {url} (version 1)"), false, true),
        (format!("Updated the Artifact at {url}"), true, false),
        (format!("Read \"x\" from {url}"), false, false),
        (format!("16 published artifacts:\n- {url}"), false, false),
        (format!("Some text\nUpdated the Artifact at {url}"), false, false),
        ("Published nothing yet".to_string(), false, false),
    ];
    for (result, is_error, published) in cases {
        let event = user(tool_result(&result, is_error), json!({}));
        for (event, carrier) in [
            (event.clone(), "on_tool_result"),
            (child(event), "on_subagent_child"),
        ] {
            let sink = run([event]);
            let expected = if published { vec![url] } else { vec![] };
            let reported = sink.all("on_artifact_published");
            assert_eq!(reported, expected, "{carrier}: {result}");
            assert_eq!(sink.all(carrier).len(), 1, "{carrier}: {result}");
        }
    }
}

#[test]
fn remote_skills_do_not_point_to_an_unrelated_local_file() {
    for name in [
        "server:lookup",
        "anthropic-skills:remote",
        "../escape:deploy",
    ] {
        let call = assistant(json!([tool("tu_1", "Skill", json!({"skill": name}))]));
        assert!(run([call]).all("on_skill_file").is_empty(), "{name}");
    }
}

#[test]
fn unresolved_skill_instructions_stay_out_of_parent_and_child_messages() {
    let root = crate::skill_path::versioned_plugin("/another-project");
    let base = format!(
        "Base directory for this skill: {}\nPrivate instructions",
        root.display()
    );
    for raw in [
        "<command-name>server:lookup</command-name>\n<skill-format>true</skill-format>\nPrivate instructions",
        base.as_str(),
    ] {
        for body in [text(raw), json!(raw)] {
            let event = user(body, json!({}));
            assert_eq!(reached(event.clone()), []);
            assert_eq!(reached(child(event)), []);
        }
    }
}

#[path = "events_tests_skills.rs"]
mod skills;
