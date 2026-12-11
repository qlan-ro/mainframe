use super::*;

/// The frame's layout, and what does not fit its two-byte fields.
#[test]
fn a_batch_is_framed_as_the_golden_bytes_or_refused() {
    let golden = include_str!("../../mainframe-types/tests/fixtures/acp/binary-frame.golden.hex");
    let golden: Vec<u8> = golden
        .split_whitespace()
        .map(|byte| u8::from_str_radix(byte, 16).unwrap())
        .collect();
    let batch = BatchFrame {
        count: 3,
        bytes: vec![0x78, 0x01, 0xAA, 0xBB],
    };
    let number = id_text(&RequestId::Number(17));
    assert_eq!(encode_frame(&number, 1, 4, &batch), Some(golden));
    let text = encode_frame(&id_text(&RequestId::String("abc".into())), 1, 4, &batch).unwrap();
    assert_eq!(text[8..13], *b"\x00\x03abc", "a string id is its own text");
    let long = "x".repeat(70_000);
    for (case, id, index) in [("index", "17", 70_000), ("id length", &long, 0)] {
        assert_eq!(encode_frame(id, index, 70, &batch), None, "{case}");
    }
}
