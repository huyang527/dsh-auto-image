// Loader hook: map @deepseek-ai/schemastery into the DSH profile's node_modules
// so index.js can be imported outside the profile tree.
const PROFILE = 'file:///C:/Users/Administrator/.dsh/profiles/desktop/node_modules/'
const BARE = '@deepseek-ai/schemastery'

export async function resolve(specifier, context, next) {
  if (specifier === BARE) {
    const pkg = JSON.parse(
      (await import('node:fs')).readFileSync(
        (await import('node:url')).fileURLToPath(PROFILE + BARE + '/package.json'),
        'utf8',
      ),
    )
    const entry = pkg.main ?? 'lib/index.cjs'
    return { url: PROFILE + BARE + '/' + entry, shortCircuit: true }
  }
  return next(specifier, context)
}
