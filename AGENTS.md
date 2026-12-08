# Agent instructions

Read ZERO_ILLUSION_STANDARD.md, BRAND_POLICY.md and product-identity.json before changing Bobby's Story Bench. Use the approved public name; retain Rainstorms for source references. Check current head, open PRs and platform implementation before editing. Preserve approved artwork, source lineage, bundle IDs and compatibility identifiers. Run the identity gate; independently verify installed artifacts before any release claim.

## Multi-Agent Single-Lane Protocol (Mandatory Across Antigravity, ChatGPT/Codex & Claude)

To prevent duplicate rewrites and drifting parallel branches, **every agent working on this repository must follow these 4 rules**:

1. **Max 1 Open PR Per Product (Always Branch From `origin/main`):**
   - Check `gh pr list` before starting. If a feature/fix PR is already open, merge or close it first instead of opening a second PR.
   - Always start new work from fresh `origin/main` (`git fetch origin && git checkout -B <branch> origin/main`). **Never** branch off an older feature branch.
2. **Split Roles, Single PR Branch:**
   - **Builder** (e.g., Antigravity or Codex) implements features on the active PR branch.
   - **Reviewer / QA** (e.g., Claude or ChatGPT) runs tests/audits and pushes fixes to that **exact same PR branch** — never create a competing side branch.
3. **Update `CURRENT_STATE.md` on Every Merge:**
   - Every merged PR must update `CURRENT_STATE.md` at the repo root with the blessed `main` SHA, what currently works, visual/runtime locks, and the next single priority task.
   - Always read `CURRENT_STATE.md` first before changing any code.
4. **One Local Checkout Per Product:**
   - Keep a single local working folder synced to `origin/main` after each merge. Delete temporary/duplicate working copies once verified merged.

