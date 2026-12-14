import { defineConfig } from 'vite';

const GAME_SERVER = `http://127.0.0.1:${process.env.GAME_SERVER_PORT ?? 2567}`;

function gameServerProxy() {
  return {
    '/ws': { target: GAME_SERVER, ws: true },
    '/api': { target: GAME_SERVER },
  };
}

export default defineConfig({
  // Relative paths so the built game can be hosted from any folder (e.g. GitHub Pages).
  base: './',
  // Online play: the page talks to the multiplayer server (port 2567) through the same address
  // it was loaded from, so phones and other computers on the network only need this one port.
  server: { host: true, port: 5173, proxy: gameServerProxy() },
  preview: { host: true, port: 4173, proxy: gameServerProxy() },
  build: { chunkSizeWarningLimit: 2000 },
});
