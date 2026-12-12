use std::cell::RefCell;
use std::path::Path;

use html5ever::LocalName;
use html5ever::tokenizer::{
    BufferQueue, EndTag, Tag, Token, TokenSink, TokenSinkResult, Tokenizer, states::RawKind,
};

use super::{POLICY, assets::Assets, css, paths::Target};
use crate::respond::ApiError;

const LIMIT: usize = 32 * 1024 * 1024;
const ELEMENTS: &str = "
 body main article section aside header footer nav div span p pre code samp kbd var blockquote q cite
 strong em b i s u small sub sup mark del ins abbr time address bdi bdo h1 h2 h3 h4 h5 h6
 ul ol li dl dt dd figure figcaption table thead tbody tfoot tr td th caption colgroup col br hr wbr img
";
const ATTRIBUTES: &str =
    "class id title lang dir alt width height colspan rowspan scope span start reversed type";
const INLINE: &str = "
 a abbr b bdi bdo cite code del em i ins kbd mark q s samp small span strong sub sup time u var
";
const VOID: &str = "area base br col embed hr img input link meta param source track wbr";
const DISCARD: &str = "svg math iframe object script noscript template title textarea xmp noembed noframes audio video";

fn listed(list: &str, name: &str) -> bool {
    list.split_ascii_whitespace().any(|entry| entry == name)
}

fn implied_end(open: &str, next: &str) -> bool {
    match open {
        "li" => next == "li",
        "dt" | "dd" => matches!(next, "dt" | "dd"),
        "rt" | "rp" => matches!(next, "rt" | "rp"),
        "option" => matches!(next, "option" | "optgroup" | "hr"),
        "optgroup" => matches!(next, "optgroup" | "hr"),
        "colgroup" => !matches!(next, "col" | "template"),
        "thead" | "tbody" => matches!(next, "tbody" | "tfoot"),
        "tr" => matches!(next, "tr" | "tbody" | "tfoot"),
        "td" | "th" => matches!(next, "td" | "th" | "tr" | "tbody" | "tfoot"),
        "p" => listed(
            "address article aside blockquote details div dl fieldset figcaption figure footer form
             h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre search section table ul
             li dt dd td th tr tbody tfoot",
            next,
        ),
        "head" => next == "body",
        _ => false,
    }
}

struct OpenElement {
    name: LocalName,
    inline: bool,
}

struct Builder<'a> {
    path: &'a Path,
    assets: Assets<'a>,
    stack: Vec<OpenElement>,
    discard: Option<usize>,
    style: Option<String>,
    output: String,
    excessive: bool,
}

struct Sink<'a>(RefCell<Builder<'a>>);

pub(super) fn build(target: &Target, html: String) -> Result<String, ApiError> {
    let sink = Sink(RefCell::new(Builder {
        path: &target.path,
        assets: Assets::new(target),
        stack: Vec::new(),
        discard: None,
        style: None,
        output: format!(
            "<!doctype html><html><head><meta http-equiv=\"Content-Security-Policy\" content=\"{POLICY}\"></head>"
        ),
        excessive: false,
    }));
    let input = BufferQueue::default();
    input.push_back(html.into());
    let tokenizer = Tokenizer::new(sink, Default::default());
    if !matches!(tokenizer.feed(&input), html5ever::TokenizerResult::Done) {
        return Err(ApiError::BadRequest("Invalid HTML".into()));
    }
    tokenizer.end();
    let mut builder = tokenizer.sink.0.into_inner();
    builder.push("</html>");
    if builder.excessive {
        return Err(ApiError::Unprocessable(
            "HTML preview exceeds the size or nesting limit".into(),
        ));
    }
    Ok(builder.output)
}

impl TokenSink for Sink<'_> {
    type Handle = ();

    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        let mut builder = self.0.borrow_mut();
        if builder.excessive {
            return TokenSinkResult::Continue;
        }
        match token {
            Token::TagToken(tag) if tag.kind == EndTag => builder.close(&tag.name),
            Token::TagToken(tag) => {
                if tag.self_closing
                    && std::iter::once(&tag.name)
                        .chain(builder.stack.iter().rev().map(|open| &open.name))
                        .any(|name| matches!(name.as_ref(), "svg" | "math"))
                {
                    return TokenSinkResult::Continue;
                }
                let raw = match tag.name.as_ref() {
                    "script" => Some(RawKind::ScriptData),
                    "style" | "iframe" | "xmp" | "noembed" | "noframes" => Some(RawKind::Rawtext),
                    "title" | "textarea" => Some(RawKind::Rcdata),
                    _ => None,
                };
                builder.start(tag);
                if let Some(kind) = raw {
                    return TokenSinkResult::RawData(kind);
                }
            }
            Token::CharacterTokens(text) if builder.discard.is_none() => {
                if let Some(style) = &mut builder.style {
                    style.push_str(&text);
                } else {
                    builder.escape(&text);
                }
            }
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

impl Builder<'_> {
    fn remaining(&self) -> usize {
        LIMIT.saturating_sub(self.output.len() + "</html>".len())
    }

    fn push(&mut self, value: &str) {
        if self.output.len() + value.len() > LIMIT {
            self.excessive = true;
        } else {
            self.output.push_str(value);
        }
    }

    fn escape(&mut self, value: &str) {
        let mut start = 0;
        for (index, ch) in value.match_indices(['&', '<', '>', '"']) {
            self.push(&value[start..index]);
            self.push(match ch {
                "&" => "&amp;",
                "<" => "&lt;",
                ">" => "&gt;",
                _ => "&quot;",
            });
            start = index + 1;
            if self.excessive {
                return;
            }
        }
        self.push(&value[start..]);
    }

    fn close_implied(&mut self, next: &str) {
        let floor = self.discard.unwrap_or_default();
        while let Some(index) = self.stack[floor..].iter().rposition(|open| !open.inline) {
            let index = floor + index;
            if !implied_end(&self.stack[index].name, next) {
                break;
            }
            while let Some(open) = self.stack[index..].last() {
                self.close(&open.name.clone());
            }
        }
    }

    fn start(&mut self, tag: Tag) {
        let name = tag.name.as_ref();
        self.close_implied(name);
        if !listed(VOID, name) {
            if self.stack.len() >= 64 {
                self.excessive = true;
                return;
            }
            self.stack.push(OpenElement {
                name: tag.name.clone(),
                inline: listed(INLINE, name),
            });
        }
        if self.discard.is_some() {
            return;
        }
        if listed(DISCARD, name) {
            self.discard = Some(self.stack.len());
        } else if name == "style" {
            self.style = Some(String::new());
        } else if name == "link" {
            self.link(&tag);
        } else if listed(ELEMENTS, name) {
            self.push("<");
            self.push(name);
            for attribute in tag.attrs {
                self.attribute(name, attribute.name.local.as_ref(), &attribute.value);
            }
            self.push(">");
        }
    }

    fn close(&mut self, name: &LocalName) {
        let Some(index) = self.stack.iter().rposition(|open| &open.name == name) else {
            return;
        };
        if let Some(depth) = self.discard {
            if index + 1 < depth {
                return;
            }
            if index + 1 == depth {
                self.discard = None;
            }
            self.stack.truncate(index);
            return;
        }
        self.stack.truncate(index);
        if &**name == "style" {
            if let Some(css) = self.style.take() {
                self.sheet(self.path, &css, false);
            }
        } else if listed(ELEMENTS, name) {
            self.push("</");
            self.push(name);
            self.push(">");
        }
    }

    fn link(&mut self, tag: &Tag) {
        let attr = |name: &str| {
            tag.attrs
                .iter()
                .find(|a| &*a.name.local == name)
                .map(|a| a.value.as_ref())
        };
        if attr("rel").is_some_and(|rel| rel.eq_ignore_ascii_case("stylesheet"))
            && let Some(href) = attr("href")
            && let Some((from, css)) = self.assets.sheet(self.path, href)
        {
            self.sheet(&from, &css, true);
        }
    }

    fn sheet(&mut self, from: &Path, sheet: &str, linked: bool) {
        let limit = self.remaining().saturating_sub(15);
        match css::clean(sheet, false, &mut self.assets, from, limit) {
            Some(css) if !css.is_empty() => {
                self.push("<style>");
                self.push(&css);
                self.push("</style>");
            }
            None if !linked => self.excessive = true,
            _ => {}
        }
    }

    fn attribute(&mut self, tag: &str, name: &str, value: &str) {
        let limit = self.remaining().saturating_sub(name.len() + 5);
        let cleaned;
        let value = match name {
            "src" if tag == "img" => {
                let Some(image) = self.assets.image(self.path, value, limit) else {
                    return;
                };
                cleaned = image;
                &cleaned
            }
            "style" => {
                let Some(style) = css::clean(value, true, &mut self.assets, self.path, limit)
                else {
                    self.excessive = true;
                    return;
                };
                cleaned = style;
                &cleaned
            }
            _ if listed(ATTRIBUTES, name) => value,
            _ => return,
        };
        self.push(" ");
        self.push(name);
        self.push("=\"");
        self.escape(value);
        self.push("\"");
    }
}
