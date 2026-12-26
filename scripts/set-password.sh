#!/bin/sh
# Sets the dashboard password on the server. Run it in ~/stockpilot.
# Only the hash goes into .env, and the password never shows on screen.
set -e
cd "$(dirname "$0")"

# Turn echo back on even if the script is stopped with Ctrl+C
trap 'stty echo' EXIT INT TERM

printf "New dashboard password: "; stty -echo; read -r P1; stty echo; echo
printf "Type it again: "; stty -echo; read -r P2; stty echo; echo
[ -n "$P1" ] || { echo "The password is empty. Nothing changed."; exit 1; }
[ "$P1" = "$P2" ] || { echo "The two passwords differ. Nothing changed."; exit 1; }

# Caddy reads the password from stdin, so it never appears in the process list
H=$(printf "%s\n" "$P1" | docker run --rm -i caddy:2 caddy hash-password)
case "$H" in \$2*) ;; *) echo "Could not make the hash. Nothing changed."; exit 1;; esac

# Single quotes keep the $ signs in the hash from being read as variables
sed -i "/^BASIC_AUTH_HASH=/d" .env
printf "BASIC_AUTH_HASH='%s'\n" "$H" >> .env
echo "Saved. The dashboard user is: $(sed -n "s/^BASIC_AUTH_USER=//p" .env)"
echo "Apply it with: docker compose -f docker-compose.prod.yml up -d --wait"
