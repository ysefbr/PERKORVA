import type { Express } from 'express';

/** Every route of an Express 5 app as {method, path}, walking nested routers through `rawPath`. */
export interface RouteEntry {
  method: string;
  path: string;
  /** From requirePermission / requireRole in the route's own middleware chain. */
  permissions: string[];
  roles: string[];
}

interface Handle {
  stack?: Layer[];
  permissions?: readonly string[];
  roles?: readonly string[];
}
interface Layer {
  rawPath?: string | string[];
  route?: { path: string; methods: Record<string, boolean>; stack: Layer[] };
  handle?: Handle;
}

export function listRoutes(app: Express): RouteEntry[] {
  const out: RouteEntry[] = [];
  // Router-level guards (`router.use(requireRole(…))`) apply to the routes registered after them.
  const walk = (stack: Layer[], prefix: string, inherited: { permissions: string[]; roles: string[] }) => {
    const acc = { permissions: [...inherited.permissions], roles: [...inherited.roles] };
    for (const layer of stack) {
      const raw = Array.isArray(layer.rawPath) ? layer.rawPath[0] : layer.rawPath;
      if (layer.route) {
        const permissions = [...acc.permissions, ...layer.route.stack.flatMap((l) => [...(l.handle?.permissions ?? [])])];
        const roles = [...acc.roles, ...layer.route.stack.flatMap((l) => [...(l.handle?.roles ?? [])])];
        for (const [m, on] of Object.entries(layer.route.methods)) if (on && m !== '_all') out.push({ method: m.toUpperCase(), path: join(prefix, layer.route.path), permissions, roles });
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack, typeof raw === 'string' && raw !== '/' ? join(prefix, raw) : prefix, acc);
      } else if (layer.handle?.permissions || layer.handle?.roles) {
        acc.permissions.push(...(layer.handle.permissions ?? []));
        acc.roles.push(...(layer.handle.roles ?? []));
      }
    }
  };
  walk((app as unknown as { router: { stack: Layer[] } }).router.stack, '', { permissions: [], roles: [] });
  const seen = new Set<string>();
  return out.filter((r) => (seen.has(`${r.method} ${r.path}`) ? false : (seen.add(`${r.method} ${r.path}`), true)));
}

const join = (a: string, b: string) => (a.replace(/\/$/, '') + '/' + b.replace(/^\//, '')).replace(/\/$/, '') || '/';
