"""Offline POSIX installer tests. No root, service operations, firewall or network."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
from installer import API, CURL, REPO, binary_for, release


INSTALLER = Path(__file__).resolve().parents[1] / 'scripts/install-proxy.sh'
MOCK = r'''
import json
import os
from pathlib import Path
import sys

name = Path(sys.argv[0]).name
args = sys.argv[1:]
root = Path(os.environ['ROOT'])
state = root / 'state'
with (root / 'commands').open('a') as log:
    print(json.dumps([name, *args]), file=log)

if name == 'id':
    print({('-u',): '0', ('-u', 'ownhost-proxy'): '997',
           ('-g', 'ownhost-proxy'): '997', ('-Gn', 'ownhost-proxy'): 'ownhost-proxy'}[tuple(args)])
elif name == 'uname':
    print({'-s': 'Linux', '-m': os.environ.get('ARCH', 'x86_64')}[args[0]])
elif name == 'getent':
    if not (state / 'account').exists():
        sys.exit(2)
    print({'passwd': 'ownhost-proxy:x:997:997::/nonexistent:/usr/sbin/nologin',
           'group': 'ownhost-proxy:x:997:'}[args[0]])
elif name == 'useradd':
    assert args == ['--system', '--user-group', '--home-dir', '/nonexistent',
                    '--shell', '/usr/sbin/nologin', 'ownhost-proxy']
    (state / 'account').touch()
elif name == 'install':
    filtered = iter(args)
    safe = []
    for arg in filtered:
        if arg in ('-o', '-g'):
            next(filtered)
        else:
            safe.append(arg)
    assert str(root) in safe[-1]
    os.execv(os.environ['REAL_INSTALL'], ['install', *safe])
elif name == 'chown':
    assert args[0] == 'root:ownhost-proxy' and all(Path(arg).is_relative_to(root) for arg in args[1:])
elif name == 'stat':
    assert args[0] == '-c'
    path = Path(args[-1])
    assert path.is_relative_to(root)
    group = 'root' if path.name == 'pairing' else 'ownhost-proxy'
    print(args[1].replace('%u', '0').replace('%G', group).replace('%a', f'{path.stat().st_mode & 0o777:o}'))
elif name == 'systemctl':
    active = state / 'active'
    enabled = state / 'enabled'
    unit = root / 'etc/systemd/system/ownhost-proxy.service'
    if args[0] == 'list-unit-files':
        assert args[1:] == ['--type=service', '--no-legend', '--no-pager']
        print('systemd-journald.service static -')
        if unit.exists() or os.environ.get('FragmentPath'):
            print('ownhost-proxy.service disabled enabled')
    elif args[0] == 'show':
        prop = args[2]
        if prop == 'InvocationID':
            print('12345678901234567890123456789012')
        elif prop == 'FragmentPath':
            print(os.environ.get(prop, str(unit) if unit.exists() else ''))
            sys.exit(0 if unit.exists() or prop in os.environ else 1)
        else:
            assert prop == 'DropInPaths'
            print(os.environ.get(prop, ''))
    elif args[0] == 'is-active':
        sys.exit(0 if active.exists() else 3)
    elif args[0] == 'is-enabled':
        sys.exit(0 if enabled.exists() else 1)
    elif args[0] in ('start', 'restart'):
        assert (root / 'etc/systemd/system/ownhost-proxy.service').exists()
        if args[0] == 'restart' and os.environ.get('FAIL_START') == 'yes':
            active.unlink(missing_ok=True)
            sys.exit(1)
        active.touch()
    elif args[0] == 'enable':
        enabled.touch()
        if os.environ.get('FAIL_ENABLE') == 'yes':
            sys.exit(1)
    elif args[0] in ('disable', 'stop'):
        if args[0] == 'stop' or '--now' in args:
            active.unlink(missing_ok=True)
        if args[0] == 'disable':
            enabled.unlink(missing_ok=True)
    else:
        assert args == ['daemon-reload']
elif name == 'journalctl':
    assert args[-1] == '_SYSTEMD_INVOCATION_ID=12345678901234567890123456789012'
    if os.environ.get('NO_READY') != 'yes':
        config = dict(line.split(': ') for line in (root / 'etc/ownhost-proxy/proxy.yaml').read_text().splitlines())
        print('Proxy listening on {host} (SSH {sshPort}, Minecraft {minecraftPort}, HTTPS {httpsPort})'.format(**config))
elif name == 'ufw':
    if args == ['status']:
        print('Status: ' + os.environ.get('UFW', 'inactive'))
    else:
        assert args[0] == 'allow' and args[2:] == ['comment', 'Ownhost relay']
else:
    assert name == 'apt-get' or (name == 'sleep' and args == ['1'])
'''


class ProxyInstallerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Fixture credentials only, independent of any local SSH configuration or services.
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.keygen = shutil.which('ssh-keygen')
        cls.shell = shutil.which('sh')
        home_key = Path(temp.name) / 'home'
        subprocess.run([cls.keygen, '-q', '-t', 'ed25519', '-N', '', '-f', home_key], check=True)
        cls.home_pub = Path(f'{home_key}.pub')
        cls.public_key = ' '.join(cls.home_pub.read_text().split()[:2])

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.tools = self.root / 'tools'
        self.state = self.root / 'state'
        self.config = self.root / 'etc/ownhost-proxy'
        self.unit = self.root / 'etc/systemd/system/ownhost-proxy.service'
        self.bin = self.root / 'usr/local/lib/ownhost-proxy/ownhost'
        self.manager = self.root / 'usr/local/bin/ownhost-proxy'
        for directory in (self.tools, self.state, self.unit.parent, self.bin.parent.parent,
                          self.root / 'run/systemd/system', self.root / 'etc/ssl/certs'):
            directory.mkdir(parents=True, exist_ok=True)
        (self.root / 'etc/os-release').write_text('ID=debian\n')
        (self.root / 'etc/ssl/certs/ca-certificates.crt').write_text('fixture\n')
        self.env = dict(ROOT=str(self.root), REAL_INSTALL=shutil.which('install'),
                        FIXTURES=str(self.root / 'fixtures'), CALLS=str(self.root / 'requests'))
        # Production accepts no test override environment. Rewrite only system paths in this private copy;
        # all privileged operations and HTTPS traffic are then confined to fixtures.
        script = INSTALLER.read_text().replace('PATH=/usr/sbin:/usr/bin:/sbin:/bin', f'PATH={self.tools}')
        for prefix in ('/etc/', '/run/', '/usr/local/'):
            script = script.replace(prefix, str(self.root) + prefix)
        self.script = script.encode()
        for tool in ('awk', 'cat', 'chmod', 'cmp', 'cp', 'flock', 'grep', 'mktemp', 'mv', 'perl', 'rm',
                     'rmdir', 'ssh-keygen', 'tr'):
            (self.tools / tool).symlink_to(shutil.which(tool))
        for tool in ('curl', 'id', 'uname', 'getent', 'useradd', 'install', 'chown', 'stat', 'systemctl',
                     'journalctl', 'ufw', 'apt-get', 'sleep'):
            path = self.tools / tool
            path.write_text(f'#!{sys.executable}\n' + (CURL if tool == 'curl' else MOCK))
            path.chmod(0o755)
        self.fixture('v0.1.0')

    def fixture(self, tag, asset='ownhost-linux-x64', corrupt=False):
        binary = binary_for(tag)
        digest = hashlib.sha256(binary).hexdigest()
        url = f'https://github.com/{REPO}/releases/download/{tag}'
        responses = {
            API + '1': json.dumps([release(tag, prerelease=True)]).encode(),
            url + '/SHA256SUMS': f'{digest}  {asset}\n'.encode(),
            url + '/' + asset: b'#!/bin/sh\necho UNVERIFIED >&2\n' if corrupt else binary,
        }
        fixtures = {key: [body.hex(), 0] for key, body in responses.items()}
        Path(self.env['FIXTURES']).write_text(json.dumps(fixtures))

    def first_args(self):
        return ['--host', 'VPS.Example.com', '--domain', 'mc.example.com',
                '--public-key', self.public_key]

    def run_installer(self, *args, **env):
        return subprocess.run([self.shell, '-s', '--', *args], input=self.script,
                              env=self.env | env, capture_output=True, start_new_session=True)

    def install_relay(self, *args, **env):
        result = self.run_installer(*self.first_args(), *args, '--non-interactive', **env)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def calls(self, tool):
        return [args for name, *args in map(json.loads, (self.root / 'commands').read_text().splitlines())
                if name == tool]

    def fingerprint(self, path):
        return subprocess.check_output([self.keygen, '-lf', path, '-E', 'sha256']).decode().split()[1]

    def config_files(self):
        return {path.name: path.read_bytes() for path in self.config.iterdir()}

    def test_first_install_exact_pairing_and_unit(self):
        result = self.install_relay()
        relay_fingerprint = self.fingerprint(self.config / 'relay-host.pub')
        home_fingerprint = self.fingerprint(self.home_pub)
        for fingerprint in (relay_fingerprint, home_fingerprint):
            self.assertRegex(fingerprint, r'^SHA256:[A-Za-z0-9+/]{43}$')
        expected = ('ownhost-proxy-v1 vps.example.com mc.example.com 2222 25565 443 '
                    f'{relay_fingerprint} {home_fingerprint}\n')
        self.assertEqual(result.stdout, expected.encode())
        self.assertIn(b'*.mc.example.com', result.stderr)
        self.assertIn(b'UDP 19132 is firewall-only', result.stderr)
        self.assertEqual((self.config / 'proxy.yaml').read_text(),
                         'host: 0.0.0.0\nsshPort: 2222\nminecraftPort: 25565\nhttpsPort: 443\n'
                         'hostKeyFile: relay-host\nauthorizedKeyFile: relay-client.pub\n')
        self.assertEqual(self.config.stat().st_mode & 0o777, 0o750)
        for file in self.config.iterdir():
            self.assertEqual(file.stat().st_mode & 0o777, 0o600 if file.name == 'pairing' else 0o640)
        self.assertIn('User=ownhost-proxy\n', self.unit.read_text())
        self.assertIn('AmbientCapabilities=CAP_NET_BIND_SERVICE\n', self.unit.read_text())
        self.assertIn('Restart=on-failure\n', self.unit.read_text())
        self.assertEqual(self.bin.read_bytes(), binary_for('v0.1.0'))
        self.assertTrue((self.state / 'active').exists())
        self.assertTrue((self.state / 'enabled').exists())
        self.assertEqual(self.calls('apt-get'), [])
        self.assertEqual(self.calls('ufw'), [])
        analyzer = shutil.which('systemd-analyze')
        if analyzer:
            verified = subprocess.run([analyzer, 'verify', self.unit], capture_output=True)
            self.assertEqual(verified.returncode, 0, verified.stderr)

    def test_ipv4_and_install_only_missing_prerequisites(self):
        (self.root / 'etc/ssl/certs/ca-certificates.crt').unlink()
        args = self.first_args()
        args[1] = '192.0.2.1'
        result = self.run_installer(*args, '--non-interactive')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(result.stdout.startswith(b'ownhost-proxy-v1 192.0.2.1 mc.example.com '))
        self.assertEqual(self.calls('apt-get'), [['update'], ['-y', 'install', '--no-install-recommends',
                                                             'ca-certificates']])

    def test_update_and_failed_update_preserve_config_and_rollback(self):
        first = self.install_relay()
        original = self.config_files()
        self.fixture('v0.2.0-rc.1')
        failed = self.run_installer('--non-interactive', FAIL_START='yes')
        self.assertNotEqual(failed.returncode, 0)
        self.assertEqual(failed.stdout, b'')
        self.assertIn(b'restoring the previous', failed.stderr)
        self.assertEqual(self.bin.read_bytes(), binary_for('v0.1.0'))
        self.assertTrue((self.state / 'active').exists())
        self.assertTrue((self.state / 'enabled').exists())
        result = self.run_installer('--non-interactive')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, first.stdout)
        self.assertEqual(self.bin.read_bytes(), binary_for('v0.2.0-rc.1'))
        self.assertEqual(self.config_files(), original)
        self.assertEqual(len(self.calls('useradd')), 1)

    def test_failed_first_install_and_unverified_binary(self):
        result = self.run_installer(*self.first_args(), '--ufw', UFW='active', FAIL_ENABLE='yes')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.config.exists())
        self.assertFalse(self.bin.exists())
        self.assertFalse(self.unit.exists())
        self.assertFalse(self.manager.exists())
        self.assertFalse((self.state / 'active').exists())
        self.assertFalse((self.state / 'enabled').exists())
        self.assertEqual(self.calls('ufw'), [])
        self.fixture('v0.1.0', corrupt=True)
        result = self.run_installer(*self.first_args())
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b'Checksum mismatch', result.stderr)
        self.assertNotIn(b'UNVERIFIED', result.stderr)
        self.assertFalse(self.config.exists())

    def test_refuses_other_units_and_rolls_back_if_never_ready(self):
        external_unit = '/lib/systemd/system/ownhost-proxy.service'
        result = self.run_installer(*self.first_args(), FragmentPath=external_unit)
        self.assertIn(b'Unexpected relay unit location', result.stderr)
        self.assertFalse(self.config.exists())
        dropin = '/etc/systemd/system/service.d/custom.conf'
        result = self.run_installer(*self.first_args(), DropInPaths=dropin)
        self.assertIn(b'Refusing to start with systemd overrides', result.stderr)
        self.assertFalse(self.config.exists())
        self.assertFalse(self.unit.exists())
        result = self.run_installer(*self.first_args(), NO_READY='yes')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b'Relay did not open all listeners', result.stderr)
        self.assertFalse(self.config.exists())
        self.assertFalse((self.state / 'active').exists())

    def test_ports_arm64_and_ufw_policy(self):
        self.fixture('v0.1.0', asset='ownhost-linux-arm64')
        ports = ['--ssh-port', '8822', '--minecraft-port', '23456', '--https-port', '8443']
        result = self.install_relay(*ports, '--ufw', UFW='active', ARCH='aarch64')
        self.assertIn(b' 8822 23456 8443 ', result.stdout)
        self.assertIn('AmbientCapabilities=\n', self.unit.read_text())
        self.assertIn('CapabilityBoundingSet=\n', self.unit.read_text())
        self.assertEqual(self.calls('ufw'), [['status']] + [['allow', port, 'comment', 'Ownhost relay']
                         for port in ('8822/tcp', '23456/tcp', '8443/tcp', '19132/udp')])
        result = self.run_installer('--ufw', UFW='inactive', ARCH='aarch64')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls('ufw')[5:], [['status']])
        result = self.run_installer('--no-ufw', UFW='active', ARCH='aarch64')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls('ufw')[5:], [['status']])

    def test_reject_bad_input_and_managed_config_changes(self):
        invalid_args = {
            '--ssh-port': ['0', '65536', '443', '99999999999999'],
            '--host': ['-oProxyCommand=test', '256.1.2.3', '::1', 'vps.example\n.local', 'localhost'],
            '--domain': ['example', 'example.com.', '192.0.2.3'],
            '--public-key': [self.public_key + '\n', self.public_key + ' comment'],
        }
        for flag, value in ((flag, value) for flag, values in invalid_args.items() for value in values):
            with self.subTest(flag=flag, value=value):
                args = self.first_args()
                if flag in args:
                    args[args.index(flag) + 1] = value
                else:
                    args.extend([flag, value])
                self.assertNotEqual(self.run_installer(*args).returncode, 0)
                self.assertFalse(self.config.exists())
        self.assertFalse((self.root / 'requests').exists())
        self.install_relay()
        args = self.first_args()
        args[1] = '192.0.2.1'
        result = self.run_installer(*args)
        self.assertIn(b'Existing relay settings differ', result.stderr)
        yaml = self.config / 'proxy.yaml'
        yaml.write_text(yaml.read_text().replace('2222', '2223'))
        self.assertIn(b'Managed proxy.yaml has changed', self.run_installer().stderr)

    def test_uninstall_preserves_then_purge_removes_managed_files_only(self):
        self.install_relay()
        original = self.config_files()
        result = subprocess.run([self.manager, 'uninstall'], env=self.env, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.config_files(), original)
        self.assertFalse(self.bin.exists())
        self.assertFalse(self.manager.exists())
        self.assertFalse(self.unit.exists())
        self.assertFalse((self.state / 'enabled').exists())
        result = self.run_installer('--non-interactive')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.config_files(), original)
        (self.config / 'unrelated').write_text('preserve me')
        result = subprocess.run([self.manager, 'uninstall', '--purge'], env=self.env, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.config_files(), {'unrelated': b'preserve me'})
        self.assertEqual(self.calls('ufw'), [])

    def test_truncated_stdin_does_nothing(self):
        self.script = self.script[:self.script.rfind(b'\n)')]
        result = self.run_installer(*self.first_args())
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / 'commands').exists())
        self.assertFalse(self.config.exists())


if __name__ == '__main__':
    unittest.main()
