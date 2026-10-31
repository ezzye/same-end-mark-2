// Temporary, loopback-only TLS termination for the cross-network browser test.
// Browser test nodes reach this through separate SSH reverse tunnels; neither
// the control endpoint nor browser debugging needs an Internet-facing port.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {X509Certificate, createHash} from 'node:crypto';

const upstreamPort = Number(process.env.PILOT_CONTROL_PORT);
const listenPort = Number(process.env.PILOT_TLS_PORT || 8443);
if (![upstreamPort, listenPort].every(p => Number.isInteger(p) && p > 0 && p < 65536)) throw new Error('Set valid PILOT_CONTROL_PORT and PILOT_TLS_PORT.');
const dir = mkdtempSync(join(tmpdir(), 'family-pilot-tls-'));
const key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem');
const created = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], {stdio: 'ignore'});
if (created.status !== 0) { rmSync(dir, {recursive:true, force:true}); throw new Error('Temporary TLS certificate generation failed.'); }
const certificate = readFileSync(cert);
const pin = createHash('sha256').update(new X509Certificate(certificate).publicKey.export({type:'spki', format:'der'})).digest('base64');
const server = https.createServer({key:readFileSync(key), cert:certificate}, (req,res) => {
  const upstream = http.request({host:'127.0.0.1', port:upstreamPort, method:req.method, path:req.url, headers:req.headers}, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
  upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(upstream);
});
server.on('upgrade', (req, socket, head) => {
  const upstream = net.connect(upstreamPort, '127.0.0.1', () => {
    upstream.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`);
    for (let i=0;i<req.rawHeaders.length;i+=2) upstream.write(`${req.rawHeaders[i]}: ${req.rawHeaders[i+1]}\r\n`);
    upstream.write('\r\n'); if (head.length) upstream.write(head); socket.pipe(upstream).pipe(socket);
  });
  upstream.on('error', () => socket.destroy()); socket.on('error', () => upstream.destroy());
});
let closed = false;
function cleanup() { if (closed) return; closed=true; server.close(); rmSync(dir, {recursive:true,force:true}); }
process.on('exit', cleanup); for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => { cleanup(); process.exit(0); });
server.listen(listenPort, '127.0.0.1', () => console.log(JSON.stringify({ready:true, listenPort, browserCertificateSpki:pin})));
