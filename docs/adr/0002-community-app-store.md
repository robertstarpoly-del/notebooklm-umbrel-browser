# ADR 0002: Package through an Umbrel community app store

- Status: Accepted
- Date: 2026-12-17

## Context

The app is for one Umbrel installation and is not being submitted to the official Umbrel App Store. The user chose the community app-store route over an unpublished package with manual installation steps.

## Decision

Prepare the app as a community app-store package with a matching store manifest and app ID. Do not create or publish a public GitHub repository or container image until the user separately approves that external release.

## Consequences

- The community-store repository and app source will be public when released.
- Umbrel requires the published app package to point to a published container image.
- Repository ownership, public image visibility, release metadata, and gallery assets must be completed before installation from the Umbrel UI.
- The local project can be built and tested without publishing either repository or image.
