// Node module hook for tests that import browser modules: '/js/x.js' (how pages import each other) -> public/js/x.js.
const PUBLIC = new URL('../../public', import.meta.url).href;

export async function resolve(specifier, context, next) {
	if (specifier.startsWith('/js/')) return next(`${PUBLIC}${specifier}`, context);
	return next(specifier, context);
}
