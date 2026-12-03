# Release after each prompt

1. Run `cargo build --release --locked` with Cargo's target directory outside the repository. Replace the root `MoloView.exe` with the newly built `molo-view.exe` after the build succeeds.
2. Keep `MoloView.exe` as the only generated deliverable. Keep build intermediates outside the repository and use the same executable name on every release.
3. Stage all project changes, including `MoloView.exe`, commit them if the index changed, and push the current branch to its configured upstream. Verify the push before reporting completion. If the upstream is missing or the push fails, report the blocker.

## Graphify

When the user types `/graphify`, read and use the installed Graphify skill at `~/.Codex/skills/graphify/SKILL.md` before doing anything else.
