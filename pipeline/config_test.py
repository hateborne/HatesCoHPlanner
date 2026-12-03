"""Tests for pipeline/config.py's shared cache: python -m unittest pipeline.config_test (run by CI).

The checkouts are folders made here with git's own files written by hand: no git process runs.
"""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from pipeline import config


def worktree(root: Path, name: str, relative: bool = False) -> tuple[Path, Path]:
    """Lay out a main checkout and one linked worktree the way git writes them.

    @param root An empty folder.
    @param name The worktree's name.
    @param relative Write the commondir file as git does (relative); else absolute.
    @return The main checkout and the worktree.
    """
    main = root / "main"
    gitdir = main / ".git" / "worktrees" / name
    gitdir.mkdir(parents=True)
    (gitdir / "commondir").write_text("../..\n" if relative else f"{(main / '.git').resolve()}\n", encoding="utf-8")
    wt = main / ".claude" / "worktrees" / name
    wt.mkdir(parents=True)
    (wt / ".git").write_text(f"gitdir: {gitdir.resolve()}\n", encoding="utf-8")
    return main, wt


class MainCheckoutTest(unittest.TestCase):
    """main_checkout: a worktree leads to the main checkout, anything else to itself."""

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()

    def test_main_checkout_is_itself(self) -> None:
        main = self.root / "main"
        (main / ".git").mkdir(parents=True)
        self.assertEqual(config.main_checkout(main), main)

    def test_worktree_finds_the_main_checkout(self) -> None:
        for relative in (True, False):
            with self.subTest(relative=relative):
                main, wt = worktree(self.root / str(relative), "wt", relative=relative)
                self.assertEqual(config.main_checkout(wt), main.resolve())

    def test_relative_gitdir(self) -> None:
        main, wt = worktree(self.root, "wt", relative=True)
        (wt / ".git").write_text("gitdir: ../../../.git/worktrees/wt\n", encoding="utf-8")
        self.assertEqual(config.main_checkout(wt), main.resolve())

    def test_submodule_is_itself(self) -> None:
        sub = self.root / "super" / "sub"
        sub.mkdir(parents=True)
        (self.root / "super" / ".git" / "modules" / "sub").mkdir(parents=True)
        (sub / ".git").write_text("gitdir: ../.git/modules/sub\n", encoding="utf-8")
        self.assertEqual(config.main_checkout(sub), sub)

    def test_bare_repository_is_itself(self) -> None:
        bare = self.root / "repo.git"
        (bare / "worktrees" / "wt").mkdir(parents=True)
        (bare / "worktrees" / "wt" / "commondir").write_text("../..\n", encoding="utf-8")
        wt = self.root / "wt"
        wt.mkdir()
        (wt / ".git").write_text(f"gitdir: {bare / 'worktrees' / 'wt'}\n", encoding="utf-8")
        self.assertEqual(config.main_checkout(wt), wt)

    def test_unreadable_files_are_itself(self) -> None:
        for text in ("", "not a gitdir line", "gitdir: missing/folder"):
            with self.subTest(text=text):
                wt = self.root / f"wt{len(text)}"
                wt.mkdir()
                (wt / ".git").write_text(text, encoding="utf-8")
                self.assertEqual(config.main_checkout(wt), wt)

    def test_no_git_is_itself(self) -> None:
        self.assertEqual(config.main_checkout(self.root), self.root)


class OutPathTest(unittest.TestCase):
    """out_path: the cache's own files are the one place outside the repository it allows."""

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cache = Path(tmp.name).resolve() / "shared" / ".cache"
        patcher = mock.patch.object(config, "CACHE_DIR", self.cache)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_cache_file_outside_the_repo(self) -> None:
        p = config.out_path(self.cache / "live.pickle")
        self.assertEqual(p, self.cache / "live.pickle")
        self.assertTrue(self.cache.is_dir())

    def test_below_or_beside_the_cache_is_refused(self) -> None:
        for p in (self.cache / "sub" / "x.json", self.cache.parent / "x.json", self.cache / ".." / "x.json"):
            with self.subTest(p=p), self.assertRaises(RuntimeError):
                config.out_path(p)

    def test_inside_the_repo_still_allowed(self) -> None:
        self.assertEqual(config.out_path(config.REPO / "pipeline" / "report.md").parent, config.REPO / "pipeline")


class CacheFilesTest(unittest.TestCase):
    """temp_path, replace_file and prune_cache: worktrees writing the shared cache at once."""

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cache = Path(tmp.name).resolve()
        patcher = mock.patch.object(config, "CACHE_DIR", self.cache)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_temp_path_names_the_process(self) -> None:
        a = config.temp_path(self.cache / "live.pickle")
        with mock.patch.object(config.os, "getpid", return_value=os.getpid() + 1):
            b = config.temp_path(self.cache / "live.pickle")
        self.assertNotEqual(a, b)
        self.assertEqual(a.parent, self.cache)
        self.assertTrue(a.name.startswith("live.pickle.") and a.name.endswith(".tmp"))

    def test_replace_file_waits_out_a_reader(self) -> None:
        tmp, dst = self.cache / "x.tmp", self.cache / "x"
        tmp.write_bytes(b"new")
        real = config.os.replace
        calls = []

        def held(a, b):
            calls.append(a)
            if len(calls) < 3:
                raise PermissionError("held open")
            real(a, b)

        with mock.patch.object(config.os, "replace", held), mock.patch.object(config.time, "sleep"):
            config.replace_file(tmp, dst)
        self.assertEqual(len(calls), 3)
        self.assertEqual(dst.read_bytes(), b"new")

    def test_replace_file_gives_up_and_cleans_up(self) -> None:
        tmp = self.cache / "x.tmp"
        tmp.write_bytes(b"new")
        with (
            mock.patch.object(config.os, "replace", side_effect=PermissionError("held open")),
            mock.patch.object(config.time, "sleep"),
            self.assertRaises(PermissionError),
        ):
            config.replace_file(tmp, self.cache / "x", tries=2)
        self.assertFalse(tmp.exists())

    def test_prune_keeps_the_newest_and_the_one_in_use(self) -> None:
        names = ["live.pickle"] + [f"live-{i:012x}.pickle" for i in range(5)]
        for t, name in enumerate(names):
            p = self.cache / name
            p.write_bytes(b"")
            os.utime(p, (1000 + t, 1000 + t))
        others = ["live-thunderspy.pickle", f"live-thunderspy-{0:012x}.pickle", "mids-powers-abc.json"]
        for name in others:
            (self.cache / name).write_bytes(b"")
        keep = self.cache / names[0]  # the oldest, but the one just used
        config.prune_cache("live", keep, count=3)
        left = sorted(p.name for p in self.cache.iterdir())
        self.assertEqual(left, sorted([names[0], names[5], names[4]] + others))


if __name__ == "__main__":
    unittest.main()
