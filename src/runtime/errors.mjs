export class RuntimeError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'RuntimeError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

export function safeError(error, fallbackCode = 'runtime-failure') {
  if (error instanceof RuntimeError) {
    return Object.freeze({ code: error.code, message: error.message, details: error.details });
  }
  return Object.freeze({ code: fallbackCode, message: 'runtime operation failed', details: {} });
}
