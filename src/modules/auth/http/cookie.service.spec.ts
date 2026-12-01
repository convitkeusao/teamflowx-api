import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { ConfigService } from '@nestjs/config';
import { ExpressAdapter } from '@nestjs/platform-express';
import type { Express } from 'express';
import { rewriteApiProxyPath } from '../../../config/api-proxy.js';
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from '../auth.constants.js';
import { CookieService } from './cookie.service.js';

test('production session cookies are host-only and clear at their original paths on both entry points', async (t) => {
  const cookies = new CookieService(new ConfigService({ NODE_ENV: 'production' }));
  const app: Express = new ExpressAdapter().getInstance();
  app.use(rewriteApiProxyPath);
  app.route('/auth/session')
    .post((_request, response) => {
      cookies.setSession(response, 'test-access', 'test-refresh');
      response.sendStatus(204);
    })
    .delete((_request, response) => {
      cookies.clearSession(response);
      response.sendStatus(204);
    });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server[Symbol.asyncDispose]());
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  for (const prefix of ['/api', '']) {
    const url = `http://127.0.0.1:${port}${prefix}/auth/session`;
    for (const method of ['POST', 'DELETE']) {
      const response = await fetch(url, { method });
      assert.equal(response.status, 204);
      const headers = response.headers.getSetCookie();
      assert.equal(headers.length, 2);
      for (const [name, path] of [
        [ACCESS_COOKIE_NAME, prefix || '/'],
        [REFRESH_COOKIE_NAME, `${prefix}/auth`],
      ]) {
        const header = headers.find((value) => value.startsWith(`${name}=`));
        assert.ok(header);
        const [cookie, ...attributes] = header.split('; ');
        assert.ok(attributes.includes('HttpOnly'));
        assert.ok(attributes.includes('Secure'));
        assert.ok(attributes.includes(`SameSite=${prefix ? 'Lax' : 'None'}`));
        assert.ok(attributes.includes(`Path=${path}`));
        assert.ok(!attributes.some((attribute) => attribute.toLowerCase().startsWith('domain=')));
        if (method === 'DELETE') assert.equal(cookie, `${name}=`);
      }
    }
  }
});
