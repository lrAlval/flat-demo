## Summary

```diff
- Uniform assumed 240 cm ceiling; balcony ceiling omitted
+ Approximate owner heights: living 244, balcony 210, bedroom 240, bathroom 242, kitchen 243 cm
+ Local 212 cm soffit clearances near bathroom, kitchen and bedroom
+ Balcony ceiling and basic window/balcony-access perimeter frames
```

Measurements and provenance live in `data/measurements.json`. Shared wall heights follow the higher adjacent ceiling. Soffit footprints and frame profiles are explicitly provisional visualization defaults, not surveyed structure. Existing bedroom window dimensions remain unchanged pending measurement; no furniture replication or floor-plan changes.

## Evidence

- **Before:** Live baseline browser review confirmed four ceiling meshes, uniform 240 cm ceilings, no local soffits and simplified glazing.
  **After:** Browser assertions verify five ceiling elevations `[2.44, 2.40, 2.42, 2.43, 2.10]`, three soffit undersides at 2.12 m, soffits hidden in 2D and retained when 3D main ceilings are hidden.
- Passed locally: `npm run test:cli`, `npm run validate`, `npm run build`, `npm run apartment -- test` (desktop 1440x1000 and narrow 412x915; 20 browser checks, no page/console errors).
- Fresh canvas screenshots inspected locally in `test-results/browser/`; CI uploads its report and screenshots as workflow artifacts. Root video and local agent artifacts are excluded from this PR.

## Merge Danger

**Door:** two-way

Revert restores previous visualization; no migrations or backend.

**Blast Radius:** viewer

Owner heights are approximate, not professional or drawing-verified measurements. Soffit locations/widths and window proportions still need on-site confirmation. Not construction guidance.
