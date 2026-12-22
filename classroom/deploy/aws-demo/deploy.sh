#!/usr/bin/env bash
# Deploy the always-available demo classroom to AWS (spot, 07:30-23:00 IST).
#
#   bash classroom/deploy/aws-demo/deploy.sh            # create or update the stack
#   bash classroom/deploy/aws-demo/deploy.sh --secrets  # also (re)write the SSM secrets
#
# Optional Rust engine: OFS_ENGINE_BINARY=/path/to/foam-engine (a Linux x86-64
# bookworm build, see classroom/engine/README.md) uploads it to a private S3
# bucket in this account and turns the engine choice on. Without it the stack
# keeps whatever engine it had (or none). With it, OFS_VTK_WASM_BUNDLE=/path/to/
# vtk-wasm32-emscripten.tar.gz also holds the viewer's filter runtime at that
# tested archive; otherwise every morning's build downloads the latest one.
#
# Needs: aws CLI signed in (aws login), cloudflared signed in (~/.cloudflared/cert.pem),
# and classroom/.env (class + instructor codes, created by host-mac.sh).
# The server builds RepoBranch from GitHub, so push classroom changes first.
set -euo pipefail

REGION="${AWS_REGION:-ap-south-1}"
STACK="${OFS_DEMO_STACK:-ofs-demo}"
TUNNEL="${OFS_TUNNEL_NAME:-ofs-classroom}"
PREFIX="/ofs-demo"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
ENV_FILE="$ROOT/classroom/.env"

fail() { echo "error: $*" >&2; exit 1; }
command -v aws >/dev/null || fail "aws CLI not installed"
command -v cloudflared >/dev/null || fail "cloudflared not installed"
aws sts get-caller-identity --query Arn --output text >/dev/null 2>&1 || fail "AWS not signed in. Run: aws login"

put_secret() { # name, value read from stdin; never on the command line
  local tmp; tmp="$(mktemp)"; chmod 600 "$tmp"
  trap 'rm -f "$tmp"' EXIT RETURN  # also on failure (runs in a pipeline subshell)
  cat >"$tmp"
  aws ssm put-parameter --region "$REGION" --name "$PREFIX/$1" --type SecureString \
    --overwrite --value "file://$tmp" >/dev/null
  rm -f "$tmp"
  echo "  wrote $PREFIX/$1"
}

have_secrets() {
  local n
  n="$(aws ssm get-parameters --region "$REGION" \
    --names "$PREFIX/tunnel-token" "$PREFIX/class-code" "$PREFIX/instructor-code" \
    --query 'length(Parameters)' --output text)"
  [ "$n" = "3" ]
}

if [ "${1:-}" = "--secrets" ] || ! have_secrets; then
  [ -f "$ENV_FILE" ] || fail "$ENV_FILE missing (run classroom/host-mac.sh once to create it)"
  echo "Writing secrets to SSM Parameter Store ($REGION):"
  # Same class code as the Mac-hosted site, so links already shared keep working.
  ( set -a; . "$ENV_FILE"; printf '%s' "$OFS_CLASS_CODE" ) | put_secret class-code
  ( set -a; . "$ENV_FILE"; printf '%s' "$OFS_INSTRUCTOR_CODE" ) | put_secret instructor-code
  cloudflared tunnel token "$TUNNEL" | tr -d '\n' | put_secret tunnel-token
fi

VPC="$(aws ec2 describe-vpcs --region "$REGION" --filters Name=isDefault,Values=true \
  --query 'Vpcs[0].VpcId' --output text)"
[ "$VPC" != "None" ] || fail "no default VPC in $REGION"
SUBNETS="$(aws ec2 describe-subnets --region "$REGION" \
  --filters Name=vpc-id,Values="$VPC" Name=default-for-az,Values=true \
  --query 'Subnets[].SubnetId' --output text | tr '\t' ',')"

BRANCH="${OFS_DEMO_BRANCH:-claude/lucid-dirac-c6a6ct}"
REF="$(git ls-remote https://github.com/PKrunal26/openfoam-studio.git "refs/heads/$BRANCH" | cut -f1)"
[ -n "$REF" ] || fail "branch $BRANCH not found on GitHub (push it first)"

ENGINE_ARGS=()
if [ -n "${OFS_ENGINE_BINARY:-}" ]; then
  [ -f "$OFS_ENGINE_BINARY" ] || fail "OFS_ENGINE_BINARY $OFS_ENGINE_BINARY not found"
  ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
  BUCKET="ofs-demo-engine-$ACCOUNT-$REGION"
  if ! aws s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
    echo "Creating private bucket $BUCKET for the engine binary..."
    aws s3api create-bucket --region "$REGION" --bucket "$BUCKET" \
      --create-bucket-configuration LocationConstraint="$REGION" >/dev/null
    aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
      BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  fi
  SUM="$( (sha256sum "$OFS_ENGINE_BINARY" 2>/dev/null || shasum -a 256 "$OFS_ENGINE_BINARY") | cut -c1-12)"
  KEY="foam-engine/$SUM"
  aws s3 cp --region "$REGION" "$OFS_ENGINE_BINARY" "s3://$BUCKET/$KEY" >/dev/null
  echo "Engine binary uploaded to s3://$BUCKET/$KEY"
  ENGINE_ARGS=(EngineBucket="$BUCKET" EngineKey="$KEY")
  if [ -n "${OFS_VTK_WASM_BUNDLE:-}" ]; then
    [ -f "$OFS_VTK_WASM_BUNDLE" ] || fail "OFS_VTK_WASM_BUNDLE $OFS_VTK_WASM_BUNDLE not found"
    VTK_KEY="vtk-wasm/$( (sha256sum "$OFS_VTK_WASM_BUNDLE" 2>/dev/null || shasum -a 256 "$OFS_VTK_WASM_BUNDLE") | cut -c1-12)"
    aws s3 cp --region "$REGION" "$OFS_VTK_WASM_BUNDLE" "s3://$BUCKET/$VTK_KEY" >/dev/null
    echo "VTK.wasm runtime uploaded to s3://$BUCKET/$VTK_KEY"
    ENGINE_ARGS+=(VtkWasmKey="$VTK_KEY")
  fi
fi

echo "Deploying stack $STACK (VPC $VPC, subnets $SUBNETS, $BRANCH @ ${REF:0:9})..."
aws cloudformation deploy --region "$REGION" --stack-name "$STACK" \
  --template-file "$HERE/template.yaml" --capabilities CAPABILITY_IAM \
  --parameter-overrides VpcId="$VPC" SubnetIds="$SUBNETS" RepoBranch="$BRANCH" RepoRef="$REF" ClassName="${OFS_DEMO_NAME:-Flow demo}" ${ENGINE_ARGS[@]+"${ENGINE_ARGS[@]}"} \
  --tags project=ofs-demo

GROUP="$(aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='GroupName'].OutputValue" --output text)"
cat <<EOF

Done. The server takes about 10 minutes to build and connect.
  Boot log:   aws ssm start-session --region $REGION --target <instance-id>  then  sudo tail -f /var/log/ofs-boot.log
  Wake now:   aws autoscaling set-desired-capacity --region $REGION --auto-scaling-group-name $GROUP --desired-capacity 1
  Sleep now:  aws autoscaling set-desired-capacity --region $REGION --auto-scaling-group-name $GROUP --desired-capacity 0

Both the Mac and AWS use tunnel "$TUNNEL". Stop classroom/host-mac.sh on the Mac
once AWS is up, or Cloudflare splits visitors between two separate servers.
EOF
