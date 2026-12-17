# NotebookLM on Umbrel

A personal Umbrel app that runs Chromium on the Umbrel machine and streams the real NotebookLM site to a phone or tablet.

## Run & Operate

- Start the configured `artifacts/notebooklm-umbrel: web` workflow for the Replit preview.
- `pnpm --filter @workspace/notebooklm-umbrel run typecheck` — check the viewer's TypeScript.
- `pnpm --filter @workspace/notebooklm-umbrel run test` — test the offline API and session-token guard.
- `PORT=3000 BASE_PATH=/ pnpm --filter @workspace/notebooklm-umbrel run build` — build the viewer.
- `pnpm run typecheck` — full typecheck across all packages
- `BROWSER_DATA_DIR=/data` — persistent Chromium profile location in the Umbrel container.
- `BROWSER_RESOLUTION=412x915` — default portrait viewport so NotebookLM uses its mobile layout; can be overridden per install.
- `NOTEBOOKLM_URL` — fixed to `https://notebooklm.google.com/`; the app intentionally has no address bar.

## Stack

- pnpm workspace, React, TypeScript, Vite
- Express API and Chromium DevTools Protocol for remote tab control
- noVNC, x11vnc, Xvfb, and websockify for remote screen and input
- Docker multi-platform targets: `linux/amd64` and `linux/arm64`

## Where things live

- `artifacts/notebooklm-umbrel/` — Replit viewer, development workflow, production API, and image Dockerfile.
- `notebooklm-umbrel-browser/` — Umbrel app manifest, Compose file, and icon.
- `umbrel-app-store.yml` — community app-store metadata.
- `docs/adr/` — product and publishing decisions.
- `docs/PUBLISHING.md` — checklist for any approved public release.
- `GLOSSARY.md` — names for the browser, controller, and persistent profile.

## Architecture decisions

- The real browser and its profile live on Umbrel; the controller only receives a remote display stream.
- The Replit preview deliberately runs without Chromium, so it reports the session as unavailable instead of fabricating browser content.
- The Umbrel app proxy is the only public path to the service; VNC and the Chromium debugging port stay on container loopback.
- The app uses no additional account or password. App access relies on Umbrel authentication.
- A public image or repository must not be published until the user approves that release step.
- Run Chromium with `--no-sandbox` inside the unprivileged non-root Docker container (approved by the user after Umbrel validation confirmed Umbrel's default container policy blocks Chromium's namespace sandbox with SIGTRAP).

## Product

- Open the actual NotebookLM site in a Chromium app window.
- Keep Google sign-in in an Umbrel-persisted profile.
- Control the remote screen by phone/tablet touch and on-screen keyboard.
- Switch between NotebookLM and external source tabs from a compact tab strip.

## User preferences

- Personal install for one user, reachable only through Umbrel-local authenticated access.
- Keep the remote browser alive when the controller disconnects.
- Limit normal navigation to NotebookLM and Google sign-in; allow NotebookLM links to open separate remote tabs.

## Gotchas

- The Replit preview cannot verify Google sign-in or remote input because it does not run the Umbrel container's Chromium/Xvfb stack.
- On phones, the remote NotebookLM page fills the display; the floating controls button reveals tabs, keyboard, and reconnect controls.
- The persistent browser profile contains sign-in cookies; protect Umbrel access and do not share its app-data directory.
- Store metadata still contains placeholders and the image is not published; do not install or submit this package as a release yet.
- The navigation restriction is a browser UI choice, not an outbound network firewall.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
