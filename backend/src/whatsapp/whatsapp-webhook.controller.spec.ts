import { createHmac } from 'crypto';
import { WhatsappWebhookController } from './whatsapp-webhook.controller';

const SECRET = 'test-app-secret';
const VERIFY_TOKEN = 'test-verify-token';

function sign(body: string): string {
  return 'sha256=' + createHmac('sha256', SECRET).update(body).digest('hex');
}

function makePrisma() {
  const inbound: unknown[] = [];
  const threads: Record<string, unknown>[] = [];
  return {
    whatsappInboundMessage: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(({ data }: { data: unknown }) => {
        inbound.push(data);
        return Promise.resolve({ id: `im-${inbound.length}`, ...(data as object) });
      }),
    },
    whatsappThread: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(({ data }: { data: unknown }) => {
        const row = { id: `th-${threads.length + 1}`, ...(data as object) };
        threads.push(row);
        return Promise.resolve(row);
      }),
      update: jest.fn().mockImplementation(({ where, data }: { where: { id: string }; data: unknown }) => {
        return Promise.resolve({ id: where.id, ...(data as object) });
      }),
    },
    whatsappMessageLog: {
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({}),
    },
    whatsappCampaignMessage: {
      findUnique: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({}),
    },
    actionToken: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    transaction: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    adminAlert: {
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
    _inbound: inbound,
    _threads: threads,
  };
}

function fakeRes() {
  const res: { statusCode?: number; body?: unknown; status: jest.Mock; send: jest.Mock } = {
    status: jest.fn(),
    send: jest.fn(),
  };
  res.status.mockImplementation((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.send.mockImplementation((body: unknown) => {
    res.body = body;
    return res;
  });
  return res;
}

describe('WhatsappWebhookController', () => {
  afterEach(() => {
    delete process.env.WHATSAPP_VERIFY_TOKEN;
    delete process.env.WHATSAPP_APP_SECRET;
  });

  describe('GET webhook (handshake)', () => {
    it('echoes the challenge when the token matches and mode is subscribe', () => {
      process.env.WHATSAPP_VERIFY_TOKEN = VERIFY_TOKEN;
      const controller = new WhatsappWebhookController(makePrisma() as never);
      const res = fakeRes();
      controller.verifyWebhook('subscribe', VERIFY_TOKEN, 'CHALLENGE123', res as never);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.send).toHaveBeenCalledWith('CHALLENGE123');
    });

    it('returns 403 on a wrong token', () => {
      process.env.WHATSAPP_VERIFY_TOKEN = VERIFY_TOKEN;
      const controller = new WhatsappWebhookController(makePrisma() as never);
      const res = fakeRes();
      controller.verifyWebhook('subscribe', 'wrong-token', 'CHALLENGE123', res as never);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it('returns 403 when WHATSAPP_VERIFY_TOKEN is unset, even if a token is supplied', () => {
      delete process.env.WHATSAPP_VERIFY_TOKEN;
      const controller = new WhatsappWebhookController(makePrisma() as never);
      const res = fakeRes();
      controller.verifyWebhook('subscribe', '', 'CHALLENGE123', res as never);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it('returns 403 when mode is not subscribe', () => {
      process.env.WHATSAPP_VERIFY_TOKEN = VERIFY_TOKEN;
      const controller = new WhatsappWebhookController(makePrisma() as never);
      const res = fakeRes();
      controller.verifyWebhook('unsubscribe', VERIFY_TOKEN, 'CHALLENGE123', res as never);
      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe('POST webhook', () => {
    function fakeReq(bodyObj: unknown) {
      const raw = Buffer.from(JSON.stringify(bodyObj), 'utf8');
      return {
        headers: { 'x-hub-signature-256': sign(raw.toString('utf8')) },
        rawBody: raw,
      } as unknown as import('express').Request;
    }

    it('bad signature: returns {received:true}, writes nothing, raises the alert', async () => {
      process.env.WHATSAPP_APP_SECRET = SECRET;
      const prisma = makePrisma();
      const controller = new WhatsappWebhookController(prisma as never);
      const body = { object: 'whatsapp_business_account', entry: [] };
      const req = {
        headers: { 'x-hub-signature-256': 'sha256=wrong' },
        rawBody: Buffer.from(JSON.stringify(body), 'utf8'),
      } as unknown as import('express').Request;

      const result = await controller.receiveWebhook(req, body);

      expect(result).toEqual({ received: true });
      expect(prisma.whatsappInboundMessage.create).not.toHaveBeenCalled();
      expect(prisma.whatsappThread.create).not.toHaveBeenCalled();
      expect(prisma.adminAlert.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ type: 'WEBHOOK_SIGNATURE_INVALID', referenceId: 'whatsapp' }),
        }),
      );
    });

    it('good signature + messages[]: opens a thread and records the inbound message', async () => {
      process.env.WHATSAPP_APP_SECRET = SECRET;
      const prisma = makePrisma();
      const controller = new WhatsappWebhookController(prisma as never);
      const body = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba1',
            changes: [
              {
                field: 'messages',
                value: {
                  messages: [
                    { from: '27821234567', id: 'wamid.IN1', type: 'text', text: { body: 'hi' } },
                  ],
                },
              },
            ],
          },
        ],
      };
      const req = fakeReq(body);

      const result = await controller.receiveWebhook(req, body);

      expect(result).toEqual({ received: true });
      expect(prisma.whatsappThread.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ phone: '+27821234567' }) }),
      );
      expect(prisma.whatsappInboundMessage.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ body: 'hi', metaMessageId: 'wamid.IN1' }),
        }),
      );
      // Free text has no automated handler — it must reach the operator.
      expect(prisma.adminAlert.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'WHATSAPP_INBOUND_MESSAGE',
          referenceId: '+27821234567',
        }),
      });
    });

    it('Decline quick reply resolves the original courier sale and replies with its signed reason-picker link', async () => {
      process.env.WHATSAPP_APP_SECRET = SECRET;
      const prisma = makePrisma();
      prisma.whatsappMessageLog.findFirst = jest.fn().mockResolvedValue({
        id: 'log-sale',
        to: '+27821234567',
        templateKey: 'new_sale_seller_courier',
        vars: { acceptToken: 'safe-token' },
      });
      prisma.actionToken.findUnique = jest.fn().mockResolvedValue({
        purpose: 'TRANSACTION_ACCEPT',
        targetType: 'transaction',
        targetId: 'tx1',
        authorisedUserId: 'seller1',
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
      });
      prisma.transaction.findUnique = jest.fn().mockResolvedValue({
        sellerId: 'seller1',
        seller: { phone: '+27821234567' },
      });
      const whatsapp = { sendSessionText: jest.fn().mockResolvedValue(true) };
      const controller = new WhatsappWebhookController(
        prisma as never,
        whatsapp as never,
      );
      const body = {
        object: 'whatsapp_business_account',
        entry: [{ changes: [{ field: 'messages', value: { messages: [{
          from: '27821234567',
          id: 'wamid.DECLINE1',
          type: 'button',
          button: { text: 'Decline', payload: 'decline' },
          context: { id: 'wamid.SALE1' },
        }] } }] }],
      };

      await controller.receiveWebhook(fakeReq(body), body);

      expect(whatsapp.sendSessionText).toHaveBeenCalledWith(expect.objectContaining({
        to: '+27821234567',
        reference: 'new-sale-decline-tx1',
        text: expect.stringContaining('/a/safe-token'),
      }));
      expect(prisma.whatsappInboundMessage.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ body: 'Decline', metaMessageId: 'wamid.DECLINE1' }),
      }));
    });

    it('does not act on a Decline tap from a phone that is not the seller', async () => {
      process.env.WHATSAPP_APP_SECRET = SECRET;
      const prisma = makePrisma();
      prisma.whatsappMessageLog.findFirst = jest.fn().mockResolvedValue({
        id: 'log-sale',
        to: '+27821234567',
        templateKey: 'new_sale_seller_courier',
        vars: { acceptToken: 'safe-token' },
      });
      const whatsapp = { sendSessionText: jest.fn().mockResolvedValue(true) };
      const controller = new WhatsappWebhookController(prisma as never, whatsapp as never);
      const body = {
        object: 'whatsapp_business_account',
        entry: [{ changes: [{ field: 'messages', value: { messages: [{
          from: '27829999999',
          id: 'wamid.DECLINE2',
          type: 'button',
          button: { text: 'Decline' },
          context: { id: 'wamid.SALE1' },
        }] } }] }],
      };

      await controller.receiveWebhook(fakeReq(body), body);

      expect(prisma.actionToken.findUnique).not.toHaveBeenCalled();
      expect(whatsapp.sendSessionText).not.toHaveBeenCalled();
    });

    it('good signature + statuses[]: updates the matching WhatsappMessageLog row', async () => {
      process.env.WHATSAPP_APP_SECRET = SECRET;
      const prisma = makePrisma();
      prisma.whatsappMessageLog.findFirst = jest.fn().mockResolvedValue({ id: 'log-9' });
      const controller = new WhatsappWebhookController(prisma as never);
      const body = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba1',
            changes: [
              {
                field: 'messages',
                value: {
                  statuses: [{ id: 'wamid.OUT1', status: 'delivered', recipient_id: '27821234567' }],
                },
              },
            ],
          },
        ],
      };
      const req = fakeReq(body);

      await controller.receiveWebhook(req, body);

      expect(prisma.whatsappMessageLog.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'log-9' },
          data: expect.objectContaining({ status: 'DELIVERED' }),
        }),
      );
    });

    it('campaign status updates the per-recipient tracking row, with timestamps', async () => {
      process.env.WHATSAPP_APP_SECRET = SECRET;
      const prisma = makePrisma();
      prisma.whatsappCampaignMessage.findUnique = jest.fn().mockResolvedValue({
        id: 'camp-1',
        status: 'ACCEPTED',
        sentAt: null,
        deliveredAt: null,
        readAt: null,
      });
      const controller = new WhatsappWebhookController(prisma as never);
      const body = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba1',
            changes: [
              {
                field: 'messages',
                value: {
                  statuses: [
                    {
                      id: 'wamid.CAMPAIGN1',
                      status: 'delivered',
                      recipient_id: '27821234567',
                      timestamp: '1795824000',
                    },
                  ],
                },
              },
            ],
          },
        ],
      };
      const req = fakeReq(body);

      await controller.receiveWebhook(req, body);

      expect(prisma.whatsappCampaignMessage.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'camp-1' },
          data: expect.objectContaining({
            status: 'DELIVERED',
            deliveredAt: new Date(1795824000 * 1000),
          }),
        }),
      );
      expect(prisma.whatsappMessageLog.update).not.toHaveBeenCalled();
    });

    it('campaign status never downgrades a read message', async () => {
      process.env.WHATSAPP_APP_SECRET = SECRET;
      const prisma = makePrisma();
      prisma.whatsappCampaignMessage.findUnique = jest.fn().mockResolvedValue({
        id: 'camp-1',
        status: 'READ',
        sentAt: new Date(),
        deliveredAt: new Date(),
        readAt: new Date(),
      });
      const controller = new WhatsappWebhookController(prisma as never);
      const body = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba1',
            changes: [
              {
                field: 'messages',
                value: {
                  statuses: [
                    {
                      id: 'wamid.CAMPAIGN1',
                      status: 'sent',
                      recipient_id: '27821234567',
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await controller.receiveWebhook(fakeReq(body), body);

      expect(prisma.whatsappCampaignMessage.update).not.toHaveBeenCalled();
    });

    it('redelivery of the same metaMessageId writes nothing twice', async () => {
      process.env.WHATSAPP_APP_SECRET = SECRET;
      const prisma = makePrisma();
      // Simulate the message already recorded.
      prisma.whatsappInboundMessage.findFirst = jest.fn().mockResolvedValue({ id: 'im-existing' });
      const controller = new WhatsappWebhookController(prisma as never);
      const body = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba1',
            changes: [
              {
                field: 'messages',
                value: {
                  messages: [
                    { from: '27821234567', id: 'wamid.IN1', type: 'text', text: { body: 'hi again' } },
                  ],
                },
              },
            ],
          },
        ],
      };
      const req = fakeReq(body);

      await controller.receiveWebhook(req, body);

      expect(prisma.whatsappInboundMessage.create).not.toHaveBeenCalled();
      expect(prisma.whatsappThread.create).not.toHaveBeenCalled();
    });
  });
});
