// Spades Arena — profile photo test: upload, everyone sees it, served over HTTP, can't borrow someone else's, remove.
// Real server + WebSocket clients (Node 22+).
// Run:  node tests/photo.e2e.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 19000 + Math.floor(Math.random() * 900);
const DATA_DIR = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'spades-photo-'));
const HTTP = `http://127.0.0.1:${PORT}`;

let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) failures++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const server = spawn(process.execPath, [path.join(ROOT, 'server/server.js')], {
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR, MIN_APP_VERSION: '', UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '' },
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverLog = '';
server.stdout.on('data', d => { serverLog += d; });
server.stderr.on('data', d => { serverLog += d; });

class Client {
  constructor(name) { this.name = name; this.inbox = []; this.waiters = []; }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.onopen = () => resolve();
      this.ws.onerror = reject;
      this.ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        const w = this.waiters.find(x => x.pred(m));
        if (w) { this.waiters = this.waiters.filter(x => x !== w); w.resolve(m); } else this.inbox.push(m);
      };
    });
  }
  send(t, p = {}) { this.ws.send(JSON.stringify({ t, ...p })); }
  waitFor(pred, ms = 3000) {
    const found = this.inbox.find(pred);
    if (found) { this.inbox = this.inbox.filter(x => x !== found); return Promise.resolve(found); }
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      this.waiters.push(w);
      setTimeout(() => { this.waiters = this.waiters.filter(x => x !== w); reject(new Error(`${this.name}: timeout`)); }, ms);
    });
  }
}

// A real (tiny) JPEG
const JPEG_B64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

try {
  for (let i = 0; i < 50; i++) { if (serverLog.includes('running')) break; await sleep(100); }
  const a = new Client('PhotoAnn'); const b = new Client('PhotoBob');
  await a.connect(); await b.connect();
  a.send('auth:register', { username: 'PhotoAnn', password: '1234', useCode: true, avatar: 'av_ace' });
  b.send('auth:register', { username: 'PhotoBob', password: '5678', useCode: true, avatar: 'photo:u_000000000000:x' });
  const wa = await a.waitFor(m => m.t === 'welcome');
  const wb = await b.waitFor(m => m.t === 'welcome');
  ok(wa.user.avatar === 'av_ace', 'normal avatar kept on sign-up');
  ok(wb.user.avatar === 'av_panther', 'a photo id you don’t own is refused at sign-up');

  a.send('photo:set', { data: 'data:image/png;base64,AAAA' });
  ok((await a.waitFor(m => m.t === 'photo:result')).ok === false, 'non-JPEG data refused');
  await sleep(5100); // one change every 5 seconds

  a.send('photo:set', { data: `data:image/jpeg;base64,${JPEG_B64}` });
  const res = await a.waitFor(m => m.t === 'photo:result');
  ok(res.ok && /^photo:u_[a-f0-9]{12}:[a-z0-9]+$/.test(res.ref), `photo saved → ${res.ref}`);
  ok(res.ref.split(':')[1] === wa.user.id, 'photo id belongs to the uploader');

  b.send('user:lookup', { username: 'PhotoAnn' });
  const look = await b.waitFor(m => m.t === 'user:lookup:result');
  ok(look.user && look.user.avatar === res.ref, 'other players see the photo as the avatar');

  const [, uid, ver] = res.ref.split(':');
  const r1 = await fetch(`${HTTP}/photo/${uid}?v=${ver}`);
  const buf = Buffer.from(await r1.arrayBuffer());
  ok(r1.status === 200 && r1.headers.get('content-type') === 'image/jpeg', 'photo served over HTTP as a JPEG');
  ok(buf.equals(Buffer.from(JPEG_B64, 'base64')), 'served bytes match the upload');
  ok(r1.headers.get('access-control-allow-origin') === '*', 'photo can be loaded from the app');
  ok(fs.existsSync(path.join(DATA_DIR, 'photos', `${uid}.jpg`)), 'photo stored on disk');

  b.send('profile:update', { avatar: res.ref });
  await sleep(200);
  b.send('user:lookup', { username: 'PhotoBob' });
  ok((await b.waitFor(m => m.t === 'user:lookup:result')).user.avatar === 'av_panther', 'can’t use someone else’s photo');

  a.send('profile:update', { avatar: 'av_legend' });
  await sleep(200);
  a.send('profile:update', { avatar: 'photo' });
  await sleep(200);
  b.send('user:lookup', { username: 'PhotoAnn' });
  ok((await b.waitFor(m => m.t === 'user:lookup:result')).user.avatar === res.ref, 'switching back to the photo uses the current one');

  a.send('photo:remove');
  const rem = await a.waitFor(m => m.t === 'photo:result');
  ok(rem.ok && rem.removed, 'photo removed');
  const r2 = await fetch(`${HTTP}/photo/${uid}?v=${ver}`);
  ok(r2.status === 404, 'removed photo is no longer served');
  b.send('user:lookup', { username: 'PhotoAnn' });
  ok((await b.waitFor(m => m.t === 'user:lookup:result')).user.avatar === 'av_panther', 'avatar falls back to the panther');

  const r3 = await fetch(`${HTTP}/photo/../../etc/passwd`);
  ok(r3.status === 404, 'odd photo paths are refused');
} catch (e) {
  ok(false, `error: ${e.message}`);
  console.log(serverLog);
} finally {
  server.kill();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} FAILED` : '\nAll photo tests passed');
process.exit(failures ? 1 : 0);
