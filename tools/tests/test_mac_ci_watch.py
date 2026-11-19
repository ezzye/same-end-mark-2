import json
import os
from pathlib import Path
import plistlib
import subprocess
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from tools import mac_ci_watch as watch


HEAD = "a" * 40
MAIN = "b" * 40
TREE = "e" * 40
REPOSITORY_ID = 16
OWNER_ID = 19
NUMBER = 7


class FixtureAPI:
    def __init__(self):
        self.responses = {
            watch.API: {"id": REPOSITORY_ID, "full_name": watch.REPO,
                        "owner": {"id": OWNER_ID}, "private": True},
            f"{watch.API}/commits/main": {"sha": MAIN, "commit": {"tree": {"sha": TREE}}},
            f"{watch.API}/pulls": [self.pull()],
            f"{watch.API}/pulls/{NUMBER}": self.pull(),
            f"{watch.API}/issues/{NUMBER}/comments": [self.comment()],
            f"{watch.API}/issues/comments/42": self.comment(),
        }
        self.calls = []

    @staticmethod
    def pull():
        return {"number": NUMBER, "state": "open",
                "base": {"ref": "main", "repo": {"id": REPOSITORY_ID}},
                "head": {"sha": HEAD, "repo": {"id": REPOSITORY_ID}}}

    @staticmethod
    def comment(comment_id=42, **fields):
        date = "2026-11-19T13:01:30Z"
        comment = {"id": comment_id, "user": {"id": OWNER_ID}, "body": f"/mac-check {HEAD}",
                   "created_at": date, "updated_at": date,
                   "issue_url": f"https://api.github.com/{watch.API}/issues/{NUMBER}"}
        comment.update(fields)
        return comment

    def get(self, endpoint, *, pages=False):
        self.calls.append((endpoint, pages))
        return self.responses[endpoint.split("?", 1)[0]]


class WatcherTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.state_dir = Path(temporary.name)
        self.api = FixtureAPI()
        self.since = watch.parse_date("2026-11-19T13:00:00Z")
        self.pr_job = watch.Job(HEAD, NUMBER, 42)

    def watcher(self):
        return watch.Watcher(self.api, self.state_dir, self.since)

    def receipt(self, name="run-1", **fields):
        run = self.state_dir / "runs" / name
        run.mkdir(parents=True, exist_ok=True)
        receipt = {"published": True, "passed": True, "state": "success", "stage": "finished",
                   "mode": "pr", "pr": NUMBER, "requestId": 42, "sourceCommit": HEAD, "tree": TREE,
                   "context": watch.CONTEXT}
        receipt.update(fields)
        (run / "receipt.json").write_text(json.dumps(receipt))

    def test_owner_authorizes_exact_current_head(self):
        self.assertEqual(self.watcher().next_job(), self.pr_job)
        self.assertEqual(self.pr_job.runner_args(), ["--pr", str(NUMBER), "--request-id", "42", "--sha", HEAD])
        self.assertFalse(any("commits/main" in endpoint for endpoint, _ in self.api.calls))

    def test_untrusted_edited_or_historical_comments_never_authorize(self):
        for changes in ({"user": {"id": 55, "login": "ezzye"}},
                        {"body": f"/mac-check {HEAD}\nsecond line"},
                        {"body": f"prefix /mac-check {HEAD}"},
                        {"body": f"/mac-check {MAIN}"},
                        {"updated_at": "2026-11-19T13:02:30Z"},
                        {"created_at": "2026-11-19T12:00:00Z", "updated_at": "2026-11-19T12:00:00Z"}):
            with self.subTest(changes=changes):
                self.api.responses[f"{watch.API}/issues/{NUMBER}/comments"] = [self.api.comment(**changes)]
                self.assertIsNone(self.watcher().next_job())

    def test_fork_or_changed_pull_never_dispatches(self):
        self.api.responses[f"{watch.API}/pulls/{NUMBER}"]["head"]["sha"] = MAIN
        self.assertIsNone(self.watcher().next_job())
        pull = self.api.responses[f"{watch.API}/pulls"][0]
        pull["head"]["repo"]["id"] = 55
        self.api.calls.clear()
        self.assertIsNone(self.watcher().next_job())
        self.assertFalse(any("/comments" in endpoint for endpoint, _ in self.api.calls))

    def test_rechecks_comment_on_the_same_issue_before_dispatch(self):
        self.api.responses[f"{watch.API}/issues/comments/42"]["issue_url"] += "1"
        self.assertIsNone(self.watcher().next_job())

    def test_scope_is_always_private_repository_identity(self):
        self.api.responses[watch.API]["private"] = False
        with self.assertRaises(watch.WatcherError):
            self.watcher().next_job()

    def test_main_requires_successful_published_tree_match(self):
        for fields in ({"published": False}, {"tree": HEAD}, {"state": "failure", "passed": False}):
            with self.subTest(fields=fields):
                self.receipt(**fields)
                self.assertNotEqual(self.watcher().next_job(), watch.Job(MAIN))
        self.receipt()
        self.assertEqual(self.watcher().next_job(), watch.Job(MAIN))

    def test_already_failed_main_is_terminal_and_scoped_separately_from_pr(self):
        # A fast-forward merge can use the same SHA and GitHub status context.
        self.api.responses[f"{watch.API}/commits/main"]["sha"] = HEAD
        self.receipt()
        self.assertEqual(self.watcher().next_job(), watch.Job(HEAD))
        self.receipt("run-2", mode="main", pr=None, requestId=None, state="failure", passed=False)
        self.assertIsNone(self.watcher().next_job())

    def test_error_is_retried_with_a_limit_and_new_comment_reopens(self):
        worker = self.watcher()
        env = {"PATH": "/usr/bin"}
        with patch.object(watch.subprocess, "run", return_value=SimpleNamespace(returncode=2)) as process:
            for now in (1000, 2000, 4000):
                with patch.object(watch.time, "time", return_value=now):
                    self.assertTrue(worker.eligible(self.pr_job))
                    worker.run_job(self.pr_job, ["reporter"], env)
                    self.assertFalse(worker.eligible(self.pr_job))
            process.assert_called_with(["reporter"] + self.pr_job.runner_args(), env=env, stdin=subprocess.DEVNULL)
        with patch.object(watch.time, "time", return_value=10000):
            self.assertFalse(worker.eligible(self.pr_job))
            self.assertTrue(worker.eligible(watch.Job(HEAD, NUMBER, 43)))

    def test_newer_approval_reopens_red_and_older_cannot_replay(self):
        worker = self.watcher()
        worker.write_attempt(self.pr_job, 1, finished=True)
        self.assertIsNone(worker.next_job())
        new = self.api.comment(43)
        self.api.responses[f"{watch.API}/issues/{NUMBER}/comments"].append(new)
        self.api.responses[f"{watch.API}/issues/comments/43"] = new
        job = worker.next_job()
        self.assertEqual(job, watch.Job(HEAD, NUMBER, 43))
        worker.write_attempt(job, 1, finished=True)
        self.api.responses[f"{watch.API}/issues/{NUMBER}/comments"].pop()
        self.assertIsNone(worker.next_job())

    def test_busy_does_not_consume_an_attempt(self):
        worker = self.watcher()
        with patch.object(watch.subprocess, "run", return_value=SimpleNamespace(returncode=75)):
            worker.run_job(self.pr_job, ["reporter"], {})
        self.assertEqual(worker.read_attempt(self.pr_job)["attempts"], 0)

    def test_checks_for_another_reporters_completed_receipt_before_dispatch(self):
        worker = self.watcher()
        job = worker.next_job()
        self.receipt()
        with patch.object(watch.subprocess, "run") as process:
            self.assertEqual(worker.run_job(job, ["reporter"], {}), 0)
            process.assert_not_called()

    def test_launch_agent_uses_absolute_paths_and_approved_local_arguments(self):
        args = SimpleNamespace(state_dir=self.state_dir, gh=Path("/opt/homebrew/bin/gh"), interval=300,
                               model=Path("/model path/to/asr.bin"), browser=None, npm_cache=None, repo=None)
        path = self.state_dir / "bin/mac_ci_watch.py"
        plist = plistlib.loads(plistlib.dumps(watch.launch_agent(args, path)))
        self.assertEqual(plist["ProgramArguments"][1:], ["-I", str(path), "--gh", str(args.gh),
                         "--state-dir", str(self.state_dir), "--model", str(args.model)])
        self.assertEqual(plist["StartInterval"], 300)
        self.assertEqual(plist["Umask"], 0o077)
        launchd_env = plist["EnvironmentVariables"]
        with patch.dict(os.environ, launchd_env, clear=True):
            reporter_path = watch.local_environment(args.gh)["PATH"].split(os.pathsep)
        for path_env in (launchd_env["PATH"].split(os.pathsep), reporter_path):
            self.assertLess(path_env.index("/opt/homebrew/opt/node@24/bin"), path_env.index("/opt/homebrew/bin"))

    def test_installer_uses_a_private_copy_and_writes_plist_without_starting_it(self):
        source = self.state_dir / "reviewed checkout"
        filenames = ("tools/mac_ci_watch.py", "tools/mac_ci.py", "apps/family-pilot/scripts/mac-qualification.py")
        for name in filenames:
            path = source / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(name)
        home = self.state_dir / "home"
        args = SimpleNamespace(state_dir=self.state_dir, gh=Path("/opt/homebrew/bin/gh"), interval=300,
                               model=None, browser=None, npm_cache=None, repo=None)
        with patch.object(watch, "__file__", str(source / filenames[0])), patch.object(Path, "home", return_value=home), \
                patch.object(watch.sys, "platform", "darwin"), patch.object(watch.subprocess, "run") as process:
            self.assertEqual(watch.install(args), 0)
            process.assert_not_called()
        for name in filenames:
            self.assertEqual((self.state_dir / "bin" / Path(name).name).read_text(), name)
        plist_path = home / "Library/LaunchAgents" / f"{watch.LABEL}.plist"
        with plist_path.open("rb") as handle:
            plist = plistlib.load(handle)
        self.assertEqual(plist["ProgramArguments"][2], str(self.state_dir / "bin/mac_ci_watch.py"))
        self.assertIsNotNone(watch.parse_date((self.state_dir / "watch-enabled-at").read_text()))

    def test_cli_tokens_not_inherited_by_watcher_or_reporter(self):
        with patch.dict(os.environ, {"GH_TOKEN": "placeholder", "GITHUB_TOKEN": "placeholder"}):
            env = watch.local_environment(Path("/opt/homebrew/bin/gh"))
        self.assertNotIn("GH_TOKEN", env)
        self.assertNotIn("GITHUB_TOKEN", env)
        self.assertEqual(env["GH_HOST"], "github.com")


if __name__ == "__main__":
    unittest.main()
