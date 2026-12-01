#!/bin/sh
# Refreshes the Cloudflare edge ranges trusted by Mailcow's nginx for
# CF-Connecting-IP (data/conf/nginx/cloudflare/realip.inc). Without it, visitors
# reaching the origin through a new Cloudflare range would all share that edge's
# address, and so one rate-limit bucket.
#
# Installed on the VPS as /usr/local/sbin/refresh-cloudflare-ips.sh, run monthly
# by /etc/cron.d/refresh-cloudflare-ips:
#   17 4 1 * * root /usr/local/sbin/refresh-cloudflare-ips.sh
# Does nothing when the ranges are unchanged; otherwise validates, installs,
# runs `nginx -t` and reloads, restoring the previous file if the test fails.
# Output goes to syslog (`journalctl -t refresh-cloudflare-ips`).
set -eu
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

TARGET=/opt/mailcow-dockerized/data/conf/nginx/cloudflare/realip.inc
NGINX=mailcowdockerized-nginx-mailcow-1
TAG=refresh-cloudflare-ips

log() { logger -t "$TAG" "$*"; echo "$*"; }
fail() { log "ERROR: $*"; exit 1; }

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

curl -fsS --max-time 20 https://www.cloudflare.com/ips-v4 -o "$TMP/v4" || fail "cannot fetch ips-v4"
curl -fsS --max-time 20 https://www.cloudflare.com/ips-v6 -o "$TMP/v6" || fail "cannot fetch ips-v6"

# Keep non-empty lines only (the lists may lack a final newline), then refuse
# anything that is not a plain CIDR: this file ends up in nginx's config.
grep -v '^[[:space:]]*$' "$TMP/v4" > "$TMP/v4.clean" || true
grep -v '^[[:space:]]*$' "$TMP/v6" > "$TMP/v6.clean" || true
if grep -Evq '^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$' "$TMP/v4.clean"; then fail "unexpected line in ips-v4"; fi
if grep -Evq '^[0-9a-f:]+/[0-9]{1,3}$' "$TMP/v6.clean"; then fail "unexpected line in ips-v6"; fi
# A truncated or emptied answer would silently stop trusting most of Cloudflare.
[ "$(wc -l < "$TMP/v4.clean")" -ge 10 ] || fail "ips-v4 list too short"
[ "$(wc -l < "$TMP/v6.clean")" -ge 5 ] || fail "ips-v6 list too short"

{
  sed 's/^/set_real_ip_from /; s/$/;/' "$TMP/v4.clean"
  sed 's/^/set_real_ip_from /; s/$/;/' "$TMP/v6.clean"
  echo "real_ip_header CF-Connecting-IP;"
} > "$TMP/directives"

# Compare directives only: the header carries the fetch date.
if grep -v '^#' "$TARGET" | cmp -s - "$TMP/directives"; then
  exit 0
fi

{
  echo "# Cloudflare edge ranges (https://www.cloudflare.com/ips/), fetched $(date -I)."
  echo "# Only requests coming from these ranges may set the client address through"
  echo "# CF-Connecting-IP; refreshed monthly by $TAG."
  cat "$TMP/directives"
} > "$TMP/realip.inc"

cp -p "$TARGET" "$TMP/previous.inc"
install -m 644 "$TMP/realip.inc" "$TARGET"
if docker exec "$NGINX" nginx -t > "$TMP/nginx-test" 2>&1; then
  docker exec "$NGINX" nginx -s reload > /dev/null 2>&1 || fail "nginx reload failed"
  log "Cloudflare ranges changed: $(grep -c '^set_real_ip_from' "$TARGET") ranges installed, nginx reloaded"
else
  cp -p "$TMP/previous.inc" "$TARGET"
  fail "nginx -t refused the new ranges, previous file restored: $(tail -1 "$TMP/nginx-test")"
fi
