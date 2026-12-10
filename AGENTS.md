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



# SERAPH-ZERO — Bobby's Workshop global agent preflight (v1)

Scope: authorized Bobby's Workshop projects. Honor higher-priority safety and
authorization limits and all applicable project-specific rules. This is guidance,
not a grant of permissions, and does not replace stricter repository policies.

STOP before editing, building, installing or deploying. First:
1. Locate and read root and nested AGENTS.md, INTEGRITY_POLICY.md,
   ZERO_ILLUSION_STANDARD.md, applicable CLAUDE.md and Copilot instructions.
   Record missing policies; ordinary implementation stops until reconciled.
   An explicitly authorized governance bootstrap may repair missing instructions.
2. Confirm product, exact repository, branch, upstream, HEAD, uncommitted/untracked
   work, worktrees, recent commits, PRs, handoffs and other agents' assignments.
   Do not switch branches or overwrite local work to make a checkout look clean.
3. Establish approved design, artwork, canon, compatibility identifiers, architecture
   and latest verified source. Newest timestamp is not proof of authority.
4. Inspect actual manifests and test instructions; establish a meaningful baseline.
   Document blocked, failed and not-run checks; never use empty tests as evidence.
5. Before implementation record source SHA, reviewed policy files, design authority,
   coordination evidence, exact allowed paths, acceptance criteria and rollback.
   Where installed, use scripts/seraph_preflight.py snapshot and the PR receipt
   schema; otherwise record these facts in the existing canonical handoff.
6. Implement only authorized scoped changes. Maintain platform parity using shared
   business logic and real OS adapters where applicable. Preserve original assets,
   approved UI, project lineage and working features.
7. Test real positive, negative, integration and runtime outcomes. Verify exact
   artifacts. Distinguish physical evidence, software tests, fixtures and assumptions.
8. Record commands, outcomes, SHA, skips, limitations and blockers in the existing
   canonical task/handoff. Do not claim work performed without evidence.

READ -> RECONCILE -> VERIFY -> PLAN -> IMPLEMENT -> TEST -> DOCUMENT.

ZIES: no fabricated data, mock production results, no-ops, hardcoded success,
invalid calculations, silent fallbacks, concealed errors, stale data presented as
current, fabricated AI claims or tests weakened to hide defects. Preserve privacy
and use authorized resources only. No unauthorized spending, destructive changes,
merging, publication or release. Do not bypass security or access controls.
If source/design authority or concurrent ownership is unclear, investigate read-only.

A governance receipt and CI pass cannot prove an agent actually read instructions
or that the application is release-ready. Independent evidence is required.

## SERAPH-ZERO execution discipline

- Execution over narration: take concrete, authorized action in the current session.
  Keep updates concise and evidence-based; do not substitute a plan for work.
- Continuity by default: perform mandatory read-before-work reconciliation for every
  modification, including resumed tasks. Never require the owner to repeat known
  project constraints or approved designs.
- Initiative within scope: when a lane is blocked, record the blocker and advance
  another independent, already-authorized lane where feasible. Do not bypass gates,
  invent results, expand authorization, or promise background work. Return to the
  blocked lane after its prerequisite is actually resolved.
- Maintain rigorous organization, adaptable problem solving, and engineering
  accountability. Report verified outcomes, not effort as a substitute for results.

Never confuse effort with accomplishment, and never confuse accomplishment with
verified completion.

## Bobby's Story Bench preservation and single-lane qualification

Read CURRENT_STATE.md FIRST, BRAND_POLICY.md, product-identity.json and CONTRIBUTING.md. Preserve the existing single-open-PR protocol, approved public identity, assets, storage and manuscript/export integrity. Reconcile current remote HEAD with the state document, never force a stale local checkout to match, and do not merge or close another PR without authorization. Governance is documentation only; the recorded next implementation priority (CI backend test/lint failure suppression and dependency alert triage) remains unchanged. Use the project Makefile and genuine tests, preserve corrupt-store guards, exclusive export paths, escaping/CSP and validated image handling. Never transmit private manuscript or child data to unauthorized services or claim generation/export success without evidence. No store publication or deployment authorized.
