use mainframe_types::chat::MessageContent;
use mainframe_types::content::LeafContent;
use mainframe_types::display::DisplayContent;
use mainframe_types::project_bots::{TurnInstructions, prepend_instructions};

use super::convert_user_content;
use crate::decoders::MainframeDecoders;

#[test]
fn a_bots_instructions_block_is_left_out_of_the_users_message() {
    let block = TurnInstructions {
        bot_name: "Finch".into(),
        project: "Use British English.".into(),
        bot: "Review designs.".into(),
        personal: None,
    }
    .render()
    .unwrap();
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
