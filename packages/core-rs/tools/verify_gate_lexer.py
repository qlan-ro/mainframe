"""Rust literal and comment masking used by the forbidden-pattern gate."""
import re
from functools import lru_cache

# The only places a comment or a literal can open; the lexer jumps from one to the next.
_OPENER = re.compile(r"[\"'/]|b?r(?=[\"#])|b(?=[\"'])")
_BLOCK_EDGE = re.compile(r"/\*|\*/")
_NOT_NEWLINE = re.compile(r"[^\n]")


def _is_ident_char(ch: str) -> bool:
    return ch.isalnum() or ch == "_"


@lru_cache(maxsize=None)
def mask_code(text: str) -> str:
    """Returns a copy of `text` with string literals, char literals, and
    comments replaced by spaces (newlines preserved), leaving only real code
    tokens. String/char/comment forbidden-word matches and stray braces vanish;
    line count and column positions are unchanged."""
    parts, copied, i = [], 0, 0
    while opener := _OPENER.search(text, i):
        start = opener.start()
        end = _literal_end(text, start)
        if end is None:
            i = start + 1
            continue
        parts.append(text[copied:start])
        parts.append(_NOT_NEWLINE.sub(" ", text[start:end]))
        copied = i = end
    parts.append(text[copied:])
    return "".join(parts)


def _literal_end(text: str, i: int) -> int | None:
    """Returns the index just past the comment or literal that opens at `i`,
    or None when nothing opens there."""
    n = len(text)
    c = text[i]
    nxt = text[i + 1] if i + 1 < n else ""

    if c == "/":
        if nxt == "/":
            end = text.find("\n", i)
            return n if end == -1 else end
        return _block_comment_end(text, i) if nxt == "*" else None
    if c == '"':
        return _scan_quoted(text, i, '"', n)
    if c == "'":
        return _char_literal_end(text, i, nxt)

    # Prefixed literals open only at a token boundary.
    if i > 0 and _is_ident_char(text[i - 1]):
        return None
    if c == "b" and nxt in ('"', "'"):
        return _scan_quoted(text, i + 1, nxt, n)
    return _raw_string_end(text, i + 1 if c == "r" else i + 2)


def _block_comment_end(text: str, i: int) -> int:
    """`/* … */`, nestable in Rust."""
    depth, pos = 1, i + 2
    while depth:
        edge = _BLOCK_EDGE.search(text, pos)
        if edge is None:
            return len(text)
        depth += 1 if edge[0] == "/*" else -1
        pos = edge.end()
    return pos


def _raw_string_end(text: str, hashes: int) -> int | None:
    """`(b)r"…"` or `(b)r#…"…"#…`, whose hashes would start at `hashes`."""
    quote = hashes
    while text[quote:quote + 1] == "#":
        quote += 1
    if text[quote:quote + 1] != '"':
        return None
    terminator = '"' + "#" * (quote - hashes)
    end = text.find(terminator, quote + 1)
    return len(text) if end == -1 else end + len(terminator)


def _char_literal_end(text: str, i: int, nxt: str) -> int | None:
    """A char literal, or None for a lifetime (`'a`) or a loop label."""
    if nxt == "\\":
        end = text.find("'", i + 3)
        return len(text) if end == -1 else end + 1
    return i + 3 if text[i + 2:i + 3] == "'" else None


def _scan_quoted(text: str, quote_pos: int, quote: str, n: int) -> int:
    """Returns the index just past a `"…"`/`'…'` literal that opens at
    `quote_pos`, honoring `\\`-escapes."""
    j = quote_pos + 1
    while j < n:
        if text[j] == "\\":
            j += 2
            continue
        if text[j] == quote:
            return j + 1
        j += 1
    return n
