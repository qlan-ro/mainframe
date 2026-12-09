use super::*;

#[test]
fn paragraph_break_is_zero_when_incoming_already_starts_with_a_blank_line() {
    assert_eq!(paragraph_break("first", "\n\nsecond"), 0);
}

#[test]
fn paragraph_break_never_goes_negative_with_excess_newlines() {
    assert_eq!(paragraph_break("first\n\n\n", "second"), 0);
    assert_eq!(paragraph_break("first", "\n\n\nsecond"), 0);
}

#[test]
fn paragraph_break_splits_two_between_tail_and_incoming() {
    // One newline already on each side is enough — no `\n` needs adding.
    assert_eq!(paragraph_break("first\n", "\nsecond"), 0);
}
