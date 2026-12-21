import { spawn } from 'node:child_process'
import type { Readable, Duplex } from 'node:stream'
import { join } from 'node:path'
import type { LaunchCommand } from './process-launch'

const guard = String.raw`
use strict;
use warnings;
use Fcntl qw(:flock O_CREAT O_NOFOLLOW O_RDWR);
use Encode qw(encode_utf8);
use JSON::PP qw(decode_json);
use POSIX qw(WNOHANG _exit);
use Time::HiRes qw(sleep);

open(my $owner, '<&=3') or die "owner pipe: $!";
open(my $status, '>&=4') or die "status pipe: $!";
$SIG{PIPE} = 'IGNORE';
$status->autoflush(1);
die 'guard not in its own process group' unless getpgrp() == $$;
my $path = shift @ARGV;
sysopen(my $lease, $path, O_CREAT | O_NOFOLLOW | O_RDWR, 0600) or die "process lease: $!";
unless (flock($lease, LOCK_EX | LOCK_NB)) {
    print $status "busy\n";
    exit 1;
}
print $status "locked\n" or exit 1;
# These settings reach only the server, not the guard (e.g. PERL5OPT or LD_PRELOAD).
my $command = <$owner>;
exit 0 unless defined $command;
my $spec = decode_json($command);

my $child = fork();
die "fork: $!" unless defined $child;
if ($child == 0) {
    $SIG{PIPE} = 'DEFAULT';
    close $lease;
    close $owner;
    close $status;
    chdir encode_utf8($spec->{cwd}) or do { warn "Cannot enter launch directory: $!\n"; _exit(127); };
    while (my ($key, $value) = each %{$spec->{env}}) { $ENV{$key} = encode_utf8($value); }
    my ($executable, @args) = map { encode_utf8($_) } @{$spec->{argv}};
    exec { $executable } $executable, @args or do {
        warn "Cannot launch server executable: $!\n";
        _exit(127);
    };
}

while (1) {
    if (waitpid($child, WNOHANG) == $child) {
        my $code = $?;
        my $signal = $code & 127;
        print $status ($signal ? "signal:$signal\n" : "exit:" . ($code >> 8) . "\n");
        last;
    }
    my $readable = '';
    vec($readable, fileno($owner), 1) = 1;
    next unless select($readable, undef, undef, 0.1) > 0;
    $SIG{TERM} = 'IGNORE';
    kill 'TERM', -$$;
    sleep 2;
    last;
}
# The lease stays held until the kernel has been asked to kill the whole group.
kill 'KILL', -$$;
_exit(1);
`

const maxLineCharacters = 16_384

function readLines(stream: Readable, line: (value: string) => void) {
  let partial = ''
  let truncated = false
  stream.setEncoding('utf8')
  const emit = () => {
    if (truncated) line(`${partial.replace(/[\uD800-\uDBFF]$/, '')}… [truncated]`)
    else line(partial.replace(/\r$/, ''))
    partial = ''
    truncated = false
  }
  stream.on('data', (chunk: string) => {
    let start = 0
    while (start < chunk.length) {
      const newline = chunk.indexOf('\n', start)
      const end = newline === -1 ? chunk.length : newline
      const keep = Math.min(maxLineCharacters - partial.length, end - start)
      partial += chunk.slice(start, start + keep)
      truncated ||= keep < end - start
      if (newline === -1) break
      emit()
      start = newline + 1
    }
  })
  stream.on('end', () => {
    if (partial) emit()
  })
}

export function launch(lease: string, log: (line: string) => void) {
  const child = spawn('perl', ['-e', guard, '--', lease], {
    detached: true, stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe'],
  })
  const { stdin, stdout, stderr } = child
  const owner = child.stdio[3] as Duplex
  const status = child.stdio[4] as Readable
  const locked = Promise.withResolvers<void>()
  const exited = new AbortController()
  const drained = Promise.withResolvers<void>()
  let inputError = false
  let launched = false
  let result: number | undefined
  let detail = 'Process supervisor exited unexpectedly'

  child.on('error', () => {
    detail = 'Could not launch process supervisor (requires Perl)'
  })
  child.once('exit', () => exited.abort())
  child.once('close', () => {
    exited.abort()
    locked.reject(new Error(detail))
    drained.resolve()
  })
  stdin.on('error', () => { inputError = true })
  owner.on('error', () => owner.destroy())
  status.on('error', () => owner.destroy())
  for (const stream of [stdout, stderr]) {
    stream.on('error', () => log('Server output pipe closed with an error'))
    readLines(stream, log)
  }
  readLines(status, line => {
    if (line === 'locked') locked.resolve()
    else if (line === 'busy') detail = 'Server process lease is held by another supervisor'
    else if (line.startsWith('exit:')) {
      result = Number(line.slice(5))
      detail = `Server exited with code ${result}`
    } else if (line.startsWith('signal:')) detail = `Server exited on signal ${line.slice(7)}`
  })

  return {
    pid: child.pid,
    locked: locked.promise,
    exited: exited.signal,
    drained: drained.promise,
    cleanExit: () => result === 0,
    detail: () => detail,
    launched: () => launched,
    go: (command: LaunchCommand) => { launched = true; owner.write(`${JSON.stringify(command)}\n`) },
    closeOwner: () => { if (owner.writable) owner.end() },
    closeStreams: () => { stdout.destroy(); stderr.destroy(); status.destroy() },
    send(command: string) {
      if (inputError || !stdin.writable || stdin.writableNeedDrain || exited.signal.aborted) {
        throw new Error('Server stdin unavailable or busy')
      }
      stdin.write(`${command}\n`)
    },
  }
}

export function leasePath(root: string, id: string) {
  return join(root, '.process-locks', id)
}
