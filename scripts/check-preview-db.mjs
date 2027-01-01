// Refuses to deploy a preview unless wrangler.toml points previews at a
// database other than the live one. Run by .github/workflows/deploy.yml
// before every preview deploy.
import { readFileSync } from 'node:fs';

const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');

// Split into [[table]] / [table] sections, keeping the header with each.
const sections = toml.split(/^(?=\[)/m);
const idOf = (header) => {
	const section = sections.find((s) => s.trim().startsWith(header));
	const match = section && section.match(/^\s*database_id\s*=\s*"([^"]+)"/m);
	return match ? match[1] : null;
};

const live = idOf('[[d1_databases]]');
const preview = idOf('[[env.preview.d1_databases]]');

if (!live) {
	console.error('wrangler.toml has no top-level [[d1_databases]] binding.');
	process.exit(1);
}
if (!preview) {
	console.error('wrangler.toml has no [[env.preview.d1_databases]] binding, so a preview would use the live database. Not deploying.');
	process.exit(1);
}
if (preview === live) {
	console.error('The preview database binding is the live database. Not deploying.');
	process.exit(1);
}
console.log(`Previews use database ${preview}; live is ${live}.`);
