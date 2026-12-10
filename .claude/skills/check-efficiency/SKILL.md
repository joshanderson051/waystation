---
name: check-efficiency
description: Measure Port Solace's phone load time, frame rate and download size against its budgets before and after a change. Use when asked whether a Port Solace change is fast enough or what it costs players.
---

# Check Port Solace's efficiency

The tools live in buildtheages (`C:\Users\josha\Projects\buildtheages\tools`, `npm install` there); point them at a
local Port Solace server. Never load-test portsolace.com.

1. `node waystation/serve.js --port 8787` in this worktree (background), then from buildtheages:
   `node tools/perf-load.mjs portsolace http://localhost:8787/play/ --profile phone` (add `--repeat` for the return
   visit). Budget: Start under 5 s on the phone profile (live: 5.1 s).
2. Frames: buildtheages `tools/perf-frames.mjs` with `--root <this worktree>/waystation` and its own `--port`. Budget:
   60 fps in a late station, phone graphics memory under 100 MB.
3. Download size: the total of `waystation/play/assets` added by the change. GitHub Pages has a soft limit of 100 GB of
   transfer a month and 1 GB of site; every extra MB on the first load costs that budget per new player.
4. Compare with `main` on the same machine in the same hour. Code Simplifier present: run it on the changed files;
   absent: the built-in `simplify` skill.
5. Report a table: metric, budget, before, after, verified or estimated.
