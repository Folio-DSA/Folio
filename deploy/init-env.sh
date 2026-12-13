#!/usr/bin/env bash
# Create the private Django settings once during setup.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
umask 077

template="$(dirname "$0")/../backend/.env.production"
target=/etc/folio/.env.production
step "Create $target"
if [[ -e "$target" ]]; then
	fail "Keeping the existing $target."
	exit 1
fi

# Keep the secret out of command logs and publish the complete file in one step.
run install -d -o root -g ubuntu -m 750 /etc/folio
tmp=$(mktemp "$target.XXXXXXXX")
trap 'rm "$tmp"' EXIT
secret=$(openssl rand -hex 48)
project_dir=$(cd "$(dirname "$0")/.." && pwd)
sed -e "s|__PROJECT_DIR__|$project_dir|g" -e "s/^DJANGO_SECRET_KEY=__GENERATE_ON_SERVER__$/DJANGO_SECRET_KEY=$secret/" "$template" > "$tmp"
grep -Eq '^DJANGO_SECRET_KEY=[0-9a-f]{96}$' "$tmp"
run chown root:ubuntu "$tmp"
run chmod 640 "$tmp"
run ln "$tmp" "$target"
success "Django settings saved!"
