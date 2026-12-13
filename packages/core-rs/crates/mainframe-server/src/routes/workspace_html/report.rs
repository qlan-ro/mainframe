use std::{cell::RefCell, collections::HashMap};

use axum::{
    http::header,
    response::{IntoResponse, Response},
};
use html5ever::tokenizer::{
    BufferQueue, StartTag, Tag, Token, TokenSink, TokenSinkResult, Tokenizer, states::RawKind,
};
use serde::Serialize;

use super::{assets::Assets, css, paths::Target};
use crate::respond::ApiError;

const LIMIT: usize = 32 * 1024 * 1024;

#[derive(Default)]
struct References {
    interactive: bool,
    items: Vec<(&'static str, String)>,
}

struct Scan(RefCell<References>);

impl TokenSink for Scan {
    type Handle = ();

    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        let Token::TagToken(tag) = token else {
            return TokenSinkResult::Continue;
        };
        if tag.kind != StartTag {
            return TokenSinkResult::Continue;
        }
        self.0.borrow_mut().observe(&tag);
        match tag.name.as_ref() {
            "script" => TokenSinkResult::RawData(RawKind::ScriptData),
            "style" | "iframe" | "xmp" | "noembed" | "noframes" => {
                TokenSinkResult::RawData(RawKind::Rawtext)
            }
            "title" | "textarea" => TokenSinkResult::RawData(RawKind::Rcdata),
            _ => TokenSinkResult::Continue,
        }
    }
}

impl References {
    fn observe(&mut self, tag: &Tag) {
        let name = tag.name.as_ref();
        self.interactive |= matches!(
            name,
            "script" | "svg" | "canvas" | "button" | "select" | "input" | "textarea" | "details"
        ) || tag.attrs.iter().any(|a| a.name.local.starts_with("on"));
        if self.items.len() >= 128 {
            return;
        }
        let attr = |name: &str| {
            tag.attrs
                .iter()
                .find(|a| &*a.name.local == name)
                .map(|a| &*a.value)
        };
        let (kind, path) = match name {
            "script" => ("script", attr("src")),
            "img" => ("image", attr("src")),
            "link" if attr("rel").is_some_and(|s| s.eq_ignore_ascii_case("stylesheet")) => {
                ("style", attr("href"))
            }
            _ => return,
        };
        if let Some(path) = path.filter(|s| !s.is_empty() && s.len() <= 4096) {
            self.items.push((kind, path.to_owned()));
        }
    }
}

#[derive(Serialize)]
struct Report<'a> {
    html: &'a str,
    scripts: HashMap<String, String>,
    images: HashMap<String, String>,
    styles: HashMap<String, String>,
}

fn too_large() -> ApiError {
    ApiError::Unprocessable("HTML preview exceeds 32 MiB.".into())
}

pub(super) fn build(target: &Target, html: &str) -> Result<Option<Response>, ApiError> {
    let sink = Scan(RefCell::default());
    let tokenizer = Tokenizer::new(sink, Default::default());
    let input = BufferQueue::default();
    input.push_back(html.into());
    if !matches!(tokenizer.feed(&input), html5ever::TokenizerResult::Done) {
        return Err(ApiError::BadRequest("Invalid HTML".into()));
    }
    tokenizer.end();
    let refs = tokenizer.sink.0.into_inner();
    if !refs.interactive {
        return Ok(None);
    }
    package(target, html, refs)
}

fn package(target: &Target, html: &str, refs: References) -> Result<Option<Response>, ApiError> {
    let mut report = Report {
        html,
        scripts: HashMap::new(),
        styles: HashMap::new(),
        images: HashMap::new(),
    };
    let mut assets = Assets::new(target);
    let mut remaining = LIMIT.saturating_sub(html.len());
    for (kind, path) in refs.items {
        let (files, value) = match kind {
            "script" => (&mut report.scripts, assets.script(&target.path, &path)),
            "image" => (
                &mut report.images,
                assets.image(&target.path, &path, remaining),
            ),
            _ => (
                &mut report.styles,
                assets.sheet(&target.path, &path).and_then(|(from, sheet)| {
                    if sheet.to_ascii_lowercase().contains("url(") {
                        css::clean(&sheet, false, &mut assets, &from, remaining)
                    } else {
                        Some(sheet)
                    }
                }),
            ),
        };
        if let Some(data) = value {
            remaining = remaining.checked_sub(data.len()).ok_or_else(too_large)?;
            files.insert(path, data);
        }
    }
    encode(&report).map(Some)
}

fn encode(report: &Report<'_>) -> Result<Response, ApiError> {
    let bytes =
        serde_json::to_vec(report).map_err(|err| ApiError::internal("encode report", err))?;
    if bytes.len() > LIMIT {
        return Err(too_large());
    }
    Ok((
        [
            (header::CONTENT_TYPE, "application/json"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        bytes,
    )
        .into_response())
}
