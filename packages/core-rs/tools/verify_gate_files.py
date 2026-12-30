"""Shared source reads for the gate: each file is opened once, many at a time.

Endpoint security can add milliseconds to every open, so sequential reads dominate the run.
"""
from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

READERS = 48
SKIPPED = ('target', '.git', '__pycache__', 'node_modules')

_contents: dict[Path, bytes] = {}
_trees: dict[Path, list[Path]] = {}


def _list_directory(directory: Path) -> tuple[list[Path], list[Path]]:
    children, files = [], []
    with os.scandir(directory) as entries:
        for entry in entries:
            if not entry.is_dir(follow_symlinks=False):
                files.append(directory / entry.name)
            elif entry.name not in SKIPPED:
                children.append(directory / entry.name)
    return children, files


def _walk(root: Path) -> list[Path]:
    found, level = [], [root]
    with ThreadPoolExecutor(READERS) as pool:
        while level:
            listings = list(pool.map(_list_directory, level))
            level = [child for children, _ in listings for child in children]
            found.extend(path for _, files in listings for path in files)
    return sorted(found)


def tree_files(root: Path) -> list[Path]:
    """Every file under `root`, sorted, from the preloaded walk when one covers it."""
    for walked, files in _trees.items():
        if root.is_relative_to(walked):
            return [path for path in files if path.is_relative_to(root)] if root != walked else files
    return _walk(root)


@lru_cache(maxsize=None)
def resolved(path: Path) -> Path:
    return path.resolve()


def rust_files(root: Path) -> list[Path]:
    return [path for path in tree_files(root) if path.suffix == '.rs']


def _read(path: Path) -> bytes | None:
    try:
        return path.read_bytes()
    except OSError:
        return None


def preload(root: Path) -> None:
    """Walks `root` and reads its files once, so later lookups under it open nothing."""
    paths = _trees[root] = _walk(root)
    with ThreadPoolExecutor(READERS) as pool:
        for path, data in zip(paths, pool.map(_read, paths)):
            if data is not None:
                _contents[path] = data


def read_source(path: Path) -> str:
    """The file's text; raises like `read_text` when it is missing or not UTF-8."""
    data = _contents.get(path)
    text = (path.read_bytes() if data is None else data).decode('utf-8')
    return text.replace('\r\n', '\n').replace('\r', '\n')
