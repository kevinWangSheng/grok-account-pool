import fs from 'node:fs';

import { Phase2Store } from '../src/storage/store.mjs';

const dataDir = process.argv[2];
const checkpoint = Number(process.argv[3]);
const at = '2026-07-17T12:00:00.000Z';
const ids = {
  account: '00000000-0000-4000-8000-000000000201',
  client: '00000000-0000-4000-8000-000000000202',
  conversation: '00000000-0000-4000-8000-000000000203',
  turn: '00000000-0000-4000-8000-000000000204',
  request: '00000000-0000-4000-8000-000000000205',
  attempt: '00000000-0000-4000-8000-000000000206',
};
const store = await Phase2Store.open({ dataDir, now: () => new Date(at) });
const steps = [
  current => current.createAccount({ id: ids.account, upstreamIdentityHash: 'c'.repeat(64), at }),
  current => current.createConversation({ id: ids.conversation, clientId: ids.client, at }),
  current => current.bindConversation({ conversationId: ids.conversation, accountId: ids.account, at }),
  current => current.createTurn({ id: ids.turn, conversationId: ids.conversation, operation: 'new', at }),
  current => current.createRequest({ id: ids.request, turnId: ids.turn, routeClass: 'model', at }),
  current => current.createAttempt({ id: ids.attempt, requestId: ids.request, accountId: ids.account, ordinal: 1, at }),
];
store.transaction(current => {
  for (let index = 0; index <= checkpoint; index += 1) steps[index](current);
  fs.writeSync(1, `checkpoint:${checkpoint}\n`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
});
