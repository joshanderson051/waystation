---
name: review-feature
description: Review a Port Solace branch before merge - the matching change in the seven worlds, battle-core parity, files that must never be committed here, phone fit and tests. Use when asked to review a branch, a diff or "is this ready" in the waystation repository.
---

# Review a Port Solace feature

Read-only until the review is written. The full checklist is buildtheages `.claude/skills/review-feature/SKILL.md`;
this is the Port Solace part.

1. `git diff --stat main...HEAD`. **Blocker** if it touches `.claude/launch.json`, `.gitignore` or `workers/`.
2. **Eight games.** Each edit under `waystation/play/js/` needs its twin in buildtheages `platform/play/js/` (same
   branch name there); list any missing.
3. **Battle core.** `diff --strip-trailing-cr waystation/play/js/battle-core.js
   C:/Users/josha/Projects/buildtheages/workers/shared/battle-core.js` must print nothing.
4. **Reviewers.** PR Review Toolkit present: `code-reviewer` and `silent-failure-hunter` on the diff. Absent: the
   built-in `code-review` skill (effort `medium`). Confirm each finding in the file before reporting it.
5. **Tests** (one at a time): `node waystation/play/dev/sim-test.js --quick`, `node waystation/tools/journey.js`,
   `node waystation/tools/phone-panels.js` for UI changes, `battle-loop.js` for battles.
6. **Report**: blocker / should fix / nit with `file:line`; eight-game coverage; tests with counts; what was not
   checked. Never push `main`: that publishes the live site.
