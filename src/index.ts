import { DynamicModule, Module } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { LoggerModule, type Params } from 'nestjs-pino';

export { Logger, PinoLogger, InjectPinoLogger } from 'nestjs-pino';

export interface StandardLoggerOptions {
  /** Defaults to LOG_LEVEL, then debug. */
  level?: string;
  /** Defaults to LOG_FILE, then ./logs/app.log. */
  file?: string;
  /** Paths whose successful GET requests are omitted from automatic HTTP logs. */
  healthPaths?: string[];
  /** Additional Pino redaction paths; authorization and cookie are always removed. */
  redactPaths?: string[];
  /** Maximum file size before rotation, for example 20M. */
  rotationSize?: string;
  /** Maximum number of rotated archives, excluding the active file. */
  maxArchives?: number;
  /** Maximum aggregate size of rotated archives, for example 1900M. */
  maxArchiveSize?: string;
}

export function createLoggerParams(options: StandardLoggerOptions = {}): Params {
  const level = options.level ?? process.env.LOG_LEVEL ?? 'debug';
  const healthPaths = options.healthPaths ?? ['/healthz'];
  return {
    pinoHttp: {
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-ID', id);
        return id;
      },
      level,
      customLogLevel: (req, res, error) => {
        const health = req.method === 'GET' && healthPaths.includes((req.url ?? '').split('?')[0]);
        if (health && res.statusCode >= 200 && res.statusCode < 300 && !error && !('err' in res && res.err)) return 'silent';
        return 'info';
      },
      ...(process.env.NODE_ENV !== 'production' ? {
        customReceivedObject: (_req, _res, value) => ({ ...value, __autoHttpLog: true }),
      } : {}),
      customSuccessObject: (_req, _res, value) => ({ ...value, __autoHttpLog: true }),
      customErrorObject: (_req, _res, _error, value) => ({ ...value, __autoHttpLog: true }),
      transport: {
        targets: [
          {
            target: join(__dirname, 'transports/pretty-transport.js'), level,
            options: { colorize: true, translateTime: 'SYS:HH:MM:ss', singleLine: false, ignore: 'pid,hostname' },
          },
          {
            level,
            pipeline: [
              { target: join(__dirname, 'transports/file-level-transport.js') },
              { target: join(__dirname, 'transports/rotating-file-transport.js'), options: {
                file: options.file ?? process.env.LOG_FILE ?? './logs/app.log',
                size: options.rotationSize ?? '20M',
                maxFiles: options.maxArchives ?? 89,
                maxSize: options.maxArchiveSize ?? '1900M',
              } },
            ],
          },
        ],
      },
      redact: { paths: ['req.headers.authorization', 'req.headers.cookie', ...(options.redactPaths ?? [])], remove: true },
    },
  };
}

@Module({})
export class StandardLoggerModule {
  static forRoot(options: StandardLoggerOptions = {}): DynamicModule {
    return {
      module: StandardLoggerModule,
      imports: [LoggerModule.forRoot(createLoggerParams(options))],
      exports: [LoggerModule],
    };
  }
}
