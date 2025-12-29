# frps.ini
[common]
bind_port = 7000
vhost_http_port = 8080
vhost_https_port = 8443

subdomain_host = mydomain.com

log_file = /var/log/frps.log
log_level = info
log_max_days = 3

max_pool_count = 5
max_ports_per_client = 0

authentication_method = token

[plugin.http_auth]
type = http
addr = {{AUTH_SERVER_URL}}
path = /frp/auth
ops = NewProxy,NewWorkConn,Ping

timeout_ms = 5000
