//! A specialist's skills come from its provider's list for the project's
//! directory. Its turns, consults included, name them and nothing more.

use serde_json::{Value, json};

use super::Bots;
use crate::chat_test_support::StubAdapter;

const PRIVATE: [&str; 2] = ["/private/skills", "Private skill body"];

fn names(value: &Value) -> Vec<&str> {
    let list = value.as_array().unwrap();
    list.iter()
        .map(|skill| skill["name"].as_str().unwrap())
        .collect()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_specialist_keeps_listed_skills_and_each_turn_names_only_them() {
    let adapter = StubAdapter::live("claude").with_skills(&["design-review", "figma:inspect"]);
    let shelf = adapter.skills.clone().unwrap();
    let bots = Bots::with_adapter("bots-skills", adapter).await;
    let route = format!("GET {}/skills?adapterId=claude", bots.base);
    let listed = bots.client.data(&route, "").await;
    assert_eq!(names(&listed), ["design-review", "figma:inspect"]);
    let path = bots
        .client
        .ctx
        .require_project(&bots.project)
        .await
        .unwrap()
        .path;
    assert_eq!(*shelf.listed_at.lock().unwrap(), [path]);
    let body = json!({ "name": "Finch", "instructions": "Review designs.", "adapterId": "claude",
        "skills": [" figma:inspect ", "figma:inspect", "", "design-review"] });
    let finch = bots.client.data(&format!("POST {}", bots.base), body).await;
    assert_eq!(finch["skills"], json!(["figma:inspect", "design-review"]));

    let finch = finch["id"].as_str().unwrap();
    let direct = bots.open(finch).await;
    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(&direct, "Hi", None, None)
        .await
        .unwrap();
    let home = bots.home().await;
    let consult = bots
        .consult(finch, &home, "r1", "Is the grid right?")
        .await
        .1;
    let consult = consult["data"]["chatId"].as_str().unwrap();
    for chat in [direct.as_str(), consult] {
        let [sent] = bots.sent_to(chat).try_into().unwrap();
        let skills = "Skills to use when they help:\n- figma:inspect\n- design-review\n";
        assert!(sent.contains(skills), "{sent}");
        assert!(PRIVATE.iter().all(|text| !sent.contains(text)), "{sent}");
    }
    manager
        .send_message(&home, "Plan", None, None)
        .await
        .unwrap();
    let [coordinator] = bots.sent_to(&home).try_into().unwrap();
    assert!(!coordinator.contains("Skills to use"), "{coordinator}");
}

#[tokio::test]
async fn a_bot_naming_a_skill_its_provider_lacks_is_refused_and_not_created() {
    let adapter = StubAdapter::live("claude").with_skills(&["design-review"]);
    let bots = Bots::with_adapter("bots-skills-refused", adapter).await;
    let listed = bots
        .client
        .data(&format!("GET {}/skills?adapterId=claude", bots.base), "")
        .await;
    assert!(
        PRIVATE
            .iter()
            .all(|text| !listed.to_string().contains(text)),
        "{listed}"
    );
    let create = format!("POST {}", bots.base);
    let skills = |list: Value| json!({ "name": "Finch", "instructions": "", "adapterId": "claude", "skills": list });
    let too_many: Vec<String> = (0..33).map(|n| format!("s{n}")).collect();
    bots.client
        .assert_refused(
            400,
            &format!(
                "{create} | {} | Not available for this provider in this project: ghost, old. Remove them and try again.
                 {create} | {} | A skill name is one line of up to 128 characters
                 {create} | {} | A bot can use at most 32 skills
                 GET {}/skills?adapterId=nope | | Unknown provider: nope",
                skills(json!(["ghost", "design-review", "old"])),
                skills(json!(["two\nlines"])),
                skills(json!(too_many)),
                bots.base,
            ),
        )
        .await;
    assert_eq!(bots.directory().await["bots"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn a_provider_without_skills_lists_none_and_accepts_only_none() {
    let bots = Bots::start("bots-no-skills").await;
    let listed = bots
        .client
        .data(&format!("GET {}/skills?adapterId=claude", bots.base), "")
        .await;
    assert_eq!(listed, json!([]));
    let body =
        json!({ "name": "Finch", "instructions": "", "adapterId": "claude", "skills": ["x"] });
    let error = "Not available for this provider in this project: x. Remove them and try again.";
    bots.client
        .assert_refused(400, &format!("POST {} | {body} | {error}", bots.base))
        .await;
}
