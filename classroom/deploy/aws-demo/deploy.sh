#!/usr/bin/env bash
# Deploy the always-available demo classroom to AWS (spot, 07:30-23:00 IST).
#
#   bash classroom/deploy/aws-demo/deploy.sh            # create or update the stack
#   bash classroom/deploy/aws-demo/deploy.sh --secrets  # also (re)write the SSM secrets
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

echo "Deploying stack $STACK (VPC $VPC, subnets $SUBNETS, $BRANCH @ ${REF:0:9})..."
aws cloudformation deploy --region "$REGION" --stack-name "$STACK" \
  --template-file "$HERE/template.yaml" --capabilities CAPABILITY_IAM \
  --parameter-overrides VpcId="$VPC" SubnetIds="$SUBNETS" RepoBranch="$BRANCH" RepoRef="$REF" \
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
