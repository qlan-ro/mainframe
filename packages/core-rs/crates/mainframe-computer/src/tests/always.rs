//! The list of always allowed apps, which the daemon can only shorten.

use super::*;
use crate::fake::{agreeable, always_allowed};
use serde_json::json;

#[tokio::test]
async fn the_list_is_read_shortened_and_announced() {
    let rig = Rig::start().await;
    let listed = rig.computer.always_allowed().await.unwrap();
    assert_eq!(listed, [always_allowed()]);
    let told = rig.changes.borrow().len();
    let entry = &listed[0].entry_id;
    let left = rig.computer.revoke_always_allowed(entry).await.unwrap();
    assert_eq!(left, []);
    assert_eq!(rig.changes.borrow()[told..], [Change::All]);

    // The person allowed one in the panel.
    let mut changes = rig.changes.clone();
    changes.mark_unchanged();
    rig.helper.event(FromHelper::AlwaysAllowedChanged);
    soon(changes.changed()).await.unwrap();
    assert_eq!(changes.borrow().last(), Some(&Change::All));
}

#[tokio::test]
async fn an_entry_of_a_newer_helper_is_left_out_and_no_answer_is_an_error() {
    let rig = Rig::start().await;
    rig.helper.script(|_| None);
    let (list, ()) = tokio::join!(rig.computer.always_allowed(), async {
        soon(
            rig.helper
                .wait_for(|m| matches!(m, ToHelper::ListAlwaysAllowed { .. })),
        )
        .await;
        let id = rig.helper.received().iter().find_map(|m| match m {
            ToHelper::ListAlwaysAllowed { id } => Some(*id),
            _ => None,
        });
        let known = serde_json::to_value(always_allowed()).unwrap();
        let mut newer = known.clone();
        newer["mode"] = json!("hearOnly");
        rig.send(&json!({ "type": "alwaysAllowed", "id": id, "apps": [newer, known] }));
    });
    assert_eq!(list.unwrap(), [always_allowed()]);
    assert_eq!(
        rig.computer.always_allowed().await,
        Err(ComputerError::NoList)
    );
    rig.helper.script(agreeable);
    rig.switch("false").await;
    assert_eq!(rig.computer.always_allowed().await, Err(ComputerError::Off));
}
