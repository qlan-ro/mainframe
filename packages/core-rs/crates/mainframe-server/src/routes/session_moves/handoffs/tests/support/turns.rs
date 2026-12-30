//! What the owner and their agent do while an offer is out.

use super::*;
use crate::chat_test_support::StubAdapter;

impl World {
    /// The owner sends a message, which starts a turn.
    pub async fn say(&self, text: &str) -> Result<(), String> {
        let manager = &self.owner.ctx.chat.chat_manager;
        let sent = manager.send_message(&self.chat, text, None, None).await;
        sent.map(|_| ()).map_err(|error| error.to_string())
    }

    /// The agent answers and its turn ends.
    pub fn answer(&self, adapter: &StubAdapter, text: &str) {
        let live = adapter.live.as_ref().unwrap();
        let said = serde_json::from_value(json!([{"type":"text","text":text}])).unwrap();
        live.sink(&self.chat).on_message(said, None);
        live.end_turn(&self.chat, "success");
    }

    /// Looks through the chat again and confirms what it shows.
    pub async fn confirm(&self, offer: &Offer) -> (StatusCode, Value) {
        let check = self.reviewed().await["check"].clone();
        self.confirm_as(offer, &check).await
    }

    pub async fn confirm_as(&self, offer: &Offer, check: &Value) -> (StatusCode, Value) {
        let body = json!({"offerId":offer.id(),"check":check});
        let (status, mut answer) = self.owner.send(&self.at("prepare"), body).await;
        (status, answer["data"].take())
    }

    /// The owner takes the chat back, in Cloud and on their worker.
    pub async fn take_back(&self, offer: &Offer, how: &str) {
        self.decide("james", offer, how).await;
        let ended = json!({"offerId":offer.id()});
        assert_eq!(self.owner.data(&self.at("release"), ended).await, true);
    }

    pub fn chat(&self) -> &str {
        &self.chat
    }

    /// Everything the recipient's worker received, once it is their chat.
    pub async fn received(&self, offer: &Offer) -> (PathBuf, String) {
        assert_eq!(self.transfer(offer).await["state"], "arrived");
        let taken = self.take_over(offer).await;
        self.decide("olivia", offer, "complete").await;
        let chat = self.activate(&taken, None).await.1;
        let manager = &self.recipient.ctx.chat.chat_manager;
        let said = manager.get_messages(chat["id"].as_str().unwrap()).await;
        let path = chat["worktreePath"].as_str().unwrap().into();
        (path, format!("{said:?}"))
    }
}
