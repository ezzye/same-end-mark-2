import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("reporter", Path(__file__).resolve().parents[1] / "mac_ci.py")
report = importlib.util.module_from_spec(spec)
spec.loader.exec_module(report)

SHA = "a" * 40
STAGES = ("inputs", "sourceBuild", "types", "toolingTests", "nodeTests", "referenceBuild",
          "pages", "browserRuntime", "composerComponents", "composerPeers", "inputRecheck")


def evidence():
    return dict(schemaVersion=1, sourceCommit=SHA, status="passed", passed=True,
                stages={s: {"status": "passed"} for s in STAGES},
                nodeTests=dict(tests=9, **{"pass": 9}, fail=0, skipped=0, todo=0, cancelled=0,
                               exitCode=0, darwinMemoryPassed=True), pages=dict(byteIdentical=True),
                browser=dict(scopes={k: dict(exitCode=0, expectedCases=n, observedCases=n, passedCases=n,
                                             normalCleanup=True, inputsVerified=True)
                                     for k, n in (("components", 18), ("peers", 2))}))


class MacStatus(unittest.TestCase):
    def test_summary_uses_measured_evidence(self):
        self.assertEqual(report.outcome(0, evidence(), SHA)[0], "success")
        self.assertIn("9 Node tests", report.outcome(0, evidence(), SHA)[1])

    def test_wrong_sha_missing_stage_and_unclean_browser_cannot_pass(self):
        r = evidence()
        del r["stages"]["referenceBuild"]
        with self.assertRaises(ValueError):
            report.outcome(0, r, SHA)
        r = evidence()
        r["browser"]["scopes"]["peers"]["normalCleanup"] = False
        with self.assertRaises(ValueError):
            report.outcome(0, r, SHA)
        with self.assertRaises(ValueError):
            report.outcome(0, evidence(), "b"*40)
        with self.assertRaises(ValueError):
            report.outcome(0, {"passed": True, "status": "passed", "sourceCommit": SHA}, SHA)

    def test_test_failure_and_interruption(self):
        r = evidence()
        r.update(status="failed", passed=False)
        r["stages"]["nodeTests"]["status"] = "failed"
        self.assertEqual(report.outcome(1, r, SHA), ("failure", "Mac qualification failed at nodeTests."))
        r["status"] = "interrupted"
        with self.assertRaises(ValueError):
            report.outcome(1, r, SHA)

    def test_owner_comment_is_bound_to_same_pr_and_sha(self):
        comment = dict(issue_url=f"https://api.github.com/repos/{report.REPO}/issues/5", body="/mac-check "+SHA,
                       user={"id": 99}, created_at="then", updated_at="then")
        with patch.object(report, "api", side_effect=[comment, {"owner": {"id": 99}}]):
            report.confirm_approval(5, SHA, 34)
        for mutation in ({"user": {"id": 17}}, {"updated_at": "later"}, {"body": "/mac-check "+("b"*40)},
                         {"issue_url": f"https://api.github.com/repos/{report.REPO}/issues/6"}):
            with patch.object(report, "api", side_effect=[{**comment, **mutation}, {"owner": {"id": 99}}]):
                with self.assertRaises(report.Stale):
                    report.confirm_approval(5, SHA, 34)

    def test_final_head_change_publishes_error_only_on_original_sha(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"receipt.json"
            r = dict(sourceCommit=SHA, state="success", passed=True, detail="passed")
            with patch.object(report, "confirm_target", side_effect=report.Stale()), patch.object(report, "publish") as post:
                with contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(report.finalize(path, r, 5), 2)
                self.assertEqual(post.call_args.args[0]["sourceCommit"], SHA)
                self.assertEqual(post.call_args.args[1], "error")
                self.assertFalse(json.loads(path.read_text())["passed"])

    def test_unconfirmed_write_is_never_recorded_as_published(self):
        r = dict(sourceCommit=SHA, statusId=None)
        with patch.object(report, "api", side_effect=[{"id": 9},
            {"sha": SHA, "statuses": [{"context": report.CONTEXT, "id": 8, "state": "success"}]}]):
            with self.assertRaises(ValueError):
                report.publish(r, "success", "passed")
        self.assertIsNone(r["statusId"])
