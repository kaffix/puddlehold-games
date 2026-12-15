/* Boot: loads the HerpDerp sprite sheet, builds all static textures and the current biome, then starts the board */
import Phaser from 'phaser';
import type { Controller } from '../../game/controller';
import { buildMain, ensureBiome, preloadSprites } from '../textures';

export class BootScene extends Phaser.Scene {
  constructor() { super('boot'); }
  preload(): void { preloadSprites(this.load); }
  create(): void {
    const ctrl = this.registry.get('ctrl') as Controller;
    buildMain(this.textures);
    ensureBiome(this.textures, ctrl.state.biomeKey);
    this.scene.start('board');
  }
}
