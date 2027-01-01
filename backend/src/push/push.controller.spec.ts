import { APP_GUARD } from '@nestjs/core';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import request from 'supertest';
import { SessionService } from '../auth/session.service';
import { PushController } from './push.controller';
import { PushService, PushPreferencesView } from './push.service';
import { UpdatePushPreferencesDto } from './dto/update-push-preferences.dto';
import { SubscribeDto } from './dto/subscribe.dto';

const view: PushPreferencesView = {
  timezone: 'Africa/Johannesburg',
  quietHoursEnabled: true,
  quietStartMinute: 1320,
  quietEndMinute: 420,
  dailyCap: 6,
  mutedCategories: [],
};

async function validationErrors<T extends object>(
  cls: new () => T,
  body: Record<string, unknown>,
): Promise<string[]> {
  const dto = plainToInstance(cls, body);
  const errors = await validate(dto as object, { whitelist: true });
  const out: string[] = [];
  for (const err of errors) {
    for (const constraint of Object.values(err.constraints ?? {})) out.push(constraint);
  }
  return out;
}

describe('UpdatePushPreferencesDto validation', () => {
  it('accepts a full or partial valid payload', async () => {
    expect(await validationErrors(UpdatePushPreferencesDto, {})).toEqual([]);
    expect(
      await validationErrors(UpdatePushPreferencesDto, {
        timezone: 'Europe/London',
      }),
    ).toEqual([]);
    expect(
      await validationErrors(UpdatePushPreferencesDto, {
        timezone: 'Africa/Johannesburg',
        quietHoursEnabled: false,
        quietStartMinute: 0,
        quietEndMinute: 1439,
        dailyCap: 0,
        mutedCategories: ['BUYER', 'ACCOUNT'],
      }),
    ).toEqual([]);
  });

  it('rejects an invalid IANA timezone', async () => {
    const errors = await validationErrors(UpdatePushPreferencesDto, {
      timezone: 'Not/AZone',
    });
    expect(errors.join(' ')).toContain('valid IANA time zone');
  });

  it('rejects quiet minute values outside 0..1439 or non-integers', async () => {
    expect(
      await validationErrors(UpdatePushPreferencesDto, { quietStartMinute: 1440 }),
    ).not.toEqual([]);
    expect(
      await validationErrors(UpdatePushPreferencesDto, { quietEndMinute: -1 }),
    ).not.toEqual([]);
    expect(
      await validationErrors(UpdatePushPreferencesDto, { quietStartMinute: 60.5 }),
    ).not.toEqual([]);
  });

  it('rejects categories outside BUYER/SELLER/ACCOUNT', async () => {
    expect(
      await validationErrors(UpdatePushPreferencesDto, {
        mutedCategories: ['BUYER', 'OTHER'],
      }),
    ).not.toEqual([]);
    expect(
      await validationErrors(UpdatePushPreferencesDto, {
        mutedCategories: 'BUYER',
      }),
    ).not.toEqual([]);
  });

  it('rejects a non-boolean quietHoursEnabled and an out-of-range dailyCap', async () => {
    expect(
      await validationErrors(UpdatePushPreferencesDto, { quietHoursEnabled: 'yes' }),
    ).not.toEqual([]);
    expect(
      await validationErrors(UpdatePushPreferencesDto, { dailyCap: 101 }),
    ).not.toEqual([]);
    expect(
      await validationErrors(UpdatePushPreferencesDto, { dailyCap: -1 }),
    ).not.toEqual([]);
  });
});

describe('SubscribeDto timezone validation', () => {
  const base = {
    endpoint: 'https://push.example/e',
    keys: { p256dh: 'p', auth: 'a' },
  };

  it('keeps timezone optional (SW resubscribe compatibility) and accepts a valid one', async () => {
    expect(await validationErrors(SubscribeDto, base)).toEqual([]);
    expect(
      await validationErrors(SubscribeDto, {
        ...base,
        timezone: 'Europe/London',
      }),
    ).toEqual([]);
  });

  it('rejects an invalid timezone', async () => {
    const errors = await validationErrors(SubscribeDto, {
      ...base,
      timezone: 'Mars/Olympus',
    });
    expect(errors.join(' ')).toContain('valid IANA time zone');
  });
});

describe('PushController', () => {
  function makeController() {
    const push = {
      getPublicKey: jest.fn().mockReturnValue('pub'),
      isReady: jest.fn().mockReturnValue(true),
      hasAnySubscription: jest.fn().mockResolvedValue(true),
      subscribe: jest.fn().mockResolvedValue({ subscribed: true }),
      unsubscribe: jest.fn().mockResolvedValue({ removed: true }),
      getPreferences: jest.fn().mockResolvedValue(view),
      updatePreferences: jest.fn().mockResolvedValue(view),
      recordClick: jest.fn().mockResolvedValue(undefined),
    };
    const controller = new PushController(push as unknown as PushService);
    return { controller, push };
  }

  it('GET /push/preferences delegates to getPreferences for the current user', async () => {
    const { controller, push } = makeController();
    await expect(controller.preferences('u1')).resolves.toEqual(view);
    expect(push.getPreferences).toHaveBeenCalledWith('u1');
  });

  it('PUT /push/preferences forwards only known preference fields', async () => {
    const { controller, push } = makeController();
    const dto = plainToInstance(UpdatePushPreferencesDto, {
      timezone: 'Europe/London',
      dailyCap: 4,
      mutedCategories: ['SELLER'],
    });
    await expect(controller.updatePreferences('u1', dto)).resolves.toEqual(view);
    expect(push.updatePreferences).toHaveBeenCalledWith('u1', {
      timezone: 'Europe/London',
      quietHoursEnabled: undefined,
      quietStartMinute: undefined,
      quietEndMinute: undefined,
      dailyCap: 4,
      mutedCategories: ['SELLER'],
    });
  });

  it('POST /push/subscribe forwards the optional timezone', async () => {
    const { controller, push } = makeController();
    const dto = plainToInstance(SubscribeDto, {
      endpoint: 'https://push.example/e',
      keys: { p256dh: 'p', auth: 'a' },
      timezone: 'Europe/London',
    });
    await controller.subscribe('u1', dto);
    expect(push.subscribe).toHaveBeenCalledWith('u1', {
      endpoint: 'https://push.example/e',
      p256dh: 'p',
      auth: 'a',
      userAgent: undefined,
      categories: undefined,
      timezone: 'Europe/London',
    });
  });

  it('POST /push/click/:token delegates token-only and resolves regardless of token', async () => {
    const { controller, push } = makeController();
    await expect(controller.click('unknown-token')).resolves.toBeUndefined();
    expect(push.recordClick).toHaveBeenCalledWith('unknown-token');
  });
});

describe('POST /push/click/:token HTTP contract', () => {
  let app: INestApplication;
  let recordClick: jest.Mock;

  beforeEach(async () => {
    recordClick = jest.fn().mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 60 }]),
      ],
      controllers: [PushController],
      providers: [
        { provide: SessionService, useValue: {} },
        {
          provide: PushService,
          useValue: {
            recordClick,
            getPublicKey: jest.fn(),
            isReady: jest.fn(),
            hasAnySubscription: jest.fn(),
            subscribe: jest.fn(),
            unsubscribe: jest.fn(),
            getPreferences: jest.fn(),
            updatePreferences: jest.fn(),
          },
        },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    if (app) await app.close();
  });

  it('is public, returns 204 for unknown tokens, and is rate-limited to 60/min', async () => {
    let lastStatus = 0;
    for (let i = 0; i < 61; i += 1) {
      const res = await request(app.getHttpServer()).post(
        `/push/click/token-${i}`,
      );
      if (i === 0) {
        expect(res.status).toBe(204);
        expect(res.text).toBe('');
      }
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
    // The rejected 61st request never reached the handler.
    expect(recordClick).toHaveBeenCalledTimes(60);
    expect(recordClick).toHaveBeenCalledWith('token-0');
  });
});
