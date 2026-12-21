#!/bin/sh
# A truncated pipe must not run a partially downloaded installer.
(
set -eu

fail() { printf 'ownhost installer: %s\n' "$*" >&2; exit 1; }

platform=$(uname -s)
arch=$(uname -m)
case "$platform:$arch" in
    Linux:x86_64) asset=ownhost-linux-x64 ;;
    Linux:aarch64|Linux:arm64) asset=ownhost-linux-arm64 ;;
    Darwin:arm64) asset=ownhost-darwin-arm64 ;;
    *) fail "Unsupported platform $platform/$arch. Use Linux x86_64/arm64 or a native Apple Silicon macOS shell." ;;
esac
case ${HOME-} in
    /*) bin_dir=${HOME%/}/.local/bin ;;
    *) fail 'HOME must be an absolute path.' ;;
esac
command -v curl >/dev/null 2>&1 || fail 'Install curl and rerun this installer.'

has_perl() {
    perl -MFcntl=:flock,O_CREAT,O_NOFOLLOW,O_RDWR -MEncode=encode_utf8 \
        -MJSON::PP=decode_json -MPOSIX=WNOHANG,_exit -MTime::HiRes=sleep \
        -MDigest::SHA -e 1 >/dev/null 2>&1
}

install_packages() {
    # Read consent and package-manager input from the terminal, never the script pipe.
    if ! ( : </dev/tty ) 2>/dev/null; then
        fail "No controlling terminal. Run '$*' manually and rerun the installer."
    fi
    printf 'Ownhost needs Perl with core modules and Restic. Run "%s"? [y/N] ' "$*" >/dev/tty
    IFS= read -r answer </dev/tty || fail 'No consent received; no packages installed.'
    case "$answer" in y|Y|yes|YES) ;; *) fail 'Package installation declined.' ;; esac
    "$@" </dev/tty || fail "Package installation failed. Check '$*' and your package repositories."
}

if ! has_perl || ! command -v restic >/dev/null 2>&1; then
    if [ "$platform" = Darwin ]; then
        command -v brew >/dev/null 2>&1 || fail 'Install Perl with core modules and Restic, or put Homebrew on PATH and rerun.'
        set -- brew install
        perl_package=perl
    else
        if command -v apt-get >/dev/null 2>&1; then
            set -- apt-get install; perl_package=perl
        elif command -v dnf >/dev/null 2>&1; then
            set -- dnf install; perl_package=perl-core
        elif command -v pacman >/dev/null 2>&1; then
            set -- pacman -S --needed; perl_package=perl
        elif command -v zypper >/dev/null 2>&1; then
            set -- zypper install; perl_package=perl
        else
            fail 'No supported package manager found. Install Perl with core modules and Restic, then rerun.'
        fi
        if [ "$(id -u)" != 0 ]; then
            command -v sudo >/dev/null 2>&1 || fail "sudo not found. Have an administrator install $perl_package and restic, then rerun."
            set -- sudo "$@"
        fi
    fi
    has_perl || set -- "$@" "$perl_package"
    command -v restic >/dev/null 2>&1 || set -- "$@" restic
    install_packages "$@"
    has_perl || fail 'Perl or its required core modules are still missing from PATH.'
    command -v restic >/dev/null 2>&1 || fail 'Restic is still missing from PATH.'
fi

fetch() {
    curl -q --fail --silent --show-error --location --max-redirs 5 \
        --proto '=https' --proto-redir '=https' --connect-timeout 15 "$@"
}

umask 077
mkdir -p "$bin_dir" || fail "Cannot create $bin_dir."
work=$(mktemp -d "$bin_dir/.ownhost-install.XXXXXXXX") || fail 'Cannot create staging directory.'
trap 'rm -rf "$work"' 0
trap 'exit 1' HUP INT TERM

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

chmod 0755 "$work/$asset" || fail 'Cannot mark Ownhost executable.'
version=$("$work/$asset" --version </dev/null) ||
    fail "Ownhost $best cannot run on this system. Check OS, CPU and (on Linux) glibc compatibility, and that $bin_dir allows execution."
[ "$version" = "${best#v}" ] || fail "Executable version does not match release $best."
# rename never follows a destination symlink or treats a directory as a target directory.
perl -e '
    my ($source, $dest) = @ARGV;
    die "Refusing to replace non-regular file: $dest\n" if -l $dest || (-e $dest && !-f _);
    rename $source, $dest or die "Cannot install to $dest: $!\n";
' -- "$work/$asset" "$bin_dir/ownhost" || fail 'Ownhost was not installed.'
printf 'Installed Ownhost %s to %s/ownhost\n' "$best" "$bin_dir"
case ":${PATH-}:" in
    *":$bin_dir:"*) ;;
    *) printf 'Add %s to PATH to run ownhost by name.\n' "$bin_dir" ;;
esac
)
