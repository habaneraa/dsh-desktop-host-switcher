import { HostLauncher } from './launcher.mjs';
import { registerRoutes } from './routes.mjs';

export const name = '@habaneraa/dsh-desktop-host-switcher';
export const inject = ['connection'];
export function apply(ctx, config = {}) {
  const launcher = new HostLauncher({ ...config, profileDir: ctx.get('profileContext')?.dir });
  ctx.effect(() => () => launcher.close());
  ctx.effect(() => registerRoutes(ctx.connection, launcher));
}
