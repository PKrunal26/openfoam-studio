# Demo classroom on AWS

An always-available demo of the classroom at https://openfoamstudio.online,
independent of any laptop. Not for teaching (that runs on the college server).

| Piece | What it does |
|---|---|
| `template.yaml` | CloudFormation: an auto-scaling group of **one spot server** (2 vCPU, any of six x86 types), on 07:30–23:00 IST, off at night. No inbound ports; shell access through Session Manager. |
| boot script (inside `template.yaml`) | On every new server: clone `RepoBranch`, build the classroom image, start it on localhost:8080, then connect the existing `ofs-classroom` Cloudflare Tunnel. |
| `deploy.sh` | Writes the three secrets to SSM Parameter Store (tunnel token, class code, instructor code), finds the default VPC, deploys the stack. |
| `worker/` | Cloudflare Worker on `openfoamstudio.online/*`: passes everything through; only when the tunnel is down shows "asleep" (night) or "starting up" (day) instead of Cloudflare error 1033. |

## Cost (ap-south-1, prices checked 2026-12-16)

Spot c6a.large ≈ $0.020/h, 15.5 h a day ≈ **$10/month**, plus disk and public
IPv4 only while running (≈ $3). Worker and tunnel are on Cloudflare's free plan.

## Deploy

1. Push the classroom code the server should run to `RepoBranch` (default
   `claude/lucid-dirac-c6a6ct`). The server builds from GitHub, not from this Mac.
   `deploy.sh` pins the branch's current commit, so later pushes only go live
   when you run it again.
2. `aws login`, then `bash classroom/deploy/aws-demo/deploy.sh`
3. `npx wrangler deploy -c classroom/deploy/aws-demo/worker/wrangler.toml`
4. When `https://openfoamstudio.online/healthz` answers from AWS, stop
   `host-mac.sh` on the Mac (both share one tunnel).
5. `npx wrangler logout`: the Wrangler login can change any Cloudflare setting,
   billing included; it is only needed again for the next Worker deploy.

## Rust engine (optional)

Students can pick the OpenFOAM Studio engine instead of OpenFOAM 13 for a run
(see `classroom/engine/README.md`). The engine binary comes from the private
solver repo, so it never goes through GitHub: build it for Debian bookworm, then

    OFS_ENGINE_BINARY=/path/to/foam-engine bash classroom/deploy/aws-demo/deploy.sh

uploads it to a private bucket `ofs-demo-engine-<account>-ap-south-1` (pennies
a month) and lets the server copy it into its image at boot. The instance role
can read only that one object. Without the variable the stack keeps its current
setting; an empty `EngineBucket` means OpenFOAM only.

Add `OFS_VTK_WASM_BUNDLE=/path/to/vtk-wasm32-emscripten.tar.gz` to the same
command to hold the viewer's VTK.wasm runtime (contour lines, iso-surfaces,
tubes) at an archive that has been tested. Without it each morning's build
downloads whatever upstream calls latest.

## Security

- Inbound: none. No security-group rules, no SSH key; shell via Session Manager.
  The app listens on 127.0.0.1 and is published only through the tunnel.
- Server: current Amazon Linux 2023 image at every launch plus security
  updates at boot; encrypted gp3 disk; IMDSv2 only, hop limit 1.
- Secrets: SSM SecureString under `/ofs-demo/`; the instance role can read only
  those three. Never in the template, user data or boot log.
- Known limit: the classroom container holds the Docker socket (it starts the
  solver containers), so an app compromise means control of this server. The
  server holds nothing else, so the damage stops at the demo and its three secrets.
- Account (ap-south-1, set 2026-12-16): S3 Block Public Access (account-wide),
  EBS encryption by default, EBS snapshot public sharing blocked, AMI public
  sharing blocked, IMDSv2 required by default.

## Notes

- Spot servers can be reclaimed with two minutes' notice; the group starts a
  replacement (about 10 minutes, the Worker shows "starting up" meanwhile).
- Demo accounts and results are lost when a server is replaced or put to sleep.
- A stack update resets the server count to 1, even at night; the 23:00 action
  puts it back to sleep.
- Changing hours: edit `StartCron`/`StopCron` and the constants at the top of
  `worker/worker.ts` together.
- Remove everything: `aws cloudformation delete-stack --region ap-south-1 --stack-name ofs-demo`,
  `npx wrangler delete -c classroom/deploy/aws-demo/worker/wrangler.toml`, and the
  `/ofs-demo/*` parameters in SSM.
