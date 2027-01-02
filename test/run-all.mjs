// Runs every test/*.test.mjs in its own node process, in name order, and stops at the first failure: npm test
// New test files are picked up without touching package.json.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort();
for (const f of files) {
	const r = spawnSync(process.execPath, [`${dir}${f}`], { stdio: 'inherit' });
	if (r.status !== 0) {
		console.error(`\nFAILED: test/${f}`);
		process.exit(r.status || 1);
	}
}
console.log(`\nall ${files.length} test files passed`);
