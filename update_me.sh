#!/usr/bin/env bash
# Run as ubuntu from the project checkout on EC2.
set -euo pipefail
cd "$(dirname "$0")"
source deploy/lib.sh

case "${1:-}" in
-h | --help) log "Usage: ./update_me.sh [--dry-run]"; exit 0 ;;
--dry-run)
	step "Check deployment scripts"
	for script in http_server_setup.sh update_me.sh deploy/*.sh; do
		run bash -n "$script"
	done
	log "Local revision: $(git rev-parse --short HEAD)"
	success "Dry run complete. No pull or service changes."
	exit 0
	;;
'') ;;
*) fail "Unknown option: $1"; exit 1 ;;
esac

# Keep the update together even if git pull replaces this script.
update_project() {
	exec 9>.git/folio-update.lock
	flock -n 9 || { fail "Another update is running."; exit 1; }

	step "Update $(basename "$PWD")"
	branch=$(git branch --show-current)
	log "Current revision: $(git rev-parse --short HEAD)"
	run git -c credential.helper= pull --ff-only origin "$branch"
	run bash deploy/release.sh
}

update_project
