# Refuse TLS connections that do not present Cloudflare's origin-pull client
# certificate, so the vhost cannot be reached by going around the proxy.
ssl_client_certificate /etc/nginx/conf.d/cloudflare/origin-pull-ca.pem;
ssl_verify_client on;
