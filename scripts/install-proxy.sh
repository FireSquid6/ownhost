#!/bin/sh
# A truncated pipe must not run a partially downloaded installer.
(
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
LC_ALL=C
export PATH LC_ALL
umask 077

fail() { printf 'ownhost proxy installer: %s\n' "$*" >&2; exit 1; }
usage() {
    printf '%s\n' 'First install: --host HOST --domain DOMAIN --public-key "ssh-ed25519 KEY"' \
        'Optional: --ssh-port PORT --minecraft-port PORT --https-port PORT' \
        'Firewall: --non-interactive [--ufw | --no-ufw]' \
        'Update or restore after uninstall: omit first-install flags.'
}

host='' domain='' public_key='' ssh_arg='' minecraft_arg='' https_arg='' firewall='' noninteractive=no
while [ "$#" -gt 0 ]; do
    case "$1" in
        --host|--domain|--public-key|--ssh-port|--minecraft-port|--https-port)
            [ "$#" -ge 2 ] && [ -n "$2" ] || fail "Missing value for $1."
            case "$1" in
                --host) [ -z "$host" ] || fail 'Duplicate --host.'; host=$2 ;;
                --domain) [ -z "$domain" ] || fail 'Duplicate --domain.'; domain=$2 ;;
                --public-key) [ -z "$public_key" ] || fail 'Duplicate --public-key.'; public_key=$2 ;;
                --ssh-port) [ -z "$ssh_arg" ] || fail 'Duplicate --ssh-port.'; ssh_arg=$2 ;;
                --minecraft-port) [ -z "$minecraft_arg" ] || fail 'Duplicate --minecraft-port.'; minecraft_arg=$2 ;;
                --https-port) [ -z "$https_arg" ] || fail 'Duplicate --https-port.'; https_arg=$2 ;;
            esac
            shift ;;
        --ufw|--no-ufw) [ -z "$firewall" ] || fail 'Choose one UFW option.'; firewall=$1 ;;
        --non-interactive) noninteractive=yes ;;
        --help|-h) usage; exit 0 ;;
        *) fail "Unknown option: $1 (see --help)." ;;
    esac
    shift
done

# Keep stdout reserved for exactly one copyable pairing line.
exec 3>&1 1>&2
[ "$(id -u)" = 0 ] || fail 'Run this installer with sudo on the relay VPS.'
[ "$(uname -s)" = Linux ] || fail 'This installer requires Ubuntu or Debian Linux with systemd.'
case "$(uname -m)" in
    x86_64) asset=ownhost-linux-x64 ;;
    aarch64|arm64) asset=ownhost-linux-arm64 ;;
    *) fail 'Only x86_64 and ARM64 Linux are supported.' ;;
esac
[ -r /etc/os-release ] || fail 'Cannot determine Linux distribution.'
# shellcheck disable=SC1091
case "$(. /etc/os-release; printf '%s' "${ID-}")" in
    ubuntu|debian) ;;
    *) fail 'This installer requires Ubuntu or Debian Linux with systemd.' ;;
esac
[ -d /run/systemd/system ] || fail 'systemd must be running.'

name=ownhost-proxy
config=/etc/ownhost-proxy
lib=/usr/local/lib/ownhost-proxy
binary=$lib/ownhost
manager=/usr/local/bin/ownhost-proxy
unit=/etc/systemd/system/ownhost-proxy.service
lock=/run/ownhost-proxy-install.lock
[ ! -L "$lock" ] || fail "Refusing symbolic link at $lock."
exec 9>"$lock"
flock -n 9 || fail 'Another relay install or uninstall is running.'

exists() { [ -e "$1" ] || [ -L "$1" ]; }
regular() { [ ! -L "$1" ] && [ -f "$1" ]; }
validate_name() {
    printf '%s\n' "$2" | awk -v kind="$1" '
        length($0) > 253 || NR != 1 { exit 1 }
        {
            count = split($0, labels, /\./)
            if (count < 2) exit 1
            for (i = 1; i <= count; i++) {
                label = labels[i]
                if (length(label) > 63 || label !~ /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?$/) exit 1
            }
            if ($0 ~ /^[0-9.]+$/) {
                if (kind != "host" || count != 4) exit 1
                for (i = 1; i <= count; i++)
                    if (labels[i] !~ /^(0|[1-9][0-9]*)$/ || labels[i] > 255) exit 1
            } else if (labels[count] ~ /^[0-9]+$/) exit 1
        }
    ' || fail "Invalid $1; use a DNS name${3-}."
}

validate_port() {
    case "$2" in ''|0*|*[!0-9]*) fail "Invalid $1 port (expected 1–65535)." ;; esac
    [ "${#2}" -le 5 ] && [ "$2" -le 65535 ] || fail "Invalid $1 port (expected 1–65535)."
}

validate_key_shape() {
    case "$1" in *[!A-Za-z0-9+/\ -]*) fail 'Expected an Ed25519 public key without a comment.' ;; esac
    printf '%s\n' "$1" | grep -Eq '^ssh-ed25519 [A-Za-z0-9+/]{68}$' ||
        fail 'Expected an Ed25519 public key without a comment.'
}

if [ -n "$host$domain$public_key" ]; then
    [ -n "$host" ] && [ -n "$domain" ] && [ -n "$public_key" ] ||
        fail 'Provide --host, --domain and --public-key together.'
    validate_name host "$host" ' or an IPv4 address'
    validate_name domain "$domain"
    validate_key_shape "$public_key"
    host=$(printf '%s' "$host" | tr '[:upper:]' '[:lower:]')
    domain=$(printf '%s' "$domain" | tr '[:upper:]' '[:lower:]')
elif [ -n "$ssh_arg$minecraft_arg$https_arg" ]; then
    fail 'Port options require --host, --domain and --public-key on first install.'
fi

fresh=yes
if exists "$config"; then
    [ -d "$config" ] && [ ! -L "$config" ] || fail "Unsafe config directory: $config."
    for file in proxy.yaml relay-host relay-host.pub relay-client.pub pairing; do
        regular "$config/$file" || fail "Missing or unsafe $config/$file; refusing to reset relay identity."
    done
    [ "$(stat -c '%u:%G:%a' "$config")" = "0:$name:750" ] &&
        [ "$(stat -c '%u:%G:%a' "$config/pairing")" = '0:root:600' ] || fail 'Unsafe relay metadata permissions.'
    for file in proxy.yaml relay-host relay-host.pub relay-client.pub; do
        [ "$(stat -c '%u:%G:%a' "$config/$file")" = "0:$name:640" ] || fail "Unsafe permissions: $config/$file."
    done
    IFS=' ' read -r format saved_host saved_domain ssh_port minecraft_port https_port _ \
        <"$config/pairing" || fail 'Invalid saved pairing metadata.'
    [ "$format" = ownhost-proxy-v1 ] || fail 'Invalid saved pairing metadata.'
    validate_name host "$saved_host" ' or an IPv4 address'
    validate_name domain "$saved_domain"
    if [ -n "$host" ]; then
        [ "$host" = "$saved_host" ] && [ "$domain" = "$saved_domain" ] &&
            [ "$public_key" = "$(cat "$config/relay-client.pub")" ] &&
            [ "${ssh_arg:-$ssh_port}" = "$ssh_port" ] &&
            [ "${minecraft_arg:-$minecraft_port}" = "$minecraft_port" ] &&
            [ "${https_arg:-$https_port}" = "$https_port" ] ||
            fail 'Existing relay settings differ. Updating does not change port, address, domain or keys.'
    fi
    host=$saved_host domain=$saved_domain fresh=no
else
    [ -n "$host" ] || fail 'First install requires --host, --domain and --public-key (see --help).'
    for file in "$binary" "$manager" "$unit"; do
        if exists "$file"; then fail "Refusing to replace $file without managed relay config."; fi
    done
    ssh_port=${ssh_arg:-2222} minecraft_port=${minecraft_arg:-25565} https_port=${https_arg:-443}
fi
validate_port SSH "$ssh_port"
validate_port Minecraft "$minecraft_port"
validate_port HTTPS "$https_port"
[ "$ssh_port" != "$minecraft_port" ] && [ "$ssh_port" != "$https_port" ] &&
    [ "$minecraft_port" != "$https_port" ] || fail 'Relay ports must be distinct.'

verify_unit() {
    fragment=$(systemctl show -p FragmentPath --value "$name.service") || fail 'Cannot inspect systemd relay unit.'
    [ "$fragment" = "$unit" ] || fail "Unexpected relay unit location: ${fragment:-none}."
    dropins=$(systemctl show -p DropInPaths --value "$name.service") || fail 'Cannot inspect systemd overrides.'
    [ -z "$dropins" ] || fail "Refusing to start with systemd overrides: $dropins."
}

# `show` on a missing unit need not succeed on every supported systemd version.
units=$(systemctl list-unit-files --type=service --no-legend --no-pager) || fail 'Cannot list installed relay units.'
listed=$(printf '%s\n' "$units" | awk -v unit="$name.service" '$1 == unit { print $1 }')
if [ -n "$listed" ]; then verify_unit; fi

packages=
command -v curl >/dev/null 2>&1 || packages="$packages curl"
perl -MJSON::PP -MDigest::SHA -e 1 >/dev/null 2>&1 || packages="$packages perl"
command -v ssh-keygen >/dev/null 2>&1 || packages="$packages openssh-client"
[ -s /etc/ssl/certs/ca-certificates.crt ] || packages="$packages ca-certificates"
if [ -n "$packages" ]; then
    printf 'Installing missing prerequisites:%s\n' "$packages"
    apt-get update </dev/null || fail 'Cannot update apt package indexes.'
    # Package names above are fixed; expand the whitespace-separated list.
    # shellcheck disable=SC2086
    DEBIAN_FRONTEND=noninteractive apt-get -y install --no-install-recommends $packages </dev/null ||
        fail 'Cannot install relay prerequisites.'
fi

if [ ! -d "${manager%/*}" ]; then install -d -m 0755 -o root -g root "${manager%/*}"; fi
if exists "$lib"; then
    [ ! -L "$lib" ] && [ -d "$lib" ] && [ "$(stat -c '%u:%a' "$lib")" = '0:755' ] ||
        fail "Unsafe executable directory: $lib."
else
    install -d -m 0755 -o root -g root "$lib"
fi
for file in "$binary" "$manager" "$unit"; do
    if exists "$file"; then
        mode=755
        if [ "$file" = "$unit" ]; then mode=644; fi
        regular "$file" && [ "$(stat -c '%u:%a' "$file")" = "0:$mode" ] ||
            fail "Refusing to replace unsafe file: $file."
    fi
done
work=$(mktemp -d "$lib/.install.XXXXXXXX")
config_next='' staged='' installing=no config_added=no started=no enable_attempted=no was_enabled=no was_active=no

# shellcheck disable=SC2329 # called from the exit trap
restore_file() {
    if [ -f "$work/$1.previous" ]; then
        put "$work/$1.previous" "$2" "$3"
    else
        rm -f -- "$2"
    fi
}

# shellcheck disable=SC2329 # called from the exit trap
rollback() {
    printf '%s\n' 'Install failed; restoring the previous relay files and service state.'
    restoration=0
    if [ "$started" = yes ]; then systemctl stop "$name.service" || restoration=1; fi
    if [ "$enable_attempted" = yes ] && [ "$was_enabled" = no ]; then
        systemctl disable "$name.service" || restoration=1
    fi
    restore_file binary "$binary" 0755 || restoration=1
    restore_file manager "$manager" 0755 || restoration=1
    restore_file unit "$unit" 0644 || restoration=1
    if [ "$config_added" = yes ]; then rm -rf -- "$config" || restoration=1; fi
    systemctl daemon-reload || restoration=1
    if [ "$was_active" = yes ]; then
        if ! systemctl start "$name.service" || ! wait_ready; then restoration=1; fi
    fi
    return "$restoration"
}

# shellcheck disable=SC2329 # registered as the exit trap
cleanup() {
    status=$?
    trap - 0
    trap '' HUP INT TERM
    if [ -n "$staged" ]; then rm -f -- "$staged"; staged=; fi
    if [ -n "$config_next" ]; then rm -rf -- "$config_next"; fi
    if [ "$installing" = yes ] && ! rollback; then
        printf 'Rollback had errors; inspect systemd and backups in %s.\n' "$work" >&2
        exit 1
    fi
    rm -rf -- "$work"
    exit "$status"
}

trap cleanup 0
trap 'exit 1' HUP INT TERM

# SAME RELEASE/CHECKSUM LOGIC AS scripts/install.sh
fetch() {
    curl -q --fail --silent --show-error --location --max-redirs 5 \
        --proto '=https' --proto-redir '=https' --connect-timeout 15 "$@"
}

repo=FireSquid6/ownhost
page=1
best=
while :; do
    fetch -H 'Accept: application/vnd.github+json' -o "$work/releases" \
        "https://api.github.com/repos/$repo/releases?per_page=100&page=$page" ||
        fail 'Cannot list GitHub releases (check connectivity and GitHub API rate limits).'
    result=$(perl - "$work/releases" "$best" <<'PERL'
use strict;
use warnings;
use JSON::PP qw(decode_json);

sub version {
    my ($tag) = @_;
    my $number = qr/0|[1-9][0-9]*/;
    my $identifier = qr/[0-9A-Za-z-]+/;
    return unless $tag =~ /\Av?($number)\.($number)\.($number)(?:-($identifier(?:\.$identifier)*))?(?:\+$identifier(?:\.$identifier)*)?\z/;
    my @parts = ($1, $2, $3);
    my @pre = defined $4 ? split(/\./, $4) : ();
    return if grep { /\A0[0-9]+\z/ } @pre;
    return [\@parts, \@pre];
}

sub compare_number {
    return (length($_[0]) <=> length($_[1])) || ($_[0] cmp $_[1]);
}

sub compare_versions {
    my ($left, $right) = @_;
    for my $index (0 .. 2) {
        my $order = compare_number($left->[0][$index], $right->[0][$index]);
        return $order if $order;
    }
    my ($pre, $other) = ($left->[1], $right->[1]);
    return (!@$pre <=> !@$other) unless @$pre && @$other;
    for my $index (0 .. $#$pre) {
        return 1 if $index > $#$other;
        my ($a, $b) = ($pre->[$index], $other->[$index]);
        my ($a_numeric, $b_numeric) = map { /\A[0-9]+\z/ ? 1 : 0 } ($a, $b);
        my $order = $a_numeric && $b_numeric ? compare_number($a, $b)
            : ($b_numeric <=> $a_numeric) || ($a cmp $b);
        return $order if $order;
    }
    return @$pre <=> @$other;
}

my ($path, $best) = @ARGV;
open my $json, '<:raw', $path or die "Cannot read release list: $!\n";
my $releases = decode_json(do { local $/; <$json> });
die "Expected a GitHub release array\n" unless ref($releases) eq 'ARRAY';
my $highest = version($best);
for my $release (@$releases) {
    next unless ref($release) eq 'HASH'
        && JSON::PP::is_bool($release->{draft}) && !$release->{draft}
        && defined($release->{published_at}) && !ref($release->{published_at})
        && $release->{published_at} =~ /\A[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z\z/
        && defined($release->{tag_name}) && !ref($release->{tag_name});
    my $candidate = version($release->{tag_name}) or next;
    next if $highest && compare_versions($candidate, $highest) <= 0;
    ($best, $highest) = ($release->{tag_name}, $candidate);
}
print scalar(@$releases), ' ', $best;
PERL
    ) || fail 'Cannot parse GitHub release metadata.'
    best=${result#* }
    [ "${result%% *}" = 100 ] || break
    page=$((page + 1))
done
[ -n "$best" ] || fail 'No published Ownhost SemVer release found.'

# Only a validated tag is taken from metadata; asset URLs are not read from it.
release_url="https://github.com/$repo/releases/download/$best"
fetch -o "$work/SHA256SUMS" "$release_url/SHA256SUMS" || fail "Cannot download SHA256SUMS for $best."
fetch -o "$work/$asset" "$release_url/$asset" || fail "Cannot download $asset for $best."
[ -s "$work/$asset" ] || fail "Downloaded an empty $asset."
perl - "$work" "$asset" <<'PERL' || fail "SHA-256 verification failed for $asset ($best)."
use strict;
use warnings;
use Digest::SHA;
my ($work, $asset) = @ARGV;
open my $sums, '<:raw', "$work/SHA256SUMS" or die "Cannot read SHA256SUMS: $!\n";
my $expected;
while (my $line = <$sums>) {
    my ($hash, $name) = $line =~ /\A([0-9a-fA-F]{64}) [ *]([A-Za-z0-9._+-]+)\r?\n?\z/;
    die "Malformed SHA256SUMS entry\n" unless defined $hash;
    next unless $name eq $asset;
    die "Duplicate checksum for $asset\n" if defined $expected;
    $expected = lc $hash;
}
die "Missing checksum for $asset\n" unless defined $expected;
open my $binary, '<:raw', "$work/$asset" or die "Cannot read $asset: $!\n";
die "Checksum mismatch\n" unless Digest::SHA->new(256)->addfile($binary)->hexdigest eq $expected;
PERL

chmod 0755 "$work/$asset"
version=$("$work/$asset" --version </dev/null) ||
    fail "Ownhost $best cannot run on this system. Check CPU, glibc and whether $lib allows execution."
[ "$version" = "${best#v}" ] || fail "Executable version does not match release $best."

if ! getent passwd "$name" >/dev/null; then
    if getent group "$name" >/dev/null; then fail "Group $name already exists without its service account."; fi
    useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin "$name" </dev/null ||
        fail "Could not create the $name system user."
fi
account=$(getent passwd "$name")
group=$(getent group "$name")
case "$account" in "$name":*:/nonexistent:/usr/sbin/nologin) ;; *) fail "Unexpected account: $name." ;; esac
case "$group" in "$name":*:) ;; *) fail "The $name group must not have other members." ;; esac
[ "$(id -u "$name")" -gt 0 ] && [ "$(id -u "$name")" -lt 1000 ] &&
    [ "$(id -g "$name")" -gt 0 ] && [ "$(id -Gn "$name")" = "$name" ] ||
    fail "The $name account must be an unprivileged system user with only its own group."

write_config() {
    printf '%s\n' 'host: 0.0.0.0' "sshPort: $ssh_port" "minecraftPort: $minecraft_port" \
        "httpsPort: $https_port" 'hostKeyFile: relay-host' 'authorizedKeyFile: relay-client.pub'
}

fingerprint() {
    key_info=$(ssh-keygen -l -E sha256 -f "$1" </dev/null) || fail "Invalid key: $1."
    printf '%s\n' "$key_info" | awk '
        NR != 1 || $1 != 256 || $NF != "(ED25519)" || $2 !~ /^SHA256:[A-Za-z0-9+\/]+$/ || length($2) != 50 { exit 1 }
        { print $2 }
    ' || fail "Expected one Ed25519 SHA256 fingerprint from $1."
}

write_config >"$work/proxy.yaml"
if [ "$fresh" = yes ]; then
    config_next=$(mktemp -d "$config.new.XXXXXXXX")
    ssh-keygen -q -t ed25519 -N '' -C ownhost-proxy -f "$config_next/relay-host" </dev/null ||
        fail 'Cannot generate the relay SSH host key.'
    printf '%s\n' "$public_key" >"$config_next/relay-client.pub"
    install -m 0640 -o root -g "$name" "$work/proxy.yaml" "$config_next/proxy.yaml"
    chown root:"$name" "$config_next" "$config_next/relay-host" "$config_next/relay-host.pub" "$config_next/relay-client.pub"
    chmod 0750 "$config_next"
    chmod 0640 "$config_next/relay-host" "$config_next/relay-host.pub" "$config_next/relay-client.pub"
    keys=$config_next
else
    validate_key_shape "$(cat "$config/relay-client.pub")"
    cmp -s "$config/proxy.yaml" "$work/proxy.yaml" || fail 'Managed proxy.yaml has changed; refusing to overwrite it.'
    keys=$config
fi

# ssh-keygen refuses a private file owned by its caller with group permissions.
install -m 0600 "$keys/relay-host" "$work/relay-host"
ssh-keygen -y -P '' -f "$work/relay-host" </dev/null >"$work/derived.pub" || fail 'Invalid relay private key.'
relay_fingerprint=$(fingerprint "$keys/relay-host.pub")
[ "$relay_fingerprint" = "$(fingerprint "$work/derived.pub")" ] || fail 'Relay SSH key pair does not match.'
client_fingerprint=$(fingerprint "$keys/relay-client.pub")
line="ownhost-proxy-v1 $host $domain $ssh_port $minecraft_port $https_port $relay_fingerprint $client_fingerprint"
printf '%s\n' "$line" >"$work/pairing"
if [ "$fresh" = yes ]; then
    install -m 0600 -o root -g root "$work/pairing" "$config_next/pairing"
else
    cmp -s "$work/pairing" "$config/pairing" || fail 'Saved pairing metadata does not match the keys or config.'
fi

capability=
if [ "$ssh_port" -lt 1024 ] || [ "$minecraft_port" -lt 1024 ] || [ "$https_port" -lt 1024 ]; then
    capability=CAP_NET_BIND_SERVICE
fi
cat >"$work/unit" <<EOF
[Unit]
Description=Ownhost public relay
After=network.target

[Service]
Type=exec
User=$name
Group=$name
ExecStart=$binary proxy --config $config/proxy.yaml
Restart=on-failure
RestartSec=5s
StandardOutput=journal
StandardError=journal
UMask=0077
NoNewPrivileges=yes
CapabilityBoundingSet=$capability
AmbientCapabilities=$capability
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6

[Install]
WantedBy=multi-user.target
EOF

cat >"$work/manager" <<'UNINSTALL'
#!/bin/sh
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
umask 077
[ "$(id -u)" = 0 ] || { echo 'Run with sudo.' >&2; exit 1; }
case "$#:${1-}:${2-}" in
    '1:uninstall:'|'2:uninstall:--purge') ;;
    *) echo 'Usage: sudo ownhost-proxy uninstall [--purge]' >&2; exit 1 ;;
esac
lock=/run/ownhost-proxy-install.lock
[ ! -L "$lock" ] || { echo "Refusing symbolic link at $lock." >&2; exit 1; }
exec 9>"$lock"
flock -n 9 || { echo 'Another relay install or uninstall is running.' >&2; exit 1; }
config=/etc/ownhost-proxy
[ ! -L "$config" ] || { echo "Refusing symbolic link at $config." >&2; exit 1; }
systemctl disable --now ownhost-proxy.service
rm -f -- /etc/systemd/system/ownhost-proxy.service /usr/local/lib/ownhost-proxy/ownhost
systemctl daemon-reload
if [ "${2-}" = --purge ] && [ -d "$config" ]; then
    rm -f -- "$config/proxy.yaml" "$config/relay-host" "$config/relay-host.pub" "$config/relay-client.pub" "$config/pairing"
    rmdir -- "$config" || echo "Unrelated files retained in $config." >&2
else
    echo "Pairing and configuration retained in $config."
fi
rm -f -- /usr/local/bin/ownhost-proxy
printf '%s\n' 'Ownhost relay uninstalled. The system account and firewall rules were left unchanged.'
UNINSTALL

put() {
    staged=$(mktemp "$2.new.XXXXXXXX") || return 1
    install -m "$3" -o root -g root "$1" "$staged" && mv -fT -- "$staged" "$2" || return 1
    staged=
}

backup() {
    if [ -f "$2" ]; then cp -- "$2" "$work/$1.previous"; fi
}

wait_ready() {
    invocation=$(systemctl show -p InvocationID --value "$name.service") || return 1
    case "$invocation" in ''|*[!0-9a-f]*) return 1 ;; esac
    attempts=20
    while [ "$attempts" -gt 0 ]; do
        systemctl is-active --quiet "$name.service" || return 1
        [ "$(systemctl show -p InvocationID --value "$name.service")" = "$invocation" ] || return 1
        journal=$(journalctl --quiet --no-pager --output=cat -b "_SYSTEMD_INVOCATION_ID=$invocation") || return 1
        if printf '%s\n' "$journal" | grep -Fxq \
            "Proxy listening on 0.0.0.0 (SSH $ssh_port, Minecraft $minecraft_port, HTTPS $https_port)"; then
            systemctl is-active --quiet "$name.service" &&
                [ "$(systemctl show -p InvocationID --value "$name.service")" = "$invocation" ]
            return $?
        fi
        attempts=$((attempts - 1))
        sleep 1
    done
    return 1
}

if systemctl is-active --quiet "$name.service"; then
    [ -n "$listed" ] || fail 'An unmanaged relay service is already running.'
    was_active=yes
fi
if systemctl is-enabled --quiet "$name.service"; then was_enabled=yes; fi
backup binary "$binary"
backup manager "$manager"
backup unit "$unit"
installing=yes
if [ "$fresh" = yes ]; then
    config_added=yes
    mv -T -- "$config_next" "$config"
    config_next=
fi
put "$work/$asset" "$binary" 0755 || fail "Cannot install $binary."
put "$work/manager" "$manager" 0755 || fail "Cannot install $manager."
put "$work/unit" "$unit" 0644 || fail "Cannot install $unit."
systemctl daemon-reload || fail 'systemd could not reload units.'
verify_unit
started=yes
if ! systemctl restart "$name.service" || ! wait_ready; then
    fail "Relay did not open all listeners. Check journalctl -u $name.service (and port conflicts)."
fi
if [ "$was_enabled" = no ]; then
    enable_attempted=yes
    systemctl enable "$name.service" || fail 'Cannot enable the relay service at boot.'
fi
installing=no

configure_firewall() {
    [ "$firewall" != --no-ufw ] || return 0
    if [ -z "$firewall" ] && [ "$noninteractive" = yes ]; then return 0; fi
    if ! command -v ufw >/dev/null 2>&1; then return 0; fi
    if ! ufw_status=$(ufw status </dev/null); then
        printf '%s\n' 'Cannot inspect UFW; no UFW rules changed.'
        return 0
    fi
    if ! printf '%s\n' "$ufw_status" | grep -Fxq 'Status: active'; then
        printf '%s\n' 'UFW is not active; it was not enabled or changed.'
        return 0
    fi
    if [ -z "$firewall" ]; then
        if ! ( : </dev/tty ) 2>/dev/null; then return 0; fi
        printf 'Allow relay TCP %s/%s/%s and UDP 19132 in active UFW? [y/N] ' \
            "$ssh_port" "$minecraft_port" "$https_port" >/dev/tty || return 0
        IFS= read -r answer </dev/tty || return 0
        case "$answer" in y|Y|yes|YES) ;; *) return 0 ;; esac
    fi
    for rule in "$ssh_port/tcp" "$minecraft_port/tcp" "$https_port/tcp" 19132/udp; do
        ufw allow "$rule" comment 'Ownhost relay' </dev/null || printf 'Could not add UFW rule %s; check it manually.\n' "$rule"
    done
}

configure_firewall
printf 'Ownhost relay %s is running.\n' "$version"
printf 'In the VPS cloud firewall allow inbound TCP %s (SSH transport), %s (Minecraft), and %s (HTTPS).\n' \
    "$ssh_port" "$minecraft_port" "$https_port"
printf '%s\n' 'Restrict the SSH transport to your home egress address if practical.' \
    'UDP 19132 is firewall-only if opened; this version does not forward Bedrock.'
printf 'Point DNS-only *.%s to the VPS IPv4 address. Keep wildcard TLS keys on home only.\n' "$domain"
printf '%s\n' 'Copy the following pairing line over a trusted channel to your Ownhost installation:'
printf '%s\n' "$line" >&3
)
