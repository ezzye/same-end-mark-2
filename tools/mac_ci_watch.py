#!/usr/bin/env python3
"""Poll for owner-authorized Same End Mac qualification jobs."""

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import fcntl
import json
import os
from pathlib import Path
import plistlib
import re
import shlex
import shutil
import subprocess
import sys
from tempfile import NamedTemporaryFile
import time
from typing import Optional
from urllib.parse import urlencode


REPO = "ezzye/same-end-mark-2"
API = f"repos/{REPO}"
CONTEXT = "Same End Mac / qualification"
LABEL = "com.sameend.mark2.mac-ci"
STATE_DIR = Path.home() / "Library/Application Support/SameEnd/mark2-mac-ci"
SHA = re.compile(r"[0-9a-f]{40}")
RETRY_SECONDS = (600, 1800, 3600)
RUNNER_OPTIONS = ("model", "browser", "npm-cache", "repo")
BREW_PREFIXES = ("/opt/homebrew", "/usr/local")
NODE_PATHS = tuple(f"{prefix}/opt/node@24/bin" for prefix in BREW_PREFIXES)
SYSTEM_PATHS = ("/usr/bin", "/bin", "/usr/sbin", "/sbin")


class WatcherError(Exception):
    """An operational failure which can be logged without remote content."""


def object_value(value):
    return value if isinstance(value, dict) else {}


def positive_int(value):
    return type(value) is int and value > 0


def valid_sha(value):
    return isinstance(value, str) and SHA.fullmatch(value) is not None


def parse_date(value):
    if not isinstance(value, str):
        return None
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return date if date.tzinfo is not None else None


def atomic_write(path, data):
    with NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temporary_path = Path(temp.name)
        try:
            temp.write(data)
            temp.close()
            temporary_path.replace(path)
        finally:
            temporary_path.unlink(missing_ok=True)


def enable_time(state_dir):
    path = state_dir / "watch-enabled-at"
    if not path.exists():
        atomic_write(path, datetime.now(timezone.utc).isoformat().encode())
    since = parse_date(path.read_text().strip())
    if since is None:
        raise WatcherError("Invalid watcher enable time")
    return since


def trusted_path(gh, extra=()):
    paths = NODE_PATHS + (str(gh.parent),) + tuple(extra) + SYSTEM_PATHS
    return os.pathsep.join(dict.fromkeys(path for path in paths if path))


def local_environment(gh):
    env = os.environ.copy()
    for name in ("GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "GH_DEBUG"):
        env.pop(name, None)
    env.update({"GH_HOST": "github.com", "GH_PROMPT_DISABLED": "1", "GH_NO_UPDATE_NOTIFIER": "1",
                "GIT_TERMINAL_PROMPT": "0"})
    env["PATH"] = trusted_path(gh, env.get("PATH", os.defpath).split(os.pathsep))
    return env


class GitHub:
    def __init__(self, gh, env):
        self.gh = gh
        self.env = env
        self.deadline = time.monotonic() + 90

    def get(self, endpoint, *, pages=False):
        time_left = self.deadline - time.monotonic()
        if time_left <= 0:
            raise WatcherError("GitHub polling exceeded 90 seconds")
        command = [str(self.gh), "api", "--hostname", "github.com", "--method", "GET"]
        if pages:
            command += ["--paginate", "--slurp"]
        try:
            result = subprocess.run(
                command + [endpoint], env=self.env, timeout=min(time_left, 30),
                stdin=subprocess.DEVNULL, capture_output=True, check=True,
            )
            data = json.loads(result.stdout)
        except (OSError, subprocess.SubprocessError, ValueError):
            raise WatcherError("GitHub read failed; check local gh authentication and connectivity") from None
        if pages:
            if not isinstance(data, list) or not all(isinstance(page, list) for page in data):
                raise WatcherError("Unexpected GitHub pagination response")
            return [object_value(item) for page in data for item in page]
        if not isinstance(data, dict):
            raise WatcherError("Unexpected GitHub response")
        return data


@dataclass(frozen=True)
class Job:
    sha: str
    pr: Optional[int] = None
    request_id: Optional[int] = None

    @property
    def mode(self):
        return "pr" if self.pr is not None else "main"

    @property
    def key(self):
        return f"pr-{self.pr}-{self.sha}" if self.pr is not None else f"main-{self.sha}"

    def runner_args(self):
        scope = ["--main"] if self.pr is None else [
            "--pr", str(self.pr), "--request-id", str(self.request_id),
        ]
        return scope + ["--sha", self.sha]


def pull_head(pull, repo_id):
    head, base = object_value(pull.get("head")), object_value(pull.get("base"))
    sha = head.get("sha")
    if (pull.get("state") == "open" and base.get("ref") == "main"
            and object_value(head.get("repo")).get("id") == repo_id
            and object_value(base.get("repo")).get("id") == repo_id and valid_sha(sha)):
        return sha
    return None


def is_approval(comment, owner_id, sha, since):
    created = parse_date(comment.get("created_at"))
    author_id = object_value(comment.get("user")).get("id")
    return (positive_int(comment.get("id")) and created is not None and created > since
            and comment.get("created_at") == comment.get("updated_at")
            and positive_int(author_id) and author_id == owner_id
            and comment.get("body") == f"/mac-check {sha}")


def qualification_receipts(state_dir):
    for path in (state_dir / "runs").glob("*/receipt.json"):
        try:
            receipt = object_value(json.loads(path.read_bytes()))
        except (OSError, ValueError):
            continue
        if (receipt.get("context") == CONTEXT and receipt.get("stage") == "finished"
                and receipt.get("published") is True and valid_sha(receipt.get("sourceCommit"))
                and receipt.get("mode") in ("main", "pr")):
            yield receipt


def is_finished(job, receipts):
    return any(
        receipt.get("mode") == job.mode and receipt.get("sourceCommit") == job.sha
        and receipt.get("pr") == job.pr and receipt.get("requestId") == job.request_id
        and receipt.get("state") in ("success", "failure")
        for receipt in receipts
    )


class Watcher:
    def __init__(self, api, state_dir, since):
        self.api = api
        self.state_dir = state_dir
        self.ledger = state_dir / "watch-jobs"
        self.ledger.mkdir(exist_ok=True)
        self.receipts = list(qualification_receipts(state_dir))
        self.since = since

    def read_attempt(self, job):
        path = self.ledger / f"{job.key}.json"
        try:
            entry = object_value(json.loads(path.read_bytes()))
        except FileNotFoundError:
            return {}
        except (OSError, ValueError):
            raise WatcherError("Could not read local qualification attempt history") from None
        saved_request = entry.get("requestId")
        if job.request_id is not None and positive_int(saved_request):
            if saved_request > job.request_id:
                return {"finished": True}
            if saved_request < job.request_id:
                return {}
        return entry

    def write_attempt(self, job, attempts, *, finished=False, retry_at=0):
        entry = {"attempts": attempts, "finished": finished, "retryAt": retry_at,
                 "requestId": job.request_id}
        atomic_write(self.ledger / f"{job.key}.json", json.dumps(entry).encode())

    def eligible(self, job):
        if is_finished(job, self.receipts):
            return False
        entry = self.read_attempt(job)
        return (not entry.get("finished", False) and entry.get("attempts", 0) < len(RETRY_SECONDS)
                and entry.get("retryAt", 0) <= time.time())

    def main_job(self):
        if not any(receipt.get("state") == "success" and receipt.get("passed") is True
                   and valid_sha(receipt.get("tree")) for receipt in self.receipts):
            return None
        current = self.api.get(f"{API}/commits/main")
        sha = current.get("sha")
        commit = object_value(current.get("commit"))
        tree = object_value(commit.get("tree")).get("sha")
        if not valid_sha(sha) or not valid_sha(tree):
            raise WatcherError("GitHub returned an invalid main commit or tree")
        if any(receipt.get("state") == "success" and receipt.get("passed") is True
               and receipt.get("tree") == tree for receipt in self.receipts):
            job = Job(sha)
            if self.eligible(job):
                return job
        return None

    def next_job(self):
        repo = self.api.get(API)
        repo_id = repo.get("id")
        owner_id = object_value(repo.get("owner")).get("id")
        if (repo.get("full_name") != REPO or repo.get("private") is not True
                or not positive_int(repo_id) or not positive_int(owner_id)):
            raise WatcherError("GitHub identity check for the private Same End repository failed")
        job = self.main_job()
        if job is not None:
            return job

        pulls = self.api.get(f"{API}/pulls?state=open&base=main&sort=created&direction=asc&per_page=100", pages=True)
        since = self.since.astimezone(timezone.utc).replace(microsecond=0).isoformat()
        query = urlencode({"per_page": 100, "since": since})
        for pull in pulls:
            number, sha = pull.get("number"), pull_head(pull, repo_id)
            if not positive_int(number) or sha is None:
                continue
            comments = self.api.get(f"{API}/issues/{number}/comments?{query}", pages=True)
            approved_ids = [comment["id"] for comment in comments
                            if is_approval(comment, owner_id, sha, self.since)]
            if not approved_ids:
                continue
            job = Job(sha, number, max(approved_ids))
            if not self.eligible(job):
                continue
            comment = self.api.get(f"{API}/issues/comments/{job.request_id}")
            current = self.api.get(f"{API}/pulls/{number}")
            if (comment.get("id") == job.request_id
                    and comment.get("issue_url") == f"https://api.github.com/{API}/issues/{number}"
                    and is_approval(comment, owner_id, sha, self.since)
                    and current.get("number") == number and pull_head(current, repo_id) == sha):
                return job
        return None

    def run_job(self, job, command, env):
        if is_finished(job, qualification_receipts(self.state_dir)):
            return 0
        previous = self.read_attempt(job).get("attempts", 0)
        attempts = previous + 1
        self.write_attempt(job, attempts, retry_at=time.time() + RETRY_SECONDS[attempts - 1])
        print(f"Starting Mac qualification for {job.key}", flush=True)
        try:
            result = subprocess.run(command + job.runner_args(), env=env, stdin=subprocess.DEVNULL)
            code = result.returncode
        except OSError:
            code = 2
        if code in (0, 1):
            self.write_attempt(job, attempts, finished=True)
        elif code == 75:
            self.write_attempt(job, previous, retry_at=time.time() + 60)
        elif attempts < len(RETRY_SECONDS):
            self.write_attempt(job, attempts, retry_at=time.time() + RETRY_SECONDS[attempts - 1])
        else:
            print(f"Automatic Mac qualification retries exhausted for {job.key}", file=sys.stderr)
        return code


def path_args(args):
    result = []
    for option in RUNNER_OPTIONS:
        value = getattr(args, option.replace("-", "_"))
        if value is not None:
            result += [f"--{option}", str(value)]
    return result


def poll(args):
    script = Path(__file__).resolve()
    reporter = script.with_name("mac_ci.py")
    if not reporter.is_file():
        raise WatcherError("Trusted Mac qualification reporter is missing")
    with (args.state_dir / "watch.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return 0
        env = local_environment(args.gh)
        watcher = Watcher(GitHub(args.gh, env), args.state_dir, enable_time(args.state_dir))
        job = watcher.next_job()
        if job is None:
            return 0
        command = [sys.executable, "-I", str(reporter), "--state-dir", str(args.state_dir)] + path_args(args)
        code = watcher.run_job(job, command, env)
        return 0 if code in (0, 1, 75) else 2


def launch_agent(args, installed_watcher):
    path = trusted_path(args.gh, (f"{prefix}/bin" for prefix in BREW_PREFIXES))
    return {
        "Label": LABEL,
        "ProgramArguments": [sys.executable, "-I", str(installed_watcher),
                             "--gh", str(args.gh), "--state-dir", str(args.state_dir)] + path_args(args),
        "EnvironmentVariables": {"PATH": path},
        "RunAtLoad": True,
        "StartInterval": args.interval,
        "WorkingDirectory": str(args.state_dir),
        "StandardOutPath": str(args.state_dir / "watch.log"),
        "StandardErrorPath": str(args.state_dir / "watch-error.log"),
        "Umask": 0o077,
    }


def install(args):
    if sys.platform != "darwin":
        raise WatcherError("The launch agent installer requires macOS")
    source = Path(__file__).resolve().parent
    files = (source / "mac_ci_watch.py", source / "mac_ci.py",
             source.parent / "apps/family-pilot/scripts/mac-qualification.py")
    if not all(path.is_file() for path in files):
        raise WatcherError("Install from a reviewed repository checkout containing the watcher, reporter and driver")

    enable_time(args.state_dir)
    installed = args.state_dir / "bin"
    installed.mkdir(exist_ok=True)
    for path in files:
        atomic_write(installed / path.name, path.read_bytes())
    plist = Path.home() / "Library/LaunchAgents" / f"{LABEL}.plist"
    plist.parent.mkdir(parents=True, exist_ok=True)
    atomic_write(plist, plistlib.dumps(launch_agent(args, installed / "mac_ci_watch.py")))

    domain = f"gui/{os.getuid()}"
    print(f"To start polling, run {shlex.join(['launchctl', 'bootstrap', domain, str(plist)])}")
    print(f"To stop polling, run {shlex.join(['launchctl', 'bootout', f'{domain}/{LABEL}'])}")
    return 0


def absolute_path(value):
    return Path(value).expanduser().absolute()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("poll", "install"), default="poll", nargs="?")
    parser.add_argument("--state-dir", default=STATE_DIR, type=absolute_path)
    parser.add_argument("--gh", default=shutil.which("gh"), type=absolute_path)
    parser.add_argument("--interval", default=300, type=int, help="seconds between installed polls (minimum 60)")
    for option in RUNNER_OPTIONS:
        parser.add_argument(f"--{option}", type=absolute_path)
    args = parser.parse_args()
    if args.gh is None or args.gh.name != "gh" or not args.gh.is_file() or not os.access(args.gh, os.X_OK):
        parser.error("provide the path to the executable GitHub CLI (gh) with --gh")
    if args.interval < 60:
        parser.error("--interval must be at least 60 seconds")
    os.umask(0o077)
    try:
        args.state_dir.mkdir(parents=True, exist_ok=True)
        return install(args) if args.action == "install" else poll(args)
    except (OSError, WatcherError) as error:
        print(f"Mac qualification watcher: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
