import assert from 'node:assert/strict';
import { on } from 'node:events';
import WebSocket from 'ws';
import { blankBoard } from './kanban.mjs';
import { origin } from './server.mjs';

export async function checkRealtime(api, { http, user }) {
  const { board, path, projectPath } = await blankBoard(http);
  const column = await http.post(path + '/columns', { name: 'Inbox' });
  const url = new URL('/socket.io/?EIO=4&transport=websocket', api.base);
  url.protocol = 'ws:';
  const socket = new WebSocket(url, { origin, headers: { cookie: http.cookieHeader(url.pathname) } });
  const frames = on(socket, 'message', { signal: AbortSignal.timeout(10_000), close: ['close'] });
  async function receive(prefix) {
    while (true) {
      const { value, done } = await frames.next();
      assert.ok(!done, 'Socket closed while waiting for ' + prefix);
      const frame = value[0].toString();
      if (frame === '2') socket.send('3'); // Engine.IO ping
      if (frame.startsWith(prefix)) return frame;
    }
  }
  // Engine.IO open (0), then Socket.IO connect (40), event (42) and ack (43).
  async function boardEvent(event, ackId) {
    socket.send('42' + ackId + JSON.stringify([event, { boardId: board.id }]));
    const prefix = '43' + ackId;
    const [ack] = JSON.parse((await receive(prefix)).slice(prefix.length));
    assert.deepEqual(ack, { success: true, boardId: board.id });
  }
  try {
    await receive('0');
    socket.send('40');
    await receive('40');
    await boardEvent('board:join', 1);
    const task = await http.post(path + '/tasks', { title: 'Pushed over WebSocket', columnId: column.id });
    const frame = await receive('42["board:task:created",');
    const [, payload] = JSON.parse(frame.slice(2));
    assert.equal(payload.task.id, task.id);
    assert.equal(payload.actor.id, user.id);
    await boardEvent('board:leave', 2);
  } finally {
    await frames.return();
    socket.terminate();
  }
  await http.delete(projectPath);
}
