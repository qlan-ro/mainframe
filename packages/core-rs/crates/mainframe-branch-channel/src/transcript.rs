use crate::{Channel, Error, Kind, Side};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const LIMIT: usize = 2 * 1024 * 1024;
const CHUNK: usize = 32 * 1024;

#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Cursor {
    revision: String,
    after: usize,
}

#[derive(Deserialize, Serialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Snapshot {
    revision: String,
    title: String,
    rows: Vec<Value>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Update {
    revision: String,
    title: String,
    keep: usize,
    rows: Vec<Value>,
}

fn encode(value: &impl Serialize) -> Result<Vec<u8>, Error> {
    serde_json::to_vec(value).map_err(|_| Error::Protocol)
}

impl Snapshot {
    fn cursor(&self) -> Cursor {
        Cursor {
            revision: self.revision.clone(),
            after: self.rows.len(),
        }
    }

    fn diff(&self, current: Self, request: &Cursor) -> Update {
        let keep = if request.revision != self.revision {
            0
        } else {
            self.rows
                .iter()
                .zip(&current.rows)
                .take(request.after)
                .take_while(|(a, b)| a == b)
                .count()
        };
        Update {
            revision: current.revision,
            title: current.title,
            keep,
            rows: current.rows.into_iter().skip(keep).collect(),
        }
    }

    fn apply(&mut self, mut update: Update) -> Result<(), Error> {
        if update.keep > self.rows.len() || update.keep + update.rows.len() > 5000 {
            return Err(Error::Protocol);
        }
        self.rows.truncate(update.keep);
        self.rows.append(&mut update.rows);
        self.revision = update.revision;
        self.title = update.title;
        if encode(self)?.len() > LIMIT {
            return Err(Error::Size);
        }
        Ok(())
    }
}

impl Channel {
    pub async fn request(&mut self) -> Result<Cursor, Error> {
        if self.kind != Kind::Share || self.side != Side::Owner {
            return Err(Error::Protocol);
        }
        serde_json::from_slice(&self.recv().await?).map_err(|_| Error::Protocol)
    }

    pub async fn confirm_current(
        &mut self,
        last: &Snapshot,
        request: &Cursor,
        revision: &str,
    ) -> Result<bool, Error> {
        if self.kind != Kind::Share || self.side != Side::Owner {
            return Err(Error::Protocol);
        }
        if request.revision != revision
            || last.revision != revision
            || request.after != last.rows.len()
        {
            return Ok(false);
        }
        self.send(&0_u32.to_be_bytes()).await?;
        Ok(true)
    }

    pub async fn respond(
        &mut self,
        last: &mut Snapshot,
        request: Cursor,
        frame: &[u8],
    ) -> Result<(), Error> {
        if self.kind != Kind::Share || self.side != Side::Owner || frame.len() > LIMIT {
            return Err(Error::Protocol);
        }
        let current = serde_json::from_slice(frame).map_err(|_| Error::Protocol)?;
        let update = last.diff(current, &request);
        let bytes = encode(&update)?;
        self.send(&(bytes.len() as u32).to_be_bytes()).await?;
        for chunk in bytes.chunks(CHUNK) {
            self.send(chunk).await?
        }
        last.apply(update)
    }

    /// Reads one step of the next update. `None` means the stream is alive: either nothing changed
    /// or a part of a large update arrived. Call again for the rest.
    pub async fn next_frame(&mut self, last: &mut Snapshot) -> Result<Option<Vec<u8>>, Error> {
        if self.kind != Kind::Share || self.side != Side::Viewer {
            return Err(Error::Protocol);
        }
        let (size, mut bytes) = match self.incoming.take() {
            Some(partial) => partial,
            None => {
                let size = self.ask(last).await?;
                if size == 0 {
                    return Ok(None);
                }
                (size, Vec::with_capacity(size))
            }
        };
        let packet = self.recv().await?;
        if packet.len() != CHUNK.min(size - bytes.len()) {
            return Err(Error::Size);
        }
        bytes.extend(packet);
        if bytes.len() < size {
            self.incoming = Some((size, bytes));
            return Ok(None);
        }
        let update: Update = serde_json::from_slice(&bytes).map_err(|_| Error::Protocol)?;
        let changed = last.revision != update.revision;
        last.apply(update)?;
        changed.then(|| encode(last)).transpose()
    }

    async fn ask(&mut self, last: &Snapshot) -> Result<usize, Error> {
        self.send(&encode(&last.cursor())?).await?;
        let size = self.recv().await?.try_into().map_err(|_| Error::Protocol)?;
        let size = u32::from_be_bytes(size) as usize;
        if size > LIMIT + 128 {
            return Err(Error::Size);
        }
        Ok(size)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_the_changed_suffix_travels_even_when_a_turn_is_rewritten() {
        let mut last = Snapshot {
            revision: "a".into(),
            title: "test".into(),
            rows: vec![json!("old".repeat(50000)), json!("partial")],
        };
        let cursor = last.cursor();
        let mut current = Snapshot {
            revision: "b".into(),
            title: "test".into(),
            rows: last.rows.clone(),
        };
        current.rows[1] = json!("complete");
        current.rows.push(json!("next"));
        let update = last.diff(current, &cursor);
        assert!(encode(&update).is_ok_and(|bytes| bytes.len() < 100));
        assert!(last.apply(update).is_ok());
        assert_eq!(last.rows[1..], [json!("complete"), json!("next")]);
        assert_eq!(last.diff(Snapshot::default(), &cursor).keep, 0);
    }
}
