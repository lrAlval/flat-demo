# 2. Editor snapping and precision

Status: accepted (#10, part of #15)

- Grid: 1 cm, which matches the 0.01 m coordinate rounding in `data/measurements.json`.
- Snap to existing vertices and walls within 2 cm (screen hover follows #8: a corner wins over a wall).
- Angle snap to 15 degrees while Shift is held. Alt turns all snapping off for the current drag.
- Exact values are typed in metres in the inspector and rounded to 0.01 m.
- No automatic corner merging. Any merge radius must stay below 0.16 m (the I-J and K-L pairs); 2 cm keeps a wide margin.
