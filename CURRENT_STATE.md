# CURRENT_STATE — Bobby's Story Bench (`Bboy9090/Rainstorms`)

> Read this file FIRST before creating a branch or editing code. See `AGENTS.md` for the 4-Rule Single-Lane Protocol.

- **Blessed `main` SHA:** `9fdebea3` (`9fdebea3bc1381804dc8fa6aa599df3e59b3af51`, merge of `#82`)
- **Open Feature/Fix PRs:** `2` (`#80` draft, SERAPH-ZERO agent preflight; `#83` Dependabot npm group). Rule 1 allows one; resolve these before the next product PR.
- **What Is Landed on `main`:**
  - PR `#82` (`9fdebea3`): native `.md`/`.docx`/`.pdf` export through the system share sheet, via `expo-file-system` and `expo-sharing` at SDK 58 versions. Web export unchanged. CI on the head `d6431c0`: all checks green (Android and iOS builds included). Share sheet not yet run on a device.
  - PR `#81` (`41f8ab1`): dependency bump (mongodb).
  - PR `#79` (`f53c945`): this 4-rule protocol and `CURRENT_STATE.md`.
  - PR `#78` (`cb47a021`): fail-closed corrupt-store guards, unique exclusive export filenames, safe HTML escaping + CSP, validated inline image encoding, explicit HTTP 400 validation, DOM-based manuscript binder rendering, `20/20` desktop tests passing, and mandatory desktop regression step in CI (`9/9` checks green).
  - PR `#77` (`347c0bd2`): Story Bench Studio split-screen editor, on-device analysis, and `.md`/`.docx`/`.pdf` export on web. Sample manuscript is bundled; owner sign-off on its wording is still pending.
  - PRs `#74`, `#72`: Story Bench ownership and moderation fixes; product identity governance.

## Identity & Preservation Lock

- Public name: **Bobby's Story Bench** (retain `Rainstorms` for source/repo references).
- Preserve approved artwork, source lineage, bundle IDs, and compatibility identifiers.

## Next Single Priority Task

1. Fix CI backend test / lint failure suppression and triage the default-branch Dependabot alerts in **one** clean PR off fresh `origin/main`.
2. Before any new product PR: resolve open `#80` and `#83` so the single-open-PR rule holds.
3. Owner: confirm on a device that the native share sheet works for `.docx` and `.pdf`.
