import fs from 'node:fs';

import { createEndpointRegistry, loadManagementContract, validateContractFoundation } from '../src/management/contract.mjs';

const contract = loadManagementContract();
const result = validateContractFoundation(contract);
if (!result.ok) throw new Error(result.errors.join('\n'));
const expected = `${JSON.stringify(createEndpointRegistry(contract), null, 2)}\n`;
const actual = fs.readFileSync('contracts/management-v1.registry.json', 'utf8');
if (actual !== expected) throw new Error('management endpoint registry drift; run npm run management:generate');
const client = fs.readFileSync('web/src/generated/management-client.ts', 'utf8');
if (!client.startsWith('/* Generated from contracts/management-v1.openapi.json. Do not edit. */')) throw new Error('generated management client is missing');
for (const endpoint of createEndpointRegistry(contract).endpoints) if (!client.includes(JSON.stringify(endpoint.operationId))) throw new Error(`generated management client missing ${endpoint.operationId}`);
process.stdout.write(`management contract valid: ${result.operations} operations, registry and client in sync\n`);
