import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServer, resolveStatic } from '../server/index.js';

test('static paths cannot escape the mounts', () => {
  assert.equal(resolveStatic('/../package.json'), null);
  assert.equal(resolveStatic('/%2e%2e/%2e%2e/etc/passwd'), null);
  assert.equal(resolveStatic('/shared/../server/index.js'), null);
  assert.ok(resolveStatic('/shared/game.js').endsWith('shared/game.js'));
  assert.ok(resolveStatic('/').endsWith('client/index.html'));
  assert.equal(resolveStatic('/%E0%A4%A'), null);
});

function client(port) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const msgs = [];
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
  return new Promise((r) => ws.on('open', () => r({ ws, msgs })));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('two players share one room and see each other', async () => {
  const srv = await createServer({ port: 0, log: () => {} });
  try {
    const a = await client(srv.port);
    const b = await client(srv.port);
    a.ws.send(JSON.stringify({ t: 'join', room: 'test', name: 'Ann', hero: 'karl' }));
    b.ws.send(JSON.stringify({ t: 'join', room: 'test', name: 'Bob', hero: 'robin' }));
    await wait(400);
    assert.equal(a.msgs[0].t, 'welcome');
    assert.equal(b.msgs[0].t, 'welcome');
    const snap = b.msgs.filter((m) => m.t === 's').at(-1);
    assert.equal(snap.h.length, 8);
    assert.deepEqual(snap.h.map((h) => h.n).filter(Boolean).sort(), ['Ann', 'Bob']);
    assert.equal(snap.ph, 'lobby');
    // A move command from A changes A's position as seen by B.
    const idA = snap.h.find((h) => h.n === 'Ann').id;
    // The two may sit on different sides, where the fog hides A from B: check A's own view.
    const snapA = a.msgs.filter((m) => m.t === 's').at(-1);
    const before = snapA.u.find((u) => u[0] === idA);
    a.ws.send(JSON.stringify({ t: 'move', x: 20, y: 130 }));
    await wait(600);
    const after = a.msgs.filter((m) => m.t === 's').at(-1).u.find((u) => u[0] === idA);
    assert.notDeepEqual(before.slice(3, 5), after.slice(3, 5));
    a.ws.close();
    b.ws.close();
  } finally {
    await srv.close();
  }
});

test('invalid room codes and garbage are rejected', async () => {
  const srv = await createServer({ port: 0, log: () => {} });
  try {
    const a = await client(srv.port);
    a.ws.send('not json');
    a.ws.send(JSON.stringify({ t: 'join', room: '../../x', name: 'E' }));
    await wait(200);
    assert.equal(a.msgs[0].key, 'err.room');
    a.ws.close();
  } finally {
    await srv.close();
  }
});

test('hostile input does not crash the server', async () => {
  const srv = await createServer({ port: 0, log: () => {} });
  try {
    const res = await fetch(`http://localhost:${srv.port}/%00`);
    assert.equal(res.status, 400);
    const big = await client(srv.port);
    big.ws.on('error', () => {});
    big.ws.send('x'.repeat(10000));
    const evil = await client(srv.port);
    evil.ws.send(JSON.stringify({ t: 'join', room: 'evil', name: 'E', hero: 'constructor', difficulty: 'constructor' }));
    await wait(200);
    assert.equal(evil.msgs[0].difficulty, 'normal');
    evil.ws.send(JSON.stringify({ t: 'cast', slot: 0, x: 1, y: 1 }));
    evil.ws.send(JSON.stringify({ t: 'buy', item: 'constructor' }));
    await wait(300);
    const snap = evil.msgs.filter((m) => m.t === 's').at(-1);
    assert.ok(snap.me && snap.me.ty);
    const ok = await fetch(`http://localhost:${srv.port}/`);
    assert.equal(ok.status, 200);
    evil.ws.close();
  } finally {
    await srv.close();
  }
});

test('heartbeat terminates a client that never answers pings', async () => {
  const srv = await createServer({ port: 0, log: () => {}, heartbeatMs: 60 });
  try {
    const ws = new WebSocket(`ws://localhost:${srv.port}/ws`, { autoPong: false });
    await new Promise((r) => ws.on('open', r));
    const closed = new Promise((r) => ws.on('close', r));
    const timeout = wait(1500).then(() => 'timeout');
    assert.notEqual(await Promise.race([closed.then(() => 'closed'), timeout]), 'timeout');
    // A well-behaved client (auto pong) stays connected over several beats.
    const ok = await client(srv.port);
    await wait(300);
    assert.equal(ok.ws.readyState, WebSocket.OPEN);
    ok.ws.close();
  } finally {
    await srv.close();
  }
});
