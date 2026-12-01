# Mark 2 release checks on the Mac

GitHub shows the result on the pull request and on the exact commit under **Same End Mac / qualification**. The polling service accepts jobs only while the repository is private. Public site deployment still uses GitHub Pages. AWS deployment and live device checks keep their existing release process.

## Run a check on the public repository

On the Mac, review the changes and run `python3 tools/mac_ci.py --pr NUMBER --sha FULL_SHA` for the current head of a same-repository pull request into `main`. Verify the **Same End Mac / qualification** status on that commit before merging. Before deployment, run `python3 tools/mac_ci.py --main --sha FULL_SHA` with the merged commit and verify its status. The watcher ignores `/mac-check` comments while the repository is public.

## Request a check while the repository is private

1. Review the changes on a same-repository pull request into main. Copy its full 40-character head commit SHA.
2. As the repository owner, leave a new comment containing just `/mac-check FULL_SHA`, substituting the copied SHA. Changes to the pull request require a fresh comment for the new revision.
3. Look under the pull request’s checks. Pending means the Mac has started. A successful status includes the test count. Merge the tested changes when ready. The Mac tests the current main commit in a fresh run when its file tree matches a locally qualified revision. Its status appears on that merge commit.

If the Mac is asleep or the user is logged out, an approved request waits until the watcher runs. A PR without an approval can show no checks. A new red result needs investigation. An owner can request a repeat with a new comment for the same SHA. A merge that adds other changes needs a new review and an explicit Mac run. Registration is separate from branch protection; the repository’s subscription controls availability of enforced merge checks. Hosted diagnostic workflows can still be run manually. Previous Actions results remain in GitHub history.

## What a pass covers

- Clean builds and type checking using the project’s pinned Node version, lockfile and verified transcription model.
- The full Node suite on macOS, including native process-memory accounting, plus local CI tooling tests where present.
- A second clean checkout producing byte-identical Pages output.
- Chrome for Testing checks for the composer and loopback peer messaging, with normal browser cleanup. These use generated media and Chromium’s mock Keychain in the disposable test profile. A “Keychain Not Found” dialog during a test can be cancelled. Release checks require the test browser to exit normally. A release that changes capture, physical devices, mobile network behaviour or the coordinator still needs the corresponding separate acceptance checks.

GitHub receives the outcome and a short summary. Detailed evidence is private on the Mac, under `~/Library/Application Support/SameEnd/mark2-mac-ci/runs/`. Each run keeps a SHA-bound receipt and a `qualification/result.json` with individual stage outcomes. The historical newest-first diagnostics remain available in their manual workflow.

## Operation

From a reviewed checkout, install the watcher with `python3 tools/mac_ci_watch.py install --gh /opt/homebrew/bin/gh`. The installer prints the exact commands to start and stop the login agent. Running the installer again updates its trusted local copy. The job runs while this user is logged in, using this account’s GitHub CLI access and Homebrew tooling. Test subprocesses receive a restricted environment. The scripts run with the privileges of the user on the Mac, so approve only code and dependencies you have reviewed. Installed code is updated from a reviewed local checkout.

For an immediate operator run, execute `python3 tools/mac_ci.py --pr NUMBER --sha FULL_SHA` or `python3 tools/mac_ci.py --main --sha FULL_SHA` on the Mac. Keep the published SHA with the release evidence. The runner requires the pinned model, an npm cache populated for the target lockfile, and Chrome for Testing. Paths may be supplied with `--model`, `--npm-cache` and `--browser`. If an input is unavailable, the run reports an incomplete or failed qualification. It never infers success from an earlier commit.

To inspect the service, run `launchctl print "gui/$(id -u)/com.sameend.mark2.mac-ci"`. To retire it, stop it with the installer’s bootout command and remove its user LaunchAgent plist. Existing receipts can be retained for release audits.
