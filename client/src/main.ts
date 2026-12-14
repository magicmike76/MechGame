import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene.ts';
import { GameScene } from './scenes/GameScene.ts';
import { LobbyScene } from './scenes/LobbyScene.ts';
import { OnlineScene } from './scenes/OnlineScene.ts';

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#0b130d',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  render: { antialias: true },
  input: { gamepad: true }, // enabled now so controller support can be added later
  scene: [BootScene, LobbyScene, OnlineScene, GameScene],
});
