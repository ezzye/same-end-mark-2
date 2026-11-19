#!/usr/bin/env python3
"""Qualify two clean, frozen Same End checkouts on the current Mac."""

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import plistlib
import pwd
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
import traceback


APP_DIR = Path("apps/family-pilot")
LEGACY_DISK_REVISION = "418d74d2d62ea20e3464203a687ee63aa29487eb:apps/family-pilot/src/social-feed-disk.ts"
MODEL_NAME = "ggml-tiny.en-q5_1.bin"
BROWSER_NAME = "Google Chrome for Testing"
BROWSER_FLAGS = [
    "--allow-loopback-in-peer-connection",
    "--disable-features=WebRtcHideLocalIpsWithMdns",
]
MEMORY_TEST = "owned child accounting, missing process and invalid native inputs"
STAGES = {
    "inputs": "Clean independent checkouts, frozen source revision and native tools",
    "sourceBuild": "First locked dependency install, pinned local model and app build",
    "types": "TypeScript type check",
    "nodeTests": "Complete Node suite including Darwin Mach process accounting",
    "toolingTests": "Local runner and reporting unit tests when present at the source revision",
    "referenceBuild": "Independent locked dependency install, pinned local model and app build",
    "pages": "Byte-for-byte comparison of both complete offline Pages outputs",
    "browserRuntime": "Explicit local Chrome for Testing runtime fingerprint",
    "composerComponents": "Generated native picture and tone and production composer layout",
    "composerPeers": "Actual app synthetic loopback P2P chat at desktop and 390px viewports",
    "inputRecheck": "Clean frozen checkouts and unchanged qualification inputs",
}


class Failed(Exception):
    pass


class Interrupted(Exception):
    pass


interruption = None


def record_signal(signum, _frame):
    global interruption
    if interruption is None:
        interruption = signum


def check_interrupted():
    if interruption is not None:
        raise Interrupted(signal.Signals(interruption).name)


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            check_interrupted()
            digest.update(block)
    return digest.hexdigest()


def absolute_path(value):
    path = Path(value)
    if not path.is_absolute():
        raise argparse.ArgumentTypeError("an absolute path is required")
    return path


def overlap(first, second):
    return first == second or first in second.parents or second in first.parents


def fingerprint_library(path):
    if not path.is_file():
        raise Failed("Required local runtime file is unavailable.")
    return sha256(path)


def freeze_browser(executable):
    bundle = executable.parents[2] if len(executable.parents) >= 3 else executable
    if (
        bundle.name != BROWSER_NAME + ".app"
        or executable != bundle / "Contents/MacOS" / BROWSER_NAME
        or not os.access(executable, os.X_OK)
    ):
        raise Failed("Supply an executable in an explicit Google Chrome for Testing app bundle.")
    info_path = bundle / "Contents/Info.plist"
    try:
        info = plistlib.loads(info_path.read_bytes())
    except (OSError, ValueError, plistlib.InvalidFileException) as error:
        raise Failed("The Chrome for Testing bundle plist is unavailable or invalid.") from error
    version = info.get("CFBundleShortVersionString")
    if (
        info.get("CFBundleIdentifier") != "com.google.chrome.for.testing"
        or info.get("CFBundleExecutable") != BROWSER_NAME
        or not isinstance(version, str)
        or not re.fullmatch(r"\d+(\.\d+){3}", version)
    ):
        raise Failed("Chrome for Testing bundle identifier, executable or version did not match.")
    framework = BROWSER_NAME + " Framework"
    versions = bundle / "Contents/Frameworks" / (framework + ".framework") / "Versions"
    if (versions / "Current").resolve() != (versions / version).resolve():
        raise Failed("The active Chrome for Testing framework does not match the bundle version.")
    framework_path = versions / version / framework
    return {
        "runtime": "Google Chrome for Testing",
        "version": version,
        "binarySha256": fingerprint_library(executable),
        "frameworkSha256": fingerprint_library(framework_path),
        "infoPlistSha256": sha256(info_path),
    }


@contextmanager
def mac_slot():
    # This lock is only for cooperating local qualification drivers.
    lock = Path("/private/tmp") / f"same-end-mac-qualification-{os.getuid()}.lock"
    with os.fdopen(os.open(lock, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600), "r+") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
            raise Failed("The local qualification lock is not an owned private file.")
        try:
            fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise Failed("Another local qualification driver currently holds the Mac slot.") from error
        yield


def group_alive(pid):
    try:
        os.killpg(pid, 0)
        return True
    except ProcessLookupError:
        return False


def stop_group(process):
    # Only signal the private process group created for this command.
    for signum, grace in ((signal.SIGTERM, 4), (signal.SIGKILL, 2)):
        try:
            os.killpg(process.pid, signum)
        except ProcessLookupError:
            break
        deadline = time.monotonic() + grace
        while time.monotonic() < deadline:
            process.poll()
            if not group_alive(process.pid):
                break
            time.sleep(0.1)
        if not group_alive(process.pid):
            break
    process.poll()
    return not group_alive(process.pid)


class Qualification:
    def __init__(self, args):
        self.args = args
        self.source = args.source.resolve()
        self.reference = args.reference.resolve()
        self.model = args.model.resolve()
        self.browser = args.browser.resolve()
        self.evidence = args.evidence.resolve()
        if any(overlap(self.evidence, checkout) for checkout in (self.source, self.reference)):
            raise Failed("Place the new evidence directory outside both target checkouts.")
        self.evidence.mkdir(mode=0o700)
        self.raw = self.evidence / "raw"
        self.raw.mkdir(mode=0o700)
        self.log = None
        self.sha = None
        self.input_fingerprints = None
        self.browser_runtime = None
        self.app_sha = None
        self.component_cleanup = False
        operator_home = pwd.getpwuid(os.getuid()).pw_dir
        self.env = {
            "PATH": os.environ.get("PATH", os.defpath),
            "LANG": "en_US.UTF-8",
            "LC_ALL": "en_US.UTF-8",
            "TZ": "UTC",
            "CI": "1",
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CONFIG_GLOBAL": "/dev/null",
            "GIT_NO_REPLACE_OBJECTS": "1",
            "GIT_OPTIONAL_LOCKS": "0",
            "GIT_TERMINAL_PROMPT": "0",
            "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD": "1",
            "npm_config_audit": "false",
            "npm_config_fund": "false",
            "npm_config_update_notifier": "false",
        }
        self.cache_seed = args.npm_cache or Path(operator_home) / ".npm"
        self.result = {
            "schemaVersion": 1,
            "sourceCommit": args.sha,
            "passed": False,
            "status": "running",
            "startedAt": utc_now(),
            "scope": "Local Mac source qualification, generated composer media and loopback peer chat. "
                     "Peer coverage uses simulated viewports. Paired network, physical-device, capture, "
                     "peer media, live provider and deployment checks are outside this scope.",
            "stages": {
                name: {"status": "not-run", "scope": scope}
                for name, scope in STAGES.items()
            },
        }
        self.save()

    def save(self):
        temporary = self.evidence / "result.json.tmp"
        with temporary.open("w", encoding="utf-8") as stream:
            json.dump(self.result, stream, indent=2)
            stream.write("\n")
        temporary.replace(self.evidence / "result.json")

    def stage(self, name, task):
        check_interrupted()
        stage = self.result["stages"][name]
        stage["status"] = "running"
        started = time.monotonic()
        self.save()
        with (self.raw / (name + ".log")).open("xb+") as self.log:
            try:
                task()
                check_interrupted()
                stage["status"] = "passed"
            except Interrupted as error:
                stage.update(status="interrupted", reason=str(error))
                raise
            except Failed as error:
                stage.update(status="failed", reason=str(error))
            except Exception:
                self.log.write(traceback.format_exc().encode("utf-8"))
                stage.update(status="failed", reason="Unexpected error. See the private stage log.")
            finally:
                stage["durationSeconds"] = round(time.monotonic() - started, 2)
                self.save()
        print(f"{name}: {stage['status']}", flush=True)
        return stage["status"] == "passed"

    def skip(self, name, reason):
        self.result["stages"][name]["reason"] = reason
        self.save()

    def command(self, argv, *, cwd, timeout, extra_env=None, allow_failure=False, capture=False):
        check_interrupted()
        env = self.env | (extra_env or {})
        self.log.write(("$ " + repr([str(part) for part in argv]) + "\n").encode())
        self.log.flush()
        offset = self.log.tell()
        proc = subprocess.Popen(
            argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=self.log,
            stderr=subprocess.STDOUT, start_new_session=True,
        )
        deadline = time.monotonic() + timeout
        try:
            while True:
                check_interrupted()
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise Failed(f"Command exceeded its {timeout}-second deadline.")
                try:
                    exit_code = proc.wait(timeout=min(0.2, remaining))
                    break
                except subprocess.TimeoutExpired:
                    continue
            grace = time.monotonic() + 1
            while group_alive(proc.pid) and time.monotonic() < grace:
                check_interrupted()
                time.sleep(0.05)
            if group_alive(proc.pid):
                raise Failed("A process in the command's private group survived its exit.")
        except BaseException:
            stopped = stop_group(proc)
            self.log.write(f"\nprivate_process_group_stopped={str(stopped).lower()}\n".encode())
            raise
        end = self.log.tell()
        output = ""
        if capture:
            self.log.seek(offset)
            output = self.log.read(end - offset).decode("utf-8", errors="replace")
            self.log.seek(end)
        self.log.write(f"\nexit_code={exit_code}\n".encode())
        if exit_code and not allow_failure:
            raise Failed(f"Command returned exit code {exit_code}. See the private stage log.")
        return exit_code, output.strip()

    def git(self, checkout, *args):
        return self.command(["git", *args], cwd=checkout, timeout=15, capture=True)[1]

    def check_checkout(self, checkout, expected, fresh=False):
        if Path(self.git(checkout, "rev-parse", "--show-toplevel")).resolve() != checkout:
            raise Failed("Supply the root of a Git checkout.")
        sha = self.git(checkout, "rev-parse", "--verify", "HEAD^{commit}")
        if not re.fullmatch(r"[a-f0-9]{40}", sha) or (expected and sha != expected):
            raise Failed("Checkout revision differs from the approved source revision.")
        if self.git(checkout, "rev-parse", "--is-shallow-repository") != "false":
            raise Failed("Full Git history is required for the previous-production compatibility test.")
        self.git(checkout, "cat-file", "-e", LEGACY_DISK_REVISION)
        if self.git(checkout, "status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none"):
            raise Failed("Tracked or untracked checkout changes are present.")
        index = self.git(checkout, "ls-files", "-v")
        if any(line.startswith("S ") or (line and line[0].islower()) for line in index.splitlines()):
            raise Failed("The checkout has skip-worktree or assume-unchanged index entries.")
        if fresh:
            for name in ("node_modules", "dist", ".local"):
                item = checkout / APP_DIR / name
                if item.exists() or item.is_symlink():
                    raise Failed("Fresh checkouts are required with no pre-existing build, dependencies or pilot data.")
        return sha

    def inputs(self):
        if sys.platform != "darwin":
            raise Failed("The qualification requires macOS for native Mach process accounting.")
        if overlap(self.source, self.reference):
            raise Failed("The source and reference must be separate checkouts.")
        self.sha = self.check_checkout(self.source, self.args.sha, fresh=True)
        self.check_checkout(self.reference, self.sha, fresh=True)
        self.result["sourceCommit"] = self.sha
        app = self.source / APP_DIR
        pinned = (app / ".node-version").read_text(encoding="utf-8").strip()
        self.node = Path(shutil.which("node", path=self.env["PATH"]) or "").resolve()
        self.npm = shutil.which("npm", path=self.env["PATH"])
        if not self.node.is_file() or not self.npm:
            raise Failed("Install the locked Node version and npm on the supplied PATH.")
        actual = self.command([self.node, "--version"], cwd=app, timeout=10, capture=True)[1]
        if not re.fullmatch(r"\d+(\.\d+){2}", pinned) or actual != "v" + pinned:
            raise Failed(f"PATH must resolve the exact Node version declared in .node-version ({pinned}).")
        npm = self.command([self.npm, "--version"], cwd=app, timeout=10, capture=True)[1]
        model_json = self.command(
            [self.node, "--input-type=module", "-e",
             "import {ASR_MODEL} from './asr-assets.mjs'; console.log(JSON.stringify(ASR_MODEL))"],
            cwd=app, timeout=10, capture=True,
        )[1]
        model_pin = json.loads(model_json)
        if not self.model.is_file() or self.model.stat().st_size != model_pin["bytes"]:
            raise Failed("The pinned local transcription model is unavailable or has the wrong size.")
        self.input_fingerprints = {
            "modelSha256": sha256(self.model),
            "nodeSha256": sha256(self.node),
            "lockfileSha256": sha256(app / "package-lock.json"),
        }
        if self.input_fingerprints["modelSha256"] != model_pin["sha256"]:
            raise Failed("The local transcription model does not match the committed model digest.")
        media = {}
        for tool in ("ffmpeg", "ffprobe"):
            path = shutil.which(tool, path=self.env["PATH"])
            if not path:
                raise Failed(f"Install {tool} on the qualification PATH.")
            version = self.command([path, "-version"], cwd=app, timeout=10, capture=True)[1]
            match = re.match(rf"^{tool} version (\S+)", version)
            if not match:
                raise Failed(f"{tool} did not report a supported version string.")
            version_token = match[1]
            if not re.fullmatch(r"[A-Za-z0-9.+_:-]{1,100}", version_token):
                raise Failed(f"{tool} reported an unexpected version format.")
            media[tool] = version_token
        self.result["platform"] = {
            "os": "macOS", "version": platform.mac_ver()[0], "architecture": platform.machine(),
            "node": pinned, "npm": npm, **media,
        }
        self.result["inputs"] = self.input_fingerprints

    def build(self, checkout):
        app = checkout / APP_DIR
        cache = Path(self.env["npm_config_cache"])
        if not cache.exists():
            cache.mkdir(mode=0o700)
            seed = self.cache_seed.resolve() / "_cacache"
            if not seed.is_dir():
                raise Failed("Populate npm's cache for this lockfile or supply it via --npm-cache.")
            self.command(["/bin/cp", "-cR", seed, cache / "_cacache"], cwd=app, timeout=60)
        code, _ = self.command([self.npm, "ci", "--offline"], cwd=app, timeout=180, allow_failure=True)
        if code:
            raise Failed("Locked offline npm install failed. Check the private log and warm the cache for this package-lock.json if packages are missing.")
        self.command(
            [self.npm, "run", "prepare:transcription", "--", "--from", self.model],
            cwd=app, timeout=60,
        )
        if sha256(app / ".local/asr" / MODEL_NAME) != self.input_fingerprints["modelSha256"]:
            raise Failed("The independently prepared model differs from the pinned input.")
        self.command([self.npm, "run", "build"], cwd=app, timeout=150)
        provenance = json.loads((app / "dist/build-provenance.json").read_text(encoding="utf-8"))
        if (
            provenance.get("sourceCommit") != self.sha
            or provenance["sources"].get("package-lock.json") != self.input_fingerprints["lockfileSha256"]
            or provenance["assets"].get("/app.js") != sha256(app / "dist/app.js")
        ):
            raise Failed("Build provenance differs from the frozen source, lockfile or app bundle.")
        if checkout == self.source:
            self.app_sha = provenance["assets"]["/app.js"]
        label = "source" if checkout == self.source else "reference"
        self.result.setdefault("builds", {})[label] = {"appSha256": provenance["assets"]["/app.js"]}

    def types(self):
        self.command([self.npm, "run", "check"], cwd=self.source / APP_DIR, timeout=120)

    def node_tests(self):
        code, output = self.command(
            [self.npm, "test"], cwd=self.source / APP_DIR, timeout=480,
            capture=True, allow_failure=True,
        )
        counts = {}
        for key in ("tests", "pass", "fail", "cancelled", "skipped", "todo"):
            matches = re.findall(rf"^ℹ {key} (\d+)$", output, re.MULTILINE)
            if len(matches) == 1:
                counts[key] = int(matches[0])
        memory_passed = bool(re.search(
            rf"^\s*✔ {re.escape(MEMORY_TEST)} \([\d.]+ms\)$", output, re.MULTILINE
        ))
        self.result["nodeTests"] = {
            **counts, "exitCode": code, "darwinMemoryPassed": memory_passed,
        }
        if (
            code or len(counts) != 6 or counts["tests"] == 0
            or counts["pass"] != counts["tests"]
            or any(counts[key] for key in ("fail", "cancelled", "skipped", "todo"))
            or not memory_passed
        ):
            raise Failed("The complete test suite requires zero failures, cancellations, skips or todo entries and an observed Darwin memory pass.")

    def tooling_tests(self):
        code, output = self.command(
            [sys.executable, "-B", "-m", "unittest", "discover", "-s", "tools/tests",
             "-p", "test_mac_ci*.py"],
            cwd=self.source, timeout=120, allow_failure=True, capture=True,
        )
        match = re.search(r"^Ran (\d+) tests? in ", output, re.MULTILINE)
        self.result["toolingTests"] = {
            "tests": int(match[1]) if match else 0,
            "exitCode": code,
        }
        if code or not match or int(match[1]) == 0 or not re.search(r"^OK$", output, re.MULTILINE):
            raise Failed("The local runner and reporting unit tests did not all pass.")

    def pages(self):
        outputs = []
        for name, checkout in (("source-pages", self.source), ("reference-pages", self.reference)):
            target = self.workspace / name
            self.command(
                [self.node, "scripts/prepare-pages.mjs", target, "https://control.example",
                 "https://ai.example", "www.sameend.com"],
                cwd=checkout / APP_DIR, timeout=90,
            )
            outputs.append(target)
        indexes = [
            {path.relative_to(output): path for path in output.rglob("*") if path.is_file() or path.is_symlink()}
            for output in outputs
        ]
        self.result["pages"] = {"files": len(indexes[0]), "byteIdentical": False}
        if not indexes[0] or indexes[0].keys() != indexes[1].keys():
            raise Failed("The two Pages outputs contain different file paths.")
        total = 0
        tree = hashlib.sha256()
        for relative in sorted(indexes[0]):
            first, second = (index[relative] for index in indexes)
            if first.is_symlink() or second.is_symlink():
                raise Failed("A Pages output unexpectedly contains a symlink.")
            digest = hashlib.sha256()
            with first.open("rb") as alpha, second.open("rb") as beta:
                for chunk in iter(lambda: alpha.read(1024 * 1024), b""):
                    check_interrupted()
                    if chunk != beta.read(1024 * 1024):
                        raise Failed("The same Pages path contains differing bytes.")
                    total += len(chunk)
                    digest.update(chunk)
                if beta.read(1):
                    raise Failed("The same Pages path contains differing bytes.")
            tree.update(relative.as_posix().encode() + b"\0" + digest.digest())
        self.result["pages"].update(byteIdentical=True, bytes=total, treeSha256=tree.hexdigest())

    def freeze_runtime(self):
        self.check_checkout(self.source, self.sha)
        self.browser_runtime = freeze_browser(self.browser)
        self.result["browser"] = {**self.browser_runtime, "localLoopback": True, "scopes": {}}

    def check_browser_and_app(self):
        if freeze_browser(self.browser) != self.browser_runtime:
            raise Failed("The Chrome for Testing inputs changed during qualification.")
        if sha256(self.source / APP_DIR / "dist/app.js") != self.app_sha:
            raise Failed("The qualified app bundle changed during qualification.")

    def retain_owned_receipts(self, seen, scope):
        base = self.source / APP_DIR / ".local/pilot"
        target = self.raw / (scope + "-owned")
        target.mkdir(mode=0o700)
        for path in base.glob("owned-*.json"):
            if path in seen or path.is_symlink() or not path.is_file():
                continue
            shutil.copyfile(path, target / path.name)

    def composer(self, scope):
        self.check_browser_and_app()
        scope_raw = self.raw / scope
        scope_raw.mkdir(mode=0o700)
        report = scope_raw / "report.json"
        seen = set((self.source / APP_DIR / ".local/pilot").glob("owned-*.json"))
        try:
            code, _ = self.command(
                [self.node, "checks/room-composer-browser.mjs"], cwd=self.source / APP_DIR,
                timeout=360 if scope == "components" else 240, allow_failure=True,
                extra_env={
                    "PILOT_BROWSER": str(self.browser),
                    "PILOT_VERSION": self.browser_runtime["version"],
                    "PILOT_REPORT": str(report),
                    "PILOT_COMPOSER_SCOPE": scope,
                    "PILOT_PUBLIC": "0",
                    "PILOT_AI_CHECK": "0",
                    "PILOT_LOCAL_LOOPBACK": "1",
                    "PILOT_ICE_SERVERS": "[]",
                },
            )
        finally:
            self.retain_owned_receipts(seen, scope)
        self.check_browser_and_app()
        if not report.is_file():
            raise Failed("The native composer harness did not produce its completed report.")
        native = json.loads(report.read_text(encoding="utf-8"))
        cleanup = native["cleanup"]
        cases = native["cases"]
        expected = native["expectedCases"]
        cleanup_passed = (
            all(cleanup.get(k) is True for k in ("passed", "normalExit", "nativePassed", "resourcePassed"))
            and cleanup["remainingProcesses"] == 0 and cleanup["resourceSamples"] > 0
            and cleanup["nativeBackend"] == "macos-kinfo-proc"
            and not cleanup.get("stop") and not cleanup.get("errors")
        )
        version_matches = native["browserVersion"] == self.browser_runtime["version"]
        report_matches = (
            native["declaredScope"] == scope and version_matches
            and native["inputsUnchanged"] is True
            and native["localLoopbackCandidatesEnabled"] is True
            and native["ciPeerNetworkFlags"] == BROWSER_FLAGS
            and all(native[point].get("runtime:chrome") == self.browser_runtime["binarySha256"]
                    and native[point].get("runtime:node") == self.input_fingerprints["nodeSha256"]
                    and native[point].get("dist/app.js") == self.app_sha for point in ("before", "after"))
        )
        if scope == "components":
            self.component_cleanup = cleanup_passed and report_matches
        passed_cases = sum(case.get("passed") is True for case in cases)
        summary = {
            "expectedCases": expected, "observedCases": len(cases), "passedCases": passed_cases,
            "exitCode": code, "normalCleanup": cleanup_passed, "inputsVerified": report_matches,
        }
        self.result["browser"]["scopes"][scope] = summary
        valid_cases = (
            isinstance(expected, int) and expected >= (18 if scope == "components" else 2)
            and len(cases) == expected == passed_cases
            and len({case["name"] for case in cases}) == expected
        )
        if scope == "peers":
            valid_cases = valid_cases and {case["name"] for case in cases} == {
                "full-app-peer-desktop", "full-app-peer-phone",
            }
        if code or not report_matches or not cleanup_passed or not valid_cases or native["passed"] is not True or native["errors"]:
            raise Failed("Composer checks, input verification or normal native and resource cleanup failed.")

    def recheck(self):
        for checkout in (self.source, self.reference):
            self.check_checkout(checkout, self.sha)
            if sha256(checkout / APP_DIR / "package-lock.json") != self.input_fingerprints["lockfileSha256"]:
                raise Failed("A lockfile changed during qualification.")
            label = "source" if checkout == self.source else "reference"
            build = self.result.get("builds", {}).get(label)
            if build and sha256(checkout / APP_DIR / "dist/app.js") != build["appSha256"]:
                raise Failed("A qualified app bundle changed during qualification.")
        if sha256(self.model) != self.input_fingerprints["modelSha256"] or sha256(self.node) != self.input_fingerprints["nodeSha256"]:
            raise Failed("The model or native Node binary changed during qualification.")
        if self.browser_runtime:
            self.check_browser_and_app()

    def run(self):
        with mac_slot(), tempfile.TemporaryDirectory(prefix="same-end-qualification-", dir="/private/tmp") as workspace:
            self.workspace = Path(workspace)
            home = self.workspace / "home"
            home.mkdir(mode=0o700)
            self.env.update(
                HOME=str(home), TMPDIR=workspace,
                npm_config_cache=str(self.workspace / "npm-cache"),
                npm_config_userconfig=str(home / ".npmrc"),
                npm_config_globalconfig=str(self.workspace / "npm-globalrc"),
            )
            if not self.stage("inputs", self.inputs):
                for name in list(STAGES)[1:]:
                    self.skip(name, "Input qualification failed.")
                return
            if (self.source / "tools/tests").is_dir():
                self.stage("toolingTests", self.tooling_tests)
            else:
                self.result["stages"]["toolingTests"].update(
                    status="not-applicable", reason="The approved revision has no local runner tests."
                )
                self.save()
            source_ready = self.stage("sourceBuild", lambda: self.build(self.source))
            if source_ready:
                self.stage("types", self.types)
                self.stage("nodeTests", self.node_tests)
                reference_ready = self.stage("referenceBuild", lambda: self.build(self.reference))
                if reference_ready:
                    self.stage("pages", self.pages)
                else:
                    self.skip("pages", "Independent reference build failed.")
                if self.stage("browserRuntime", self.freeze_runtime):
                    self.stage("composerComponents", lambda: self.composer("components"))
                    if self.component_cleanup:
                        self.stage("composerPeers", lambda: self.composer("peers"))
                    else:
                        self.skip("composerPeers", "Normal component browser cleanup could not be verified.")
                else:
                    for name in ("composerComponents", "composerPeers"):
                        self.skip(name, "Chrome for Testing runtime verification failed.")
            else:
                for name in ("types", "nodeTests", "referenceBuild", "pages", "browserRuntime", "composerComponents", "composerPeers"):
                    self.skip(name, "Source build failed.")
            self.stage("inputRecheck", self.recheck)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=absolute_path, help="first clean checkout root")
    parser.add_argument("--reference", required=True, type=absolute_path, help="independent clean checkout root")
    parser.add_argument("--evidence", required=True, type=absolute_path, help="new private evidence directory")
    parser.add_argument("--model", required=True, type=absolute_path, help="pinned local Whisper model")
    parser.add_argument("--browser", required=True, type=absolute_path, help="Chrome for Testing executable")
    parser.add_argument("--sha", help="approved 40-character full Git revision")
    parser.add_argument("--npm-cache", type=absolute_path, help="populated npm cache source (default: operator's .npm)")
    args = parser.parse_args()
    if args.sha and not re.fullmatch(r"[a-f0-9]{40}", args.sha):
        parser.error("--sha must be a lower-case full Git SHA")
    os.umask(0o077)
    for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(signum, record_signal)
    run = None
    try:
        run = Qualification(args)
        run.run()
        check_interrupted()
        run.result["passed"] = all(
            stage["status"] == "passed" or (name == "toolingTests" and stage["status"] == "not-applicable")
            for name, stage in run.result["stages"].items()
        )
        run.result["status"] = "passed" if run.result["passed"] else "failed"
        return 0 if run.result["passed"] else 1
    except Interrupted as error:
        if run:
            run.result.update(status="interrupted", reason=str(error))
        return 128 + interruption
    except Failed as error:
        if run:
            run.result.update(status="failed", reason=str(error))
        print(str(error), file=sys.stderr)
        return 1
    except Exception:
        if run:
            run.result.update(status="failed", reason="Unexpected error. See the private driver log.")
            (run.raw / "driver-error.log").write_text(traceback.format_exc(), encoding="utf-8")
        print("Qualification setup or execution failed. Check the evidence path and any retained private logs.", file=sys.stderr)
        return 1
    finally:
        if run:
            run.result["finishedAt"] = utc_now()
            run.save()


if __name__ == "__main__":
    sys.exit(main())
