# Refuse TLS connections that do not present this zone's origin-pull client
# certificate (Cloudflare Authenticated Origin Pulls, zone-level), so the vhost
# cannot be reached by going around the proxy, not even through another
# Cloudflare account: only our private CA is trusted, not Cloudflare's shared one.
ssl_client_certificate /etc/nginx/conf.d/cloudflare/zone-origin-pull-ca.pem;
ssl_verify_client on;
