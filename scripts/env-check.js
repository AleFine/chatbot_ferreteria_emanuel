import { runEnvCheck } from './lib/env-check.js';

process.exitCode = await runEnvCheck({
  env: process.env,
  write: (line) => process.stdout.write(`${line}\n`),
});
