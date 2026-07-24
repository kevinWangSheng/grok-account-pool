import fs from 'node:fs';
import path from 'node:path';

import { createEndpointRegistry, loadManagementContract, validateContractFoundation } from '../src/management/contract.mjs';

const contract = loadManagementContract();
const validation = validateContractFoundation(contract);
if (!validation.ok) throw new Error(`management contract is invalid:\n${validation.errors.join('\n')}`);

function typeFor(schema) {
  if (!schema) return 'unknown';
  if (schema.$ref) return schema.$ref.split('/').at(-1);
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map(value => JSON.stringify(value)).join(' | ');
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  const mapped = types.map(type => {
    if (type === 'null') return 'null';
    if (type === 'string') return 'string';
    if (type === 'integer' || type === 'number') return 'number';
    if (type === 'boolean') return 'boolean';
    if (type === 'array') return `ReadonlyArray<${typeFor(schema.items)}>`;
    if (type === 'object') {
      const required = new Set(schema.required ?? []);
      const properties = Object.entries(schema.properties ?? {}).map(([name, value]) => `${JSON.stringify(name)}${required.has(name) ? '' : '?'}: ${typeFor(value)}`).join('; ');
      return `{ ${properties}${schema.additionalProperties && typeof schema.additionalProperties === 'object' ? `${properties ? '; ' : ''}[key: string]: ${typeFor(schema.additionalProperties)}` : ''} }`;
    }
    return 'unknown';
  });
  if (mapped.length) return mapped.join(' | ');
  if (schema.properties) return typeFor({ ...schema, type: 'object' });
  return 'unknown';
}

function dereference(value) {
  if (!value?.$ref) return value;
  return value.$ref.slice(2).split('/').reduce((current, key) => current[key], contract);
}

function successSchema(operation) {
  const status = Object.keys(operation.responses).filter(key => /^2\d\d$/.test(key)).sort()[0];
  const response = dereference(operation.responses[status]);
  return response?.content?.['application/json']?.schema ?? response?.content?.['application/x-ndjson']?.schema ?? response?.content?.['application/jsonl']?.schema ?? response?.content?.['text/event-stream']?.schema ?? {};
}

function bodySchema(operation) {
  return dereference(operation.requestBody)?.content?.['application/json']?.schema ?? null;
}

const operations = createEndpointRegistry(contract).endpoints;
const operationById = new Map();
for (const [route, pathItem] of Object.entries(contract.paths)) for (const [method, operation] of Object.entries(pathItem)) if (operations.some(row => row.operationId === operation.operationId)) operationById.set(operation.operationId, { route, method: method.toUpperCase(), operation });

const schemaTypes = Object.entries(contract.components.schemas).map(([name, schema]) => `export type ${name} = ${typeFor(schema)};`).join('\n\n');
const operationTypes = operations.map(row => {
  const { operation } = operationById.get(row.operationId);
  return `  ${JSON.stringify(row.operationId)}: { response: ${typeFor(successSchema(operation))}; body: ${bodySchema(operation) ? typeFor(bodySchema(operation)) : 'never'} };`;
}).join('\n');
const operationTable = operations.map(row => `  ${JSON.stringify(row.operationId)}: { method: ${JSON.stringify(row.method)}, route: ${JSON.stringify(row.route)} },`).join('\n');

const source = `/* Generated from contracts/management-v1.openapi.json. Do not edit. */
${schemaTypes}

export interface ManagementOperationMap {
${operationTypes}
}

export type ManagementOperationId = keyof ManagementOperationMap;
export type ManagementMutationControls = { origin?: never; requestToken: string; ifMatch: string; idempotencyKey: string; actor?: string };
export type ManagementRequestInput<K extends ManagementOperationId> = {
  path?: Readonly<Record<string, string>>;
  query?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  body?: ManagementOperationMap[K]['body'];
  signal?: AbortSignal;
} & (K extends ${operations.filter(row => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(row.method)).map(row => JSON.stringify(row.operationId)).join(' | ')} ? ManagementMutationControls : {});

const operations = {
${operationTable}
} as const;

export class ManagementApiError extends Error {
  public readonly problem: Problem;
  constructor(problem: Problem) { super(problem.title); this.name = 'ManagementApiError'; this.problem = problem; }
}

export class GeneratedManagementClient {
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;
  constructor(base = '/api/management/v1', fetchImpl: typeof fetch = fetch) { this.base = base; this.fetchImpl = fetchImpl; }

  async request<K extends ManagementOperationId>(operationId: K, input: ManagementRequestInput<K> = {} as ManagementRequestInput<K>): Promise<ManagementOperationMap[K]['response']> {
    const operation = operations[operationId];
    let route: string = operation.route;
    for (const [name, value] of Object.entries(input.path ?? {})) route = route.replace(\`{\${name}}\`, encodeURIComponent(value));
    if (/\\{[^}]+\\}/.test(route)) throw new TypeError('missing management path parameter');
    const url = new URL(\`\${this.base}\${route}\`, location.origin);
    for (const [name, value] of Object.entries(input.query ?? {})) if (value !== null && value !== undefined) url.searchParams.set(name, String(value));
    const headers = new Headers({ accept: 'application/json' });
    if ('requestToken' in input) {
      headers.set('content-type', 'application/json'); headers.set('x-management-request-token', input.requestToken);
      headers.set('if-match', input.ifMatch); headers.set('idempotency-key', input.idempotencyKey);
      if (input.actor) headers.set('x-management-actor', input.actor);
    }
    const response = await this.fetchImpl(url, { method: operation.method, headers, body: input.body === undefined ? undefined : JSON.stringify(input.body), signal: input.signal });
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    const isAttachment = response.headers.has('content-disposition');
    const isJson = contentType === 'application/json'
      || contentType.startsWith('application/json;')
      || contentType === 'application/problem+json'
      || contentType.startsWith('application/problem+json;');
    const body = isJson && !isAttachment ? await response.json() : await response.text();
    if (!response.ok) throw new ManagementApiError(body as Problem);
    return body as ManagementOperationMap[K]['response'];
  }
}
`;

const registryPath = path.resolve('contracts/management-v1.registry.json');
const clientPath = path.resolve('web/src/generated/management-client.ts');
fs.mkdirSync(path.dirname(clientPath), { recursive: true });
fs.writeFileSync(registryPath, `${JSON.stringify(createEndpointRegistry(contract), null, 2)}\n`);
fs.writeFileSync(clientPath, source);
process.stdout.write(`generated ${path.relative(process.cwd(), registryPath)} and ${path.relative(process.cwd(), clientPath)} (${operations.length} operations)\n`);
