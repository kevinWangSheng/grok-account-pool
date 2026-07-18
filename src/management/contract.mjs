import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ManagementError } from './errors.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const managementContractPath = path.join(repositoryRoot, 'contracts', 'management-v1.openapi.json');
export const managementRegistryPath = path.join(repositoryRoot, 'contracts', 'management-v1.registry.json');

export function loadManagementContract(filePath = managementContractPath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function operations(contract) {
  const rows = [];
  for (const [route, pathItem] of Object.entries(contract.paths ?? {})) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      rows.push(Object.freeze({
        method: method.toUpperCase(), route, operationId: operation.operationId,
        backendOwners: Object.freeze([...(operation['x-backend-owner'] ?? [])]),
        m11Consumers: Object.freeze([...(operation['x-m11-consumer'] ?? [])]),
        implementationTask: operation['x-implementation-task'] ?? null,
      }));
    }
  }
  return rows.sort((left, right) => left.route.localeCompare(right.route) || left.method.localeCompare(right.method));
}

export function createEndpointRegistry(contract) {
  return Object.freeze({
    contractVersion: contract.info?.version,
    namespace: contract.servers?.[0]?.url,
    generatedFrom: 'contracts/management-v1.openapi.json',
    endpoints: Object.freeze(operations(contract)),
  });
}

function resolveReference(contract, reference) {
  if (typeof reference !== 'string' || !reference.startsWith('#/')) throw new ManagementError('schema-invalid', 'external schema references are not supported', { status: 500 });
  return reference.slice(2).split('/').reduce((value, key) => value?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], contract);
}

export function dereference(contract, value) {
  return value?.$ref ? resolveReference(contract, value.$ref) : value;
}

export function validateSchema(contract, schemaInput, value, location = '$') {
  const schema = dereference(contract, schemaInput);
  if (!schema || Object.keys(schema).length === 0) return [];
  const errors = [];
  const expectedTypes = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value === 'number' ? 'number' : typeof value;
  if (expectedTypes.length && !expectedTypes.includes(type) && !(type === 'integer' && expectedTypes.includes('number'))) return [{ path: location, code: 'type', expected: expectedTypes.join('|') }];
  if (schema.const !== undefined && value !== schema.const) errors.push({ path: location, code: 'const' });
  if (schema.enum && !schema.enum.includes(value)) errors.push({ path: location, code: 'enum' });
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push({ path: location, code: 'minLength' });
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push({ path: location, code: 'maxLength' });
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push({ path: location, code: 'pattern' });
    if (schema.format === 'date-time' && !Number.isFinite(Date.parse(value))) errors.push({ path: location, code: 'date-time' });
    if (schema.format === 'uri') { try { new URL(value); } catch { errors.push({ path: location, code: 'uri' }); } }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push({ path: location, code: 'minimum' });
    if (schema.maximum !== undefined && value > schema.maximum) errors.push({ path: location, code: 'maximum' });
  }
  if (Array.isArray(value)) {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push({ path: location, code: 'maxItems' });
    value.forEach((item, index) => errors.push(...validateSchema(contract, schema.items ?? {}, item, `${location}[${index}]`)));
  } else if (value && typeof value === 'object') {
    for (const name of schema.required ?? []) if (!(name in value)) errors.push({ path: `${location}.${name}`, code: 'required' });
    for (const [name, item] of Object.entries(value)) {
      if (schema.properties?.[name]) errors.push(...validateSchema(contract, schema.properties[name], item, `${location}.${name}`));
      else if (schema.additionalProperties === false) errors.push({ path: `${location}.${name}`, code: 'additional-property' });
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') errors.push(...validateSchema(contract, schema.additionalProperties, item, `${location}.${name}`));
    }
  }
  return errors;
}

function routePattern(route) {
  const names = [];
  const pattern = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{([^}]+)\\\}/g, (_match, name) => { names.push(name); return '([^/]+)'; });
  return { names, regex: new RegExp(`^${pattern}$`) };
}

export function matchOperation(contract, pathname, method) {
  for (const [route, pathItem] of Object.entries(contract.paths ?? {})) {
    const { names, regex } = routePattern(route);
    const match = regex.exec(pathname);
    if (!match) continue;
    const operation = pathItem[method.toLowerCase()];
    if (!operation) throw new ManagementError('method-not-allowed', 'method is not allowed for this endpoint', { details: { allowed: Object.keys(pathItem).filter(key => ['get', 'post', 'put', 'patch', 'delete'].includes(key)).map(key => key.toUpperCase()) } });
    return Object.freeze({ route, pathItem, operation, pathParameters: Object.fromEntries(names.map((name, index) => [name, decodeURIComponent(match[index + 1])])) });
  }
  return null;
}

function parameterValue(parameter, request, url, pathParameters) {
  if (parameter.in === 'path') return pathParameters[parameter.name];
  if (parameter.in === 'query') return url.searchParams.get(parameter.name) ?? undefined;
  if (parameter.in === 'header') return request.headers[parameter.name.toLowerCase()];
  return undefined;
}

function coerce(schema, value) {
  if (value === undefined) return value;
  if (schema?.type === 'integer' && /^-?\d+$/.test(value)) return Number(value);
  if (schema?.type === 'boolean' && ['true', 'false'].includes(value)) return value === 'true';
  return value;
}

export function validateOperationRequest(contract, match, request, url, body) {
  const fields = [];
  const parameters = [...(match.pathItem.parameters ?? []), ...(match.operation.parameters ?? [])].map(raw => dereference(contract, raw));
  const queryNames = new Set(parameters.filter(parameter => parameter.in === 'query').map(parameter => parameter.name));
  for (const name of new Set(url.searchParams.keys())) {
    if (!queryNames.has(name)) fields.push({ path: `query.${name}`, code: 'unexpected' });
    else if (url.searchParams.getAll(name).length > 1) fields.push({ path: `query.${name}`, code: 'duplicate' });
  }
  for (const parameter of parameters) {
    const value = parameterValue(parameter, request, url, match.pathParameters);
    if (parameter.required && value === undefined) fields.push({ path: `${parameter.in}.${parameter.name}`, code: 'required' });
    else if (value !== undefined) fields.push(...validateSchema(contract, parameter.schema, coerce(parameter.schema, value), `${parameter.in}.${parameter.name}`));
  }
  const requestBody = match.operation.requestBody && dereference(contract, match.operation.requestBody);
  if (requestBody) {
    if (body === undefined && requestBody.required) fields.push({ path: 'body', code: 'required' });
    else if (body !== undefined) fields.push(...validateSchema(contract, requestBody.content?.['application/json']?.schema, body, 'body'));
  } else if (body !== undefined) fields.push({ path: 'body', code: 'unexpected' });
  if (fields.length) throw new ManagementError('invalid-request', 'management request does not match the contract', { fields });
}

export function responseSchema(contract, operation, status, contentType = 'application/json') {
  const response = dereference(contract, operation.responses?.[String(status)] ?? operation.responses?.default);
  const content = response?.content?.[contentType] ?? response?.content?.['application/problem+json'];
  return content?.schema ?? null;
}

export function validateContractFoundation(contract) {
  const errors = [];
  if (contract.openapi !== '3.1.1') errors.push('OpenAPI version must be 3.1.1');
  if (contract.info?.version !== '1.0.0') errors.push('canonical management contract version must be 1.0.0');
  if (contract.servers?.[0]?.url !== '/api/management/v1') errors.push('management namespace mismatch');
  const ids = new Set();
  for (const row of operations(contract)) {
    if (!row.operationId || ids.has(row.operationId)) errors.push(`invalid operationId ${row.operationId}`); else ids.add(row.operationId);
    if (!row.backendOwners.length) errors.push(`${row.operationId} missing backend owner`);
    if (!row.m11Consumers.length) errors.push(`${row.operationId} missing M11 consumer`);
    const source = Object.values(contract.paths[row.route]).find(operation => operation?.operationId === row.operationId);
    if (!source?.responses?.default) errors.push(`${row.operationId} missing typed default error`);
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(row.method)) {
      const names = (source.parameters ?? []).map(parameter => dereference(contract, parameter)?.name?.toLowerCase());
      for (const required of ['x-management-request-token', 'if-match', 'idempotency-key']) if (!names.includes(required)) errors.push(`${row.operationId} missing mutation control ${required}`);
    }
  }
  for (const schema of ['Problem', 'Compatibility', 'ProtectionToken', 'EndpointRegistry', 'PageMetadata']) if (!contract.components?.schemas?.[schema]) errors.push(`missing schema ${schema}`);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors), operations: ids.size });
}
