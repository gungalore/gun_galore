import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AuthGuard } from '../auth/auth.guard';
import { SessionService } from '../auth/session.service';
import { PrismaService } from '../prisma/prisma.service';
import { PushModule } from './push.module';
import { PushService } from './push.service';
import { PushDispatchService } from './push-dispatch.service';

// Compiles PushModule the way the app does, standing in only for the GLOBAL
// providers (PrismaService + AuthModule's SessionService). PushController mounts
// AuthGuard and the module also registers the minute push-dispatch cron, so
// this catches a missing guard provider or scheduling wiring at compile/init
// time rather than as a production crash-loop.
@Global()
@Module({
  providers: [
    { provide: SessionService, useValue: {} },
    { provide: PrismaService, useValue: {} },
  ],
  exports: [SessionService, PrismaService],
})
class StubGlobalsModule {}

describe('PushModule', () => {
  it('boots its controller/providers/AuthGuard and registers the push-dispatch cron', async () => {
    const mod = await Test.createTestingModule({
      imports: [StubGlobalsModule, PushModule],
    }).compile();
    await mod.init();

    expect(mod.get(PushService)).toBeInstanceOf(PushService);
    expect(mod.get(PushDispatchService)).toBeInstanceOf(PushDispatchService);
    expect(mod.get(AuthGuard)).toBeInstanceOf(AuthGuard);

    // Scheduling wiring: ScheduleModule.forRoot() in PushModule is discovered
    // even though TasksModule is not compiled here.
    const registry = mod.get(SchedulerRegistry);
    expect(registry.getCronJob('push-dispatch')).toBeDefined();

    await mod.close();
  });
});
