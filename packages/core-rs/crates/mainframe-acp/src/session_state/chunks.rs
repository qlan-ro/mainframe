//! Whether a revision only appends, and the chunks that carry what it adds.

use mainframe_types::acp::content::ContentBlock;

/// Is `new` a pure extension of `prev`? Every prev block except the last must
/// be unchanged; the last may have grown as a text suffix (same `_meta`); any
/// blocks past `prev.len()` are appends. Returns the chunk deltas to emit —
/// the grown tail's text delta followed by each appended block whole — or
/// `None` when the revision is not expressible as appends. Lossless because
/// the encoder never emits adjacent text blocks, so the client's
/// trailing-text coalescing reassembles exactly this list.
pub(super) fn chunk_extension(
    prev: &[ContentBlock],
    new: &[ContentBlock],
) -> Option<Vec<ContentBlock>> {
    if new.len() < prev.len() {
        return None;
    }
    let mut deltas = Vec::new();
    if let Some((prev_last, prev_head)) = prev.split_last() {
        if &new[..prev_head.len()] != prev_head {
            return None;
        }
        let new_at_last = &new[prev_head.len()];
        if new_at_last != prev_last {
            match (prev_last, new_at_last) {
                (
                    ContentBlock::Text {
                        text: prev_text,
                        meta: pm,
                    },
                    ContentBlock::Text {
                        text: new_text,
                        meta: nm,
                    },
                ) if pm == nm
                    && new_text.len() > prev_text.len()
                    && new_text.starts_with(prev_text.as_str()) =>
                {
                    deltas.push(ContentBlock::Text {
                        text: new_text[prev_text.len()..].to_string(),
                        meta: None,
                    });
                }
                _ => return None,
            }
        }
    }
    deltas.extend(new[prev.len()..].iter().cloned());
    if deltas.is_empty() {
        None
    } else {
        Some(deltas)
    }
}
