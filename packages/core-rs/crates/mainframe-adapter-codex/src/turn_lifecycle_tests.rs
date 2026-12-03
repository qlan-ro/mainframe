use super::*;
use crate::session_state::SubAgentCard;

fn parent_turn_with_child() -> CodexSessionState {
    let mut state = CodexSessionState {
        thread_id: Some("parent".to_string()),
        current_turn_id: Some("turn-1".to_string()),
        current_turn_plan: Some(CurrentTurnPlan {
            id: "plan-1".to_string(),
            text: "parent plan".to_string(),
        }),
        ..Default::default()
    };
    state.sub_agent_cards.insert(
        "child".to_string(),
        SubAgentCard {
            card_id: "card-1".to_string(),
            title: "child".to_string(),
            open: true,
            resolved: false,
            last_message: None,
        },
    );
    state
}

fn delta(thread: &str, turn: &str, item: &str, text: &str) -> PlanDeltaParams {
    PlanDeltaParams {
        thread_id: Some(thread.to_string()),
        turn_id: Some(turn.to_string()),
        item_id: item.to_string(),
        delta: text.to_string(),
    }
}

#[test]
fn plan_deltas_from_a_child_or_another_turn_keep_the_parent_plan() {
    let mut state = parent_turn_with_child();

    handle_plan_delta(
        delta("child", "child-turn", "plan-9", "child plan"),
        &mut state,
    );
    handle_plan_delta(delta("parent", "turn-0", "plan-0", "old turn"), &mut state);
    handle_plan_delta(delta("parent", "turn-1", "plan-1", " step"), &mut state);

    assert_eq!(
        state.current_turn_plan,
        Some(CurrentTurnPlan {
            id: "plan-1".to_string(),
            text: "parent plan step".to_string(),
        })
    );
}
