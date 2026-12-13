// Demo build (VITE_DEMO=1) — what runs on the GitHub Pages deployment.
//
// Pages can only serve static files, so there is no API: passkey sign-in, per-profile sync
// and the admin dashboard all need the Node backend and are simply not part of a demo build.
// The app therefore stays in guest mode (everything in localStorage) and boots with a seeded
// example history (demoSeed.js), so the charts, heatmap, streaks and "last time you lifted…"
// pre-fills have something to show instead of an empty shell.
//
// Only these constants are shared with normal builds: Vite replaces VITE_DEMO at build
// time, so the demo-only UI folds away and the seed generator — imported dynamically — never
// lands in a self-hosted bundle.
export const DEMO = import.meta.env.VITE_DEMO === '1'
// A static build can also be someone's own app rather than a showcase of one: the same absent
// backend and the same guest mode, but no invented history. VITE_DEMO_SEED=0 turns the seed off
// for that case — a profile whose real history is imported must not already hold twelve weeks of
// fabricated sessions, because the two merge and afterwards cannot be told apart. Unset means on,
// so an ordinary demo build is exactly what it was.
export const DEMO_SEED = import.meta.env.VITE_DEMO_SEED !== '0'
export const DEMO_SEEDED = 'gym_demo_seeded_v1'
export const REPO = 'https://gitlab.com/DuarteSantos8/opengym'
