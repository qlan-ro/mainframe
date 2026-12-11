macro_rules! idle_store_methods {
    () => {
        fn idle_queue_pause(
            &self,
            chat_id: &str,
        ) -> Result<Option<mainframe_db::idle_compaction_queue::QueuePause>, SeamError> {
            crate::test_support::storage_call("idle_queue_pause");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(None);
            };
            let chat_id = chat_id.to_owned();
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction_queue::pause(d.connection(), &chat_id)
            })
            .map_err(SeamError::new)
        }
        fn idle_queue_set_pause(
            &self,
            chat_id: &str,
            reason: Option<&str>,
        ) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_queue_set_pause");
            if crate::test_support::FAIL_QUEUE_PAUSE.get() {
                return Err(SeamError::new(std::io::Error::other(
                    "queue store unavailable",
                )));
            }
            let Some(db) = self.store.idle_db.get() else {
                return Ok(());
            };
            let (chat_id, reason) = (chat_id.to_owned(), reason.map(str::to_owned));
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction_queue::set_pause(
                    d.connection(),
                    &chat_id,
                    reason.as_deref(),
                )
            })
            .map_err(SeamError::new)
        }
        fn idle_queue_admit_results(&self, chat_id: &str) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_queue_admit_results");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(());
            };
            let chat_id = chat_id.to_owned();
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction_queue::admit_results(d.connection(), &chat_id)
            })
            .map_err(SeamError::new)
        }
        fn idle_markers(
            &self,
            chat_id: &str,
        ) -> Result<Vec<mainframe_types::chat::ChatMessage>, SeamError> {
            crate::test_support::storage_call("idle_markers");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(Vec::new());
            };
            let chat_id = chat_id.to_owned();
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction::markers(d.connection(), &chat_id)
            })
            .map_err(SeamError::new)
        }
        fn idle_commands(
            &self,
            chat_id: &str,
        ) -> Result<Vec<mainframe_types::compaction::NativeCompactionRequest>, SeamError> {
            crate::test_support::storage_call("idle_commands");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(Vec::new());
            };
            let chat_id = chat_id.to_owned();
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction::commands(d.connection(), &chat_id)
            })
            .map_err(SeamError::new)
        }
        fn idle_queue_put(
            &self,
            chat_id: &str,
            input: &mainframe_db::idle_compaction_queue::QueuedInput,
        ) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_queue_put");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(());
            };
            let (chat_id, input) = (chat_id.to_owned(), input.clone());
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction_queue::put(d.connection(), &chat_id, &input)
            })
            .map_err(SeamError::new)
        }
        fn idle_queue_replace(
            &self,
            chat_id: &str,
            previous: &str,
            input: &mainframe_db::idle_compaction_queue::QueuedInput,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_queue_replace");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(false);
            };
            let (chat_id, previous, input) =
                (chat_id.to_owned(), previous.to_owned(), input.clone());
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction_queue::replace(
                    d.connection(),
                    &chat_id,
                    &previous,
                    &input,
                )
            })
            .map_err(SeamError::new)
        }
        fn idle_queue_put_back(
            &self,
            chat_id: &str,
            input: &mainframe_db::idle_compaction_queue::QueuedInput,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_queue_put_back");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(false);
            };
            let (chat_id, input) = (chat_id.to_owned(), input.clone());
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction_queue::put_back(d.connection(), &chat_id, &input)
            })
            .map_err(SeamError::new)
        }
        fn idle_queue_list(
            &self,
            chat_id: &str,
        ) -> Result<Vec<mainframe_db::idle_compaction_queue::QueuedInput>, SeamError> {
            crate::test_support::storage_call("idle_queue_list");
            if crate::test_support::FAIL_QUEUE_READ.get() {
                return Err(SeamError::new(std::io::Error::other(
                    "queue store unavailable",
                )));
            }
            let Some(db) = self.store.idle_db.get() else {
                return Ok(Vec::new());
            };
            let chat_id = chat_id.to_owned();
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction_queue::list(d.connection(), &chat_id)
            })
            .map_err(SeamError::new)
        }
        fn idle_queue_remove(&self, chat_id: &str, uuid: &str) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_queue_remove");
            self.idle_take(chat_id, uuid, false)
        }
        fn idle_queue_discard(&self, chat_id: &str, uuid: &str) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_queue_discard");
            self.idle_take(chat_id, uuid, true)
        }
        fn enqueue_task_result(
            &self,
            chat_id: &str,
            input: &mainframe_db::idle_compaction_queue::QueuedInput,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("enqueue_task_result");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(false);
            };
            let (chat_id, input) = (chat_id.to_owned(), input.clone());
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction_queue::put_task_result(
                    d.connection(),
                    &chat_id,
                    &input,
                )
            })
            .map_err(SeamError::new)
        }
        fn idle_run_begin(&self, chat_id: &str, generation: &str) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_run_begin");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(());
            };
            let (chat_id, generation) = (chat_id.to_owned(), generation.to_owned());
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction::begin(d.connection(), &chat_id, &generation)
            })
            .map_err(SeamError::new)
        }
        fn idle_run_complete(
            &self,
            chat_id: &str,
            generation: &str,
            at: Option<i64>,
        ) -> Result<(), SeamError> {
            crate::test_support::storage_call("idle_run_complete");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(());
            };
            let (chat_id, generation) = (chat_id.to_owned(), generation.to_owned());
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction::complete(d.connection(), &chat_id, &generation, at)
            })
            .map_err(SeamError::new)
        }
        fn idle_run_get(
            &self,
            chat_id: &str,
        ) -> Result<Option<mainframe_db::idle_compaction::RealRun>, SeamError> {
            crate::test_support::storage_call("idle_run_get");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(None);
            };
            let chat_id = chat_id.to_owned();
            db.call_blocking(move |d| mainframe_db::idle_compaction::get(d.connection(), &chat_id))
                .map_err(SeamError::new)
        }
        fn idle_run_claim(
            &self,
            chat_id: &str,
            generation: &str,
            request: &mainframe_types::compaction::NativeCompactionRequest,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_run_claim");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(false);
            };
            let (chat_id, generation, request) =
                (chat_id.to_owned(), generation.to_owned(), request.clone());
            let result = db
                .call_blocking(move |d| {
                    mainframe_db::idle_compaction::claim(
                        d.connection(),
                        &chat_id,
                        &generation,
                        &request,
                    )
                })
                .map_err(SeamError::new);
            if let Some(hook) = self.store.idle_claim_hook.lock_recover().as_ref() {
                hook();
            }
            result
        }
        fn idle_record(
            &self,
            chat_id: &str,
            metadata: &mainframe_types::compaction::CompactionMetadata,
        ) -> Result<bool, SeamError> {
            crate::test_support::storage_call("idle_record");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(false);
            };
            let (chat_id, metadata) = (chat_id.to_owned(), metadata.clone());
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction::record(d.connection(), &chat_id, &metadata)
            })
            .map_err(SeamError::new)
        }
        fn idle_provenance(
            &self,
            chat_id: &str,
        ) -> Result<Vec<mainframe_types::compaction::CompactionMetadata>, SeamError> {
            crate::test_support::storage_call("idle_provenance");
            let Some(db) = self.store.idle_db.get() else {
                return Ok(Vec::new());
            };
            let chat_id = chat_id.to_owned();
            db.call_blocking(move |d| {
                mainframe_db::idle_compaction::provenance(d.connection(), &chat_id)
            })
            .map_err(SeamError::new)
        }
    };
}
pub(crate) use idle_store_methods;

impl super::FakeDeps {
    pub(crate) fn idle_take(
        &self,
        chat_id: &str,
        uuid: &str,
        discard: bool,
    ) -> Result<bool, mainframe_types::seam_error::SeamError> {
        use mainframe_db::idle_compaction_queue::{discard as drop_row, remove};
        let Some(db) = self.store.idle_db.get() else {
            return Ok(false);
        };
        let (chat_id, uuid) = (chat_id.to_owned(), uuid.to_owned());
        let take = if discard { drop_row } else { remove };
        db.call_blocking(move |d| take(d.connection(), &chat_id, &uuid))
            .map_err(mainframe_types::seam_error::SeamError::new)
    }
}
