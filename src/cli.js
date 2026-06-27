#!/usr/bin/env node
import { program } from 'commander';
import path from 'node:path';
import { scan } from './scanner.js';
import { printReport } from './reporters/chalk-reporter.js';
import { writeReport } from './reporters/json-reporter.js';

program
  .name('cache-scope')
  .description('Anthropic prompt cache leak detector for JS/TS/Python')
  .version('0.1.0')
  .argument('[rootPath]', 'directory to scan', '.')
  .option('--json <file>', 'write JSON report to file')
  .action(async (rootPath, opts) => {
    const abs = path.resolve(rootPath);
    process.stdout.write(`Scanning ${abs} ...\n`);

    const results = await scan(abs);
    printReport(results);

    if (opts.json) {
      const out = path.resolve(opts.json);
      await writeReport(results, out);
      process.stdout.write(`JSON report → ${out}\n`);
    }

    process.exit(results.summary.total > 0 ? 1 : 0);
  });

program.parse();
