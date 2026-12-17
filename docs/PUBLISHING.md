# Public release checklist

The public GitHub repository and multi-platform GHCR test images are already published. The user has not approved submitting the app to the Umbrel Community App Store.

Before a Community Store submission:

1. Test the phone-first layout on the target Umbrel and confirm Google sign-in, profile persistence, tab switching, keyboard input, and reconnect behavior.
2. Host at least one screenshot of the working Umbrel app at a stable public URL and update `gallery`.
3. Validate the store and app manifests against the current Umbrel package guide.
4. Confirm the user explicitly approves the Community Store submission.
5. Submit the app and share the public listing for review.

## Security decision

Chromium runs with `--no-sandbox` inside the app's unprivileged, non-root container. The user approved this tradeoff after the target Umbrel's default container policy blocked Chromium's namespace sandbox at startup. Do not add container capabilities or switch to privileged mode.

## Image build

The image is built from `artifacts/notebooklm-umbrel/Dockerfile` with the repository root as the build context. It contains Chromium, Xvfb, x11vnc, websockify, the React viewer, and the small local tab-control API.

Do not publish a floating `latest` tag in the Umbrel app manifest. Pin a version and its digest after publishing.
