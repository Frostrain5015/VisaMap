import { HistoryRepository } from './history';
import { recommendDestinations } from '../../src/discovery';
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import type { ApiConfig } from './config';
import type { Database } from './database';
import { Authentication, matches } from './auth';
import type { AuthSession } from './auth';
import { ArchiveRepository, ArchiveConflict, InvalidArchive } from './archive';
import { PolicyRepository } from './policies';
import {
  NormalizedArchiveRepository,
  NormalizedArchiveConflict,
  InvalidNormalizedArchive,
} from './normalizedArchive';
import { parseEligibilityRequest, evaluateBatch } from './eligibility';
import { object, parseArchiveV2 } from '../../src/model/v2';

export function createApp(db: Database, config: ApiConfig) {
  const app = new Hono<{ Variables: { session: AuthSession } }>();
  const auth = new Authentication(db, config),
    archives = new ArchiveRepository(db);
  const policies = new PolicyRepository(db),
    normalized = new NormalizedArchiveRepository(db);
  const cookieName = config.production ? '__Host-visamap_session' : 'visamap_session';
  const browserCookie = config.production ? '__Host-visamap_login' : 'visamap_login';
  const options = {
    httpOnly: true,
    secure: config.production,
    sameSite: 'Lax' as const,
    path: '/',
  };
  app.use('/api/*', secureHeaders());
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('Pragma', 'no-cache');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });
  app.use(
    '/api/*',
    bodyLimit({ maxSize: 2_000_000, onError: (c) => c.json({ error: '请求内容过大' }, 413) }),
  );
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.get('/api/health/ready', async (c) => {
    const publicationId = await policies.activeId();
    return c.json({ ok: publicationId !== null, publicationId }, publicationId ? 200 : 503);
  });
  app.get('/api/v1/policies/snapshot', async (c) => {
    const snapshot = await policies.snapshot(c.req.query('publicationId'));
    const etag = `"${snapshot.publicationId}"`;
    c.header('ETag', etag);
    c.header('Cache-Control', 'public, max-age=60');
    c.header('Pragma', undefined);
    if (c.req.header('If-None-Match') === etag) return c.body(null, 304);
    return c.json(snapshot);
  });
  app.get('/api/v1/catalog/:kind', async (c) => {
    const { publicationId, bundle } = await policies.snapshot();
    const definitions = {
      'document-types': bundle.documentTypes,
      'authorization-types': bundle.authorizationTypes,
      destinations: bundle.destinations,
      sources: bundle.sources,
      'territory-sets': bundle.territorySets,
      discovery: bundle.discovery ?? [],
    };
    const kind = c.req.param('kind');
    if (!(kind in definitions)) return c.json({ error: '目录不存在' }, 404);
    return c.json({ publicationId, items: definitions[kind as keyof typeof definitions] });
  });
  // Stateless anonymous calculation never reads an account archive or persists documents.
  // Personal calculation resolves instances from the session owner's database rows.
  for (const endpoint of ['map', 'detail', 'compare', 'recommendations'])
    app.post(`/api/v1/eligibility/${endpoint}`, async (c) => {
      let input: unknown;
      try {
        input = await c.req.json<unknown>();
      } catch {
        return c.json({ error: '无效的JSON', code: 'invalid_request' }, 400);
      }
      const request = parseEligibilityRequest(input);
      if (!request) return c.json({ error: '旅行上下文格式无效', code: 'invalid_context' }, 400);
      let archive;
      if (request.mode === 'ephemeral') archive = request.archive;
      else {
        if (c.req.header('Origin') !== config.appOrigin)
          return c.json({ error: '请求来源无效' }, 403);
        const session = await auth.session(getCookie(c, cookieName));
        if (!session) return c.json({ error: '请先登录' }, 401);
        if (!matches(session.csrfToken, c.req.header('X-CSRF-Token') ?? ''))
          return c.json({ error: '请求校验失败' }, 403);
        const stored = await normalized.load(session.user.id);
        if (
          !stored.data ||
          request.documentIds.some((id) => !stored.data!.documents.some((d) => d.id === id))
        )
          return c.json({ error: '证件不可用' }, 404);
        if (stored.revision !== request.expectedRevision)
          return c.json({ error: '档案版本已变更，请重新同步', code: 'revision_conflict' }, 409);
        archive = {
          ...stored.data,
          preferences: {
            ...stored.data.preferences,
            trip: request.trip,
            includeAuthorizations: request.includeAuthorizations,
          },
        };
      }
      const response = await evaluateBatch(
        policies,
        archive,
        request.destinationIds,
        request.documentIds,
        request.purposeSelection,
      );
      if (endpoint === 'recommendations') {
        const snapshot = await policies.snapshot(response.publicationId);
        return c.json({
          publicationId: response.publicationId,
          algorithmVersion: '1.0',
          items: recommendDestinations(
            snapshot.bundle,
            archive,
            request.documentIds,
            response.results.flatMap((r) => r.paths),
            new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }),
          ),
        });
      }
      return c.json(response);
    });
  app.get('/api/auth/session', async (c) => {
    const session = await auth.session(getCookie(c, cookieName));
    return c.json(
      session
        ? { authenticated: true, configured: true, ...session }
        : { authenticated: false, configured: !!config.clientSecret },
    );
  });
  app.get('/api/auth/login', async (c) => {
    if (!config.clientSecret) return c.json({ error: 'Frost ID 客户端尚未配置' }, 503);
    const login = await auth.begin();
    setCookie(c, browserCookie, login.browserToken, { ...options, maxAge: 600 });
    return c.redirect(login.url);
  });
  app.get('/api/auth/callback', async (c) => {
    const browserToken = getCookie(c, browserCookie) ?? '';
    deleteCookie(c, browserCookie, options);
    try {
      if (c.req.query('error')) throw new Error('Authorization denied');
      const login = await auth.finish(
        c.req.query('state') ?? '',
        browserToken,
        c.req.query('code') ?? '',
      );
      await auth.logout(getCookie(c, cookieName));
      setCookie(c, cookieName, login.sessionToken, {
        ...options,
        expires: new Date(login.expiresAt * 1000),
      });
      return c.redirect(`${config.appOrigin}/#account`);
    } catch (error: unknown) {
      // No provider token, authorization code, secret, or raw claims enter logs/UI.
      const reasons = new Map([
        ['Invalid callback', 'callback_invalid'],
        ['Expired or mismatched login', 'transaction_invalid'],
        ['Token exchange failed', 'token_exchange_failed'],
        ['Missing identity token', 'id_token_missing'],
        ['Invalid identity claims', 'identity_claims_invalid'],
        ['Invalid access token binding', 'access_token_binding_invalid'],
        ['JWTClaimValidationFailed', 'jwt_claims_invalid'],
        ['JWTExpired', 'jwt_expired'],
        ['JWSSignatureVerificationFailed', 'jwt_signature_invalid'],
        ['JWKSNoMatchingKey', 'signing_key_missing'],
      ]);
      if (!(error instanceof Error && error.message === 'Authorization denied'))
        console.warn('Frost ID callback rejected', {
          reason:
            error instanceof Error
              ? (reasons.get(error.message) ?? reasons.get(error.name) ?? 'callback_failed')
              : 'callback_failed',
        });
      return c.redirect(`${config.appOrigin}/?authError=1#account`);
    }
  });
  app.use('/api/archive', async (c, next) => {
    const session = await auth.session(getCookie(c, cookieName));
    if (!session) return c.json({ error: '登录已失效，请重新登录' }, 401);
    c.set('session', session);
    await next();
  });
  app.use('/api/*', async (c, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method)) {
      if (c.req.header('Origin') !== config.appOrigin)
        return c.json({ error: '请求来源无效' }, 403);
      const session = c.get('session') ?? (await auth.session(getCookie(c, cookieName)));
      if (!session) return c.json({ error: '登录已失效，请重新登录' }, 401);
      if (!matches(session.csrfToken, c.req.header('X-CSRF-Token') ?? ''))
        return c.json({ error: '请求校验失败' }, 403);
      c.set('session', session);
    }
    await next();
  });
  app.post('/api/auth/logout', async (c) => {
    await auth.logout(getCookie(c, cookieName));
    deleteCookie(c, cookieName, options);
    return c.json({ ok: true });
  });
  app.get('/api/archive', async (c) => c.json(await archives.load(c.get('session').user.id)));
  app.put('/api/archive', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json<unknown>();
    } catch {
      return c.json({ error: '无效的 JSON' }, 400);
    }
    if (
      !body ||
      typeof body !== 'object' ||
      !('revision' in body) ||
      typeof body.revision !== 'number' ||
      !Number.isSafeInteger(body.revision) ||
      body.revision < 0 ||
      !('data' in body)
    )
      return c.json({ error: '无效的档案请求' }, 400);
    try {
      return c.json(await archives.save(c.get('session').user.id, body.revision, body.data));
    } catch (error: unknown) {
      if (error instanceof ArchiveConflict)
        return c.json({ error: '账号档案已在其他页面更新。请先导出未同步记录，再重新加载。' }, 409);
      if (error instanceof InvalidNormalizedArchive) return c.json({ error: error.message }, 400);
      if (error instanceof InvalidArchive)
        return c.json({ error: '证件、签证或提醒数据格式无效' }, 400);
      throw error;
    }
  });
  const history = new HistoryRepository(db);
  app.get('/api/v1/history', async (c) => {
    const session = await auth.session(getCookie(c, cookieName));
    if (!session) return c.json({ error: '请先登录' }, 401);
    return c.json(await history.load(session.user.id));
  });
  for (const [method, path] of [
    ['post', '/api/v1/history'],
    ['patch', '/api/v1/history/:id'],
    ['delete', '/api/v1/history/:id'],
  ] as const)
    app[method](path, async (c) => {
      let body: unknown;
      try {
        body = await c.req.json<unknown>();
      } catch {
        return c.json({ error: '无效的JSON' }, 400);
      }
      if (
        !object(body) ||
        typeof body.revision !== 'number' ||
        !Number.isSafeInteger(body.revision) ||
        body.revision < 0
      )
        return c.json({ error: '无效的档案版本' }, 400);
      try {
        const owner = c.get('session').user.id;
        return c.json(
          method === 'delete'
            ? await history.remove(owner, body.revision, c.req.param('id') ?? '')
            : await history.save(
                owner,
                body.revision,
                body.data,
                method === 'patch' ? c.req.param('id') : undefined,
              ),
        );
      } catch (error: unknown) {
        if (error instanceof NormalizedArchiveConflict)
          return c.json({ error: '档案版本冲突' }, 409);
        if (error instanceof InvalidNormalizedArchive) return c.json({ error: error.message }, 400);
        throw error;
      }
    });
  app.get('/api/v1/archive', async (c) => {
    const session = await auth.session(getCookie(c, cookieName));
    if (!session) return c.json({ error: '请先登录' }, 401);
    return c.json(await normalized.load(session.user.id));
  });
  app.put('/api/v1/archive', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json<unknown>();
    } catch {
      return c.json({ error: '无效的JSON' }, 400);
    }
    if (
      !object(body) ||
      typeof body.revision !== 'number' ||
      !Number.isSafeInteger(body.revision) ||
      body.revision < 0 ||
      !parseArchiveV2(body.data)
    )
      return c.json({ error: '档案格式无效' }, 400);
    try {
      return c.json(await normalized.save(c.get('session').user.id, body.revision, body.data));
    } catch (error: unknown) {
      if (error instanceof InvalidNormalizedArchive) return c.json({ error: error.message }, 400);
      if (error instanceof NormalizedArchiveConflict) return c.json({ error: '档案版本冲突' }, 409);
      throw error;
    }
  });
  app.onError((_error, c) => c.json({ error: '服务暂时不可用，请稍后重试' }, 500));
  app.notFound((c) => c.json({ error: '接口不存在' }, 404));
  return app;
}
