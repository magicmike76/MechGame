import Phaser from 'phaser';
import { audio } from './audio/engine.ts';
import { music } from './audio/music.ts';
import { BootScene } from './scenes/BootScene.ts';
import { GameScene } from './scenes/GameScene.ts';
import { LobbyScene } from './scenes/LobbyScene.ts';
import { OnlineScene } from './scenes/OnlineScene.ts';
import { SettingsScene } from './scenes/SettingsScene.ts';

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#0b130d',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  render: { antialias: true },
  input: { gamepad: true }, // enabled now so controller support can be added later
  audio: { noAudio: true }, // our own sound engine (src/audio) plays everything
  scene: [BootScene, LobbyScene, OnlineScene, GameScene, SettingsScene],
});

// For automated tests and debugging in the browser console.
(window as unknown as { __audio: unknown; __music: unknown }).__audio = audio;
(window as unknown as { __music: unknown }).__music = music;

// V turns all sound off and on, anywhere (not while typing in a text box).
const toast = document.createElement('div');
toast.style.cssText =
  'position:fixed;top:14px;left:50%;transform:translateX(-50%);padding:6px 14px;border-radius:6px;background:rgba(10,16,12,0.85);color:#e8eedd;font:15px Segoe UI,Roboto,sans-serif;pointer-events:none;opacity:0;transition:opacity 0.3s;z-index:10';
document.body.appendChild(toast);
let toastTimer = 0;
window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyV' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (document.activeElement?.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const muted = audio.toggleMute();
  toast.textContent = muted ? '🔇  Sound off  (V to turn on)' : '🔊  Sound on';
  toast.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.style.opacity = '0'), 1500);
});
