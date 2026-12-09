# Prototypes

Throwaway UX prototypes that answer `wayfinder:prototype` issues before a decision is recorded as an ADR.

- One folder per prototype: `prototype/<name>/index.html` plus its own `main.tsx` and `style.css`.
- `vite.config.ts` picks up every such folder, so it is served at `/prototype/<name>/` by `npm run dev` and in Vercel previews. No config edits are needed.
- Reuse the real model and scene from `src/` (`apartment-model`, `scene`, `view-mode`) instead of copying them. Prototypes must never be imported from `src/`.
- Keep the review screenshots in `prototype/<name>/screenshots/` and link them from the PR and the issue.
- When the decision is recorded, delete the folder or promote what survives into `src/` with tests.

No prototypes are open. The plan editor prototype (#12) was promoted into `src/` and removed in #46.
