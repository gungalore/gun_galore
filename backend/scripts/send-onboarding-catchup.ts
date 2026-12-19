/*
 * One-time catch-up for existing verified customers.
 *
 *   npm run onboarding:catchup                  # dry-run: count only
 *   npm run onboarding:catchup -- --apply       # send (default limit 100)
 *   npm run onboarding:catchup -- --apply --limit=25
 *
 * Recipients: existing verified, non-closed, non-banned members who still
 * receive email. The operator explicitly approved this one-time exception to
 * the marketing-consent gate. Sellers with a ready ACTIVE listing receive the
 * listing-live variant; everyone else receives the welcome/account email.
 * welcomeEmailSentAt is claimed atomically, so reruns never repeat.
 */
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { NotificationsService } from '../src/notifications/notifications.service';

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const rawLimit = argValue('limit');
  const parsed = rawLimit === undefined ? 100 : Number(rawLimit);
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw new Error('--limit must be a positive number');
  }
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const notifications = app.get(NotificationsService);
    if (apply) {
      console.log(
        `Sending the one-time existing-customer catch-up (limit ${Math.floor(parsed)})…`,
      );
    }
    const result = await notifications.sendExistingCustomerCatchup({
      apply,
      limit: parsed,
    });
    console.log(JSON.stringify(result, null, 2));
    if (!apply) {
      console.log('Dry run only — rerun with --apply to send.');
    }
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
