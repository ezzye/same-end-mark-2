import http from 'node:http'
import { readFile } from 'node:fs/promises'
const port = Number(process.env.LAB_PORT || 4173)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid LAB_PORT')
const server = http.createServer(async (req, res) => {
  if (req.method !== 'GET' || !['/', '/bundle.js'].includes(req.url)) { res.writeHead(404).end(); return }
  try {
    const script = req.url === '/bundle.js'
    const body = await readFile(new URL(script ? './dist/bundle.js' : './index.html', import.meta.url))
    res.writeHead(200, {'Content-Type': script ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'})
    res.end(body)
  } catch { res.writeHead(500).end('Build the local bundle first.') }
})
server.listen(port, '127.0.0.1', () => console.log(`Local laboratory: http://127.0.0.1:${port}/ (Ctrl-C to stop)`))
