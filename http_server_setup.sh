#!/usr/bin/env bash
# One-time setup for Folio on Ubuntu. See docs/deployment.md for the DNS steps.
set -euo pipefail
source "$(dirname "$0")/deploy/lib.sh"

username=ubuntu
projects=/home/$username/projects
domain=api.folio.study-pad.dev
site=/etc/nginx/sites-available/folio
certbot=/snap/bin/certbot

# This step can be run separately after DNS propagates.
setup_https() {
	step "Configure HTTPS for $domain"
	sudo snap list certbot >/dev/null 2>&1 || run sudo snap install --classic certbot
	run sudo "$certbot" certonly --webroot -w /var/www/folio-acme -d "$domain" --cert-name "$domain"
	install_config deploy/nginx-https.conf "$site"
	run sudo nginx -t
	run sudo systemctl reload nginx
	run sudo install -D -m 755 deploy/renew-nginx.sh /etc/letsencrypt/renewal-hooks/deploy/folio-nginx
	run sudo "$certbot" renew --dry-run --cert-name "$domain"
	success "HTTPS configured for $domain!"
}

case "${1:-}" in
-h | --help) log "Usage: ./http_server_setup.sh [--https-only]"; exit 0 ;;
--https-only)
	cd "$(dirname "$0")"
	project_name=$(basename "$PWD")
	setup_https
	exit 0
	;;
'') ;;
*) fail "Unknown option: $1"; exit 1 ;;
esac

step "Set up Folio on $domain"
url=$(ask "Repository link" "https://github.com/hashamtanveer-41/Search_Engine.git")
project_name=$(ask "Project name" "Search_Engine")
branch=$(ask "Branch" "main")
# The project name also becomes part of the systemd unit and socket names.
[[ $project_name =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$ ]] || { fail "Invalid project name."; exit 1; }
project_dir=$projects/$project_name
if [[ -e "$project_dir" || -e /etc/folio/.env.production || -e "$site" ]]; then
	fail "Folio is already installed or partially configured. See docs/deployment.md."
	exit 1
fi

confirm "Install $branch in $project_dir?" n || exit 0
run sudo apt-get update
run sudo apt-get install -y git curl util-linux python3-venv make nginx rsync openssl snapd

step "Clone the project and install dependencies"
run mkdir -p "$projects"
# Let Git prompt for credentials without logging the repository URL.
log "Cloning $branch into $project_dir"
git -c credential.helper= clone --branch "$branch" -- "$url" "$project_dir"
cd "$project_dir"
run python3 -m venv env
install_dependencies
run sudo bash deploy/init-env.sh

step "Build and verify the paper and semantic index"
run mkdir -p data/runtime
run make index verify VENV=env

step "Apply migrations and collect static files"
run manage migrate --noinput
run sudo install -d -m 755 /var/www/folio-admin /var/www/folio-acme/.well-known/acme-challenge
publish_static
run manage check --deploy
if confirm "Create a Django superuser?"; then
	run manage createsuperuser
fi

step "Start Gunicorn"
unit=gunicorn-$project_name
install_config deploy/folio.socket "/etc/systemd/system/$unit.socket"
install_config deploy/folio.service "/etc/systemd/system/$unit.service"
run sudo systemctl daemon-reload
run sudo systemctl enable --now "$unit.socket"
check_search

step "Configure Nginx"
run sudo install -m 644 deploy/nginx-http.conf "$site"
run sudo ln -s "$site" /etc/nginx/sites-enabled/folio
run sudo nginx -t
run sudo systemctl enable --now nginx
run sudo systemctl reload nginx

if confirm "Does $domain point to this server? Configure HTTPS now?"; then
	setup_https
	success "Setup complete for Folio at https://$domain!"
else
	warn "After DNS propagates, run $project_dir/http_server_setup.sh --https-only"
fi
