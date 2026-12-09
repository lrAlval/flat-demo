# Draft: Smart-home twin

Status: draft from a grilling session on 2026-12-09. Filed as map #21 (sub-issues #22-#29).

Reference: mengto's "3D mac app with three.js and Opus 5.5" tutorial (https://youtu.be/aSYzO2FGMpU), as summarized by the owner.

## Destination

A smart-home "digital twin" layered on the existing measured apartment model: a cutaway 3D view with mood presets and glass-style controls over simulated devices.

## Decisions

- **Product:** the twin sits on top of the measured model; the structure editor stays.
- **Modes:** one toggle switches between Live (twin) and Edit (structure editor); both share the same model.
- **Contract:** a typed module defines every message between the 3D scene and the UI. It is a hard rule and is built first.
- **Cutaway:** dollhouse view with walls cut at about 1 m, every room visible at once.
- **Devices:** all simulated in the page, behind an interface a real local bridge (for example pyatv) could implement later. No backend.
- **Devices v1:** per-room lights (on/off, brightness, color temperature), speaker (play/pause, volume), TV (on/off), blinds (open/closed, affects daylight).
- **Device data:** new `data/devices.json`, separate from `measurements.json`; each device references a room id and its position is marked as an estimate.
- **Moods:** reading, work, movie, evening. Each sets lighting, device states and a framed camera view.
- **UI:** glass controls overlaid on the scene; click-based, not hover-based, so touch and desktop behave the same.
- **Visual reference:** one reference image per mood, agreed before UI code.
- **Assets:** simple three.js primitives in v1; custom Blender assets as follow-up issues.

## Build order

1. Contract
2. Cutaway
3. Devices and moods (after mood boards)
4. Glass UI
5. Blender asset polish (follow-up issues)

## Out of scope for v1

- Real device control and any local bridge service.
- Custom Blender assets.

## Open

- None. `src/automation.tsx` only reports state for the CLI and tests, so the contract (#22) is new work.
