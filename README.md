# NestJS Pino Kit

A reusable logging module for Node.js 24+ and NestJS 12.

## Installation

```sh
npm install nestjs-pino-kit
# or
pnpm add nestjs-pino-kit
```

NestJS 12, `reflect-metadata` and `rxjs` are peer dependencies.

## Build from source

```sh
cd /path/to/nestjs-pino-kit
npm install
npm test
npm pack
```

Install the generated `.tgz` in a NestJS project using its actual path:

```sh
npm install /path/to/nestjs-pino-kit-0.1.1.tgz
```

## Connect to NestJS

```ts
// app.module.ts
import { Module } from '@nestjs/common';
import { StandardLoggerModule } from 'nestjs-pino-kit';

@Module({
  imports: [StandardLoggerModule.forRoot()],
})
export class AppModule {}
```

```ts
// main.ts
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino-kit';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  await app.listen(3000);
}
void bootstrap();
```

Use `PinoLogger` or `InjectPinoLogger` from this package when structured application logs are needed. Import `StandardLoggerModule` only once, at the application root. Other module imports, configuration and shutdown hooks remain the consuming application's responsibility.

## Configuration

`StandardLoggerModule.forRoot()` accepts the following optional values. Explicit options take precedence over environment variables.

| Option | Default | Description |
| --- | --- | --- |
| `level` | `LOG_LEVEL` or `debug` | Minimum Pino log level. |
| `file` | `LOG_FILE` or `./logs/app.log` | Active JSON-lines file. |
| `healthPaths` | `['/healthz']` | Successful GET requests omitted from automatic HTTP logs. Use `[]` to disable this behavior. |
| `redactPaths` | `[]` | Additional Pino redaction paths; authorization and cookie are always removed. |
| `rotationSize` | `20M` | Rotate after a file reaches this size. |
| `maxArchives` | `89` | Maximum number of archived files. |
| `maxArchiveSize` | `1900M` | Maximum combined size of archives. |

The console is colorized in both development and production. JSON log files contain textual level names. The active file is `app.log`; archived files include a UTC timestamp and a collision-avoiding sequence. Retention is enforced during rotation, not as a strict filesystem quota: an individual write or a rotation in progress may exceed the configured size temporarily. Existing numbered log files with the same base name are included in retention at startup. Do not share one log file between independently running processes; each process needs its own path.

Each HTTP request receives a new UUID and `X-Request-ID` response header. Automatic successful health-check logs are suppressed; failed checks remain logged. `authorization` and `cookie` request headers are removed from serialized logs. This does not automatically redact secrets included in URLs, request bodies or arbitrary application fields: applications must avoid logging secrets there and configure additional redaction if needed.

For Docker, mount the log directory to a persistent host path and ensure that it is writable by the container's user. This package does not create Docker mounts or configure the host's permissions.
