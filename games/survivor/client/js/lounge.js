// The shared Puddlehold tunes outside the hordes: Survivor's menu and lobby play the "menu" tune
// (a bouncy jugglers' fair tune). The calm phone games pass 'calm' for their rounds and may raise
// it to the busy tune under pressure with setIntensity(1).
import { Music } from './music.js';

export class Lounge extends Music {
  constructor(ctx, out, mood = 'menu') {
    super(ctx, out, { mood });
    this.menu = mood === 'menu';
  }
  setIntensity(level) { if (!this.menu) super.setIntensity(Math.min(1, level)); }
}
