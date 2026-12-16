import { ContentAccessGuard } from './content-access.guard';

function executionContext(request: Record<string, unknown>) {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as never;
}

describe('ContentAccessGuard — retired entrance gate, public content reads', () => {
  const guard = new ContentAccessGuard();

  it('allows a signed-in member', () => {
    expect(guard.canActivate(executionContext({ userId: 'user_1' }))).toBe(true);
  });

  it('allows a visitor with an old declaration cookie', () => {
    expect(
      guard.canActivate(executionContext({ catalogueDeclared: true })),
    ).toBe(true);
  });

  it('allows an anonymous visitor or crawler', () => {
    expect(guard.canActivate(executionContext({}))).toBe(true);
    expect(guard.canActivate(executionContext({ catalogueDeclared: false }))).toBe(
      true,
    );
  });

  // No user-agent, header or query-parameter branch may ever appear here:
  // a crawler gets exactly what an anonymous human gets.
});
