import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const site = new URL('../../site/', import.meta.url);
const output = new URL('../public/docs/', import.meta.url);
const options = {
  cwd: site,
  env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', OWNHOST_DOCS_TARGET: 'cloud' },
  stdio: 'inherit',
};

execFileSync('npm', ['ci', '--no-audit', '--no-fund'], options);
execFileSync('npm', ['run', 'build', '--', '--outDir', fileURLToPath(output)], options);

for (const file of ['index.html', 'install.sh', 'install-proxy.sh']) {
  if (!statSync(new URL(file, output)).size) throw new Error(`Empty docs output: ${file}`);
}
