function format(level: string, message: string): string {
  return `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [worker] ${message}`;
}

export const logger = {
  info: (message: string): void => console.log(format('info', message)),
  warn: (message: string): void => console.warn(format('warn', message)),
  error: (message: string): void => console.error(format('error', message)),
};

/** The message of a thrown value, whatever was thrown. */
export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
