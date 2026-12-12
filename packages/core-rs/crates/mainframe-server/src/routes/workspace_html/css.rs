use std::path::Path;

use cssparser::{Delimiter, ParseError, Parser, ToCss, Token};

use super::assets::Assets;

const PROPERTIES: &str = "
 color background background-color background-image background-position background-size background-repeat
 font font-family font-weight font-style font-size font-variant line-height letter-spacing word-spacing
 text-align text-indent text-decoration text-transform text-shadow text-overflow white-space word-break
 overflow-wrap vertical-align direction display position top left right bottom z-index float clear
 width min-width max-width height min-height max-height aspect-ratio box-sizing box-shadow opacity
 margin margin-top margin-right margin-bottom margin-left padding padding-top padding-right padding-bottom padding-left
 border border-top border-right border-bottom border-left border-color border-width border-style border-radius
 border-collapse border-spacing table-layout caption-side overflow overflow-x overflow-y object-fit object-position
 flex flex-grow flex-shrink flex-direction flex-wrap flex-basis align-items align-self align-content
 justify-content justify-items place-items grid grid-template-columns grid-template-rows grid-column grid-row
 gap row-gap column-gap list-style-type list-style-position visibility break-inside
";

struct Style<'a, 'b> {
    assets: &'a mut Assets<'b>,
    from: &'a Path,
    limit: usize,
    output: String,
    excessive: bool,
}

type Parsed = Result<(), ParseError<()>>;

pub(super) fn clean(
    css: &str,
    inline: bool,
    assets: &mut Assets<'_>,
    from: &Path,
    limit: usize,
) -> Option<String> {
    let mut parser = Parser::new(css);
    let mut style = Style {
        assets,
        from,
        limit,
        output: String::new(),
        excessive: false,
    };
    if inline {
        style.declarations(&mut parser);
    } else {
        style.rules(&mut parser);
    }
    (!style.excessive).then_some(style.output)
}

impl Style<'_, '_> {
    fn push(&mut self, value: &str) {
        if self.output.len() + value.len() > self.limit {
            self.excessive = true;
        } else {
            self.output.push_str(value);
        }
    }

    fn rules(&mut self, parser: &mut Parser<'_>) {
        let stops = Delimiter::CurlyBracketBlock | Delimiter::Semicolon;
        while !parser.is_exhausted() && !self.excessive {
            let start = self.output.len();
            let valid = parser
                .parse_until_before(stops, |p| self.selector(p))
                .is_ok();
            if !matches!(parser.next(), Ok(Token::CurlyBracketBlock)) || !valid {
                self.output.truncate(start);
                continue;
            }
            self.push("{");
            let before = self.output.len();
            let result: Parsed = parser.parse_nested_block(|p| {
                self.declarations(p);
                Ok(())
            });
            if result.is_err() || self.output.len() == before {
                self.output.truncate(start);
            } else {
                self.push("}");
            }
        }
    }

    fn selector(&mut self, parser: &mut Parser<'_>) -> Parsed {
        while let Ok(token) = parser.next_including_whitespace() {
            match token {
                Token::Ident(_)
                | Token::IDHash(_)
                | Token::Comma
                | Token::Colon
                | Token::WhiteSpace(_)
                | Token::Delim('.' | '*' | '>' | '+' | '~') => {
                    self.token(token);
                }
                _ => return Err(ParseError::custom(())),
            }
        }
        Ok(())
    }

    fn declarations(&mut self, parser: &mut Parser<'_>) {
        while !parser.is_exhausted() && !self.excessive {
            let start = self.output.len();
            let result: Parsed = parser.parse_until_after(Delimiter::Semicolon, |p| {
                let ident = p.expect_ident()?;
                let name = if custom_property(ident) {
                    ident.to_string()
                } else {
                    let name = ident.to_ascii_lowercase();
                    if !PROPERTIES.split_ascii_whitespace().any(|key| key == name) {
                        return Err(ParseError::custom(()));
                    }
                    name
                };
                p.expect_colon()?;
                self.push(&name);
                self.push(":");
                let images = matches!(name.as_str(), "background" | "background-image");
                self.value(p, images, 0)?;
                self.push(";");
                Ok(())
            });
            if result.is_err() {
                self.output.truncate(start);
            }
        }
    }

    fn token(&mut self, token: &Token<'_>) {
        let value = token.to_css_string();
        if value.contains('<') {
            self.push(&value.replace('<', "\\3c "));
        } else {
            self.push(&value);
        }
    }

    fn value(&mut self, p: &mut Parser<'_>, images: bool, depth: usize) -> Parsed {
        if depth > 64 {
            self.excessive = true;
            return Err(ParseError::custom(()));
        }
        while let Ok(token) = p.next_including_whitespace_and_comments().cloned() {
            match &token {
                Token::UnquotedUrl(url) if images => self.image(url)?,
                Token::Function(name) if images && name.eq_ignore_ascii_case("url") => {
                    let url = p.parse_nested_block(|p| Ok(p.expect_string_cloned()?))?;
                    self.image(&url)?;
                }
                Token::Function(name) if safe_function(name) => {
                    self.token(&token);
                    p.parse_nested_block(|p| self.value(p, false, depth + 1))?;
                    self.push(")");
                }
                Token::Comment(_) => self.push(" "),
                Token::Ident(_)
                | Token::Number { .. }
                | Token::Dimension { .. }
                | Token::Percentage { .. }
                | Token::Hash(_)
                | Token::IDHash(_)
                | Token::QuotedString(_)
                | Token::WhiteSpace(_)
                | Token::Comma
                | Token::Delim('/' | '+' | '-' | '*' | '!') => self.token(&token),
                _ => return Err(ParseError::custom(())),
            }
            if self.excessive {
                return Err(ParseError::custom(()));
            }
        }
        Ok(())
    }

    fn image(&mut self, url: &str) -> Parsed {
        let remaining = self.limit.saturating_sub(self.output.len() + 8);
        let image = self
            .assets
            .image(self.from, url, remaining)
            .ok_or_else(|| ParseError::custom(()))?;
        self.push("url(");
        self.push(&image);
        self.push(")");
        Ok(())
    }
}

fn custom_property(name: &str) -> bool {
    name.starts_with("--")
        && name.len() > 2
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn safe_function(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "rgb"
            | "rgba"
            | "hsl"
            | "hsla"
            | "var"
            | "calc"
            | "min"
            | "max"
            | "clamp"
            | "repeat"
            | "minmax"
            | "linear-gradient"
            | "radial-gradient"
    )
}
