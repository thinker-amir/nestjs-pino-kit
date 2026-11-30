const test = require('node:test');
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

for (const mode of ['development', 'production']) {
  test(`logging writes to stdout and a file in ${mode}`, t => {
    const directory = mkdtempSync(join(tmpdir(), 'qanoon-logs-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const logFile = join(directory, 'nested', 'app.log');
    const script = `
      import 'reflect-metadata';
      import pino from 'pino';
      import { createLoggerParams } from './dist/index.js';
      const options = createLoggerParams().pinoHttp;
      const logger = pino(options);
      logger.debug({ req: { headers: { authorization: 'secret-token', cookie: 'secret-cookie' } } }, 'file logging check');
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: join(__dirname, '..'), encoding: 'utf8',
      env: { ...process.env, NODE_ENV: mode, LOG_FILE: logFile, LOG_LEVEL: 'debug' },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /file logging check/);
    assert.match(result.stdout, /DEBUG/);
    assert.match(result.stdout, /\u001b\[/);
    const output = readFileSync(logFile, 'utf8');
    const entry = JSON.parse(output.trim());
    assert.equal(entry.msg, 'file logging check');
    assert.equal(entry.level, 'debug');
    assert.equal(entry.req.headers.authorization, undefined);
    assert.equal(entry.req.headers.cookie, undefined);
    assert.doesNotMatch(output, /secret-token|secret-cookie/);
  });
}

test('log rotation removes old files even after restart', t => {
  const directory = mkdtempSync(join(tmpdir(), 'qanoon-rotation-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, 'app.1.log'), 'old numbered log\n');
  const script = `
    import pino from 'pino';
    const logger = pino({ transport: { pipeline: [
      { target: process.cwd() + '/dist/transports/file-level-transport.js' },
      { target: process.cwd() + '/dist/transports/rotating-file-transport.js', options: {
        file: process.env.LOG_FILE, size: '1K', maxFiles: 2, maxSize: '10K'
      } }
    ] } });
    let n = 0;
    const timer = setInterval(() => {
      logger.info({ payload: 'x'.repeat(1300), n: n++ }, 'rotation check');
      if (n === 4) clearInterval(timer);
    }, 100);
  `;
  const env = { ...process.env, LOG_FILE: join(directory, 'app.log') };
  for (let i = 0; i < 2; i++) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: join(__dirname, '..'), encoding: 'utf8', env,
    });
    assert.equal(result.status, 0, result.stderr);
  }
  const files = require('node:fs').readdirSync(directory);
  const archives = files.filter(name => /^app\.\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.\d+\.log$/.test(name));
  assert.ok(files.includes('app.log'), 'active file should keep its name');
  assert.ok(archives.length > 0 && archives.length <= 2, `unexpected files: ${files.join(', ')}`);
  assert.ok(!files.includes('app.1.log'), 'old numbered files should be included in retention');
  const records = [join(directory, 'app.log'), ...archives.map(name => join(directory, name))]
    .flatMap(file => readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
  assert.ok(records.every(entry => entry.level === 'info'));
});

test('HTTP logging assigns request IDs and removes authorization and cookies', async t => {
  process.env.NODE_ENV = 'production';
  await import('reflect-metadata');
  const { createLoggerParams } = require('../dist/index.js');
  const { default: express } = await import('express');
  const { default: pinoHttp } = await import('pino-http');
  const options = createLoggerParams().pinoHttp;
  let output = '';
  const stream = new Writable({ write(chunk, _encoding, done) { output += chunk; done(); } });
  const app = express();
  const { transport: _transport, ...streamOptions } = options;
  app.use(pinoHttp(streamOptions, stream));
  app.get('/other', (_req, res) => res.send('ok'));
  app.get('/healthz', (req, res) => res.status(req.query.fail ? 503 : 200).send('ok'));
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${base}/healthz?probe=1`);
  await health.text();
  assert.equal(output, '');
  const failure = await fetch(`${base}/healthz?fail=1`);
  await failure.text();
  assert.equal(JSON.parse(output.trim()).res.statusCode, 503);
  output = '';
  const response = await fetch(`${base}/other`, {
    headers: { authorization: 'Bearer secret-token', cookie: 'session=secret-cookie' },
  });
  await response.text();
  const entry = JSON.parse(output.trim());
  assert.match(response.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
  assert.equal(entry.req.id, response.headers.get('x-request-id'));
  assert.equal(entry.req.headers.authorization, undefined);
  assert.equal(entry.req.headers.cookie, undefined);
  assert.equal(output.includes('secret-token'), false);
  assert.equal(output.includes('secret-cookie'), false);
});

for (const moduleType of ['commonjs', 'module']) {
  test(`Nest application integrates the logger from ${moduleType}`, t => {
    const directory = mkdtempSync(join(tmpdir(), 'nest-logger-app-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const imports = moduleType === 'module' ? `
      import 'reflect-metadata';
      import { Module, Controller, Get } from '@nestjs/common';
      import { NestFactory } from '@nestjs/core';
      import { StandardLoggerModule, Logger } from './dist/index.js';
    ` : `
      require('reflect-metadata');
      const { Module, Controller, Get } = require('@nestjs/common');
      const { NestFactory } = require('@nestjs/core');
      const { StandardLoggerModule, Logger } = require('./dist/index.js');
    `;
    const script = `${imports}
      class TestController { index() { return 'ok'; } }
      Controller()(TestController);
      Get('hello')(TestController.prototype, 'index', Object.getOwnPropertyDescriptor(TestController.prototype, 'index'));
      class TestModule {}
      Module({ imports: [StandardLoggerModule.forRoot()], controllers: [TestController] })(TestModule);
      (async () => {
        const app = await NestFactory.create(TestModule, { bufferLogs: true });
        app.useLogger(app.get(Logger));
        await app.listen(0, '127.0.0.1');
        const response = await fetch('http://127.0.0.1:' + app.getHttpServer().address().port + '/hello');
        if (!response.headers.get('x-request-id') || await response.text() !== 'ok') throw new Error('request failed');
        await app.close();
      })().catch(error => { console.error(error); process.exitCode = 1; });
    `;
    const logFile = join(directory, 'app.log');
    const result = spawnSync(process.execPath, ['--input-type=' + moduleType, '-e', script], {
      cwd: join(__dirname, '..'), encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'production', LOG_FILE: logFile },
    });
    assert.equal(result.status, 0, result.stderr);
    const logs = readFileSync(logFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.ok(logs.some(entry => entry.req?.url === '/hello' && entry.level === 'info'));
  });
}
