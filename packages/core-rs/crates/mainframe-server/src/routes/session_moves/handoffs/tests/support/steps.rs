//! What the two devices ask of their workers, one step at a time.

use super::*;

impl World {
    pub fn origin(&self) -> String {
        format!("/api/chats/{}/move", self.chat)
    }

    /// The route of a step the owner's worker takes, or of the offer itself.
    pub fn at(&self, step: &str) -> String {
        let route = format!("POST {}/offer/{step}", self.origin());
        route.trim_end_matches('/').to_owned()
    }

    pub async fn reviewed(&self) -> Value {
        self.reviewed_without(&[]).await
    }

    /// What the owner confirms when they keep the files at `leave_out` back.
    pub async fn reviewed_without(&self, leave_out: &[&str]) -> Value {
        let route = format!("POST {}/offer-review", self.origin());
        let review = self.owner.data(&route, json!({"leaveOut":leave_out})).await;
        assert_eq!(review["git"]["leftOut"]["items"], json!(leave_out));
        json!({"projectId":"northwind","ownerId":self.ana,"recipientId":self.bo,
            "check":{"advert":review["advert"],"updatedAt":review["updatedAt"],
                "leaveOut":leave_out,"fingerprint":review["git"]["manifest"]["fingerprint"]}})
    }

    pub async fn offer(&self) -> Offer {
        self.offer_without(&[]).await
    }

    pub async fn offer_without(&self, leave_out: &[&str]) -> Offer {
        let input = self.reviewed_without(leave_out).await;
        let source = self.owner.data(&self.at(""), input).await;
        let body = json!({"requestId":"first","sourceId":source["sourceId"],
            "recipientId":self.bo,"title":"Fix sign-in"});
        let path = format!("{PROJECT}/handoffs");
        let (status, offer) = self.cloud("james", "POST", &path, body).await;
        assert_eq!(status, StatusCode::OK, "{offer}");
        let offer = Offer(offer);
        let sent = json!({"offerId":offer.id()});
        self.owner.data(&self.at("sent"), sent).await;
        offer
    }

    /// Puts a live provider session behind the owner's chat.
    pub async fn start_session(&self) -> Arc<StubAdapter> {
        let adapter = StubAdapter::live("claude");
        let ctx = &self.owner.ctx;
        ctx.core.adapter_registry.register(adapter.clone());
        ctx.chat.chat_manager.start_chat(&self.chat).await;
        adapter
    }

    /// What the owner's device gets when it tells Cloud that its worker is ready.
    pub async fn grants(&self, offer: &Offer) -> Value {
        let list = self.owner.data("GET /api/projects/handoffs", "").await;
        let body = json!({"publicKey":list["publicKey"],"state":"ready"});
        let path = self.handoff(offer, "source");
        let (_, mut answer) = self.cloud("james", "POST", &path, body).await;
        answer["grants"].take()
    }

    /// Asks the owner's worker for the chat as it is now.
    pub async fn prepare(&self, offer: &Offer) -> Value {
        let body = json!({"offerId":offer.id()});
        self.owner.data(&self.at("prepare"), body).await
    }

    pub async fn decided_at(&self, offer: &Offer) -> Value {
        let path = format!("{PROJECT}/handoffs");
        let offers = self.cloud("olivia", "GET", &path, Value::Null).await.1;
        let mut offers = offers.as_array().unwrap().iter();
        let found = offers.find(|o| o["id"] == offer.0["id"]).unwrap();
        found["decidedAt"].clone()
    }

    pub async fn recipient_grant(&self, offer: &Offer) -> Value {
        self.grants(offer).await;
        let body = self.recipient_key().await;
        let path = self.handoff(offer, "relay");
        let (status, grant) = self.cloud("olivia", "POST", &path, body).await;
        assert_eq!(status, StatusCode::OK, "{grant}");
        grant
    }

    /// Opens one stream from both ends and returns each worker's answer.
    pub async fn open(&self, offer: &Offer) -> ((StatusCode, Value), (StatusCode, Value)) {
        let grant = self.recipient_grant(offer).await;
        let waiting = self.grants(offer).await;
        // The stream of an earlier refused try is also listed until its worker has hung up.
        let mut waiting = waiting.as_array().unwrap().iter();
        let source = waiting.find(|source| source["connectionId"] == grant["connectionId"]);
        self.open_with(offer, source.unwrap(), &grant).await
    }

    pub async fn open_with(
        &self,
        offer: &Offer,
        source: &Value,
        grant: &Value,
    ) -> ((StatusCode, Value), (StatusCode, Value)) {
        let decided_at = self.decided_at(offer).await;
        let serve = json!({"offerId":offer.id(),"decidedAt":decided_at,"grant":source});
        let receive = json!({"offer":offer.accepted(&decided_at),"grant":grant});
        let route = self.at("serve");
        tokio::join!(
            self.owner.send(&route, serve),
            self.recipient
                .send("POST /api/projects/handoffs/receive", receive)
        )
    }

    pub async fn arrival(&self, offer: &Offer) -> Value {
        let route = format!("GET /api/projects/handoffs/{}", offer.id());
        self.recipient.data(&route, "").await
    }

    pub async fn settled(&self, offer: &Offer) -> Value {
        let (wait, step) = (Duration::from_secs(40), Duration::from_millis(20));
        let over = async || self.arrival(offer).await["state"] != "receiving";
        assert!(poll_until(wait, step, over).await.is_ok());
        self.arrival(offer).await
    }

    pub async fn transfer(&self, offer: &Offer) -> Value {
        assert_eq!(self.prepare(offer).await, json!({"state":"ready"}));
        let (sent, received) = self.open(offer).await;
        assert_eq!(sent.0, StatusCode::OK, "{}", sent.1);
        assert_eq!(received.0, StatusCode::OK, "{}", received.1);
        self.settled(offer).await
    }

    pub async fn take_over(&self, offer: &Offer) -> Value {
        let (status, taken) = self.take_over_in(&self.project, offer).await;
        assert_eq!(status, StatusCode::OK, "{taken}");
        taken["data"].clone()
    }

    pub async fn take_over_in(&self, project: &str, offer: &Offer) -> (StatusCode, Value) {
        let body = json!({"offerId":offer.id(),"adapterId":"claude"});
        let route = format!("POST /api/projects/{project}/continuations/take-over");
        self.recipient.send(&route, body).await
    }

    pub fn incoming_project(&self) -> &str {
        &self.project
    }

    /// The chat brings a file that the recipient's project rewrites, so its import fails.
    pub fn breaks_imports_here(&self) {
        git(&self.mac, &["config", "core.autocrlf", "false"]);
        std::fs::write(self.mac.join("crlf.txt"), "x\r\n").unwrap();
        let attributes = self.server.join(".git/info/attributes");
        std::fs::write(attributes, "crlf.txt text\n").unwrap();
    }

    /// Another checkout of the same repository, as a second local project.
    pub async fn second_project(&self) -> String {
        let path = self.dir.path().join("second");
        let to = path.to_str().unwrap();
        git(self.dir.path(), &["clone", "-q", "origin.git", to]);
        git(&path, &["config", "core.autocrlf", "false"]);
        add_project(&self.recipient, &path).await
    }

    pub async fn outgoing(&self) -> Value {
        let list = self.owner.data("GET /api/projects/handoffs", "").await;
        list["outgoing"].clone()
    }

    /// Removes the project the offered chat is in, and with it the chat.
    pub async fn remove_source_project(&self) {
        let manager = &self.owner.ctx.chat.chat_manager;
        let project = manager.get_chat(&self.chat).unwrap().project_id;
        manager.remove_project(&project).await.unwrap();
    }

    fn continuation(&self, taken: &Value, step: &str) -> (String, Value) {
        let project = taken["projectId"].as_str().unwrap();
        let receipt = json!({"moveId":taken["moveId"],"fingerprint":taken["fingerprint"]});
        let route = format!("POST /api/projects/{project}/continuations/{step}");
        (route, receipt)
    }

    pub async fn checkout(&self, taken: &Value) -> Value {
        let (route, receipt) = self.continuation(taken, "review");
        self.recipient.data(&route, receipt).await
    }

    pub async fn activate(&self, taken: &Value, reviewed: Option<&Value>) -> (StatusCode, Value) {
        let (route, mut receipt) = self.continuation(taken, "activate");
        if let Some(reviewed) = reviewed {
            receipt["reviewedFingerprint"] = reviewed["git"]["manifest"]["fingerprint"].clone();
        }
        let (status, mut answer) = self.recipient.send(&route, receipt).await;
        (status, answer["data"].take())
    }

    pub async fn incoming(&self) -> Value {
        let list = self.recipient.data("GET /api/projects/handoffs", "").await;
        list["incoming"].clone()
    }

    /// The owner's worker as it starts when nobody gave it a Cloud address.
    pub async fn restart_owner_without_cloud(&mut self) {
        self.owner = daemon(&self.mac, "", true).await;
    }

    pub async fn restart_owner(&mut self) {
        self.owner = daemon(&self.mac, &self.endpoint, true).await;
    }

    pub async fn restart_recipient(&mut self) {
        self.recipient = daemon(&self.server, &self.endpoint, true).await;
    }

    pub fn endpoint(&self) -> &str {
        &self.endpoint
    }

    pub fn kept_files(&self) -> usize {
        files(&self.mac.with_extension("data").join("move-offers"))
    }

    pub fn arrived_files(&self) -> usize {
        files(&self.server.with_extension("data").join("move-uploads"))
    }

    pub fn worktrees(&self) -> usize {
        files(&self.server.join(".worktrees"))
    }

    pub fn cloud_bytes(&self) -> Vec<u8> {
        let mut found = Vec::new();
        for name in ["cloud.sqlite", "cloud.sqlite-wal"] {
            found.extend(std::fs::read(self.dir.path().join(name)).unwrap_or_default());
        }
        assert!(!found.is_empty());
        found
    }
}

fn files(dir: &Path) -> usize {
    std::fs::read_dir(dir).map_or(0, Iterator::count)
}
