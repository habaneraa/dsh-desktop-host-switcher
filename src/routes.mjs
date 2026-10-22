import { redact } from './urls.mjs';

export const API = 'dsh-desktop-host-switcher';
export function registerRoutes(connection, launcher) {
  const actions = {
    status: async () => { await launcher.initialized; return launcher.snapshot(); },
    distros: () => launcher.distros(),
    configure: payload => launcher.configure(payload),
    installation: payload => launcher.installation(payload),
    start: async () => {
      if (launcher.snapshot().supported === false) throw new Error('此插件仅在 Windows DSH Desktop 启动 WSL Host。');
      // 传播立即拒绝（如正在保存/停止），但不等待整个 WSL 启动过程。
      await Promise.race([launcher.start(), Promise.resolve()]);
      return launcher.snapshot();
    },
    open: () => launcher.open(),
    stop: () => launcher.stop(),
  };
  const remove = Object.entries(actions).map(([endpoint, action]) => connection.fetch.register({
    path: `/api/${API}/${endpoint}`, methods: ['POST'], requestBody: 'buffered',
    async fetch(request) {
      let rpcId = 'invalid-request';
      try {
        if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') throw new Error('请求需要 application/json。');
        const body = await request.text();
        if (Buffer.byteLength(body) > 8192) throw new Error('请求内容超过上限。');
        let envelope;
        try { envelope = JSON.parse(body); } catch { throw new Error('请求 JSON 无效。'); }
        if (envelope?.type !== 'client-request' || typeof envelope.rpcId !== 'string' || envelope.rpcId.length > 200 ||
            envelope.method !== `${API}/${endpoint}` || !envelope.payload || typeof envelope.payload !== 'object' || Array.isArray(envelope.payload)) {
          throw new Error('请求格式无效。');
        }
        rpcId = envelope.rpcId;
        const value = await action(envelope.payload);
        return Response.json({ type: 'server-response', rpcId, result: { ok: true, value } });
      } catch (error) {
        return Response.json({ type: 'server-response', rpcId,
          result: { ok: false, error: { code: 'HOST_SWITCHER_ERROR', message: redact(error.message), details: {} } } });
      }
    },
  }));
  return async () => { for (const release of remove.reverse()) await release(); };
}
