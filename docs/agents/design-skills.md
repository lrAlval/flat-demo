# Design skills (#55)

These skills are for agents proposing Designs (ADR 0006). Each was read in full before being adopted.

Adopted skills are vendored under `.claude/skills/`, pinned to the commit below, with the upstream LICENSE kept. To update one, re-read the new version before replacing the files.

| Skill | Source (pinned) | License | Verdict |
|---|---|---|---|
| interior-design-expert | curiositech/some_claude_skills@`f3688811a5be25896a1522bb3161532728d2db30` | MIT | **Adopted** |
| algorithmic-color-palette | dembrandt/dembrandt-skills@`d681e72ad2c62c2f48fbd048bf9b7454b9804189` | MIT | **Adopted, palettes only** |
| space-planning-residential | dezyneecolecollege/skills@`7da33555903741a56fbd74ba3c64761fdc652dd4` | none | **Rejected: no license, so it can't be vendored** |
| furniture-fit | pascalorg/editor | - | **Rejected: no longer in the repo** (HEAD has only `architect` and `pascal-3d`) |

## What each contributes
- **interior-design-expert**:
  - Style DNA (Scandinavian, Japandi, Mid-Century and others) and the 70/20/10 style-mixing rule.
  - The 60-30-10 colour balance.
  - Munsell-based palette reasoning.
  - Lighting layers and colour temperature by time of day, which feed the per-Design mood palettes.
  - Anti-patterns: scale mismatch and blocked traffic flow.
- **algorithmic-color-palette**:
  - Deriving tints, shades and hue-tinted neutrals from one seed colour, so a Design palette's surfaces stay related.
  - Use only the HSL derivation sections. The UI-token, semantic-status and link sections don't apply to interiors.

## Where ADR 0006 wins
- **Clearances.** Both skills quote comfortable widths: 900-1200 mm primary paths, a 900 mm desk-chair zone and 1050-1200 mm galley aisles. This flat is 41.64 m², so ADR 0006's compact minimums are the hard rules: 0.75 m main paths, 0.60 m side paths, a 0.75 m kitchen aisle, a 0.75 m chair zone and 0.60 m beside the bed. Treat the skill values as comfort targets to reach where space allows.
- **Bed size.** ADR 0006 requires a double of at least 1.40 m. The skills' "double/queen 1.5 m" is optional.
- **Visualization.** interior-design-expert suggests Stability AI and Ideogram renders. They are out of scope (ADR 0006 v1 renders primitives), and no image MCP is configured.
- **Solver sample.** Its OR-Tools layout solver is reference text. The checker in #57 is our own pure TypeScript and adds no Python dependency.
- **Dangling link.** algorithmic-color-palette points to an `extract-design` skill that isn't installed. Ignore it: our palettes start from Designs, not from a website.

## Gap left by the rejected skills
- Residential room templates and anthropometric clearances (the unlicensed skill) are covered by ADR 0006's program and the interior-design-expert space-planning reference.
