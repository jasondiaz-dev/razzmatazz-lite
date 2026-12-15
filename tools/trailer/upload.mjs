// Receives captured frames from src/dev/capture.ts (POST /<name>) and writes them into the folder given.
import http from 'node:http'; import fs from 'node:fs';
const out = process.argv[2];
http.createServer((q, r) => {
  r.setHeader('Access-Control-Allow-Origin', '*'); r.setHeader('Access-Control-Allow-Headers', '*');
  if (q.method !== 'POST') { r.end('ok'); return; }
  const name = (q.url || '/clip').slice(1).replace(/[^a-z0-9._-]/gi, '') || 'clip.mp4';
  const ws = fs.createWriteStream(out + '/' + name); q.pipe(ws);
  ws.on('finish', () => { r.end('saved ' + name); console.log('saved', name, fs.statSync(out + '/' + name).size); });
}).listen(5237, '127.0.0.1', () => console.log('upload server on 5237'));
