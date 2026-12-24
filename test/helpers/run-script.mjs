import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const resorts = JSON.parse(fs.readFileSync(path.join(root, 'resorts.json'), 'utf8'));

// Runs a scraper script in its own process with mocked network access, giving
// it a path in a temporary directory as its argument.
export function runScript(t, script, { routes, env = {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skiwatch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'out');
  const log = path.join(dir, 'requests.log');
  fs.writeFileSync(log, '');
  const mock = new URL('./mock-env.mjs', import.meta.url).href;
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', mock, path.join(root, script), out], {
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, PREVIOUS_URL: '', REPORTS_URL: '', ...env, MOCK_ROUTES: JSON.stringify(routes), MOCK_LOG: log },
  });
  return { status, stdout, stderr, out, requests: fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) };
}
