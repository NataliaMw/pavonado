import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const dist = 'dist'
let html = readFileSync(join(dist, 'index.html'), 'utf8')

html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/g, (_, file) => `<style>${readFileSync(join(dist, file), 'utf8')}</style>`)

let script = ''
html = html.replace(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/g, (_, file) => {
  script = readFileSync(join(dist, file), 'utf8')
  return ''
})
html = html.replace('</body>', () => `<script type="module">${script.replaceAll('</script', '<\\/script')}</script>\n</body>`)

writeFileSync(join(dist, 'index.html'), html)
rmSync(join(dist, 'assets'), { recursive: true, force: true })
