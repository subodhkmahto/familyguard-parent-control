// Main Server Runner for FamilyGuard
import * as http from 'http';
import { ApiRouter } from './apiRouter.ts';
import { WebSocketHub } from './websocket.ts';
import { CONFIG } from './config.ts';
import { Database } from './database.ts';

export function createServer(): http.Server {
  // Initialize Database & hydrate from Turso if configured
  Database.getDb();
  Database.hydrateFromTurso().catch(() => {});

  const server = http.createServer((req, res) => {
    ApiRouter.handle(req, res);
  });

  // Attach RFC 6455 WebSocket Hub
  const wsHub = WebSocketHub.getInstance();
  wsHub.attach(server);

  return server;
}

export function startServer(): http.Server {
  const server = createServer();
  server.listen(CONFIG.PORT, CONFIG.HOST, () => {
    console.log(`[FamilyGuard] Backend listening on http://${CONFIG.HOST}:${CONFIG.PORT}`);
    console.log(`[FamilyGuard] WebSocket Hub active on ws://${CONFIG.HOST}:${CONFIG.PORT}`);
  });
  return server;
}

if (process.argv[1] && process.argv[1].endsWith('server.ts')) {
  startServer();
}
