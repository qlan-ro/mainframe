use super::*;

#[tokio::test]
async fn a_run_sees_a_long_answer_whole_or_hears_that_it_is_cut() {
    let desk = Desk::start("report-long").await;
    let id = desk.created().await;
    for (length, is_cut) in [(16_000, false), (16_001, true)] {
        let answer = format!("{}Z", "x".repeat(length - 1));
        desk.run(&id, answered(&answer)).await;
        desk.report().await;
        desk.run(&id, answered("Two wait for a review.")).await;
        let last = desk.last_prompt();
        assert_eq!(last.contains(&answer), !is_cut, "{length}");
        assert_eq!(last.contains("was too long and is cut"), is_cut, "{length}");
    }
}
