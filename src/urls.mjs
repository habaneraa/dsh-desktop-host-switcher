export function launchUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || Number(url.port) < 1 ||
      url.pathname !== '/' || url.username || url.password || url.hash ||
      !url.searchParams.get('token') || url.searchParams.getAll('token').length !== 1 ||
      [...url.searchParams.keys()].some(key => key !== 'token')) {
    throw new Error('DSH 未返回有效的本机认证入口。');
  }
  return url.href;
}

export function redact(value) {
  return String(value).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/([?&](?:token|auth|key)=)[^\s&#"']+/gi, '$1[redacted]');
}

export function settingsOf(value = {}) {
  const result = { defaultHost: value.defaultHost === true, distro: value.distro ?? '', user: value.user ?? '', command: value.command ?? 'dsh' };
  for (const key of ['distro', 'user', 'command']) {
    const input = result[key];
    if (typeof input !== 'string' || input.length > (key === 'command' ? 4096 : 200) ||
        /[\x00-\x1f\x7f]/.test(input) || input.startsWith('-') || input !== input.trim()) {
      throw new Error('发行版、用户或 DSH 启动命令无效。');
    }
  }
  if (!result.command || (!result.command.startsWith('/') && /[\/\s]/.test(result.command))) {
    throw new Error('DSH 命令应为可执行文件名或 Linux 绝对路径，不要附加参数。');
  }
  return result;
}
