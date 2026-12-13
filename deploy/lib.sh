#!/usr/bin/env bash
# Shared output and prompts for Folio's deployment scripts.
# colors - empty when stdout isn't a terminal or NO_COLOR is set
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
	RED=$'\033[0;31m'
	GREEN=$'\033[0;32m'
	YELLOW=$'\033[0;33m'
	BLUE=$'\033[0;34m'
	GRAY=$'\033[0;90m'
	BOLD=$'\033[1m'
	RESET=$'\033[0m'
else
	RED=''
	GREEN=''
	YELLOW=''
	BLUE=''
	GRAY=''
	BOLD=''
	RESET=''
fi

log() { printf '%s\n' "${GRAY}> $* ${RESET}"; }
step() { printf '\n%s\n' "${BOLD}${BLUE}==> ${BOLD}$*${RESET}"; }
success() { printf '%s\n' "${GREEN}> $* ${RESET}"; }
warn() { printf '%s\n' "${YELLOW}> $* ${RESET}"; }
fail() { printf '%s\n' "${RED}> $* ${RESET}" >&2; }

# Keep command logs out of captured values.
run() {
	printf '%s\n' "${GRAY}\$${BLUE} $*${RESET}" >&2
	"$@"
}

# Show where a command failed, including commands inside run().
set -o errtrace
trap 'fail "Failed at ${BASH_SOURCE[0]:-?}:$LINENO. Aborting."' ERR

# Show the default in brackets. Enter accepts it.
ask() {
	local prompt=$1 default=${2:-} reply
	printf '%s %s[%s]%s: ' "$prompt" "$BLUE" "$default" "$RESET" >&2
	IFS= read -r reply || exit 1
	printf '%s' "${reply:-$default}"
}

confirm() {
	case "$(ask "$1" "${2:-y}")" in
		y|Y|yes|YES) return 0 ;;
		*) return 1 ;;
	esac
}

# Load production settings only for Django commands.
manage() (
	set -a
	source /etc/folio/.env.production
	set +a
	env/bin/python backend/manage.py "$@"
)

install_dependencies() {
	run env/bin/python -m pip install ./engine -r backend/requirements.txt gunicorn
}

publish_static() {
	run manage collectstatic --noinput
	run sudo rsync -a --chmod=D755,F644 .tmp/static/ /var/www/folio-admin/
}

# Render project-specific names in the systemd and Nginx templates.
install_config() {
	log "Install $1 as $2"
	sed "s/__PROJECT__/$project_name/g" "$1" | sudo tee "$2" >/dev/null
}

check_search() {
	run sudo curl -fsS --max-time 60 --unix-socket "/run/gunicorn-$project_name.sock" \
		'http://api.folio.study-pad.dev/search?q=graph' |
		python3 -c 'import json,sys; print("Graph results:", json.load(sys.stdin)["total"])'
}
