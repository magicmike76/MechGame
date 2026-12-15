// `npm run dev`: starts the multiplayer server and the game's dev server together.
// Ctrl+C stops both. Both run straight from Node (no shell), so this works the same on Windows.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// The server runs its TypeScript directly, which needs Node 22.6 or newer.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 6)) {
  console.error(`\n  Mike's Mech Madness needs Node.js 22 or newer; this is Node ${process.versions.node}.`);
  console.error('  Install the current "LTS" version from https://nodejs.org, open a new terminal, and run npm run dev again.\n');
  process.exit(1);
}

// After pulling new code, new packages may be needed (the online server added some).
const missing = ['ws', 'vite', 'phaser'].filter((pkg) => !existsSync(join(root, 'node_modules', pkg, 'package.json')));
if (missing.length > 0) {
  console.error(`\n  Some packages aren't installed yet (${missing.join(', ')}). Run this first, then npm run dev again:\n\n    npm install\n`);
  process.exit(1);
}

const children = [
  {
    name: 'game server',
    proc: spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--watch', 'src/main.ts'], {
      cwd: join(root, 'server'),
      stdio: 'inherit',
    }),
  },
  {
    name: 'game page (Vite)',
    proc: spawn(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js')], { cwd: join(root, 'client'), stdio: 'inherit' }),
  },
];

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const { proc } of children) if (proc.exitCode === null) proc.kill();
  setTimeout(() => process.exit(code), 300);
}
for (const { name, proc } of children) {
  proc.on('error', (err) => {
    console.error(`\n  Could not start the ${name}: ${err.message}\n`);
    stop(1);
  });
  proc.on('exit', (code) => {
    if (stopping) return;
    console.error(`\n  The ${name} stopped (exit code ${code}). See the messages above. Stopping everything.\n`);
    stop(code ?? 1);
  });
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
