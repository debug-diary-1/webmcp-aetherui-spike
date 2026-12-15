// usage: node run.mjs <chrome executable> <label>
import { createServer } from 'node:http'
import { readFile, mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const here = dirname(fileURLToPath(import.meta.url))
const [, , executablePath, label, mode] = process.argv
const TYPES = { '.html': 'text/html', '.js': 'text/javascript' }

const server = createServer(async (req, res) => {
  const file = req.url === '/' ? '/page.html' : req.url.split('?')[0]
  try {
    const body = await readFile(join(here, file))
    res.writeHead(200, { 'content-type': TYPES[file.slice(file.lastIndexOf('.'))] ?? 'text/plain' })
    res.end(body)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const url = `http://localhost:${server.address().port}/`

// Fresh throwaway profile with chrome://flags/#enable-webmcp-testing set to Enabled.
const userDataDir = await mkdtemp(join(tmpdir(), 'webmcp-spike-'))
if (mode !== '--no-flag') await writeFile(
  join(userDataDir, 'Local State'),
  JSON.stringify({ browser: { enabled_labs_experiments: ['enable-webmcp-testing@1'] } })
)

const browser = await puppeteer.launch({ executablePath, userDataDir, headless: true })
const result = { label, browserVersion: await browser.version() }
try {
  const page = await browser.newPage()
  const consoleLines = []
  page.on('console', (m) => consoleLines.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => consoleLines.push(`pageerror: ${e.message}`))
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => typeof window.runSpike === 'function')
  result.spike = await page.evaluate(() => window.runSpike())
  result.console = consoleLines
} finally {
  await browser.close()
  server.close()
}
await mkdir(join(here, 'results'), { recursive: true })
const outFile = join(here, 'results', `${label}.json`)
await writeFile(outFile, JSON.stringify(result, null, 2))
console.log(outFile)
