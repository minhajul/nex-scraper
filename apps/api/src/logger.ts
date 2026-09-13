function format(level: string, message: string): string {
  return `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [worker] ${message}`;
}

/** Minimal logger for the worker entrypoint (the API uses Nest's Logger). */
export const logger = {
  info: (message: string): void => console.log(format('info', message)),
  warn: (message: string): void => console.warn(format('warn', message)),
  error: (message: string): void => console.error(format('error', message)),
};
