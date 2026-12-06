import { recordLogLine } from './errorStore';

const PREFIX = '[Tukua]';

/**
 * Console logging. warn and error lines are also kept in the phone's error store and sent to Tukua's error logs
 * (lib/errorStore, lib/errorSync); info is not.
 */
export const log = {
  info: (scope: string, message: string, extra?: unknown) => {
    if (extra !== undefined) console.log(`${PREFIX}[${scope}] ${message}`, extra);
    else console.log(`${PREFIX}[${scope}] ${message}`);
  },
  warn: (scope: string, message: string, extra?: unknown) => {
    if (extra !== undefined) console.warn(`${PREFIX}[${scope}] ${message}`, extra);
    else console.warn(`${PREFIX}[${scope}] ${message}`);
    recordLogLine('warn', scope, message, extra);
  },
  error: (scope: string, message: string, extra?: unknown) => {
    if (extra !== undefined) console.error(`${PREFIX}[${scope}] ${message}`, extra);
    else console.error(`${PREFIX}[${scope}] ${message}`);
    recordLogLine('error', scope, message, extra);
  },
};
