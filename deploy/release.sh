#!/usr/bin/env bash
# Run from update_me.sh after pulling the new code.
set -euo pipefail
source deploy/lib.sh
project_name=$(basename "$PWD")
unit=gunicorn-$project_name
backup=/var/backups/folio/$(date -u +%Y%m%d-%H%M%S)

step "Back up the database, workspace and index"
run sudo install -d -m 700 "$backup"
# Stop socket activation too so requests cannot reopen SQLite during backup.
run sudo systemctl stop "$unit.socket" "$unit.service"
if ! run sudo cp -a data/runtime data/indexes/full /etc/folio/.env.production "$backup/"; then
	fail "Backup failed. Gunicorn is stopped. Check disk space and rerun ./update_me.sh."
	exit 1
fi

step "Update dependencies and Django"
install_dependencies
run manage check
run manage migrate --noinput
publish_static

step "Build semantic search vectors if needed"
run make semantic VENV=env

step "Restart Gunicorn and test search"
run sudo systemctl daemon-reload
run sudo systemctl start "$unit.socket" "$unit.service"
check_search
success "Update complete for $project_name at $(git rev-parse --short HEAD)!"
