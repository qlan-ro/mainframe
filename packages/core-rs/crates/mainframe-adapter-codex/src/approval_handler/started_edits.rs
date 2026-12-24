//! What a file-change approval would change. The request names only its item,
//! so the changes are kept from the `item/started` that announced it.

use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use super::ApprovalHandler;

/// An edit that has not ended, with its turn's id and `changes` as Codex sent them.
pub(super) struct StartedEdit {
    turn_id: Value,
    changes: Value,
}

impl ApprovalHandler {
    /// Follow the edits an approval may ask about, from start to end.
    pub(crate) fn observe_edits(&self, method: &str, params: &Value) {
        let item = &params["item"];
        match method {
            "item/started" if item["type"] == "fileChange" => {
                if let Some(id) = item["id"].as_str() {
                    let edit = StartedEdit {
                        turn_id: params["turnId"].clone(),
                        changes: item["changes"].clone(),
                    };
                    self.started_edits
                        .lock_recover()
                        .insert(id.to_owned(), edit);
                }
            }
            "item/completed" => {
                if let Some(id) = item["id"].as_str() {
                    self.started_edits.lock_recover().remove(id);
                }
            }
            "turn/completed" => {
                let turn_id = &params["turn"]["id"];
                self.started_edits
                    .lock_recover()
                    .retain(|_, edit| edit.turn_id != *turn_id);
            }
            _ => {}
        }
    }

    pub(super) fn started_changes(&self, item_id: &str) -> Option<Value> {
        let edits = self.started_edits.lock_recover();
        edits.get(item_id).map(|edit| edit.changes.clone())
    }
}
