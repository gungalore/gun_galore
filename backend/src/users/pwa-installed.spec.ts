import 'reflect-metadata';
import { AuthGuard } from '../auth/auth.guard';
import { UsersController } from './users.controller';

// POST /users/me/pwa-installed — the client reports that the site is running
// as the installed app, so the confirm-receipt ladder can choose push over a
// fallback SMS. The idempotency itself lives in UsersService.markPwaInstalled
// and is pinned in users.service.spec.ts; this file pins the ROUTE: it exists
// at the path the client calls, it is authenticated, and it stamps the CALLER
// only — never an id taken from the body.
const GUARDS_METADATA = '__guards__';

function guardsOn(handler: unknown): unknown[] {
  return (Reflect.getMetadata(GUARDS_METADATA, handler as object) ?? []) as unknown[];
}

describe('UsersController.markPwaInstalled', () => {
  function make() {
    const users = {
      markPwaInstalled: jest
        .fn()
        .mockResolvedValue({ pwaInstalledAt: new Date() }),
    };
    const controller = new UsersController(
      {} as never,
      {} as never,
      users as never,
      {} as never,
      {} as never,
    );
    return { controller, users };
  }

  it('is a POST at me/pwa-installed', () => {
    const handler = UsersController.prototype.markPwaInstalled;
    expect(Reflect.getMetadata('path', handler)).toBe('me/pwa-installed');
    // Nest's RequestMethod enum: 0 GET, 1 POST, 2 PUT, 3 DELETE, 4 PATCH.
    expect(Reflect.getMetadata('method', handler)).toBe(1);
  });

  it('requires a member session', () => {
    expect(guardsOn(UsersController.prototype.markPwaInstalled)).toContain(
      AuthGuard,
    );
  });

  it('stamps the caller, and returns the stored state', async () => {
    const { controller, users } = make();
    const res = await controller.markPwaInstalled('u1');
    expect(users.markPwaInstalled).toHaveBeenCalledTimes(1);
    expect(users.markPwaInstalled).toHaveBeenCalledWith('u1');
    expect(res).toEqual({ pwaInstalledAt: expect.any(Date) });
  });
});
