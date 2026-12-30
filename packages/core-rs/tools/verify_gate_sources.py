"""Resolve test-only Rust source membership from masked module declarations."""
from __future__ import annotations

import json
import re
import tomllib
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

from verify_gate_files import read_source, resolved, rust_files
from verify_gate_lexer import mask_code

ATTRS = r'(?:#\s*\[[^\]]*\]\s*)*'
CFG_TEST = re.compile(r'#\s*\[\s*cfg\s*\(\s*test\s*\)\s*\]')
MODULE = re.compile(ATTRS + r'(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*([;{])')
MODULE_KEYWORD = re.compile(r'\bmod\s')
INCLUDE = re.compile(r'\binclude\s*!\s*\(([^)]*)\)')
PATH = re.compile(r'#\s*\[\s*path\s*=([^\]]+)\]')


def source_root(path: Path) -> Path:
    for parent in path.resolve().parents:
        if (parent / 'Cargo.toml').is_file():
            return parent
    return path.resolve().parent


def braces(masked: str) -> dict[int, int]:
    stack, pairs = [], {}
    for match in re.finditer(r'[{}]', masked):
        if match[0] == '{':
            stack.append(match.start())
        elif stack:
            pairs[stack.pop()] = match.end()
    return pairs


@lru_cache(maxsize=None)
def test_spans(masked: str, text: str | None = None) -> list[tuple[int, int]]:
    spans = []
    attrs = list(CFG_TEST.finditer(masked))
    if text is not None:
        pattern = r'#\[cfg\(any\(test,\s*feature\s*=\s*"test-support"\)\)\]'
        attrs.extend(m for m in re.finditer(pattern, text) if masked[m.start()] == '#')
    pairs = braces(masked) if attrs else {}
    for attr in attrs:
        depth = 0
        for pos in range(attr.end(), len(masked)):
            char = masked[pos]
            if char in '([<':
                depth += 1
            elif char in ')]>':
                depth = max(0, depth - 1)
            elif depth == 0 and char in ',};{':
                stop = pairs.get(pos) if char == '{' else pos + (char != '}')
                if stop is not None:
                    spans.append((attr.start(), stop))
                break
    return spans


def in_test_span(spans: list[tuple[int, int]], offset: int) -> bool:
    return any(start <= offset < end for start, end in spans)


def literal_path(text: str) -> str | None:
    value = text.strip()
    raw = re.fullmatch(r'r(#*)"(.*)"\1', value, re.S)
    if raw:
        return raw[2]
    try:
        parsed = json.loads(value)
        return parsed if isinstance(parsed, str) else None
    except ValueError:
        return None


def explicit_path(match: re.Match, text: str) -> str | None:
    attr = PATH.search(match[0])
    if attr is None:
        return None
    start, end = attr.span(1)
    return literal_path(text[match.start() + start:match.start() + end])


def module_directory(path: Path) -> Path:
    return path.parent if path.stem in ('lib', 'main', 'mod') else path.with_suffix('')


def module_targets(path: Path, text: str, masked: str, crate_root: bool = False):
    modules = list(MODULE.finditer(masked)) if MODULE_KEYWORD.search(masked) else []
    pairs = braces(masked) if modules else {}
    for match in modules:
        base = path.parent if crate_root else module_directory(path)
        parents = [
            m for m in modules
            if m[2] == "{" and m.start() < match.start()
            and pairs.get(m.end() - 1, 0) > match.start()
        ]
        for parent in parents:
            base /= explicit_path(parent, text) or parent[1]
        override = explicit_path(match, text)
        if match[2] != ';':
            continue
        if override is not None:
            yield match.end() - 1, (base if parents else path.parent) / override
        else:
            yield match.end() - 1, base / (match[1] + '.rs')
            yield match.end() - 1, base / match[1] / 'mod.rs'


def references(path: Path, text: str, crate_root: bool = False):
    masked = mask_code(text)
    spans = test_spans(masked, text)
    for pos, target in module_targets(path, text, masked, crate_root):
        if target.is_file():
            yield resolved(target), in_test_span(spans, pos)
    for match in INCLUDE.finditer(masked):
        target = literal_path(text[slice(*match.span(1))])
        if target is not None and (path.parent / target).is_file():
            yield (path.parent / target).resolve(), in_test_span(spans, match.start())


def integration_test(path: Path) -> bool:
    relative = path.relative_to(source_root(path))
    return relative.parts[0] == 'tests'


def test_only_files(root: Path) -> set[Path]:
    files = {resolved(p) for p in rust_files(root)}
    incoming = defaultdict(list)
    for owner in files:
        for target, gated in references(owner, read_source(owner)):
            incoming[target].append((owner, gated))

    def test_only(path: Path, visiting: frozenset[Path]) -> bool:
        if path in visiting or (path.parent.name == "src" and path.name in ("lib.rs", "main.rs")):
            return False
        owners = incoming[path]
        if not owners:
            return integration_test(path)
        return all(gated or test_only(owner, visiting | {path}) for owner, gated in owners)

    return {path for path in files if test_only(path, frozenset())}


def integration_test_roots(crate: Path, targets: list[dict]) -> set[Path]:
    roots = set()
    for target in targets:
        if "path" in target:
            roots.add((crate / target["path"]).resolve())
            continue
        tests = crate / "tests"
        name = target["name"]
        candidates = [tests / f"{name}.rs", tests / name / "main.rs"]
        existing = [path for path in candidates if path.is_file()]
        if len(existing) == 1:
            roots.add(existing[0].resolve())
    return roots


def check_integration_sources(crates_dir: Path) -> list[str]:
    violations = []
    for manifest in sorted(crates_dir.glob("*/Cargo.toml")):
        data = tomllib.loads(manifest.read_text(encoding="utf-8"))
        if data.get("package", {}).get("autotests") is not False:
            continue
        crate = manifest.parent.resolve()
        roots = integration_test_roots(crate, data.get("test", []))
        pending = list(roots)
        registered = set()
        while pending:
            path = pending.pop()
            if path in registered or not path.is_file():
                continue
            registered.add(path)
            text = read_source(path)
            pending.extend(target for target, _ in references(path, text, path in roots))
        sources = set((crate / "tests").glob("*.rs"))
        sources.update((crate / "tests").glob("*/main.rs"))
        for path in sorted(sources - registered):
            violations.append(f"{path}: register this integration source in a test target")
    return violations
