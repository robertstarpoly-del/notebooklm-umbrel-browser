# Public release checklist

The user chose a public Umbrel community app store, but has not approved publishing. Do not create a public repository, push source, publish a container image, or submit a release until they explicitly approve those actions.

Before a release:

1. Confirm the GitHub owner and repository name with the user.
2. Replace `REPLACE_OWNER` and other pending metadata in `notebooklm-umbrel-browser/umbrel-app.yml`.
3. Build the app image for both `linux/amd64` and `linux/arm64`.
4. Publish the container image to GHCR and make the package public.
5. Pin the image in `notebooklm-umbrel-browser/docker-compose.yml` by digest.
6. Host the community-store icon and at least one real app screenshot at stable public URLs; update `icon` and `gallery`.
7. Validate the store and app manifests against the current Umbrel package guide.
8. Confirm Chromium starts with its sandbox intact under the target Umbrel container policy; do not disable it or add container privileges without the user's approval.
9. Test install, Umbrel authentication, Google sign-in, persistent profile, NotebookLM tabs, mobile input, and session recovery on the target Umbrel machine.
10. Only then prepare the public repository and community-store URL for the user's final review.

## Image build

The release image is built from `artifacts/notebooklm-umbrel/Dockerfile` with the repository root as the build context. It contains Chromium, Xvfb, x11vnc, websockify, the React viewer, and the small local tab-control API.

Do not publish a floating `latest` tag in the Umbrel app manifest. Pin a version and its digest after publishing.
