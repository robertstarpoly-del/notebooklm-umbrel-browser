# NotebookLM for Umbrel

An unofficial, single-user Umbrel app that opens the real NotebookLM site in Chromium running on the Umbrel machine. A phone or tablet only displays and controls the remote browser session.

## Current status

The public source and test image are available in this repository. The app is not submitted to Umbrel's Community App Store yet. The install still needs on-device verification for Google sign-in persistence, the phone-first layout, and mobile input.

Chromium runs with `--no-sandbox` inside the app's unprivileged, non-root container because Umbrel's default container policy blocked Chromium's namespace sandbox. The container has no extra Linux capabilities. This is a deliberate security tradeoff for compatibility.

## Behavior

- Opens NotebookLM in a Chromium app window on Umbrel.
- Keeps the browser profile under Umbrel app data so the Google sign-in can survive restarts.
- Streams the browser display to the controller device and accepts touch and keyboard input.
- On phones, shows the real remote NotebookLM page full-screen and keeps tabs, keyboard, and reconnect controls in a small on-demand panel.
- On larger screens, shows remote browser tabs in a compact strip so NotebookLM links can open in separate tabs.
- Keeps the browser process alive when the controller device disconnects.
- Uses Umbrel's authenticated app proxy; it does not add a second app password.
- Exposes no Chromium debugging, VNC, or WebSocket service directly on the host.

The browser has no address bar or general-purpose navigation UI. NotebookLM and Google sign-in can navigate normally, and links opened by NotebookLM can lead to external pages. This is a UI restriction, not a network firewall.

## Local development

Run the Replit preview with its configured workflow. The preview intentionally reports the remote browser as unavailable because Chromium and the display server run only inside the Umbrel container.

Useful checks:

```bash
pnpm --filter @workspace/notebooklm-umbrel run typecheck
PORT=3000 BASE_PATH=/ pnpm --filter @workspace/notebooklm-umbrel run build
```

## Umbrel packaging

- `notebooklm-umbrel-browser/` contains the Umbrel app manifest and Compose package.
- `artifacts/notebooklm-umbrel/Dockerfile` builds the browser and remote viewer image for `linux/amd64` and `linux/arm64`.
- `umbrel-app-store.yml` defines the community store.
- `docs/PUBLISHING.md` lists the remaining steps before a public release.
- The default remote browser viewport is portrait (`412x915`) for phone-first NotebookLM layout.

The persistent Chromium profile contains Google sign-in cookies. Keep Umbrel access protected and do not share or publish the app-data directory.
