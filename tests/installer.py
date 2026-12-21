"""Offline tests for the POSIX installer; run with python3 tests/installer.py."""
import errno
import hashlib
import json
import os
from pathlib import Path
import pty
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest


INSTALLER = Path(__file__).resolve().parents[1] / 'scripts/install.sh'
REPO = 'FireSquid6/ownhost'
API = f'https://api.github.com/repos/{REPO}/releases?per_page=100&page='
BAD_BINARY = b'#!/bin/sh\necho UNVERIFIED_EXECUTION >&2\nexit 1\n'
CURL = '''
import json
import os
from pathlib import Path
import sys

args = sys.argv[1:]
assert args[0] == '-q'
for opt in ('--proto', '--proto-redir'):
    assert args[args.index(opt) + 1] == '=https'
assert '--fail' in args
url = args[-1]
with open(os.environ['CALLS'], 'a') as log:
    print(url, file=log)
fixtures = json.loads(Path(os.environ['FIXTURES']).read_text())
if url not in fixtures:
    sys.exit(22)
body, status = fixtures[url]
Path(args[args.index('-o') + 1]).write_bytes(bytes.fromhex(body))
sys.exit(status)
'''


def binary_for(tag):
    version = shlex.quote(tag.removeprefix('v'))
    return f'#!/bin/sh\n[ "$*" = --version ] || exit 1\nprintf "%s\\n" {version}\n'.encode()


def release(tag, **fields):
    return dict({
        'tag_name': tag, 'published_at': '2026-01-01T00:00:00Z', 'draft': False,
        'prerelease': '-' in tag, 'assets': [{'browser_download_url': 'https://invalid.test/'}],
    }, **fields)


class InstallerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.home = self.root / 'test home'
        self.tools = self.root / 'bin'
        self.tools.mkdir()
        self.env = dict(PATH=str(self.tools), HOME=str(self.home), LC_ALL='C',
                        CALLS=str(self.root / 'calls'), FIXTURES=str(self.root / 'fixtures'))
        self.install_dir = self.home / '.local' / 'bin'
        self.installed = self.install_dir / 'ownhost'
        self.fixtures = {}
        self.script = INSTALLER.read_bytes()
        self.shell = shutil.which('sh')
        for tool in ('chmod', 'mkdir', 'mktemp', 'perl', 'rm'):
            self.tools.joinpath(tool).symlink_to(shutil.which(tool))
        self.tool('curl', CURL, sys.executable)
        self.tool('restic', 'exit 0')
        self.platform('Linux', 'x86_64')

    def tool(self, name, body, interpreter='/bin/sh'):
        path = self.tools / name
        path.write_text(f'#!{interpreter}\n{body}\n')
        path.chmod(0o755)

    def platform(self, kernel, arch):
        self.tool('uname', f'case "$1" in -s) echo {kernel};; -m) echo {arch};; *) exit 1;; esac')

    def reply(self, url, body, status=0):
        self.fixtures[url] = body.hex(), status

    def page(self, number, releases):
        self.reply(API + str(number), json.dumps(releases).encode())

    def assets(self, tag, asset='ownhost-linux-x64', binary=None, manifest=None, status=0):
        url = f'https://github.com/{REPO}/releases/download/{tag}'
        self.expected_binary = binary_for(tag)
        checksum = hashlib.sha256(self.expected_binary).hexdigest()
        if manifest is None:
            manifest = f'{checksum}  LICENSE\n{checksum} *{asset}\n'.encode()
        self.reply(url + '/SHA256SUMS', manifest)
        self.reply(url + '/' + asset, self.expected_binary if binary is None else binary, status)

    def run_installer(self, data=None):
        Path(self.env['FIXTURES']).write_text(json.dumps(self.fixtures))
        return subprocess.run([self.shell], input=self.script if data is None else data,
                              env=self.env, capture_output=True, start_new_session=True)

    def assert_installed(self, result):
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.installed.read_bytes(), self.expected_binary)
        self.assertEqual(self.installed.stat().st_mode & 0o777, 0o755)
        self.assertEqual(list(self.install_dir.iterdir()), [self.installed])

    def test_prerelease_only_and_platform_mapping(self):
        for kernel, arch, asset in (
            ('Linux', 'x86_64', 'ownhost-linux-x64'),
            ('Linux', 'aarch64', 'ownhost-linux-arm64'),
            ('Darwin', 'arm64', 'ownhost-darwin-arm64'),
        ):
            with self.subTest(kernel=kernel, arch=arch):
                self.platform(kernel, arch)
                self.page(1, [release('v0.1.0', prerelease=True)])
                self.assets('v0.1.0', asset)
                self.assert_installed(self.run_installer())
                self.assertTrue(Path(self.env['CALLS']).read_text().endswith(asset + '\n'))

    def test_highest_valid_semver_across_pages(self):
        self.page(1, [release('v2.0.0-rc.9'), release('v9.0.0', draft=True),
                      release('v8.0.0', published_at=None), release('v7.0.0-rc.01'),
                      release('v6.0.0/../../other'), release('v5.01.0')]
                  + [release('ignored')] * 94)
        self.page(2, [release('v2.0.0-rc.10+build.2'), release('v2.0.0-rc.2'),
                      release('v1.99.99'), release('v2.0.0-rc.10+build.3')])
        self.assets('v2.0.0-rc.10+build.2')
        self.assert_installed(self.run_installer())
        self.assertEqual(Path(self.env['CALLS']).read_text().splitlines()[:2],
                         [API + '1', API + '2'])

    def test_stable_wins_over_same_version_prerelease(self):
        self.page(1, [release('v3.0.0-rc'), release('3.0.0'), release('v2.99.99')])
        self.assets('3.0.0')
        self.assert_installed(self.run_installer())

    def test_failure_preserves_previous_binary(self):
        self.install_dir.mkdir(parents=True)
        self.installed.write_bytes(b'previous')
        self.page(1, [release('v1.0.0'), release('v0.9.0')])
        self.assets('v0.9.0')
        digest = hashlib.sha256(binary_for('v1.0.0')).hexdigest().encode()
        entry = digest + b'  ownhost-linux-x64\n'
        for binary, manifest, status, error in (
            (BAD_BINARY, None, 0, b'Checksum mismatch'),
            (None, entry * 2, 0, b'Duplicate checksum'),
            (None, digest + b'  ownhost-linux-arm64\n', 0, b'Missing checksum'),
            (None, b'unparseable\n', 0, b'Malformed SHA256SUMS'),
            (None, None, 18, b'Cannot download ownhost-linux-x64'),
        ):
            with self.subTest(error=error):
                self.assets('v1.0.0', binary=binary, manifest=manifest, status=status)
                result = self.run_installer()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(error, result.stderr)
                self.assertNotIn(b'UNVERIFIED_EXECUTION', result.stderr)
                self.assertEqual(self.installed.read_bytes(), b'previous')
                self.assertEqual(list(self.install_dir.iterdir()), [self.installed])
        self.assets('v1.0.0')
        with self.installed.open('rb') as previous:
            self.assert_installed(self.run_installer())
            self.assertEqual(previous.read(), b'previous')

    def test_rejects_wrong_or_unrunnable_executable(self):
        self.install_dir.mkdir(parents=True)
        self.installed.write_bytes(b'previous')
        self.page(1, [release('v1.0.0')])
        for binary, error in ((binary_for('v0.9.0'), b'Executable version does not match'),
                              (b'#!/missing-interpreter\n', b'cannot run on this system')):
            with self.subTest(error=error):
                digest = hashlib.sha256(binary).hexdigest()
                manifest = f'{digest}  ownhost-linux-x64\n'.encode()
                self.assets('v1.0.0', binary=binary, manifest=manifest)
                result = self.run_installer()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(error, result.stderr)
                self.assertEqual(self.installed.read_bytes(), b'previous')

    def test_refuses_directory_symlink(self):
        self.install_dir.mkdir(parents=True)
        self.installed.symlink_to(self.tools, target_is_directory=True)
        self.page(1, [release('v1.0.0')])
        self.assets('v1.0.0')
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b'Refusing to replace non-regular file', result.stderr)
        self.assertTrue(self.installed.is_symlink())
        self.assertFalse((self.tools / 'ownhost-linux-x64').exists())

    def test_invalid_metadata(self):
        for body in (b'{"message":"API rate limit exceeded"}', b'[{'):
            self.reply(API + '1', body)
            result = self.run_installer()
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b'Cannot parse GitHub release metadata', result.stderr)
        self.page(1, [release('v0.1.0', draft=True)])
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b'No published Ownhost SemVer release found', result.stderr)
        self.assertFalse(self.installed.exists())

    def test_unsupported_platform_and_truncated_pipe_do_not_start_install(self):
        result = self.run_installer(self.script[:self.script.rfind(b'\n)')])
        self.assertNotEqual(result.returncode, 0)
        self.platform('Darwin', 'x86_64')
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b'Unsupported platform Darwin/x86_64', result.stderr)
        self.assertFalse(self.home.exists())
        self.assertFalse(Path(self.env['CALLS']).exists())

    def test_dependencies_require_tty_and_consent(self):
        (self.tools / 'restic').unlink()
        self.tool('id', 'echo 1000')
        args = self.root / 'package-args'
        self.tool('apt-get', f'printf "%s\\n" "$@" >{shlex.quote(str(args))}')
        self.tool('sudo', 'exec "$@"')
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b'No controlling terminal', result.stderr)
        self.assertFalse(args.exists())

        def answer_tty(answer):
            read_fd, write_fd = os.pipe()
            pid, terminal = pty.fork()
            if pid == 0:
                os.close(write_fd)
                os.dup2(read_fd, 0)
                os.close(read_fd)
                os.execve(self.shell, [self.shell], self.env)
            os.close(read_fd)
            with os.fdopen(write_fd, 'wb') as script:
                script.write(self.script)
            output = bytearray()
            try:
                while chunk := os.read(terminal, 4096):
                    output.extend(chunk)
                    if b'[y/N] ' in output and answer is not None:
                        os.write(terminal, answer)
                        answer = None
            except OSError as error:
                if error.errno != errno.EIO:  # Linux PTYs report hangup as EIO.
                    raise
            finally:
                os.close(terminal)
                _, status = os.waitpid(pid, 0)
            return os.waitstatus_to_exitcode(status), output

        status, output = answer_tty(b'n\n')
        self.assertNotEqual(status, 0)
        self.assertIn(b'Package installation declined', output)
        self.assertFalse(args.exists())
        status, output = answer_tty(b'y\n')
        self.assertNotEqual(status, 0)  # Mock apt logs the command but installs nothing.
        self.assertIn(b'Restic is still missing from PATH', output)
        self.assertEqual(args.read_text().splitlines(), ['install', 'restic'])
        self.assertFalse(self.home.exists())
        self.assertFalse(Path(self.env['CALLS']).exists())

        (self.tools / 'perl').rename(self.tools / 'missing-perl')
        self.tool('missing-restic', 'exit 0')
        self.tool('apt-get', f'printf "%s\\n" "$@" >{shlex.quote(str(args))}\n'
                  'for dep in perl restic; do\n'
                  '    "$PATH/link" "$PATH/missing-$dep" "$PATH/$dep" || exit 1\n'
                  'done')
        (self.tools / 'link').symlink_to(shutil.which('ln'))
        self.page(1, [release('v1.0.0')])
        self.assets('v1.0.0')
        Path(self.env['FIXTURES']).write_text(json.dumps(self.fixtures))
        status, output = answer_tty(b'y\n')
        self.assertEqual(status, 0, output)
        self.assertEqual(args.read_text().splitlines(), ['install', 'perl', 'restic'])
        self.assertEqual(self.installed.read_bytes(), self.expected_binary)


if __name__ == '__main__':
    unittest.main()
