import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SERVER_BUNDLE = fileURLToPath(new URL('../dist/server/index.js', import.meta.url))

/**
 * Builds the plugin once per run: the Strapi suites and the package test load `dist/`, as a host
 * that installed the package would. `@micelio/icons` is built too: its glyphs are not committed,
 * and the suites of the icons read them.
 *
 * The one difference from a host's `dist/` is the source map: coverage needs it inside the server
 * bundle to count what runs there on `server/src/`, and `strapi-plugin build` only writes it beside.
 */
export default function setup(): void {
  execFileSync('npm', ['run', 'build', '--silent', '--', '--sourcemap'], { stdio: 'inherit' })
  inlineSourceMap(SERVER_BUNDLE)
  execFileSync('npm', ['run', 'build', '--silent', '-w', '@micelio/icons'], { stdio: 'inherit' })
}

/** Moves the source map next to `bundle` into the comment at its end. */
function inlineSourceMap(bundle: string): void {
  const map = `${bundle}.map`
  const url = `data:application/json;base64,${readFileSync(map, 'base64')}`
  const code = readFileSync(bundle, 'utf8')
  writeFileSync(
    bundle,
    code.replace(/^\/\/# sourceMappingURL=.*\s*$/m, `//# sourceMappingURL=${url}\n`)
  )
  rmSync(map)
}
