// Watch mode for the API and the worker: `node scripts/dev.cjs dist/main.js`.
//
// Compiles with tsc, not tsx/esbuild: Nest injects every provider by its constructor
// parameter types, and only tsc emits them (design:paramtypes). Runs `tsc --watch` and,
// once its first compile is done, `node --watch` on the compiled entry, which restarts
// whenever tsc rewrites a file it loaded.
const { spawn } = require('node:child_process');
const { rmSync } = require('node:fs');
const path = require('node:path');

const entry = process.argv[2];
if (!entry) {
  console.error('Usage: node scripts/dev.cjs <compiled entry, e.g. dist/main.js>');
  process.exit(2);
}

const root = path.join(__dirname, '..');
const tscBin = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const children = new Set();
let stopping = false;

function run(args, options) {
  const child = spawn(process.execPath, args, { cwd: root, ...options });
  children.add(child);
  child.on('exit', (code, signal) => {
    children.delete(child);
    // tsc or node --watch itself ended (not the app, which node --watch keeps restarting): stop the rest.
    if (!stopping) stop(code ?? (signal ? 1 : 0));
  });
  return child;
}

function stop(code) {
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  process.exitCode = code;
}
process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));

// Start from an empty dist so files of deleted sources can't be loaded.
rmSync(path.join(root, 'dist'), { recursive: true, force: true });

const tsc = run([tscBin, '--watch', '--preserveWatchOutput', '-p', 'tsconfig.json'], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
let output = '';
tsc.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  if (output === null) return;
  output += chunk.toString();
  // tsc prints this after every compile, errors or not (it still emits on type errors).
  if (/Watching for file changes/.test(output)) {
    output = null;
    run(['--watch', '--watch-preserve-output', entry], { stdio: 'inherit' });
  }
});
