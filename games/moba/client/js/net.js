// Two transports with the same interface. Singleplayer runs the shared simulation
// in the browser, multiplayer talks to the authoritative Node server.
import { Game } from '../shared/game.js';

export class OnlineConnection {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.onSnapshot = () => {};
    this.onClose = () => {};
    this.onError = () => {};
    this.pid = null;
    this.local = false;
  }

  start({ room, name, hero, difficulty, team, key }) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      let welcomed = false;
      const timeout = setTimeout(() => { if (!welcomed) { ws.close(); reject(new Error('err.connect')); } }, 8000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', room, name, hero, difficulty, team, key }));
      ws.onerror = () => { if (!welcomed) reject(new Error('err.connect')); };
      ws.onclose = () => { if (welcomed) this.onClose(); else reject(new Error('err.connect')); };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.t === 'welcome') {
          welcomed = true;
          clearTimeout(timeout);
          this.pid = msg.pid;
          resolve(msg);
        } else if (msg.t === 'error') {
          if (welcomed) this.onError(msg.key);
          else reject(new Error(msg.key));
          ws.close();
        } else if (msg.t === 's') {
          this.onSnapshot(msg);
        }
      };
    });
  }

  send(msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  setPaused() {
    return false;
  }

  stop() {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
    }
  }
}

export class LocalConnection {
  constructor() {
    this.local = true;
    this.pid = 'local';
    this.onSnapshot = () => {};
    this.onClose = () => {};
    this.paused = false;
  }

  start({ name, hero, difficulty, team, allHeroes = false }) {
    // Singleplayer skips the lobby: seven bots, the match starts at once.
    this.game = new Game({ seed: (Math.random() * 2 ** 31) | 0, difficulty, allHeroes });
    this.game.addPlayer(this.pid, name, hero, '', team);
    this.game.start();
    this.last = performance.now();
    this.snapAcc = 0;
    this.events = [];
    this.timer = setInterval(() => this.tick(), 1000 / 60);
    return Promise.resolve({ pid: this.pid, room: 'local', slot: 0, difficulty: this.game.diffKey });
  }

  tick() {
    const now = performance.now();
    const elapsed = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    if (this.paused) return;
    this.game.advance(elapsed);
    this.events.push(...this.game.drainEvents());
    this.snapAcc += elapsed;
    if (this.snapAcc >= 1 / 30) {
      this.snapAcc = 0;
      const snap = this.game.snapshot(this.pid);
      snap.ev = this.game.filterEvents(this.events, this.pid);
      this.events = [];
      this.onSnapshot(snap);
    }
  }

  send(msg) {
    if (!this.paused) this.game.handle(this.pid, msg);
  }

  setPaused(p) {
    this.paused = p;
    return true;
  }

  stop() {
    clearInterval(this.timer);
  }
}
