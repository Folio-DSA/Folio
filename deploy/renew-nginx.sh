#!/usr/bin/env bash
# Certbot runs this standalone hook after a certificate renewal.
set -euo pipefail

# This hook is installed outside the checkout.
run() {
	printf '$ %s\n' "$*" >&2
	"$@"
}

echo "==> Check Nginx configuration"
run nginx -t
run systemctl reload nginx
echo "> Nginx reloaded successfully!"
