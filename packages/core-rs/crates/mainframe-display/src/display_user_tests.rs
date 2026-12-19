use mainframe_types::chat::MessageContent;
use mainframe_types::content::LeafContent;
use mainframe_types::display::DisplayContent;
use mainframe_types::project_bots::{TurnInstructions, prepend_instructions};
use mainframe_types::turn_context::{TurnContext, turn_preamble};

use super::convert_user_content;
use crate::decoders::MainframeDecoders;

#[test]
fn the_bot_and_private_context_blocks_are_left_out_of_the_users_message() {
    let bot = TurnInstructions {
        bot_name: "Finch".into(),
        project: "Use British English.".into(),
        bot: "Review designs.".into(),
        personal: None,
        consult: false,
        knowledge: Vec::new(),
        shared: false,
        skills: Vec::new(),
    };
    let context = TurnContext {
        global_memory: Some("I prefer short answers.".into()),
        ..TurnContext::default()
    };
    let block = turn_preamble(Some(bot), Some(&context)).unwrap();
    assert!(block.contains("I prefer short answers."));
    let sent = prepend_instructions(&block, "check this <attached_file_path name=\"foo.ts\"/>");
    let content = [MessageContent::Leaf(LeafContent::Text {
        text: sent,
        parent_tool_use_id: None,
    })];

    let (display, metadata) = convert_user_content(&content, &MainframeDecoders);

    let texts: Vec<_> = display
        .iter()
        .map(|item| match item {
            DisplayContent::Leaf(LeafContent::Text { text, .. }) => text.as_str(),
            other => panic!("unexpected {other:?}"),
        })
        .collect();
    assert_eq!(texts, ["check this"]);
    assert_eq!(metadata["attachedFiles"][0]["name"], "foo.ts");
}
