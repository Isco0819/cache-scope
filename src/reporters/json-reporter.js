import { writeFile } from 'node:fs/promises';

export async function writeReport(results, outputPath) {
  await writeFile(outputPath, JSON.stringify(results, null, 2), 'utf-8');
}
