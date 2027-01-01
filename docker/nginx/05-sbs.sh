#!/bin/sh
# Writes the nginx settings from the environment of the container.
set -eu
conf=/etc/nginx/conf.d
live="/etc/letsencrypt/live/$SBS_DOMAIN"

fail() { echo "sbs: $*" >&2; exit 1; }
echo "$SBS_DOMAIN" | grep -Eq '^[A-Za-z0-9.-]+$' || fail 'DOMAIN must be a name like shop.example.com'
echo "${SBS_HSTS_SECONDS:-0}" | grep -Eq '^[0-9]+$' || fail 'HSTS_SECONDS must be a number'

# Which proxies may tell the address of a visitor
{
    echo 'geo $realip_remote_addr $sbs_from_proxy {'
    echo '    default 0;'
    for network in $(echo "${SBS_TRUSTED_PROXY_NETWORKS:-}" | tr ',' ' '); do
        case "$network" in */0 | '*') fail 'TRUSTED_PROXY_NETWORKS must not contain the whole internet' ;; esac
        echo "$network" | grep -Eq '^[0-9a-fA-F.:]+(/[0-9]{1,3})?$' || fail "this is not a network: $network"
        echo "    $network 1;"
    done
    echo '}'
    for network in $(echo "${SBS_TRUSTED_PROXY_NETWORKS:-}" | tr ',' ' '); do echo "set_real_ip_from $network;"; done
    echo 'real_ip_header X-Forwarded-For;'
    echo 'real_ip_recursive on;'
} >"$conf/10-proxies.conf"

cp /etc/nginx/sbs/common.conf "$conf/20-common.conf"

hsts=
if [ "${SBS_TLS:-on}" = on ] && [ -f "$live/fullchain.pem" ]; then
    mode=https
    [ "${SBS_HSTS_SECONDS:-0}" = 0 ] || hsts="add_header Strict-Transport-Security \"max-age=$SBS_HSTS_SECONDS\" always;"
    # A renewed certificate is used without a restart
    (while sleep 6h; do nginx -s reload; done) &
elif [ "${SBS_TLS:-on}" = on ]; then
    mode=first-certificate
    echo "sbs: there is no certificate for $SBS_DOMAIN yet. Only the check of Let's Encrypt is answered. See docs/DEPLOYMENT.md." >&2
else
    mode=http
fi
echo "sbs: mode $mode"
echo "$hsts" >/etc/nginx/sbs/hsts.inc
sed "s/__DOMAIN__/$SBS_DOMAIN/g" "/etc/nginx/sbs/$mode.conf" >"$conf/30-site.conf"
