# Port Solace

The eighth Build the Ages game, live at https://portsolace.com/ (GitHub Pages from `main`, `.github/workflows/pages.yml`)
and at https://space.buildtheages.com/ through a proxy Worker. The hub, the seven worlds and the live Workers are in
`C:\Users\josha\Projects\buildtheages`; its `docs/ARCHITECTURE.md` and `CLAUDE.md` are the main rules.

## Rules

- **Every change covers all eight games.** Port Solace's `waystation/play/js/` is a near-copy of buildtheages
  `platform/play/js/`: port each edit both ways and name Port Solace in every report.
- **Battle core.** `waystation/play/js/battle-core.js` must equal buildtheages `workers/shared/battle-core.js` apart from
  line endings (`diff --strip-trailing-cr`); the account Worker replays every fight with that file.
- **Pushing `main` publishes the live site.** Push or merge to `main` only on the owner's own typed yes in this session.
  The Pages workflow keeps its 30 s wait and `include-hidden-files`; never re-run a failed attempt, start a fresh run.
- **Never commit** `.claude/launch.json`, `.gitignore` or anything under `workers/`. That `workers/` folder is a stale
  copy: the live Workers deploy only from the buildtheages repository.
- Work in a worktree (`C:\Users\josha\Projects\waystation-<branch>`), not the main checkout. No secrets in files.

## Commands

| Check | Command |
|---|---|
| Economy | `node waystation/play/dev/sim-test.js` (1109 pass, 0 failed since release 1224; it needs git history, for release 1223's files; the old "Treasury" row, "a staging sandbox asks GET /offers", only lacked &rank=) |
| Journey | `node waystation/tools/journey.js` (41 of 41; it exits 1 only on the known CORS line to account.portsolace.com/presence) |
| Phone fit | `node waystation/tools/phone-panels.js` (0 problems at 9 sizes incl. 360x560, 45 screens each: 33 panels plus the specialty sector tabs, Collect and Tend, "Built only at" and the seven-pad wing; 1222 dropped two teaser tabs, 34 to 32), `phone-touch.js` (29 pass); each needs `node waystation/serve.js --port 8792 --base waystation` running |
| Unlock ladder | from buildtheages: `node tools/ladder-check.mjs --all --ps <this repo>/waystation` (8 of 8; one new system a session, none in the first session) |
| Battles | `waystation/tools/battle-loop.js`; `battle-signed-in.js` against a local account Worker only |
| Local play | `node waystation/serve.js`, then http://localhost:8787/ |
| Compare with live | from buildtheages: `node tools/ps-dist.mjs <this repo>/waystation <out>`, then `node tools/live-diff.mjs <out> https://portsolace.com` |

Run `npm install` in `waystation/tools` first. One browser check at a time; each on its own port.

## Budgets

Phone (390x780, 4x CPU, Fast 4G, cold): Start under 5 s (now 5.1 s); 60 fps in a late station; 44 px taps, 12 px text.
This repository is not indexed by Graphify: use Grep, or Graphify on buildtheages for the shared engine.
