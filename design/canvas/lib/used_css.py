"""Keeps the CSS a board can use, one rule per line, so a new class elsewhere in the app changes no other board."""
import html
import re

GROUPS = re.compile(r"@(?:layer|media|supports|container|scope|starting-style)\b")
CLASS = re.compile(r"\.((?:\\[0-9a-fA-F]{1,6}\s?|\\.|[\w-]|[^\x00-\x7f])+)")
ESCAPE = re.compile(r"\\(?:([0-9a-fA-F]{1,6})\s?|(.))")
SKIP = re.compile(r"\\.|\"(?:\\.|[^\"\\])*\"|'(?:\\.|[^'\\])*'|/\*.*?\*/|url\([^\"')]*\)", re.S)
# What the canvas switches a frame between; the markup holds `{{mode}}`.
THEMES = {"dark", "light"}


def rules(css):
    """Top-level statements as (prelude, body). A statement without a block has the body None."""
    start = at = 0
    while at < len(css):
        skip = SKIP.match(css, at)
        if skip:
            at = skip.end()
        elif css[at] == ";":
            yield css[start:at].strip(), None
            start = at = at + 1
        elif css[at] == "{":
            end = closing(css, at)
            yield css[start:at].strip(), css[at + 1:end]
            start = at = end + 1
        else:
            at += 1
    if css[start:].strip():
        raise ValueError(f"Unfinished CSS: {css[start:start + 80]}")


def closing(css, at):
    depth = 0
    while at < len(css):
        skip = SKIP.match(css, at)
        if skip:
            at = skip.end()
            continue
        depth += {"{": 1, "}": -1}.get(css[at], 0)
        if depth == 0:
            return at
        at += 1
    raise ValueError("Unbalanced braces in the built CSS")


def alternatives(selector):
    """The selectors of a list, without what stands in parentheses: a class in `:not(.x)` need not be there."""
    found, depth, at = [""], 0, 0
    while at < len(selector):
        skip = SKIP.match(selector, at)
        text = skip[0] if skip else selector[at]
        at += len(text)
        depth -= text == ")"
        if depth == 0:
            if text == ",":
                found.append("")
            else:
                found[-1] += text
        depth += text == "("
    return found


def required(selector):
    unescape = lambda match: chr(int(match[1], 16)) if match[1] else match[2]
    return [{ESCAPE.sub(unescape, name) for name in CLASS.findall(one)} for one in alternatives(selector)]


def parse(css):
    """A tree to filter once per board: (prelude, body or children, required classes or None)."""
    tree = []
    for prelude, body in rules(SKIP.sub(lambda skip: "" if skip[0].startswith("/*") else skip[0], css)):
        if body is not None and GROUPS.match(prelude):
            tree.append((prelude, parse(body), None))
        else:
            tree.append((prelude, body, None if body is None or prelude.startswith("@") else required(prelude)))
    return tree


def kept(tree, classes):
    for prelude, body, needs in tree:
        if body is None:
            yield prelude + ";"
        elif isinstance(body, list):
            inner = list(kept(body, classes))
            if inner:
                yield from [prelude + "{", *inner, "}"]
        elif needs is None or any(need <= classes for need in needs):
            yield f"{prelude}{{{body}}}"


def classes_in(markup):
    names = re.findall(r'\sclass="([^"]*)"', markup)
    return THEMES.union(*(html.unescape(name).split() for name in names))


def used_css(tree, markup):
    return "\n".join(kept(tree, classes_in(markup)))
