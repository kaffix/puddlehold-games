// PeerJS plumbing shared by Survivor (net.js) and Pfützenschlucker (gulp/net.js): loading the
// library, opening a peer under an id, and a timer that keeps ticking in hidden tabs.
import { testHooks } from './phone.js';

const CONNECT_TIMEOUT_MS = 12000;
export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 12);

let loading = null;
export function loadPeerJs() {
  if (window.Peer) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = resolve;
    s.onerror = () => { loading = null; reject(new Error('err.connect')); };
    document.head.appendChild(s);
  });
  return loading;
}

// ?peerhost=127.0.0.1&peerport=9000 points at a self-hosted broker (used by tests). Only on a
// local test server (testHooks): a shared link must not send players to someone else's broker.
function peerOptions() {
  const q = new URLSearchParams(location.search);
  const host = q.get('peerhost');
  if (!host || !testHooks()) return { debug: 0 };
  return {
    debug: 0, host, port: Number(q.get('peerport')) || 9000, path: q.get('peerpath') || '/',
    secure: q.get('peersecure') === '1', config: { iceServers: [] },
  };
}

export function openPeer(id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new window.Peer(id, peerOptions()) : new window.Peer(peerOptions());
    const fail = (err) => { peer.destroy(); reject(err); };
    const timer = setTimeout(() => fail(new Error('err.connect')), CONNECT_TIMEOUT_MS);
    peer.once('open', () => { clearTimeout(timer); peer.off('error'); resolve(peer); });
    peer.once('error', (e) => { clearTimeout(timer); fail(new Error(e.type === 'unavailable-id' ? 'taken' : 'err.connect')); });
  });
}

// The host ticks from a worker: browsers slow timers in hidden tabs to once a second, which
// would freeze the night for every guest while the host looks at another tab.
export function startTicker(fn, ms) {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = fn;
    return { stop: () => w.terminate() };
  } catch {
    const id = setInterval(fn, ms);
    return { stop: () => clearInterval(id) };
  }
}
