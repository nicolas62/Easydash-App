// Runs Vitest from the canonical path of the project.
// On Windows, a working directory spelled "c:\..." (lowercase drive letter, as opened by
// VS Code) makes Vitest load itself twice and every test file fails with
// "Cannot read properties of undefined (reading 'config')". Harmless on Linux/macOS.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const cwd = fs.realpathSync.native(process.cwd());
const bin = path.join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const result = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(result.status ?? 1);
