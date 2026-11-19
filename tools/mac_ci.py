#!/usr/bin/env python3
"""Publish the outcome of a complete local qualification on one reviewed GitHub SHA."""
import argparse
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile
import uuid

REPO = "ezzye/same-end-mark-2"
CONTEXT = "Same End Mac / qualification"
REPO_URL = "https://github.com/" + REPO
DEFAULT_REPO = Path.home() / "IdeaProjects/same-end-mark-2"
DEFAULT_STATE = Path.home() / "Library/Application Support/SameEnd/mark2-mac-ci"
DEFAULT_BROWSER = (Path.home() / "Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64"
                   / "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")


class Stale(Exception):
    """The request no longer names the current trusted target."""


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def save(path, data):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, indent=2) + "\n")
    os.replace(temp, path)


def api(endpoint, *fields):
    cmd = ["gh", "api", "--hostname", "github.com", ("repos/" + REPO + "/" + endpoint).rstrip("/")]
    for name, value in fields:
        cmd.extend(["-f", name + "=" + value])
    return json.loads(subprocess.check_output(cmd, text=True, timeout=30))


def confirm_approval(pr, sha, request_id):
    if request_id is None:
        return  # A person on the Mac explicitly selected this exact SHA.
    comment = api(f"issues/comments/{request_id}")
    owner = api("")["owner"]["id"]
    if (comment["issue_url"] != f"https://api.github.com/repos/{REPO}/issues/{pr}" or
            comment["user"]["id"] != owner or comment["body"] != f"/mac-check {sha}" or
            comment["updated_at"] != comment["created_at"]):
        raise Stale("The exact-commit approval is no longer valid.")


def confirm_target(pr, sha, request_id=None):
    if pr is None:
        actual = api("git/ref/heads/main")["object"]["sha"]
    else:
        row = api(f"pulls/{pr}")
        if (row["state"] != "open" or row["base"]["ref"] != "main" or
                row["base"]["repo"]["full_name"] != REPO or
                (row["head"].get("repo") or {}).get("full_name") != REPO):
            raise Stale("This is not an open same-repository Mark 2 pull request into main.")
        actual = row["head"]["sha"]
    if actual != sha:
        raise Stale("The branch moved. Review the new commit before checking it.")
    confirm_approval(pr, sha, request_id)


def publish(receipt, state, description):
    sha = receipt["sourceCommit"]
    row = api("statuses/" + sha, ("state", state), ("context", CONTEXT),
              ("description", description[:140]),
              ("target_url", REPO_URL + "/commit/" + sha))
    # Read the entry back independently. A concurrent external writer must not
    # let us report success for a different status in the same context.
    current = api("commits/" + sha + "/status")
    entry = next((item for item in current["statuses"] if item["context"] == CONTEXT), {})
    if current["sha"] != sha or entry.get("id") != row["id"] or entry.get("state") != state:
        raise ValueError("GitHub did not confirm the submitted commit status.")
    receipt["statusId"] = row["id"]


def git(*args, cwd=None):
    return subprocess.check_output(["git", "-c", "core.hooksPath=/dev/null", *args],
                                   cwd=cwd, text=True, timeout=180).strip()


def checkouts(folder, local, sha):
    # The disposable bare repository borrows content-addressed objects from the
    # normal clone when available. Neither checkout changes the owner's index.
    bare = folder / "objects.git"
    git("init", "--bare", "--quiet", str(bare))
    git("remote", "add", "origin", REPO_URL + ".git", cwd=bare)
    if local.is_dir():
        common = Path(git("rev-parse", "--path-format=absolute", "--git-common-dir", cwd=local))
        origin = git("remote", "get-url", "origin", cwd=local)
        if origin in (REPO_URL, REPO_URL + ".git", "git@github.com:" + REPO + ".git"):
            (bare / "objects/info/alternates").write_text(str(common / "objects") + "\n")
    present = subprocess.run(["git", "cat-file", "-e", sha + "^{commit}"], cwd=bare,
                             stderr=subprocess.DEVNULL, check=False).returncode == 0
    if not present:
        git("-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
            "fetch", "--quiet", "--no-tags", "origin", sha, cwd=bare)
    for name in ("source", "reference"):
        git("worktree", "add", "--quiet", "--detach", str(folder / name), sha, cwd=bare)
        if git("rev-parse", "HEAD", cwd=folder / name) != sha:
            raise ValueError("Checkout does not match the approved SHA.")
    return git("rev-parse", sha + "^{tree}", cwd=bare)


def driver_path():
    here = Path(__file__).resolve().parent
    packaged = here / "mac-qualification.py"
    return packaged if packaged.exists() else here.parent / "apps/family-pilot/scripts/mac-qualification.py"


def run_checks(args, receipt, directory):
    with tempfile.TemporaryDirectory(prefix="mark2-ci-") as tmp:
        folder = Path(tmp).resolve()
        receipt["tree"] = checkouts(folder, args.repo, args.sha)
        save(directory / "receipt.json", receipt)
        cmd = [sys.executable, str(driver_path()), "--sha", args.sha, "--source", str(folder / "source"),
               "--reference", str(folder / "reference"), "--evidence", str(directory / "qualification"),
               "--model", str(args.model), "--browser", str(args.browser)]
        if args.npm_cache:
            cmd.extend(["--npm-cache", str(args.npm_cache)])
        env = {k: os.environ[k] for k in ("HOME", "PATH", "LANG", "TMPDIR") if k in os.environ}
        proc = subprocess.Popen(cmd, env=env, start_new_session=True)
        try:
            code = proc.wait(timeout=35 * 60)
        except (KeyboardInterrupt, subprocess.TimeoutExpired):
            os.killpg(proc.pid, signal.SIGINT)
            try:
                proc.wait(timeout=20)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()
            raise
        result = json.loads((directory / "qualification/result.json").read_text())
        return outcome(code, result, args.sha)


def scope_complete(scope, minimum):
    expected = scope.get("expectedCases", 0)
    return (isinstance(expected, int) and expected >= minimum and scope.get("exitCode") == 0
            and scope.get("passedCases") == expected and scope.get("observedCases") == expected
            and scope.get("normalCleanup") is True and scope.get("inputsVerified") is True)


def outcome(code, result, sha):
    if result.get("sourceCommit") != sha:
        raise ValueError("Missing evidence for the approved SHA.")
    if code == 0 and result.get("passed") is True and result.get("status") == "passed":
        stages = result.get("stages", {})
        required = {"inputs", "sourceBuild", "types", "toolingTests", "nodeTests", "referenceBuild", "pages",
                    "browserRuntime", "composerComponents", "composerPeers", "inputRecheck"}
        node = result.get("nodeTests", {})
        scopes = result.get("browser", {}).get("scopes", {})
        if (result.get("schemaVersion") != 1 or not required.issubset(stages)
                or any(stage.get("status") != "passed" for name, stage in stages.items()
                       if name != "toolingTests" or stage.get("status") != "not-applicable")
                or node.get("tests", 0) <= 0 or node.get("pass") != node["tests"]
                or any(node.get(k) != 0 for k in ("exitCode", "fail", "cancelled", "skipped", "todo"))
                or node.get("darwinMemoryPassed") is not True
                or result.get("pages", {}).get("byteIdentical") is not True
                or any(not scope_complete(scopes.get(k, {}), n) for k, n in (("components", 18), ("peers", 2)))):
            raise ValueError("Successful status requires complete source and browser evidence.")
        total = sum(scopes[k]["passedCases"] for k in ("components", "peers"))
        return "success", f"{node['pass']:,} Node tests, native memory, reproducible Pages and {total} Chrome browser checks passed."
    if code != 0 and result.get("status") == "failed":
        name = next((k for k, v in result.get("stages", {}).items() if v.get("status") == "failed"), "test suite")
        return "failure", "Mac qualification failed at " + name + "."
    raise ValueError("Incomplete or inconsistent Mac qualification evidence.")


def finalize(path, receipt, pr):
    try:
        confirm_target(pr, receipt["sourceCommit"], receipt.get("requestId"))
    except Stale:
        receipt.update(state="error", passed=False, detail="Superseded before publication. Check the current head.")
    save(path, receipt)
    publish(receipt, receipt["state"], receipt["detail"])
    receipt.update(published=True, finishedAt=now())
    save(path, receipt)
    print(receipt["state"] + " on " + receipt["sourceCommit"] + " · " + receipt["detail"], flush=True)
    return {"success": 0, "failure": 1, "error": 2}[receipt["state"]]


def matching_unpublished(runs, args):
    for path in sorted(runs.glob("*/receipt.json"), reverse=True):
        r = json.loads(path.read_text())
        if (r["sourceCommit"] == args.sha and r["pr"] == args.pr and r["stage"] == "finished"
                and r["context"] == CONTEXT and not r["published"] and r.get("requestId") == args.request_id):
            return path, r
    return None


def qualify(args, runs):
    confirm_target(args.pr, args.sha, args.request_id)
    cached = matching_unpublished(runs, args)
    if cached:
        return finalize(*cached, args.pr)
    run_id = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ-") + uuid.uuid4().hex[:12]
    directory = runs / run_id
    directory.mkdir(mode=0o700)
    path = directory / "receipt.json"
    receipt = dict(runId=run_id, sourceCommit=args.sha, tree=None, context=CONTEXT, pr=args.pr,
                   mode="pr" if args.pr is not None else "main", requestId=args.request_id,
                   stage="pending", state="pending", startedAt=now(), published=False, passed=False)
    save(path, receipt)
    publish(receipt, "pending", "The Mac is checking this exact commit.")
    save(path, receipt)
    try:
        state, detail = run_checks(args, receipt, directory)
    except (KeyboardInterrupt, subprocess.TimeoutExpired):
        state, detail = "error", "Mac qualification was interrupted or timed out."
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print("Local verification error:", error, file=sys.stderr)
        state, detail = "error", "The Mac could not complete or verify this run."
    receipt.update(stage="finished", state=state, passed=state == "success", detail=detail, checkedAt=now())
    save(path, receipt)
    return finalize(path, receipt, args.pr)


def interrupt(_signum, _frame):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    ref = parser.add_mutually_exclusive_group(required=True)
    ref.add_argument("--pr", type=int)
    ref.add_argument("--main", action="store_true")
    parser.add_argument("--sha", required=True, help="Exact, reviewed 40-character commit SHA")
    parser.add_argument("--request-id", type=int)
    parser.add_argument("--state-dir", type=Path, default=DEFAULT_STATE)
    parser.add_argument("--repo", type=Path, default=DEFAULT_REPO)
    parser.add_argument("--model", type=Path, default=DEFAULT_REPO / "apps/family-pilot/.local/asr/ggml-tiny.en-q5_1.bin")
    parser.add_argument("--browser", type=Path, default=DEFAULT_BROWSER)
    parser.add_argument("--npm-cache", type=Path)
    args = parser.parse_args()
    if (not re.fullmatch("[0-9a-f]{40}", args.sha) or args.pr is not None and args.pr < 1
            or args.request_id is not None and (args.request_id < 1 or args.pr is None)):
        parser.error("Use a full lowercase commit SHA and positive pull request or approval numbers.")
    if sys.platform != "darwin":
        parser.error("This check requires the Mac.")
    os.umask(0o077)
    signal.signal(signal.SIGTERM, interrupt)
    runs = args.state_dir.expanduser().resolve() / "runs"
    runs.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (runs.parent / "qualification.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("A Mac qualification is already running.", file=sys.stderr)
            return 75
        try:
            return qualify(args, runs)
        except (OSError, KeyError, ValueError, subprocess.SubprocessError, Stale, KeyboardInterrupt) as error:
            print("GitHub qualification incomplete:", error, file=sys.stderr)
            return 2


if __name__ == "__main__":
    sys.exit(main())
