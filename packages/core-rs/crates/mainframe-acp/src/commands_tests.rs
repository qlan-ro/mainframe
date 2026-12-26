use super::*;
use serde_json::json;

fn builtin(name: &str) -> CustomCommand {
    CustomCommand {
        name: name.into(),
        description: format!("builtin {name}"),
        source: "mainframe".into(),
        argument_hint: Some("additional instructions (optional)".into()),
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
        argument_hint: None,
    }
}

fn names_and_descriptions(commands: &[AvailableCommand]) -> Vec<(&str, &str)> {
    commands
        .iter()
        .map(|c| (c.name.as_str(), c.description.as_str()))
        .collect()
}

fn listed(provider: Option<&[ProviderCommand]>, skills: &[Skill]) -> Vec<AvailableCommand> {
    effective_commands(&CommandSources {
        adapter_id: "claude",
        builtins: &[builtin("launch-config")],
        provider,
        skills,
        structured_skills: false,
    })
}

#[test]
fn before_the_runtime_reports_a_catalog_skills_follow_the_built_ins_in_a_stable_order() {
    let skills = [
        skill("review", SkillScope::Plugin, Some("tools:review")),
        skill("memory", SkillScope::Project, None),
        skill("triage", SkillScope::Global, None),
        skill("triage", SkillScope::Project, None),
        skill("launch-config", SkillScope::Project, None),
    ];
    let shown = listed(None, &skills);
    assert_eq!(
        names_and_descriptions(&shown),
        [
            ("launch-config", "builtin launch-config"),
            ("memory", "Project memory"),
            ("tools:review", "Plugin review"),
            ("triage", "Project triage"),
        ]
    );
    let mut reversed = skills.to_vec();
    reversed.reverse();
    assert_eq!(listed(None, &reversed), shown, "scan order does not matter");
}

#[test]
fn the_runtime_catalog_decides_which_skills_a_prompt_can_run() {
    let catalog = [
        provider("launch-config"),
        provider("memory"),
        provider("memory"),
        provider("compact"),
    ];
    let skills = [
        skill("memory", SkillScope::Project, None),
        skill("triage", SkillScope::Global, None),
    ];
    assert_eq!(
        names_and_descriptions(&listed(Some(&catalog), &skills)),
        [
            ("launch-config", "builtin launch-config"),
            ("memory", "Project memory"),
            ("compact", "provider compact"),
        ],
        "a built-in wins its name, a skill the runtime lists keeps its label, one it lacks is gone"
    );
    assert_eq!(
        names_and_descriptions(&listed(Some(&[]), &skills)),
        [("launch-config", "builtin launch-config")],
        "an empty catalog runs no skill"
    );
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
        provider: Some(&provider),
        skills: &[],
        structured_skills: false,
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
        provider: Some(&[
            hinted,
            provider("plain"),
            provider("review"),
            provider("ship"),
        ]),
        skills: &[
            skill("review", SkillScope::Global, None),
            Skill {
                argument_hint: Some("[branch]".into()),
                ..skill("ship", SkillScope::Global, None)
            },
        ],
        structured_skills: false,
    });
    let wire = serde_json::to_value(&listed).unwrap();
    assert_eq!(
        wire,
        json!([
            { "type": "command", "name": "launch-config", "description": "builtin launch-config",
              "input": { "type": "text", "hint": "additional instructions (optional)" },
              "_meta": { "_mainframe.dev": {
                  "source": "mainframe", "argumentHint": "additional instructions (optional)"
              } } },
            { "type": "command", "name": "web", "description": "provider web",
              "input": { "type": "text", "hint": "query" },
              "_meta": { "_mainframe.dev": {
                  "source": "provider", "adapterId": "agy", "argumentHint": "query"
              } } },
            { "type": "command", "name": "plain", "description": "provider plain",
              "_meta": { "_mainframe.dev": { "source": "provider", "adapterId": "agy" } } },
            { "type": "command", "name": "review", "description": "Global review",
              "input": { "type": "text", "hint": "arguments (optional)" },
              "_meta": { "_mainframe.dev": {
                  "source": "skill", "adapterId": "claude", "displayName": "review label", "scope": "global"
              } } },
            { "type": "command", "name": "ship", "description": "Global ship",
              "input": { "type": "text", "hint": "[branch]" },
              "_meta": { "_mainframe.dev": {
                  "source": "skill", "adapterId": "claude", "displayName": "ship label",
                  "argumentHint": "[branch]", "scope": "global"
              } } },
        ])
    );
}

#[test]
fn a_prompt_resolves_the_listed_entry_its_exact_name_names() {
    let codex_skill = Skill {
        adapter_id: "codex".into(),
        file_path: "/repo/.agents/skills/review/SKILL.md".into(),
        ..skill("review", SkillScope::Project, None)
    };
    let catalog = |structured_skills| {
        effective_catalog(&CommandSources {
            adapter_id: "codex",
            builtins: &[builtin("launch-config")],
            provider: None,
            skills: &[
                codex_skill.clone(),
                skill("launch-config", SkillScope::Project, None),
            ],
            structured_skills,
        })
    };
    let target =
        |catalog: &[CatalogEntry], name: &str| resolve(catalog, name).map(|e| e.target.clone());
    let structured = catalog(true);
    assert_eq!(
        target(&structured, "launch-config"),
        Some(CommandTarget::Builtin)
    );
    assert_eq!(
        target(&structured, "review"),
        Some(CommandTarget::Skill(SkillInvocation {
            name: "review".into(),
            path: "/repo/.agents/skills/review/SKILL.md".into(),
        }))
    );
    for unlisted in ["revie", "reviewx", "Review"] {
        assert_eq!(target(&structured, unlisted), None, "{unlisted}");
    }
    assert_eq!(target(&catalog(false), "review"), Some(CommandTarget::Text));
}
