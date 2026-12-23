/*
 * One-time seller notice for the Marketplace Success Fee switch.
 *
 *   npx ts-node --transpile-only --project tsconfig.json -r dotenv/config \
 *     scripts/send-success-fee-notice.ts --effective=2026-12-23T21:30:00+02:00
 *   ...add --apply to send
 *
 * Dry-run is the default. Recipients are open, non-banned accounts with at
 * least one ACTIVE listing at run time; one notice per seller. The per-user
 * success_fee_change Notification is the idempotency marker, so re-running
 * after a partial failure skips sellers already sent.
 */
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { NotificationsService } from '../src/notifications/notifications.service';
import { PrismaService } from '../src/prisma/prisma.service';

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const effective = argValue('effective') ?? new Date().toISOString();
  if (Number.isNaN(new Date(effective).getTime())) {
    throw new Error('--effective must be a valid ISO date/time');
  }
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const prisma = app.get(PrismaService);
    const notifications = app.get(NotificationsService);
    const recipients = await prisma.user.findMany({
      where: {
        isBanned: false,
        accountClosedAt: null,
        email: { not: '' },
        listings: { some: { status: 'ACTIVE' } },
      },
      select: { id: true, email: true, firstName: true },
      orderBy: { createdAt: 'asc' },
    });
    const noticeKey = `success-fee-change-${effective.slice(0, 10)}`;
    let sent = 0;
    let skipped = 0;
    for (const u of recipients) {
      if (!apply) {
        const already = await prisma.notification.findFirst({
          where: { userId: u.id, type: 'success_fee_change', linkedId: noticeKey },
          select: { id: true },
        });
        if (already) skipped += 1;
        continue;
      }
      const delivered = await notifications.sellerSuccessFeeChangeNotice({
        userId: u.id,
        email: u.email,
        firstName: u.firstName,
        effectiveDateIso: effective,
      });
      if (delivered) sent += 1;
      else skipped += 1;
    }
    console.log(
      JSON.stringify(
        { mode: apply ? 'apply' : 'dry-run', effective, total: recipients.length, sent, skipped },
        null,
        2,
      ),
    );
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
