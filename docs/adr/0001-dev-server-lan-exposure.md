# 1. Dev server stays on 0.0.0.0; the save endpoint guards writes

Status: accepted (#14, part of #15)

`npm run dev` keeps `--host 0.0.0.0` so phones on the LAN can test the touch walkthrough.
The dev-only save middleware (#11) is the only write path, and it protects itself: it refuses non-loopback peers, refuses a foreign `Origin`, and accepts only `application/json`.
LAN peers can view the app but cannot write `data/`.

Consequence: these guards must ship with the middleware and keep their tests. Taking any of them out needs this ADR reopened.
