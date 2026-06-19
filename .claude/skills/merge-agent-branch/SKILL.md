---
name: merge-agent-branch
description: Safely merge an autonomous-agent worktree branch into dev in the FPV sim repo, with the worktree-isolation safety checks (merge-base verification, node_modules symlink stripping) and the full green-gate. Use when consolidating work that was built in a sibling worktree (../oc_*_wt/<slug>) back into the main dev branch. Serial only — never two concurrent merges.
---

# Merge a worktree agent branch into dev

Agent work happens in sibling worktrees (`../oc_*_wt/<slug>`, branch `auto/<slug>`) so it never
disturbs the root checkout or the owner's :3000 server. Merging back has known traps — follow this.

## 1. Verify the branch base BEFORE merging
`isolation:worktree` sometimes branches from the repo's initial commit instead of `dev`
(memory: agent-worktree-base-verify). Confirm the merge-base is the intended `dev` SHA:
```bash
git merge-base auto/<slug> dev      # must be a recent dev commit, not repo init
git log --oneline dev..auto/<slug>  # sanity-check the commits you're about to bring in
```
If the base is wrong, rebase the branch onto current `dev` first and re-gate.

## 2. Strip any committed node_modules symlink (CRITICAL)
A worktree's `node_modules` is a symlink to root's install. If an agent ran `git add -A` it may
have committed that symlink; merging it clobbers root's real install. Check and clean:
```bash
git ls-tree -r auto/<slug> --name-only | grep -x 'node_modules' && echo "TRAP — strip it"
# if present on the branch: git rm --cached node_modules && commit; restore root with: npm ci
```
See memory [[worktree-node-modules-symlink-trap]] — and never `git add -A` in a worktree yourself.

## 3. Run the full gate on the branch
Run the **gate-check** skill (vitest 3749 + build + e2e; cargo --lib 255 + `wasm-pack build` +
committed `rust/pkg` if Rust touched; physics-fingerprint for feel changes). No green gate, no merge.

## 4. Merge — serial, one branch at a time
```bash
git checkout dev
git merge --no-ff auto/<slug>
```
Then **re-run the gate on `dev`** after the merge (integration can surface conflicts tests missed,
e.g. two UI agents both claiming the same hotkey — deconflict at merge time). Never run two merges
concurrently. Do NOT push — the owner pushes.

## 5. Clean up
```bash
git worktree remove ../oc_*_wt/<slug>
git branch -d auto/<slug>     # only after confirming `git branch --merged dev` lists it
```
Before deleting any worktree/branch in bulk, verify each is contained in `dev`
(`git branch --merged dev`) and rescue any docs-only branches first.
