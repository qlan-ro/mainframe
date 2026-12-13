use super::*;
use serde_json::json;

fn builtin(name: &str) -> CustomCommand {
    CustomCommand {
        name: name.into(),
        description: format!("builtin {name}"),
        source: "mainframe".into(),
        prompt_template: Some("template".into()),
    }
}

fn provider(name: &str) -> ProviderCommand {
    ProviderCommand {
        name: name.into(),
        description: format!("provider {name}"),
        hint: None,
    }
}

fn skill(name: &str, scope: SkillScope, invocation: Option<&str>) -> Skill {
    Skill {
        id: format!("{scope:?}:{name}"),
        adapter_id: "claude".into(),
        name: name.into(),
        display_name: format!("{name} label"),
        description: format!("{scope:?} {name}"),
        scope,
        plugin_name: None,
        file_path: String::new(),
        content: String::new(),
        invocation_name: invocation.map(str::to_owned),
    }
}

fn names_and_descriptions(commands: &[AvailableCommand]) -> Vec<(&str, &str)> {
    commands
        .iter()
        .map(|c| (c.name.as_str(), c.description.as_str()))
        .collect()
}

#[test]
fn a_name_goes_to_the_first_source_that_has_it_in_a_stable_order() {
    let builtins = [builtin("launch-config")];
    let provider = [
        provider("launch-config"),
        provider("memory"),
        provider("memory"),
    ];
    let skills = [
        skill("review", SkillScope::Plugin, Some("tools:review")),
        skill("memory", SkillScope::Project, None),
        skill("triage", SkillScope::Global, None),
        skill("triage", SkillScope::Project, None),
        skill("launch-config", SkillScope::Project, None),
    ];
    let sources = |skills: &[Skill]| -> Vec<AvailableCommand> {
        effective_commands(&CommandSources {
            adapter_id: "claude",
            builtins: &builtins,
            provider: &provider,
            skills,
        })
    };
    let listed = sources(&skills);
    assert_eq!(
        names_and_descriptions(&listed),
        [
            ("launch-config", "builtin launch-config"),
            ("memory", "provider memory"),
            ("tools:review", "Plugin review"),
            ("triage", "Project triage"),
        ]
    );
    let mut reversed = skills.to_vec();
    reversed.reverse();
    assert_eq!(sources(&reversed), listed, "scan order does not matter");
}

#[test]
fn names_a_prompt_could_not_invoke_are_left_out() {
    let provider = [
        provider(""),
        provider("two words"),
        provider("a/b"),
        provider("ok"),
    ];
    let listed = effective_commands(&CommandSources {
        adapter_id: "agy",
        builtins: &[],
        provider: &provider,
        skills: &[],
    });
    assert_eq!(names_and_descriptions(&listed), [("ok", "provider ok")]);
}

#[test]
fn each_entry_says_where_it_comes_from_and_takes_text_input() {
    let hinted = ProviderCommand {
        hint: Some("query".into()),
        ..provider("web")
    };
    let listed = effective_commands(&CommandSources {
        adapter_id: "agy",
        builtins: &[builtin("launch-config")],
        provider: &[hinted, provider("plain")],
        skills: &[skill("review", SkillScope::Global, None)],
    });
    let wire = serde_json::to_value(&listed).unwrap();
    assert_eq!(
        wire,
        json!([
            { "type": "command", "name": "launch-config", "description": "builtin launch-config",
              "input": { "type": "text", "hint": "additional instructions (optional)" },
              "_meta": { "_mainframe.dev": { "source": "mainframe" } } },
            { "type": "command", "name": "web", "description": "provider web",
              "input": { "type": "text", "hint": "query" },
              "_meta": { "_mainframe.dev": { "source": "provider", "adapterId": "agy" } } },
            { "type": "command", "name": "plain", "description": "provider plain",
              "_meta": { "_mainframe.dev": { "source": "provider", "adapterId": "agy" } } },
            { "type": "command", "name": "review", "description": "Global review",
              "input": { "type": "text", "hint": "arguments (optional)" },
              "_meta": { "_mainframe.dev": {
                  "source": "skill", "adapterId": "claude", "displayName": "review label", "scope": "global"
              } } },
        ])
    );
}
