import chalk from 'chalk';
import path from 'node:path';

const RULE_ICON = {
  'missing-cache-control': '🔴',
  'volatile-before-stable': '🟡',
  'loop-history-reconstruction': '🔴',
};

const SEV_COLOR = {
  error: chalk.red,
  warning: chalk.yellow,
};

export function printReport(results) {
  const { root, scanned, findings, summary } = results;

  console.log('');
  console.log(chalk.bold.cyan('⚡ CacheScope — Anthropic Prompt Cache Audit'));
  console.log(chalk.dim(`   Root    : ${root}`));
  console.log(chalk.dim(`   Scanned : ${scanned.tsJs} JS/TS  |  ${scanned.python} Python`));
  console.log('');

  if (!findings.length) {
    console.log(chalk.green.bold('✅  No cache leaks detected.'));
    console.log('');
    return;
  }

  console.log(chalk.bold.red(`Found ${findings.length} cache leak${findings.length !== 1 ? 's' : ''}:\n`));

  for (const f of findings) {
    const icon = RULE_ICON[f.rule] ?? '⚠️';
    const col = SEV_COLOR[f.severity] ?? chalk.yellow;
    const rel = path.relative(root, f.file);

    console.log(`${icon}  ${col.bold(`[${f.rule}]`)}  ${chalk.underline(`${rel}:${f.line}`)}`);
    console.log(`   ${chalk.white(f.message)}`);
    console.log(`   ${chalk.magenta('cost')}  ${f.tokenMultiplier}`);
    console.log(`   ${chalk.green('fix')}   ${chalk.italic(f.fix)}`);
    console.log('');
  }

  console.log(chalk.bold('── Summary ──────────────────────────────'));
  for (const [rule, count] of Object.entries(summary.byRule)) {
    console.log(`  ${RULE_ICON[rule] ?? '•'}  ${rule}: ${count}`);
  }
  console.log('');
  console.log(chalk.dim('Tip: add --json report.json to save machine-readable output.'));
  console.log('');
}
