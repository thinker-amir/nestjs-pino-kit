import pretty from 'pino-pretty';

// Pino transports run in a worker, so the formatter function must live here
// rather than in the (serialized) transport options.
function createPrettyTransport(options: pretty.PrettyOptions) {
  return pretty({
    ...options,
    customPrettifiers: {
      ...options.customPrettifiers,
      level(_value, _key, entry, { labelColorized }) {
        const log = entry as Record<string, unknown>;
        if (typeof log.context !== 'string' || !log.context) {
          return labelColorized;
        }
        const context = log.context;
        delete log.context;
        return `${labelColorized}[${context}]`;
      },
    },
    messageFormat(log, messageKey, _levelLabel, { colors }) {
      const autoHttpLog = log.__autoHttpLog === true;
      delete log.__autoHttpLog;
      let requestId: unknown;
      if (!autoHttpLog && log.req && typeof log.req === 'object') {
        requestId = (log.req as Record<string, unknown>).id;
        delete log.req;
      }
      const reserved = new Set([messageKey, 'level', 'time', 'pid', 'hostname', 'context']);
      if (log.type === 'Error' && typeof log.stack === 'string') {
        reserved.add('type');
        reserved.add('stack');
      }
      const fields: string[] = [];

      for (const [key, value] of Object.entries(log)) {
        if (reserved.has(key) || (value !== null && typeof value === 'object')) {
          continue;
        }
        fields.push(`${key}=${JSON.stringify(value)}`);
        delete log[key];
      }

      const requestField = requestId == null
        ? ''
        : colors.yellow(`req.id=${JSON.stringify(requestId)}`);
      return [String(log[messageKey] ?? ''), ...fields, requestField].filter(Boolean).join(' ');
    },
  });
}

export default createPrettyTransport;
