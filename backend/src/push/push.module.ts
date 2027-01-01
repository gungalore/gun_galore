import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthGuard } from '../auth/auth.guard';
import { PushService } from './push.service';
import { PushDispatchService } from './push-dispatch.service';
import { PushController } from './push.controller';

@Module({
  // ScheduleModule.forRoot() is idempotent/deduped by Nest when TasksModule
  // imports the same dynamic module; declaring it here keeps the push cron
  // self-contained so it is discovered even when PushModule is compiled on its
  // own. The minute cron lives in PushDispatchService.
  imports: [ScheduleModule.forRoot()],
  // AuthGuard is mounted on the preference / subscription routes. Provide it
  // locally (its SessionService dependency comes from the @Global AuthModule)
  // so Nest resolves the controller's @UseGuards inside its own module.
  providers: [PushService, PushDispatchService, AuthGuard],
  controllers: [PushController],
  exports: [PushService],
})
export class PushModule {}
