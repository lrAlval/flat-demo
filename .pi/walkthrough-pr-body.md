## Summary

```diff
- Uniform assumed 240 cm ceilings; balcony ceiling omitted
+ Approximate owner heights: living 244, balcony 210, bedroom 240, bathroom 242, kitchen 243 cm
+ Local 212 cm soffit clearances and balcony ceiling
- Narrow bedroom window and missing bathroom-approach return
+ Provisional full-span two-leaf sliding window and U-T separating return
- Orbit-only apartment viewing
+ Eye-level walkthrough: keyboard, mouse/drag look, touch movement/look, collisions, reset and exit
```

- Architectural values and provenance stay in `data/measurements.json`. Shared walls, rendering and collision use the same geometry. Room footprints and existing fixture positions remain unchanged; no furniture replication.
- Walkthrough uses a 160 cm eye height, 18 cm collision radius and 1.1 m/s speed. Walls, glazing, parapets, perimeter and fixture blocks stop movement; door gaps admit passage. Overview/plan and prior layers/camera are restored on exit.
- `view walk` is available through the apartment CLI. Input clears on focus/visibility loss, reset restores canvas focus, and key-only events have a fallback. Optional mouse lock has a drag-look fallback.
- Root video and local evidence folder are Git-ignored. No video, video-derived frames, local comparisons or agent artifacts are included in this PR.

## Evidence

- **Before:** Live model review showed four uniform-height ceiling meshes, a narrow bedroom opening, no U-T return and no first-person navigation.
  **After:** Five room-specific ceiling elevations, three 212 cm soffit undersides, a 2.83 m provisional sliding opening, separating return, and walkable routes through living, bedroom, bathroom, kitchen and balcony.
- Passed locally: `npm run test:cli` (six CLI/motion tests), `npm run validate`, `npm run build`, and `npm run apartment -- test --out test-results/walkthrough-final` (27 browser checks: 13 desktop, 14 narrow).
- Motion tests cover doorway routes, wall/window/parapet/fixture collisions, corner sliding, no tunnelling, diagonal speed and frame-rate independence. Browser tests cover keyboard movement, reset focus, overview restoration, drag look, held movement pad, native CDP multi-touch move/look and release cleanup. No page or console errors.
- Fresh canvas screenshots inspected locally. CI uploads its JSON report and desktop/narrow screenshots as workflow artifacts; private video comparisons remain local.
- Review/testing caught and fixed reset-focus loss, missing `event.code` handling, and duplicate touch-end test cleanup before publication. Initial CI also exposed a test-order race: orbit damping moved the overview between sampling and entering walkthrough. Restoration now starts with fresh controls and a known non-default camera position, and checks position/target with a stricter 1 cm tolerance; no sleeps or waived assertions.

## Merge Danger

**Door:** two-way

Viewer-only changes; revert restores prior behavior. No backend or data migration.

**Blast Radius:** viewer

All supplied heights are approximate owner measurements, not professional or drawing-verified dimensions. Soffit footprints, the 2.83 m window span, equal sliding leaves and U-T return placement are provisional. Beyond P, the widened bedroom window faces living in the existing traced plan; the exterior relationship remains unresolved and needs on-site/owner confirmation. No exterior footprint was invented. Historical source-plan.svg is labelled as an original reference rather than current geometry.

Real-device Safari/GPU testing and construction/accessibility/egress certification are outside scope. Nothing is automatically merged.
