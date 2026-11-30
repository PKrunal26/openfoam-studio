# Current onboarding audit — 8 October 2026

The current flow works for someone whose machine is already prepared. First-time users still face an unnecessary AI requirement for a local starter run, confusing setup instructions, and confirmed keyboard/accessibility defects. Fix those before promoting onboarding broadly.

## Scope and evidence

Audited main at `4d184ea990f94fb13959042b0e7ab340cdad2598`, using the existing renderer build and current demo server in the Codex in-app browser. The server has a fresh, disposable configuration/project directory. Docker, the OpenFOAM image, and Codex authentication were already available on this machine; those dependencies were not installed by this audit. No API keys were entered, AI requests sent, or solver runs started. All screenshots were captured and inspected in this run. Loading captures were rejected and replaced with stable screens.

Saved Claude Code / Sonnet through the actual Settings UI; after reload, the actual health check reported its authentication missing. That exposed the real incomplete-setup path without mocked responses. Choosing OpenAI without a key was an unsaved validation test. Existing user projects and application settings were not changed. A Sol agent independently checked the source behind the main behavioral findings.

## Walkthrough

| Step | What the user sees | Health |
|---|---|---|
| 1 | Fresh home: cavity starter, reference example, and new-project actions | Works; competing entry points |
| 2 | AI Settings: default Codex / Sol, Save, and Save and test connection | Works; brief uninitialized form flash |
| 3 | Provider menu: Codex CLI, Claude Code CLI, and four API/endpoint options | Both requested CLI choices present |
| 4 | Saved Claude choice survives reload; setup requests its login | Real auth failure handled; copy needs work |
| 5 | Choosing OpenAI and saving with no key produces an error | Validation works; error accessibility needs fixing |
| 6 | Continue in inspect mode opens home and permits starter creation | Works; path name undersells a first-time use case |
| 7 | Starter has its case files, review instructions, and disabled Run | Blocked solely by AI auth despite available Docker/image |
| 8 | Review parameters opens editable run controls and fluid properties | Works; too much detail before essential case review |
| 9 | Bundled example opens a velocity visualization | Works; clearly labeled reference data |
| 10 | Setup tested at 900 × 600; Escape tested on expanded provider menu | Setup fits; Escape wrongly dismisses Settings |

## Prioritized findings

### O01 · P1 · A local starter run unnecessarily requires AI authentication

**Observed:** Steps 4 and 7 show Docker and the image available, Claude authentication missing, and Run disabled. The home explicitly says creating starter files needs no AI. The workbench invites users to save and run but provides only “Complete setup before running” as its disabled-button explanation.

**Cause:** `renderer/App.tsx:104,139` gates execution on aggregate `health.ok`, which includes AI auth. Source review confirmed that the server's run path checks case policy/readiness independently; its normal run does not need provider auth. AI-assisted error recovery can need it.

**Fix:** Separate local execution readiness from assistant readiness. Permit a starter run when the application, Docker, image, and case checks pass. Keep the assistant gated on its selected provider. When an unauthenticated run fails, retain logs and offer manual diagnosis or AI setup. Make local execution and AI recovery expectations explicit.

**Acceptance:** With no AI credentials, a valid starter can reach a real run and results; assistant actions explain their missing connection, and failure handling remains usable.

### O02 · P1 · Escape on the provider dropdown closes the entire Settings dialog

**Observed:** Step 10: open Settings → expand provider menu → press Escape. Settings disappears along with the menu, and focus returns to AI settings on the setup screen. A user trying to dismiss the menu can lose unsaved edits.

**Cause:** The dialog's native Escape listener in `renderer/hooks/useDialogFocus.ts:12` closes before the custom Select's React handling can preserve the surrounding dialog. Merely adding a late stopPropagation is not a reliable fix for this listener ordering.

**Fix:** Give the active dropdown priority for Escape within a consistent event-handling approach. The first Escape should close the menu; a second should close Settings. Verify both provider and model menus and focus restoration.

### O03 · P2 · Setup mixes provider instructions and uses an unclear credential label

**Observed:** Step 4 selected Claude, but the main guidance still mentions both `codex login` and `claude auth login`, followed by API instructions. The heading says “AI / API credentials” rather than “Sign in to Claude Code.” The actual copyable command is correct; the earlier prose-as-command bug is not present.

**Fix:** Show one next action for the selected provider, plus a separate “Use another AI provider” action. Keep Codex and Claude equally selectable. Use provider-specific names and distinguish installed, signed in/configured, and connection tested states.

**Additional source risk, not a separately captured API health state:** Setup discards `check.label` and substitutes static titles. For API providers, the health layer marks Claude CLI optional/passing, while the UI can label it “Claude Code CLI — Available.” Preserve “Not required” semantics instead of implying an installed CLI.

### O04 · P2 · Missing-key errors are easy to miss and are not announced

**Observed:** Step 5 rejects a missing OpenAI key correctly. DOM inspection found no alert/live region, and focus remained on Save. The dark red message is also visually hard to read in the screenshot; contrast compliance was not measured.

**Fix:** Announce validation errors, associate them with the relevant input using `aria-describedby`/`aria-invalid`, and focus the missing field. Use clearly readable error text and verify contrast. Retain the distinction between saving a configuration and testing access.

### O05 · P2 · Two modal dialogs remain exposed at the same time

**Observed:** Step 5 exposes both Setup and Settings as `aria-modal="true"`; both sets of controls remain in the DOM accessibility snapshot. Mouse and basic focus return worked, but a real screen-reader session was not performed.

**Fix:** Make only the topmost dialog active to assistive technology and keyboard navigation; hide or make the underlying dialog inert until Settings closes. Verify tab wrapping and restored focus through repeated opening/closing.

### O06 · P2 · The first parameter review emphasizes OpenFOAM internals

**Observed:** Step 8 begins with application, solver, startFrom, stopAt, write controls, and formatting. The introductory review asks users to inspect geometry and boundary conditions, but those are not summarized in this parameter view. New users must find the corresponding files separately.

**Fix:** Lead with a small case summary: dimensions/mesh, lid speed, viscosity/Reynolds number, wall conditions, and duration. Put file-format and advanced solver controls below an advanced section. Provide direct actions to review geometry and boundary files. Do not infer missing physical values.

### O07 · P2 · The home competes with its own recommended path

**Observed:** Step 1 offers Start the supported cavity, Inspect the bundled example, Import project, New project, and Describe your own case. New project and Describe your own case lead to the same form. The supported local path exists, but there is no compact progress guide through review → run → results.

**Fix:** Give first-time users one recommended sequence and make the reference preview easy to find as an alternative. Consolidate duplicate blank-project entry points. Keep import and existing projects available without equal emphasis.

### O08 · P2 · Settings is briefly editable before saved settings have loaded

**Observed:** On opening Settings from Setup, the snapshot briefly showed raw `codex-cli` and an empty Model field before the saved Claude/Sonnet values appeared. Save was available during that state. No premature Save was attempted, so an unintended overwrite was not demonstrated.

**Fix:** Show a loading state and disable configuration actions until the initial Settings request succeeds. On failure, offer Retry rather than an editable default form. Verify with a deliberately delayed settings response.

## What is already good

Both CLI choices are visible, and Claude selection survives reload. The supported starter is created locally. Human guidance and exact terminal commands are separate. Missing API keys are rejected before submission. The reference example loads actual bundled visualization data and clearly says no new solver/physics validation occurred. Setup fits the tested minimum 900 × 600 browser viewport. Dialogs have names, controls have usable labels, and visible focus indicators are present.

## Recommended first-use sequence

Try the supported cavity → review the essential inputs → run locally with Docker → inspect measured results. Offer an optional, clear AI step with **Codex CLI / Claude Code CLI / API key** choices for generating/refining cases and assisted recovery. A reference preview should be available while dependencies are being prepared.

## Limits

This is a current UI/behavior audit, not a new CFD certification or clean-machine installation test. Missing Docker, absent image downloads, first CLI installation/login, native Electron packaging, Windows behavior, screen-reader behavior, zoom/reflow beyond the tested viewport, and measured contrast remain unverified in this run. No simulation stages were run or skipped as claimed validation. Production code was not changed; findings remain open.

## Captured screens

### 1. First launch

The default Codex-ready path on this already-prepared machine.

![1. First launch](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/01-first-launch.jpg)

### 2. AI Settings

Save and testing are separate actions.

![2. AI Settings](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/02-ai-settings.jpg)

### 3. Provider choice

Both requested CLIs are available.

![3. Provider choice](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/03-provider-choice.jpg)

### 4. Incomplete Claude setup

Actual health response, not a mocked dependency failure.

![4. Incomplete Claude setup](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/04-setup.jpg)

### 5. Missing API key

Actual validation error; selected OpenAI provider was not saved.

![5. Missing API key](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/05-key-validation.jpg)

### 6. Inspect-mode home

Stable screen after creating the disposable starter.

![6. Inspect-mode home](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/06-inspect-home.jpg)

### 7. Starter workbench

Run remains disabled while only AI authentication is missing.

![7. Starter workbench](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/07-starter-blocked.jpg)

### 8. Parameter review

Editable controls work, but advanced details dominate.

![8. Parameter review](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/08-parameters.jpg)

### 9. Reference results

Bundled velocity visualization renders; no solver run in this audit.

![9. Reference results](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/09-reference-results.jpg)

### 10. Minimum-window setup

900 × 600 viewport fits the current authentication screen.

![10. Minimum-window setup](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/10-setup-small-window.jpg)

### 11. Escape outcome

Captured after Escape closed the entire Settings dialog from its expanded provider menu.

![11. Escape outcome](/Users/krunal/Projects/openfoam-studio/docs/audit/2026-10-08/onboarding/11-escape-dismisses-settings.jpg)

