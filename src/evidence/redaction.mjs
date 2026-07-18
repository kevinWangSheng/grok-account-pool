const SECRET_CLASSES = [
  ['bearer-token', /\bbearer\s+[a-z0-9._~+\/-]{8,}/i],
  ['oauth-code', /\b(?:authorization_)?code\s*[=:]\s*["']?[a-z0-9._~+\/-]{8,}/i],
  ['refresh-token', /\brefresh[_-]?token\s*[=:]\s*["']?[a-z0-9._~+\/-]{8,}/i],
  ['cookie', /\b(?:set-)?cookie\s*:\s*[^\r\n]{4,}/i],
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i],
];

export function findSecretClasses(value) {
  const text = Buffer.isBuffer(value) ? value.toString('utf8') : String(value);
  return SECRET_CLASSES.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

export function assertNoSecrets(value, label = 'evidence') {
  const classes = findSecretClasses(value);
  if (classes.length) {
    throw new Error(`${label} contains prohibited secret classes: ${classes.join(', ')}`);
  }
}

export const secretClassNames = Object.freeze(SECRET_CLASSES.map(([name]) => name));
