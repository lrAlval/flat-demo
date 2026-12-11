## Summary

```text
README.md              Short human-facing entry point
├── 2D / 3D screenshots + model-flow diagram
├── Run, controls, accuracy, checks
├── docs/automation.md  CLI, API, browser setup and evidence
└── docs/deployment.md  CI flow diagram and Vercel previews
```

Retains architectural uncertainty warnings. Removes stale PR #1/branch-specific deployment instructions. No app or measurement changes.

## Evidence

- **Before:** 98-line README mixed product introduction with CLI/API, CI and temporary deployment notes; no images or diagrams.
  **After:** 66-line README with two actual app captures, a model-flow diagram, controls table and linked reference guides.
- Passed `npm run test:cli` (2 tests), `npm run validate`, `npm run build`, and `npm run apartment -- test` (desktop and narrow profiles; 10 checks each).
- Inspected `report.json` and all eight browser PNGs. Documentation review found no incorrect commands, lost important guidance or broken local links.
- `git diff --check` passed. Existing Vite large-chunk warning remains.
- Local no-mistakes gate is not initialized; project checks and separate read-only documentation review used instead. No Vercel deployment attempted; GitHub Markdown/Mermaid rendering not browser-verified.

## Merge Danger

**Door:** two-way

Documentation and two PNGs only; easy to revert.

**Blast Radius:** docs

No runtime or architectural data changes. Screenshots are illustrative, not architectural verification or pixel baselines.
