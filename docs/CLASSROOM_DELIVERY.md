# Classroom Delivery — semester course, January 2027

> **What this is.** A decision document for putting OpenFOAM Studio in front of a class
> for a semester course starting around early January 2027, following the professor
> review on 2026-10-31. It is a decision, not an implementation: no production code was
> written for it.
>
> **Status:** recommendation made. Work items are in `docs/TODO.md` under
> *Classroom delivery — January 2027*.
>
> **Headcount assumption:** 20–60 students, unconfirmed. Where the number changes the
> answer, both ends are given. Nothing in the recommendation flips between 20 and 60.

---

## 1. The question, narrowed

CPU for solving is not the problem. LLM inference is the whole problem.

OpenFOAM runs in Docker on whatever machine the app sits on, and the measured solve
times for teaching-scale cases are seconds (§2.4). Inference is different in kind: it is
per-student, metered, bought from a third party, and the one part of the system that can
be switched off by someone else in the middle of a lab session. Everything below is
organised around where inference comes from.

A second, separate point that turns out to matter more than its billing: **the app does
not need an LLM to run a lab at all.** Starter projects, the file editor and the run
pipeline involve zero model calls. That makes a pre-generated case suite the baseline
option rather than a fallback (§5.1).

---

## 2. What the code can actually do today

Read from the working tree on 2026-10-31. File and line references are to that state.

### 2.1 It serves exactly one user, by construction

- The server binds `127.0.0.1` by default — `demo/server.ts:1402`
  (`process.env['OFS_HOST'] ?? '127.0.0.1'`).
- `allowLocalRequest()` in `core/http/localAccess.ts` rejects any request whose `Host`
  header is not `127.0.0.1:PORT`, `localhost:PORT` or `[::1]:PORT`, and rejects
  cross-site browser requests. A student's browser pointed at a LAN IP gets **403**.
- The only way around that is a reverse proxy that rewrites `Host`, which is exactly
  what `demo/publicProxy.ts:48` does (`headers.host = \`${targetHost}:${port}\``) while
  also stripping `origin`. That proxy is demo-only, gated by one shared Basic-auth
  password, and gives whoever has the URL full control of the host machine.

### 2.2 There is no user and no project ownership

- `ProjectMeta` (`demo/server.ts:154–166`) has `id`, `name`, `prompt`, `status`,
  `createdAt`, `messages`, `retryCount`, `example?`, `latestRunId?`, `revision?`,
  `validation?`. **No owner field.**
- `listProjects()` (`demo/server.ts:239`) returns every directory under
  `demo/projects/`. One shared server means one shared project list: every student sees,
  opens, edits and deletes every other student's work.
- The only credential is `SESSION_TOKEN` — one `randomUUID()` per server process
  (`demo/server.ts:59`) — and `GET /api/session` (`demo/server.ts:960`) hands it to any
  caller that clears the `Host` check. That is CSRF protection for a single-user local
  app. It is not authentication of anyone.

### 2.3 Two solves *can* run at once; there is no global limit

The meeting note that only one simulation runs at a time is wrong in an important way.

- The lock is `activeJobs`, a `Map` **keyed by project id** (`demo/server.ts:270–272`).
  A second operation on the *same* project returns 409. Two *different* projects run
  concurrently with nothing between them.
- There is no global concurrency cap, no queue, and no fairness. N students with N
  projects start N simultaneous solves.
- Per-job ceiling is 30 minutes (`demo/server.ts:276`), matching the default in
  `runDockerCommand`.

### 2.4 One solve costs 2 CPUs and 2 GiB, hard-capped

From the container spec in `core/docker/CommandRunner.ts`:

| Limit | Value |
|---|---|
| `Memory` | `2 * 1024 ** 3` = **2 GiB** |
| `NanoCpus` | `2_000_000_000` = **2 CPUs** |
| `PidsLimit` | 256 |
| `NetworkMode` | `none` |
| `ReadonlyRootfs` | `true`, `CapDrop: ['ALL']`, `no-new-privileges` |
| `/tmp` | tmpfs, 256 MB |

One container per *command*, created and removed around each one — not one per run. So
**k concurrent solves demand up to 2k CPUs and 2k GiB**. Thirty students solving at the
same instant want 60 CPUs and 60 GiB.

**Measured wall-clock, from `demo/projects/*/runs.jsonl` in this checkout** (tutorial
scale only — this is the honest ceiling of what has been measured, not a claim about
real coursework):

- Lid-driven cavity, 20×20×1 = 400 cells, `endTime 10`, `deltaT 0.005` → 2,000 steps:
  **9 s**.
- Longest successful run of any project in the store: **39 s**.
- Nineteen recorded runs, all between 0 s and 39 s.

Solve time is not the bottleneck at this scale. Nothing larger has been measured, and a
real multiphase or 3D coursework case will be minutes to hours — that is an open
measurement, not a known quantity.

### 2.5 Keys are one global file, per machine, and CLI providers spend the host's login

- `core/setup/appConfig.ts` → `defaultConfigDir()` writes one `config.json` per OS user
  (`~/Library/Application Support/OpenFOAM Studio/` on macOS, `%APPDATA%` on Windows).
- It holds **one** `llmProvider`, **one** `llmModel`, and one key per provider. There is
  no per-project or per-user override anywhere.
- On a shared machine, every student spends whatever is in that one file.
- `getActiveProvider()` defaults to **`codex-cli`** when nothing is configured — not
  `claude-cli`. `CLAUDE.md` is stale on this point and says the app "falls back to
  `claude` CLI".
- Both CLI providers (`codex-cli`, `claude-cli`) authenticate with the *host account's*
  login, not a key. See §4.6 — this is a path that must not be taken.

### 2.6 All the LLM work is per-student; the knowledge base is not

**Shared, free, local, no API call:** `wiki/` is 18 markdown files, 152 KB total, read
off local disk by the `read_doc` tool. `core/agent/DocsIndex.ts` returns 600-character
previews. There is no vector DB and no embedding call. The corpus is never dumped into
context, so the knowledge base costs nothing per student and scales to any class size.

**Per-student, metered:**

- The agent loop, `stopWhen: [stepCountIs(opts.maxSteps ?? 16), hasToolCall('finish')]`
  — `core/agent/AgentLoop.ts:121`. Up to **16 round trips per generation**, each
  re-sending the whole transcript.
- `AGENT_SYSTEM_PROMPT` is 9,838 bytes (~2,500 tokens) and is re-sent on every step.
  `cavity-system-prompt.ts` is ~4.2 KB.
- `diagnoseCase` (`core/agent/diagnoseCase.ts:59`) — one call, 6,000 output tokens, sent
  the last 64 KB of log plus case inputs.
- `Reviewer.ts:155` and `FileGenerator.ts:117` — 16,384 output tokens each.
- `applyFixes` (`core/agent/applyFix.ts`) and `core/agent/ErrorRecovery.ts` are
  **deterministic** — no model call. So known failures are repaired for free.

**There is no prompt caching anywhere.** `streamText` is called with no `cache_control`
and no `providerOptions` (`core/agent/llm.ts:85–91`, `AgentLoop.ts:114`). Every one of
the up-to-16 steps pays full input price for the entire prefix. On Anthropic pricing a
cache read is roughly a tenth of an input token, so this is the single largest
addressable cost line in the app and it is untouched.

### 2.7 `openai-compatible` is the lever, and it already exists

`resolveSdkModel()` in `core/agent/llm.ts` supports `anthropic`, `openai`, `google`,
`openai-compatible`, `claude-cli` and `codex-cli`. The `openai-compatible` branch:

- takes any `customBaseURL` plus a model name,
- auto-appends `/v1` if the user omitted it,
- treats the API key as **optional** (`...(key ? { apiKey: key } : {})`), for purely
  local endpoints,
- is validated by `hasLLMAuth()` to be `http:`/`https:` with no embedded credentials.

**Groq, OpenRouter, Together, LM Studio, Ollama, vLLM and any self-hosted gateway are
therefore reachable today from the Settings panel with no code change at all.** This is
the main lever in the whole document. It is also the better code path: per `CLAUDE.md`,
`claude-cli` and `openai-compatible` are the two providers that get the post-generation
`blockMesh`/`setFields`/`foamRun` validation loop with auto-diagnosis and `applyFixes`
(`demo/server.ts:367`, `validateGeneratedCase`).

### 2.8 Projects already export and import as a single JSON archive

- `POST /api/projects/import` (`demo/server.ts:1124`) accepts a project archive —
  case files, `runs.jsonl`, `commands.jsonl`, archived run directories, base64 binaries
  — up to a 192 MB body limit, and lands it as a new project marked `unvalidated` with a
  note telling the student to validate the mesh and solver locally.
- The matching export (`demo/server.ts:1195–1206`) redacts the session token and every
  provider key on the way out.
- `demo/starters/` already ships `cavity` and `solved-cavity`, and
  `POST /api/projects` with `starter: 'solved-cavity'` fabricates a project with a
  pre-solved archived run and `example: true` (`demo/server.ts:1101–1114`) — **zero LLM
  calls**.

This is why §5.1 is cheap: the distribution mechanism for a pre-generated case suite is
already built and tested.

---

## 3. Cost per student is currently unmeasurable

**There is no token or usage accounting anywhere in `core/agent/` or `demo/server.ts`.**
Nothing reads `result.usage`; nothing records input or output tokens per generation, per
project or per run. `commands.jsonl` records Docker commands, not model calls.

Consequence: **every per-student cost figure in this document is an estimate derived
from character counts, not a measurement.** Adding usage instrumentation is a
prerequisite for a real cost decision, not a nice-to-have — it is the first work item in
§7.

### 3.1 The estimate, and how it was derived

Derivation (all **estimates**, labelled as such): a generation sends a ~2,500-token
system prompt plus ~1,500 tokens of tool schema plus a transcript that grows as the
agent writes case files, re-sent on each of up to 16 steps. Using chars÷4 and the
measured case sizes (8–13 files, 32–52 KB per project in this checkout), that is on the
order of **190,000 input and 11,000 output tokens per full generation**.

Against Anthropic's published per-MTok rates:

| Model | Input / output $/MTok | Est. per generation | Est. per student per semester (×50 generations) | Est. 40-student class |
|---|---|---|---|---|
| Haiku 5.5 | $0.10 / $0.50 | **~$0.025** | **~$1.25** | **~$50** |
| Sonnet 5.5 | $2.00 / $10.00 | ~$0.49 | ~$25 | ~$1,000 |
| Opus 5.5 | $4.00 / $20.00 | ~$0.98 | ~$49 | ~$2,000 |

"50 generations per student per semester" is itself an estimate — a guess at a dozen lab
exercises with refinement turns and failures.

Two things follow, and they survive a wide error bar:

1. The **choice of model dominates everything else by a factor of ~40**. Nothing else in
   this document moves the bill as much.
2. **Prompt caching is unimplemented and would attack the largest line item** (§2.6),
   because the re-sent prefix is most of the 190,000 input tokens.

Neither conclusion depends on the estimate being accurate, which is just as well,
because it is not a measurement.

---

## 4. Where inference comes from — the options

Ranked at the end of this section by cost, risk on the day, and engineering.

### 4.1 Pre-generated case suite — inference not required (the baseline)

Ship the fixed set of 5–10 class cases, generated once by Krunal with the best available
model, as example projects. Students run and modify known-good cases; the LLM is needed
only for exploration beyond the syllabus.

- **Build:** none on the server. Export each case with the existing export endpoint and
  distribute the JSON archives, or extend the `starter` allowlist
  (`demo/server.ts:1091`, currently hard-coded to `'cavity' | 'solved-cavity'`) to scan
  `demo/starters/` so the cases appear as first-class starters. The second is the nicer
  UX and is a small, contained change. **Estimate: 1–2 days** including generating,
  solving and checking 8 cases.
- **Cost:** Krunal's own inference to generate 8 cases once — a few dollars at most,
  on any model.
- **Who administers:** Krunal, once, before term.
- **How it fails on the day:** it does not. No network, no provider, no key. The worst
  case is a student breaking their own case, which the Monaco editor and
  `caseLint`/`ErrorRecovery` already handle.
- **Student experience:** they get working physics on day one and spend their time on
  CFD rather than on prompt phrasing. They lose the plain-English case creation that is
  the app's headline feature — which is a real loss, and the reason this is a floor to
  build on rather than the whole answer.

**How much demand does it remove?** Looking at where model calls actually originate:
initial generation is the only multi-call path (up to 16 steps); refinement is one agent
loop per turn; `diagnoseCase` is a single call; `applyFixes` and `ErrorRecovery` are
deterministic and free. Creating a project from a starter and editing files is
`POST /api/projects` + `PUT .../file` + `POST .../run` — **zero model calls**. So
removing initial generation from the core lab removes the expensive path and leaves only
occasional refinement and diagnosis. **Estimate: 80–90 % of per-student token demand**,
with the caveat from §3 that the baseline is unmeasured.

### 4.2 Each student brings their own key

- **Build:** none. Settings already does this.
- **Cost to Krunal:** zero. Cost to each student: §3.1, their choice of model.
- **Who administers:** nobody, which is the problem.
- **How it fails on the day:** unevenly and individually. Some students will not have a
  payment card; some will put in a key with no credit; some will pick a model that
  cannot write a valid dictionary and conclude the app is broken. Debugging 40 different
  provider configurations during a lab is not a lab.
- **Student experience:** a billing relationship with a US AI company as a course
  prerequisite. For an Indian undergraduate class that is a hard ask, and it is a
  fairness problem before it is a technical one.

Keep it as an opt-in for keen students, not as the class mechanism.

### 4.3 One shared gateway with per-student keys — the recommended inference path

Krunal runs a single OpenAI-compatible gateway holding one real provider key. Each
student gets a virtual key with its own budget and rate limit. Students select
*Custom OpenAI-compatible endpoint* in Settings and paste the lab URL plus their virtual
key.

This needs **no app code change** (§2.7) and gets the better validation path.

- **Build:** do not write it. LiteLLM Proxy is the off-the-shelf fit — OpenAI-compatible,
  virtual keys per user, per-key budgets and rate limits. **Estimate: 1 day** to stand up
  and 1 day to issue keys and write the student setup page. I have not verified LiteLLM's
  current feature set or licence terms from its own documentation in this session —
  **treat the "virtual keys with budgets" claim as unverified** and confirm before
  committing.
- **Cost:** the underlying model spend from §3.1, *plus* hosting for the gateway, which
  is tiny (it is a proxy; it needs no GPU and barely any CPU). On Haiku-class pricing,
  **~$50 estimated for a 40-student semester**, with a hard per-student cap so one
  runaway loop cannot eat the budget.
- **Who administers:** Krunal. Real ongoing work: issuing keys, watching spend, raising
  caps when a student hits one mid-assignment.
- **How it fails on the day:** one point of failure for the whole class. If the gateway
  host or the upstream provider is down, nobody generates. §4.1 is the mitigation —
  with the case suite shipped, a gateway outage degrades the lab instead of ending it.
- **Student experience:** paste two values once, then it works. No billing relationship,
  no Docker-level surprises, same model for everyone so the professor's instructions
  match what students see.

### 4.4 Free tiers — the verified numbers

All figures below were read from the provider's own documentation on **2026-10-31**.
Free-tier limits change without notice and have been cut before; re-check before term.

**OpenRouter** — `openrouter.ai/docs/api-reference/limits`, checked 2026-10-31. For
models whose id ends `:free`:

| All-time credits purchased | Requests/min | Requests/day |
|---|---|---|
| Less than 10 | 20 | **50** |
| At least 10 | 20 | **1,000** |

The limit is per account, not per student. Set against §2.6 — up to 16 requests per
generation — this is decisive:

- At 50 RPD: **~3 generations per day for the entire class.** Unusable.
- At 1,000 RPD, unlocked by a **one-time $10 credit purchase**: ~62 generations per day
  class-wide. For 40 students that is ~1.5 generations each per day.
- The binding constraint in a 50-minute lab is **20 requests per minute**, shared: about
  **1.25 generations started per minute for the whole class**. Forty students pressing
  Generate at once will queue and time out.

So OpenRouter free models are viable as a *supplement* to a pre-generated suite — enough
for exploration between labs — and not viable as the mechanism for a synchronous lab
session.

**Groq** — `console.groq.com/docs/rate-limits`, checked 2026-10-31. **The free-plan
table is rendered client-side and I could not read it from the published page.** The
Developer-plan table was readable, and it is itself disqualifying for this app:
`openai/gpt-oss-120b` and `qwen/qwen3.8-27b` are listed at **30 RPM, 1,000 RPD, 8,000
TPM, 200,000 TPD**. Our estimated per-step prefix is ~12,000 tokens (§3.1), which
**exceeds the 8,000 TPM ceiling on a single step**. Unless the free or paid tiers raise
TPM substantially, Groq cannot run this agent loop regardless of price. Verify against
the account's own limits page before dismissing it entirely.

**Google AI Studio / Gemini API** — `ai.google.dev/gemini-api/docs/rate-limits`, checked
2026-10-31. **Not verifiable from the primary source.** The page states that limits
"depend on a variety of factors (such as your usage tier) and can be viewed in Google AI
Studio"; the only Free-tier entry is for spend-based limits, marked N/A. Third-party
blogs give figures between 20 and 1,000 requests per day for Flash-class models and
disagree with each other, and at least one documents a sharp cut in December 2025. **I
am not going to repeat a number I could not verify.** Someone with an AI Studio account
should read the live dashboard; the free tier is plausibly the cheapest viable supplement
if the per-day figure is at the high end of that range, and useless if it is at the low
end.

**Education and research credit schemes.** Chased to primary sources on 2026-10-31.
One is real, documented and worth applying for; the rest are not plannable.

**Anthropic AI for Science — verified, and the best lead.**
`support.claude.com/en/articles/11199177-anthropic-s-ai-for-science-program`, checked
2026-10-31. Anthropic's own help centre, and the rules page was last updated
2026-02-18, so the programme is current:

- **Up to $20,000 in API credits** — a maximum, not a guaranteed amount.
- Applied **for a 6-month period**.
- Eligibility: "researchers in academia and nonprofit organizations" on high-priority
  scientific topics; applicants should be attached to a research institution. Judged on
  scientific merit, potential impact, technical feasibility, and biosecurity screening.
- **No fixed deadline** — submissions are reviewed on the **first Monday of each month**.
- Credits are placed in the account of the organisation named in the application.
- API credits only, not Claude.ai, and no access to non-public models.

The catch: **the page says nothing about classroom teaching qualifying.** This is a
research programme. The honest read is that it is the professor's application, framed as
research — the app's own research question (can an agent write valid OpenFOAM cases
from natural language, measured against a benchmark suite) is a real one, and the
course is the evaluation setting. Even a fraction of $20,000 over six months covers a
semester at any model tier and makes §3.1's whole cost table moot. Review is monthly
with no deadline, so applying costs a week and loses nothing. **Apply in week 1.**

**Google Cloud credits for teaching — verified, but probably the wrong currency.**
`edu.google.com/programs/credits/teaching/`, checked 2026-10-31: **"Eligibility is
limited to faculty only"**, so again the professor's application, not Krunal's. Two
problems. The page **does not publish an amount** (third-party aggregators say ~$5,000
for faculty and ~$1,000 for PhD students — unverified). And it is country-gated: "only
available in the countries listed", with the list behind a dropdown I could not read —
**whether India is on it is unverified and should be checked first.** Most importantly,
the page refers only to **GCP credits** and never mentions Gemini API or AI Studio, so
it is not clear these credits pay for inference at all. Worth ten minutes to check the
country list; not worth planning around.

**Anthropic student credits — no figures published.** The Claude for Education
announcement describes "an opportunity for students who are building projects with
Claude to apply for funding in the form of API credits" and a Campus Ambassadors
programme, with **no amount, deadline or criteria**, and nothing aimed at running a
course. Third-party guides claim a retired $50 student builder programme and credits
routed through campus Builder Clubs; they conflict and none is primary.

**OpenAI — nothing general found.** The only concrete instance is a Texas A&M call
funded through OpenAI's NextGenAI Consortium at $5,000 per accepted proposal: one
university's internal programme, dated 2025, and not open to outsiders. No general
OpenAI education credits application page surfaced.

**Net:** one application worth making (AI for Science, by the professor, monthly review,
up to $20k/6 months), one worth a ten-minute eligibility check (Google teaching credits,
if India is in scope and if they cover Gemini API), and nothing else that can be planned
on. **The January class still has to work if every application is refused** — which is
what §4.1 and §4.3 are for.

### 4.5 Self-hosted open weights

Two sub-cases, and both are currently blocked.

**On Oracle Always Free:** no GPU is offered, and the CPU allowance is far smaller than
assumed — see §6. Not possible.

**On student laptops, via LM Studio or Ollama through `openai-compatible`:** mechanically
supported today with no code change. The blocker is twofold:

1. **Hardware.** A model large enough to be a candidate needs roughly 16–24 GB of RAM to
   itself, on top of Docker Desktop and a 2 GiB solver container. Typical student
   laptops will not have it, and the ones that do will be unevenly distributed across
   the class.
2. **Capability, unmeasured.** Whether a small open-weights model can write a *valid*
   OpenFOAM 13 dictionary is exactly the question this app is most sensitive to, and I
   have no evidence either way. OpenFOAM dictionaries are unforgiving: the two failures
   at the professor review were a `nonuniform List<scalar>` header length that
   disagreed with its own row count, and wedge coordinates written to six decimal places
   so the implied half-angle drifted to 2.50001° and the patch failed planarity by
   9×10⁻⁸ m. Those are precision and bookkeeping failures, not physics failures — the
   failure mode small models are worst at.

**Nobody should commit to a local model before measuring it.** The measurement is
cheap and well-defined, because the fixtures already exist: run the fixed class-case
suite through the candidate via `openai-compatible` → LM Studio, and score on
`core/run/caseLint.ts`, `blockMesh`/`checkMesh` exit codes, and `foamRun` reaching
`endTime`. That is a pass/fail number per case, not an opinion. Until it exists, local
inference is a research direction, not a delivery option.

### 4.6 Krunal's Claude Code CLI login — ruled out

Do not point a class at `claude-cli` or `codex-cli` on a shared machine.

Those providers authenticate with the host account's own login (§2.5). That account is
Krunal's personal subscription seat. A class of 40 students driving it is a quota problem
and a terms-of-service problem, and it puts his personal account at risk for the sake of
saving an amount of money that §4.3 shows to be about $50. It is also unfair to the
students, whose coursework would sit behind one person's personal subscription.

It is the right provider for Krunal's own development machine and nowhere else.

### 4.7 Ranking

| | Cost to Krunal | Risk on the day | Engineering |
|---|---|---|---|
| §4.1 Pre-generated suite | ~$0 (one-off generation) | **Lowest** — no network dependency at all | **1–2 days** |
| §4.3 Shared gateway, per-student keys | ~$50 est./semester on Haiku-class | Medium — single point of failure, mitigated by §4.1 | **~2 days**, mostly configuration |
| §4.4 OpenRouter `:free` + one-time $10 | **$10 once** | High for synchronous labs (20 RPM class-wide) | ~0 — Settings only |
| §4.2 Students' own keys | $0 | High and uneven; 40 configurations to debug | 0 |
| §4.5 Local open weights | $0 | Unknown — capability unmeasured | Measurement first, then unknown |
| §4.6 Krunal's CLI login | $0 | Unacceptable regardless | — |

---

## 5. Delivery shape

### 5.1 Packaged install on each student machine — recommended

This is the shape the code already fits. The app is a single-user local application and
every security property in §2 assumes that.

- **Build:** installer polish only. CI already builds both installers on push to `main`
  and publishes rolling `mac-latest` / `windows-latest` releases. The remaining work is
  the single-DMG/EXE action item from the meeting plus a student setup page.
  **Estimate: 2–3 days.**
- **Cost:** zero for the app. Docker Desktop is free under Docker's Personal
  subscription for "education and learning (for students or instructors, either in an
  academic or professional environment)", per Docker's own subscription documentation.
  **Caveat, and it is a real one:** several universities have narrowed this —
  CU Boulder reads the educational exemption as covering enrolled students only, and
  York's IT service says staff using Docker for university business need a commercial
  subscription. **This must be checked with the institution's IT office, not inferred
  from Docker's terms.**
- **Who administers:** each student their own machine, with Krunal on support. The health
  check page and auto-fix flow (`/health/fix/stream`) already exist for exactly this.
- **How it fails on the day:** per-machine and individually — a Docker daemon not
  running, an image not pulled, a locked-down lab machine. The failures are
  independent, which is the virtue: one broken laptop is not a broken class.
- **Student experience:** install once, works offline for everything except generation.
  Full control, no shared project list, nobody else's work in their window.

**The open dependency:** whether students can install Docker Desktop at all. On
university-managed lab machines without administrator rights, they cannot, and this
option dies. See §8.

### 5.2 Single shared lab server — not recommended

The app has none of the multi-tenancy this requires, and §2 says why in detail: no
authentication (§2.2), no project ownership (§2.2), one shared key file (§2.5), no run
queue or global resource cap (§2.3), and an active refusal of non-localhost `Host`
headers that forces a reverse proxy in front of it (§2.1).

What would have to be built: real authentication; an owner field on `ProjectMeta` plus
ownership checks on every one of the ~20 project routes; a global run queue with
per-student fairness; per-student resource accounting; and per-user key or gateway
routing so students are not spending one shared credential. **Estimate: 3–4 weeks of
focused work**, and it is 3–4 weeks spent on becoming a web application rather than on
CFD. Multi-user concurrency has never been tested.

How it fails on the day: all at once, for everyone. Thirty concurrent solves ask for 60
CPUs and 60 GiB (§2.4) with nothing to stop them, so the server thrashes and every
student's run slows together. And a shared project list means one student can delete
another's coursework with no audit trail.

Not for January. Possibly for a later version, if the course goes well and there is
demand for a browser-only deployment.

### 5.3 Hybrid: OpenFOAM local, LLM hosted — this is the recommendation

§5.1 for the app and the solver, §4.3 for inference, §4.1 as the floor underneath both.
Each piece sits where it is cheapest and least fragile. Nothing about it requires the
multi-tenancy work in §5.2, and the only shared component is a stateless proxy.

---

## 6. Oracle Always Free — the premise has changed

The working assumption going into this document was 4 ARM OCPUs and 24 GB, which would
have made CPU for solving free and effectively unlimited.

**Read from Oracle's own documentation on 2026-10-31**
(`docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm`):

> "All tenancies get the first 1,500 OCPU hours and 9,000 GB hours per month for free…
> For Always Free tenancies, this is equivalent to **2 OCPUs and 12 GB of memory**."

The allowance is now denominated in **hours**, not in a fixed shape. The arithmetic:
1,500 OCPU-hours ÷ 730 hours = 2.05 OCPUs continuous; 9,000 GB-hours ÷ 730 = 12.3 GB
continuous. A 4-OCPU/24 GB instance is still creatable, but it exhausts the monthly
allowance in **about half a month** — so 4/24 is burst capacity, not a continuous
entitlement.

What that means here, and it is material:

- `CommandRunner` pins **2 CPUs and 2 GiB per container** (§2.4). A 2-OCPU Always Free
  instance is **exactly one solve**, with nothing left for the Node server, Docker, or a
  second student.
- **Idle reclamation applies.** Oracle reclaims an instance when, over a 7-day window,
  95th-percentile CPU is under 20 %, network is under 20 %, and (on A1 shapes) memory is
  under 20 %. A teaching server used for two lab sessions a week trips all three. It
  would need synthetic load to stay alive, which is both fragile and a poor-faith use of
  a free tier.
- Other constraints from the same page: compute must be in the home region; A1 is
  unavailable in every availability domain except South Korea North (Chuncheon);
  200 GB total block volume across boot and block; "out of host capacity" errors are
  normal for Always Free A1 shapes.
- **No GPU is offered on Always Free at all**, which is what rules out §4.5 there.

Conclusion: Oracle Always Free is a fine host for the **gateway** in §4.3 — a stateless
proxy with no GPU need and minimal CPU, which also generates enough steady traffic to
avoid idle reclamation. It is **not** a solver host for a class, and the "CPU is solved
and free" premise does not survive contact with the current terms.

A paid alternative, if a shared solver host is ever wanted: a dedicated server in the
€50–100/month range for 8–16 threads. Hetzner is the usual recommendation, but its
published prices moved substantially in 2026 (two increases, with cloud dedicated-vCPU
lines up over 100 %), its own product pages render the price table client-side and I
could not read model-level pricing from them, and third-party figures conflict.
**Treat that band as an unverified estimate** and read the current Server Finder before
quoting it to anyone.

---

## 7. Recommendation

**Ship the app as a per-machine install, run OpenFOAM locally in Docker, serve inference
from one shared gateway Krunal controls, and ship a pre-generated class-case suite so no
lab session depends on the gateway being up.**

In order of what to do first, which is also order of value:

1. **The pre-generated case suite is the floor.** Build it first, because it is the one
   piece that makes every other failure survivable and because it removes an estimated
   80–90 % of per-student inference demand (§4.1).
2. **Instrument token usage before choosing a model** (§3). Without it the cost decision
   is guesswork, and the instrumentation is a day's work.
3. **Default the class to a Haiku-class model** behind the gateway, which the estimate
   puts at ~$50 for a 40-student semester — small enough that a student budget covers it
   and small enough that being wrong by 5× does not matter. Validate on the case suite
   before committing (the model has to actually write valid dictionaries, and §4.5's
   argument about precision failures applies to cheap frontier models too, not only to
   local ones).
4. **Implement prompt caching** (§2.6). It is the largest single cost lever and it is
   currently untouched.
5. **Keep the local-model path open but gated behind measurement** (§4.5).

### Where this depends on something unverified

Flagged explicitly, because each one could change the plan:

- **Docker Desktop on lab machines.** Whether students have administrator rights to
  install it, and whether the institution accepts Docker's education exemption (§5.1).
  **If students cannot install Docker, §5.1 fails and the only remaining shape is the
  shared server in §5.2 — which is 3–4 weeks of multi-tenancy work and will not be ready
  for January.** This is the single most important thing to find out, and it should be
  answered this week.
- **LiteLLM's virtual-key and budget features** (§4.3) — asserted from general knowledge,
  not read from its documentation in this session.
- **Google AI Studio free-tier limits** (§4.4) — not published on the primary page.
- **Groq's free-tier TPM** (§4.4) — table not readable from the published page; the
  readable Developer figures are disqualifying.
- **Credit schemes** (§4.4) — Anthropic's AI for Science programme is verified (up to
  $20,000 over 6 months, monthly review, no deadline) but is a **research** programme and
  says nothing about classroom teaching qualifying. Google's teaching credits are
  faculty-only with **no published amount** and a country list I could not read — whether
  India is eligible, and whether the credits cover Gemini API rather than only GCP, are
  both unverified. No general OpenAI education programme was found.
- **Real student headcount** — assumed 20–60.
- **Solve cost for real coursework cases.** Everything measured in §2.4 is tutorial
  scale, 39 s at the longest. A multiphase or 3D case is minutes to hours and nobody has
  measured one.
- **Whether any small open-weights model can write valid OpenFOAM 13 dictionaries**
  (§4.5) — no evidence either way.

### Week by week to January

Nine weeks from 2026-10-31 to a class starting the first week of January 2027. Weeks 7–9
are deliberately mostly empty; they are the buffer, and the holidays sit in them.

| Week | Dates | Work |
|---|---|---|
| 1 | Nov 3–9 | **Answer the Docker question** with the institution's IT office — it gates everything. Confirm headcount with the professor. Agree the 5–10 class cases with them. **Ask the professor to apply to Anthropic AI for Science** — reviewed the first Monday of each month, so applying now catches the December review (§4.4). Add token/cost instrumentation (§3). |
| 2 | Nov 10–16 | Generate, solve and verify the class-case suite. Export as archives; extend the `starter` allowlist so they appear as first-class starters (§4.1). |
| 3 | Nov 17–23 | Stand up the gateway on Oracle Always Free with per-student virtual keys and budgets (§4.3). Verify LiteLLM's feature claims against its own docs first. |
| 4 | Nov 24–30 | Measure candidate models against the case suite using the §4.5 scoring method — including a Haiku-class frontier model and, if hardware allows, one local open-weights model. Pick the class default on evidence. |
| 5 | Dec 1–7 | Implement prompt caching (§2.6). Re-measure cost per generation with the new instrumentation and revise the §3.1 estimate into a measurement. |
| 6 | Dec 8–14 | Installer polish: single DMG and EXE. Write the student setup page — install, Docker check, paste gateway URL and key, run the first starter case. |
| 7 | Dec 15–21 | **Dry run with 2–3 real students on their own machines**, start to finish, with Krunal watching and not helping. Fix what that finds. |
| 8 | Dec 22–28 | Buffer. Holidays. |
| 9 | Dec 29–Jan 4 | Issue student keys. Final check that the gateway is up and the suite imports cleanly on a fresh install. Hand the professor a one-page lab-day runbook including what to do if the gateway is down (answer: the case suite, which is why it is item 1). |

---

## 8. What this does not cover

- The 3–4 weeks of multi-tenancy work in §5.2, should a browser-only deployment ever be
  wanted. No PRD exists for it.
- Assessment, grading, or getting student work back out of the app — though §2.8's export
  endpoint is the obvious mechanism and it already redacts keys.
- CDAC and the National Supercomputing Mission. Investigated and set aside: the only
  access route found is enrolment as a Technical Affiliate of the National PARAM
  Supercomputing Facility (`npsf.cdac.in/tas/`), the page is roughly 3.5 years old, it
  does not say whether academic access is free, and NSM's free offering that *is*
  clearly documented is training (the PG-Diploma in HPC) rather than compute. It is a
  reasonable thing for the professor to pursue through institutional channels on a
  semester-plus timescale. It is not a January answer, and §6 means it is not needed for
  solving anyway.

---

_Written 2026-10-31. Code facts read from the working tree at commit `2358c82`.
External figures carry the date they were checked. Estimates are labelled as estimates._
