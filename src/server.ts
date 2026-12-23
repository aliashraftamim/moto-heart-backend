import { createServer } from 'node:http';
import { createApp } from './app.js';
import { attachRealtime } from './lib/realtime.js';

const port = Number(process.env.PORT ?? 4000);
const server = createServer(createApp());
attachRealtime(server);

server.listen(port, () => {
  console.log(`moto-heart-backend listening on http://localhost:${port}`);
  console.log(`WebSocket endpoint: ws://localhost:${port}/ws?token=<JWT>`);
});
