import fs from 'node:fs';
import path from 'node:path';

function filesBelow(root, predicate) {
  const found = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) found.push(...filesBelow(full, predicate));
    else if (predicate(full)) found.push(full);
  }
  return found;
}

function requirementIds(text) {
  const found = [];
  const pattern = /M(\d{2})-R(\d{2})(?:\s*[–-]\s*(?:M\d{2}-R)?(\d{2}))?/g;
  for (const match of text.matchAll(pattern)) {
    const moduleId = match[1];
    const start = Number(match[2]);
    const end = Number(match[3] ?? match[2]);
    for (let number = start; number <= end; number += 1) {
      found.push(`M${moduleId}-R${String(number).padStart(2, '0')}`);
    }
  }
  return found;
}

export function checkPlanningCoverage(root) {
  const moduleRoot = path.join(root, 'docs/wiki/modules');
  const planFiles = filesBelow(moduleRoot, file => file.endsWith('/PLAN.md')).filter(file => {
    const status = fs.readFileSync(file, 'utf8').match(/^Status:\s*(.+)$/m)?.[1] ?? '';
    return /accepted/i.test(status);
  });
  const requirements = new Set(planFiles.flatMap(file => requirementIds(fs.readFileSync(file, 'utf8'))));
  const acceptedModules = new Set([...requirements].map(requirement => requirement.slice(0, 3)));
  const taskFiles = filesBelow(moduleRoot, file => /\/tasks\/M\d{2}-[ETV]\d{2}[^/]*\.md$/.test(file))
    .filter(file => acceptedModules.has(path.basename(file).slice(0, 3)));
  const tasks = new Map(taskFiles.map(file => [path.basename(file).match(/^(M\d{2}-[ETV]\d{2})/)?.[1], file]));
  const errors = [];
  const owned = new Set();

  for (const [taskId, file] of tasks) {
    const text = fs.readFileSync(file, 'utf8');
    const declared = requirementIds(text.match(/^Requirements:\s*(.+)$/m)?.[1] ?? '');
    for (const requirement of declared) {
      owned.add(requirement);
      if (!requirements.has(requirement)) errors.push(`${taskId}: undefined requirement ${requirement}`);
    }
    if (/-[ET]\d{2}$/.test(taskId)) {
      const verifiers = text.match(/^Verified by:\s*(.+)$/m)?.[1].match(/M\d{2}-V\d{2}/g) ?? [];
      if (!verifiers.length) errors.push(`${taskId}: missing Verified by`);
      for (const verifier of verifiers) {
        if (!tasks.has(verifier)) errors.push(`${taskId}: broken verifier ${verifier}`);
      }
    }
  }

  for (const requirement of requirements) {
    if (!owned.has(requirement)) errors.push(`${requirement}: no owning task`);
  }
  return { ok: errors.length === 0, errors: errors.sort(), requirements: requirements.size, tasks: tasks.size };
}
