use super::bot_exchanges::{ask, history, said, source};
use super::*;

#[tokio::test]
async fn names_each_attachment_beside_the_prompt_and_in_review() {
    let pair = Pair::start().await;
    let source = source(&pair, vec![]).await;
    let mut prompt = said("q", "user", "Like this");
    prompt.metadata = Some(
        serde_json::from_value(json!({
            "attachedFiles":[{"name":"mock.png"},{"name":"spec.pdf"}]
        }))
        .unwrap(),
    );
    history(
        &source,
        "claude",
        vec![prompt, said("a", "assistant", "Done")],
    );
    let read = source
        .data(&format!("GET {}/conversation", pair.origin), "")
        .await;
    let review = source
        .data(
            &format!("POST {}/review", pair.origin),
            &pair.check["advert"],
        )
        .await;
    let prompt = read["rows"][0]["text"].as_str().unwrap();
    assert!(prompt.contains("Like this"));
    for name in ["mock.png", "spec.pdf"] {
        assert!(prompt.contains(name), "{prompt}");
        assert!(
            review["losses"]
                .as_array()
                .unwrap()
                .contains(&json!({"kind":"attachment","name":name}))
        );
    }
}

#[tokio::test]
async fn a_followup_does_not_finish_a_stopped_bot_answer() {
    let pair = Pair::start().await;
    let source = source(&pair, vec![ask("Plan?", None, "cut")]).await;
    let mut reply = said("a", "assistant", "Half an answer");
    reply.metadata = Some(
        serde_json::from_value(json!({"transcriptPresentation":{"state":"cancelled"}})).unwrap(),
    );
    history(
        &source,
        "cut",
        vec![
            said("q", "user", "Plan?"),
            reply,
            said("q2", "user", "Again"),
            said("a2", "assistant", "Done"),
        ],
    );
    let review = source
        .data(
            &format!("POST {}/review", pair.origin),
            &pair.check["advert"],
        )
        .await;
    assert_eq!(review["losses"][0]["reason"], "unfinished");
    let read = source
        .data(&format!("GET {}/conversation", pair.origin), "")
        .await;
    assert!(
        read["rows"][1]["text"]
            .as_str()
            .unwrap()
            .contains("had not finished")
    );
}

#[tokio::test]
async fn only_files_from_the_original_bot_question_are_listed() {
    let pair = Pair::start().await;
    let source = source(&pair, vec![ask("Plan?", None, "files")]).await;
    let question = |id: &str, name: &str| {
        let mut prompt = said(id, "user", "Plan?");
        prompt.metadata = Some(
            serde_json::from_value(json!({"attachments":[{"name":name,"kind":"file"}]})).unwrap(),
        );
        prompt
    };
    history(
        &source,
        "files",
        vec![
            question("q", "map.pdf"),
            said("a", "assistant", "Yes"),
            question("q2", "private.pdf"),
        ],
    );
    let review = source
        .data(
            &format!("POST {}/review", pair.origin),
            &pair.check["advert"],
        )
        .await;
    assert_eq!(
        review["losses"],
        json!([{"kind":"attachment","name":"map.pdf"}])
    );
    let read = source
        .data(&format!("GET {}/conversation", pair.origin), "")
        .await;
    assert!(
        read["rows"][0]["text"]
            .as_str()
            .unwrap()
            .contains("map.pdf")
    );
    assert!(!read.to_string().contains("private.pdf"));
}
