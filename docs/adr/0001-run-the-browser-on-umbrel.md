# ADR 0001: Run the browser on Umbrel

- Status: Accepted
- Date: 2026-12-17

## Context

The user needs NotebookLM to execute on the Umbrel machine rather than on the phone used to access Umbrel. NotebookLM's own interface must remain unchanged. A normal embedded frame can be blocked by the website's framing policy and would execute the site in the phone's browser anyway.

## Decision

Run Chromium in a graphical session on Umbrel and stream that session to the controller device. Send pointer and keyboard input back to the remote session. Keep browser tabs and the persistent profile on Umbrel.

## Consequences

- NotebookLM and Google sign-in run in Chromium on Umbrel; the phone is a remote display and controller.
- The app needs a live screen stream and browser-tab controls.
- Google sign-in compatibility and mobile input must be verified against a real Umbrel installation.
- A persistent browser profile stores sign-in cookies on the Umbrel disk and is protected by Umbrel app access, not by a separate app passphrase.
- A remote browser uses more Umbrel memory and CPU than a simple web frame.
