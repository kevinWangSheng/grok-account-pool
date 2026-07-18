import fs from 'node:fs';
import path from 'node:path';

const input = path.resolve(process.argv[2] || '.local/protocol-events.jsonl');
if (!fs.existsSync(input)) {
  console.error(`protocol log not found: ${input}`);
  process.exit(1);
}

const events = fs.readFileSync(input, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line, index) => {
    try { return JSON.parse(line); }
    catch { throw new Error(`invalid JSONL at line ${index + 1}`); }
  });

const responses = new Map(events.filter(e => e.type === 'response').map(e => [e.requestId, e]));
const requests = events.filter(e => e.type === 'request');

for (const event of requests) {
  const response = responses.get(event.requestId);
  const candidates = [
    ...event.pathIdentifiers.map(x => `path:${x.name}=${x.hash}`),
    ...event.queryIdentifiers.map(x => `query:${x.name}=${x.hash}`),
    ...event.headerIdentifiers.map(x => `header:${x.name}=${x.hash}`),
    ...event.body.identifiers.map(x => `body:${x.path}=${x.hash}`),
  ];
  console.log(JSON.stringify({
    at: event.at,
    method: event.method,
    path: event.path,
    route: event.route.sessionKeyKind,
    routeHash: event.route.sessionKeyHash,
    account: event.route.accountHash,
    status: response?.status ?? null,
    outcome: response?.outcome ?? 'missing-response-event',
    durationMs: response?.durationMs ?? null,
    response: response?.response ?? null,
    candidates,
  }));
}

console.error(`reported ${requests.length} requests from ${input}`);
