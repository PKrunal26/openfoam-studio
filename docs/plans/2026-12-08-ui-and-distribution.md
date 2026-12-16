# Plan: systematic UI fixes and public-alpha distribution

2026-12-08 · Branch `ui/classroom-revamp` · Audience: **public alpha** (classrooms run
on a college server and are out of scope here) · Budget: **$1,000 AWS credit**

## Where we stand

- Installers build in CI for macOS (dmg) and Windows (nsis), **unsigned**
  (`CSC_IDENTITY_AUTO_DISCOVERY: false`). Releases are the rolling tags
  `mac-latest` / `windows-latest`. There is no auto-update.
- Every solve needs **Docker plus the ~2 GB `microfluidica/openfoam:13` image** on the
  user's machine. This is the biggest barrier for a stranger who downloads the app.
- The AI runs on the user's own API key, or on their logged-in Claude Code / Codex CLI.
- The UI was redesigned this week (Classroom). Every bug found in that pass came from
  actually walking a flow, not from reading code:
  - filters hidden behind a small link;
  - Setup going blank;
  - a 2D mesh shown edge-on;
  - the camera clipping long domains;
  - a serif colour legend;
  - streamlines that missed the pipe.

  Expect more of the same.
- Open items already in `docs/TODO.md`:
  - **Never seen in the app:** the diagnosis block after a failed run; compare and probe on a 3D case; a draft over an existing file; a failing Generate mesh.
  - **Onboarding fixes O01–O08:** Escape in dropdowns, focusing validation errors, and others.
  - **Launch P1s:**
    - a Finder-launched app has a minimal PATH;
    - Colima / OrbStack / `DOCKER_HOST` are not supported;
    - the HTTP handler has no top-level catch;
    - releases need versions instead of rolling tags.

---

## Part A — Fix the UI systematically

The method: list every screen in every state, look at each one, sort what is found by
severity, fix it test-first, and keep it fixed with automated checks.

### A1. Screen × state inventory (1 day)

The screens are:

- Home;
- New project;
- the Workbench:
  - Geometry;
  - each Setup item;
  - Case files;
  - each Run view: Log, Convergence, Commands and Fields;
- the Assistant;
- Settings;
- the Setup/health modal.

The states are:

- empty;
- loading;
- error;
- success;
- long content (10k log lines, 50 patches, a 2 M-cell mesh);
- a narrow window (1280 × 800);
- the assistant streaming;
- a run in progress.

Output: `docs/audit/ui-matrix.md`, one row per screen × state, each with a screenshot and
a verdict (ok / P0 / P1 / P2).

- **P0:** a flow is blocked or a status is misleading, e.g. "No case yet" over 8 files,
  or streamlines that draw nothing.
- **P1:** the user can get there but it confuses them (hidden controls, wrong defaults).
- **P2:** polish (spacing, type, copy).

### A2. Fixtures that need no Docker and no LLM (1–2 days)

To make A1 repeatable, check in seed projects under `tests/fixtures/projects/`:

- the cavity;
- the 2D backward-facing step;
- a 3D pipe;
- a failed run, with its diagnosis;
- a mid-generation snapshot with drafts.

A `?fixture=` mode on the server serves them read-only. Every state in the matrix
becomes reachable in seconds.

### A3. Guards in CI (2 days)

- **Playwright journey tests** against the fixture server:
  - open each screen;
  - add every Results filter and assert the item renders without errors;
  - Generate mesh on a 2D case;
  - resize to 1280 × 800.
- **Screenshot diffs** for about 15 key states. The threshold is loose; it catches
  regressions like a vanished panel or a serif font, not pixel noise.
- **axe accessibility scan** on each screen; fail CI on serious violations.
- Track bundle size. The main chunk is about 2 MB and Monaco about 3.6 MB; lazy-load
  Monaco and vtk.js.

### A4. Fix by severity (rolling, 1–2 weeks)

- **P0 first:**
  - the four flows never seen in the app;
  - onboarding fixes O01–O08;
  - first-run Docker and image-pull guidance with progress and time estimates.
- **P1 next:**
  - default views (camera, field, filters);
  - empty-state copy that says what to do next;
  - keyboard paths.
- **P2 last**, batched by theme (type, spacing).

Each fix gets a test where there is logic to test, and a matrix row update either way.

### A5. Watch five strangers (2 days, before the alpha tag)

Five people outside the project install the app from the release page on clean machines
and do "make a case, run it, find the velocity profile". Record where they stall. Each
stall becomes a P0/P1 item. Nothing replaces this step.

---

## Part B — Distribution for a public alpha

### B1. Release hygiene (2–3 days, $0)

- **Versioned tags** (`v1.1.0-alpha.1`) built by CI, with release notes, replacing the
  rolling tags.
- **Auto-update** through `electron-updater` with the GitHub Releases provider (free).
  An alpha channel ships first.
- **Fix the launch P1s:**
  - PATH for an app launched from Finder;
  - `DOCKER_HOST`, Colima and OrbStack sockets;
  - a top-level catch on the HTTP handler;
  - `engines` in package.json;
  - `asar: true`. It ships readable source and 520 MB bundles today.
- **Crash reports:** opt-in only, Sentry free tier or none. `PRIVACY.md` must match
  whatever is chosen.

### B2. Code signing — revised 2026-12-08: no new spending

The user will not pay for signing. Ship unsigned, with first-launch steps on the downloads
page (macOS: right-click → Open; Windows: More info → Run anyway). Apply to SignPath
Foundation, which is free for open-source projects, for Windows. The paid options below are
kept only for reference.

An unsigned app is blocked by Gatekeeper on macOS and warned about by SmartScreen on
Windows. Most strangers will stop at that dialog.

- **macOS:** Apple Developer Program, $99/year. Developer ID signing and notarization
  run in the `build-mac.yml` secrets.
- **Windows:** two options.
  - **SignPath Foundation** is free for open-source projects; apply, since the repo is
    public.
  - **Azure Trusted Signing** is the fallback, at roughly $10/month.
- **Clean-machine smoke test before each tag:** macOS ARM and Intel, Windows x64.
  Install, launch, upgrade, check that data is kept, uninstall.

### B3. Downloads page ($0)

A GitHub Pages site with:

- what the app is;
- the requirements (Docker, about 6 GB of disk);
- download buttons for each operating system;
- a 60-second video;
- known limitations, taken from `KNOWN_LIMITATIONS.md`.

AWS is not needed. GitHub Releases plus Pages covers downloads and updates.

### B4. AI provider: options compared

| Option | Cost to us | User friction | Control and quality | Verdict |
|---|---|---|---|---|
| **Own API key (current)** | $0 | Medium: get a key, paste it, pay per use | Full: we pick the model and tools | Keep |
| **Claude Code / Codex CLI login (current)** | $0 | Low if they already have it; high otherwise | Good; runs on their subscription | Keep. The best default for people who already pay for Claude. |
| **Shared hosted key behind our proxy** | Per-token cost, open-ended | Lowest | Full | No. Needs accounts and abuse limits, and $1,000 does not last against strangers. |
| **Bedrock on the AWS credit** | Uses the credit | Lowest | Full | No for strangers, same abuse problem. Also check that promotional credits cover third-party models on Bedrock; often they do not. At most, for our own testing. |
| **Claude plugin (new)** | $0 | Low for Claude Code users: `/plugin install` | Claude drives; we supply tools and knowledge | **Add as a second channel** |

**The Claude plugin in practice:**

- **What it is:** a Claude Code plugin made of:
  - an **MCP server** that wraps the existing `core/` tools: write and lint case files,
    run blockMesh / checkMesh / foamRun through the `CommandRunner` allowlist, read
    logs, residuals and diagnosis;
  - **skills** carrying the CFD workflow and the `wiki/` knowledge;
  - a command that opens the local Studio UI (`demo/server.ts`) on the case, for the
    mesh and results views.
- **Claude Desktop:** the same MCP server, packaged as a desktop extension (`.mcpb`).
- **Claude.ai in the browser** cannot reach local Docker, so it is out unless it is paired
  with the cloud runner (B5).
- **Why it fits:**
  - zero model cost for us;
  - reach through the plugin marketplace;
  - it reuses the tools the in-app agent already calls (`core/agent/tools.ts`), so it is
    weeks of work, not months.
- **Limits:**
  - Docker is still required;
  - less control over the conversation UX;
  - we depend on Claude's plugin format.
- **Recommendation:** keep the in-app BYOK and CLI paths as the main product. Spike the
  plugin after the alpha tag. It is a growth channel, not a replacement.

### B5. What the $1,000 AWS credit is for: a cloud solver, later and capped

The money buys removing Docker for people who do not have it: a **"Run in the cloud"**
button with a free quota. Downloads and updates are free elsewhere.

**Architecture (serverless, scales to zero):**

```
App ──HTTPS──▶ API Gateway + Lambda (submit / status / result URL)
                  │            ├─ DynamoDB: users, quotas, run records
                  │            └─ Cognito (GitHub/Google sign-in; Lite tier free to 10k MAU)
                  ▼
           S3 (case in, VTK out; lifecycle delete after 7 days)
                  ▼
     ECS Fargate Spot task (openfoam:13 image from ECR, public subnet, NO NAT gateway)
```

**Rough cost** (us-east-1 list prices as of 2026; check with the AWS pricing calculator):

| Item | Estimate |
|---|---|
| Fargate, 2 vCPU / 4 GB, on-demand | about $0.10/h; Spot about $0.03/h |
| Typical alpha case, about 10 min | about $0.005–0.02 of compute |
| Results egress, 20–100 MB per run | about $0.002–0.01 (first 100 GB/month free) |
| ECR storage, 2 GB image | about $0.20/month |
| Lambda, API Gateway, DynamoDB, S3 at alpha scale | under $5/month |
| **Per run, all in** | **about $0.01–0.03, so $1,000 covers tens of thousands of runs** |

**Things that burn credit silently, so avoid them:**

- **NAT gateway:** about $32/month plus data. Use public subnets with a public IP per task.
- **Interface VPC endpoints:** about $7/month each. Skip them.
- **Always-on EC2 or RDS.**
- **CloudWatch log retention:** set it to 7 days.

**Guardrails, required before any public traffic:**

- **AWS Budgets** alerts at $50, $250, $500 and $800. A Lambda kill switch disables
  submits at 80 %.
- **Service Quotas:** cap Fargate vCPU, for example 16 concurrent vCPU.
- **Per-user limits:** 20 runs/month, 15 min wall clock, at most 500k cells, 1 run at a
  time. Sign-in is required.
- **Credit check:** look up the credit's expiry date and its eligible services in
  Billing → Credits **now**. The schedule depends on that date.

**When:** only after the desktop alpha shows demand, for example 100+ installs or
repeated "can't install Docker" reports. Build it behind a flag, run a 2-week pilot with
invited users, then open it up.

---

## Sequence

| Week | UI | Distribution |
|---|---|---|
| 1 | A1 inventory, A2 fixtures | B1 versioned releases and P1 fixes; apply for SignPath, enrol in Apple Developer |
| 2 | A3 CI guards, A4 P0 fixes | B2 signing in CI, B3 downloads page |
| 3 | A4 P1 fixes, A5 five-stranger test | Clean-machine smoke tests → **tag `v1.1.0-alpha.1`** |
| 4–5 | A4 P2, fixes from alpha feedback | B4 Claude plugin spike |
| 6+ | Ongoing | B5 cloud runner pilot, only if demand shows; AWS spend starts here |

**Spend:** $0 (revised 2026-12-08: no Apple or Azure fees). No AWS credit is used before
week 6.

## Decisions needed

1. ~~Apple account / Windows signing route~~: settled 2026-12-08. No paid signing; apply
   to SignPath Foundation.
2. Claude plugin (B4) moved first. It targets Claude Code (CLI, desktop Code tab, IDE)
   only; Claude's chat app is out of scope. Design waits on a review of current plugin
   capabilities.
3. The AWS credit's expiry date. If it expires before week 6, pull the B5 pilot forward.
4. Whether to commit this branch's UI revamp first, so A1 audits a fixed commit.
