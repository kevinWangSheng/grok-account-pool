import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { startActualPoolFixture } from '../src/evidence/actual-pool-fixture.mjs';

const execFileAsync = promisify(execFile);
const MiB = 1024 * 1024;
const identity = '00000000-0000-4000-8000-000000000001';
const identityHeaders = {
  'x-grok-pool-client-id': '00000000-0000-4000-8000-000000000002',
  'x-grok-pool-conversation-id': identity,
  'x-grok-pool-turn-id': '00000000-0000-4000-8000-000000000003',
  'x-grok-pool-conversation-operation': 'new',
  'x-grok-pool-client-version': '0.2.93',
};

async function rssBytes(pid) {
  const { stdout } = await execFileAsync('ps', ['-o', 'rss=', '-p', String(pid)]);
  return Number(stdout.trim()) * 1024;
}

async function descriptorCount(pid) {
  try {
    const { stdout } = await execFileAsync('lsof', ['-n', '-p', String(pid)]);
    return Math.max(0, stdout.trim().split('\n').length - 1);
  } catch { return null; }
}

async function monitorRss(pid, operation) {
  const baseline = await rssBytes(pid);
  let peak = baseline;
  let stopped = false;
  const polling = (async () => {
    while (!stopped) {
      try { peak = Math.max(peak, await rssBytes(pid)); } catch {}
      await new Promise(resolve => setTimeout(resolve, 5));
    }
  })();
  const result = await operation();
  stopped = true;
  await polling;
  peak = Math.max(peak, await rssBytes(pid));
  return { baseline, peak, growth: peak - baseline, result };
}

async function slowDigest(url, { delayMs = 2, signal } = {}) {
  const response = await fetch(url, { headers: identityHeaders, signal });
  const reader = response.body.getReader();
  const digest = crypto.createHash('sha256');
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    digest.update(value);
    if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
  }
  return { status: response.status, bytes, sha256: digest.digest('hex') };
}

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

function regressionSlope(points) {
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const numerator = points.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0);
  const denominator = points.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
  return denominator === 0 ? Infinity : numerator / denominator;
}

const chunk = Buffer.alloc(64 * 1024, 0x61);
const fixture = await startActualPoolFixture({ upstreamHandler: async ({ response, url, observation }) => {
  if (url.pathname === '/v1/responses' && url.searchParams.get('scenario') === 'stream') {
    let remaining = Number(url.searchParams.get('bytes'));
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(remaining) });
    while (remaining > 0 && !response.destroyed) {
      const current = chunk.subarray(0, Math.min(chunk.length, remaining));
      remaining -= current.length;
      if (!response.write(current)) await new Promise(resolve => response.once('drain', resolve));
    }
    response.end();
    return;
  }
  if (url.pathname === '/v1/responses' && url.searchParams.get('scenario') === 'cancel') {
    observation.responseClosedAt = null;
    response.once('close', () => { observation.responseClosedAt = performance.now(); });
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.flushHeaders();
    setTimeout(() => { if (!response.destroyed) response.end('data: [DONE]\n\n'); }, 750);
    return;
  }
  response.writeHead(404).end();
}});

try {
  const environment = {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    fixture: 'simulated',
    streamSizesMiB: [8, 32, 64],
    cancellationRuns: 100,
    warmupMiB: 1,
  };
  await slowDigest(`${fixture.origin}/v1/responses?scenario=stream&bytes=${MiB}`, { delayMs: 0 });
  await new Promise(resolve => setTimeout(resolve, 100));
  const fdBaseline = await descriptorCount(fixture.pid);
  const streams = [];
  for (const sizeMiB of environment.streamSizesMiB) {
    const bytes = sizeMiB * MiB;
    const direct = await monitorRss(fixture.pid, () => slowDigest(`${fixture.upstreamOrigin}/v1/responses?scenario=stream&bytes=${bytes}`));
    const proxy = await monitorRss(fixture.pid, () => slowDigest(`${fixture.origin}/v1/responses?scenario=stream&bytes=${bytes}`));
    streams.push({
      sizeMiB,
      direct: direct.result,
      proxy: proxy.result,
      poolControlRssGrowthBytes: direct.growth,
      poolProxyRssGrowthBytes: proxy.growth,
      attributableRssGrowthBytes: Math.max(0, proxy.growth - direct.growth),
      exactWireMatch: direct.result.status === proxy.result.status && direct.result.bytes === proxy.result.bytes && direct.result.sha256 === proxy.result.sha256,
    });
  }
  const abortTimes = new Map();
  const cancellations = Array.from({ length: environment.cancellationRuns }, async (_, index) => {
    const controller = new AbortController();
    const request = fetch(`${fixture.origin}/v1/responses?scenario=cancel&run=${index}`, {
      headers: identityHeaders, signal: controller.signal,
    }).then(response => response.text());
    await new Promise(resolve => setTimeout(resolve, 20));
    abortTimes.set(String(index), performance.now());
    controller.abort();
    try { await request; } catch {}
  });
  await Promise.all(cancellations);
  await new Promise(resolve => setTimeout(resolve, 900));
  const latencies = fixture.upstreamObservations
    .filter(item => item.path === '/v1/responses' && new URLSearchParams(item.query).get('scenario') === 'cancel' && item.responseClosedAt !== null)
    .map(item => item.responseClosedAt - abortTimes.get(new URLSearchParams(item.query).get('run')))
    .filter(value => Number.isFinite(value));
  await new Promise(resolve => setTimeout(resolve, 5_000));
  const fdAfter = await descriptorCount(fixture.pid);
  const largest = streams.at(-1);
  const slope = regressionSlope(streams.map(item => ({ x: item.proxy.bytes, y: item.attributableRssGrowthBytes })));
  const report = {
    taskId: 'M02-E05',
    environment,
    thresholds: {
      rssAboveControlBytes: 32 * MiB,
      rssSlopeBytesPerPayloadByte: 0.25,
      cancellationP99Ms: 500,
      transientHandlesAboveBaseline: 2,
    },
    streams,
    memory: { rssVersusPayloadSlope: slope, largestRssAboveControlBytes: largest.attributableRssGrowthBytes },
    cancellation: {
      observed: latencies.length,
      minMs: Math.min(...latencies),
      medianMs: percentile(latencies, 0.5),
      p95Ms: percentile(latencies, 0.95),
      p99Ms: percentile(latencies, 0.99),
      maxMs: Math.max(...latencies),
    },
    cleanup: { fdBaseline, fdAfter, delta: fdBaseline === null || fdAfter === null ? null : fdAfter - fdBaseline },
    pass: {
      wire: streams.every(item => item.exactWireMatch),
      memory: largest.attributableRssGrowthBytes <= 32 * MiB && slope <= 0.25,
      cancellation: latencies.length === 100 && percentile(latencies, 0.99) <= 500,
      cleanup: fdBaseline !== null && fdAfter !== null && fdAfter - fdBaseline <= 2,
    },
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await fixture.close();
}
