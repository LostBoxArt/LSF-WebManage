import { afterEach, describe, expect, it, vi } from 'vitest';

const buildNotificationService = async () => {
  vi.resetModules();

  const sendMailMock = vi.fn(async () => ({ messageId: 'message-1' }));
  const createTransportMock = vi.fn(() => ({
    sendMail: sendMailMock
  }));

  vi.doMock('fs', () => ({
    default: {
      existsSync: vi.fn(() => false),
      readFileSync: vi.fn(),
      writeFileSync: vi.fn(),
      mkdirSync: vi.fn()
    }
  }));

  vi.doMock('nodemailer', () => ({
    default: {
      createTransport: createTransportMock
    }
  }));

  vi.doMock('../../src/server/config/server.config.js', () => ({
    default: {
      logs: {
        directory: '/tmp/lsf-webmanage',
        filename: 'manage.log',
        actionsToLog: ['open_hosts', 'close_hosts', 'monitor_host', 'monitor_complete']
      },
      server: {
        baseUrl: 'http://localhost:3001'
      },
      email: {
        enabled: true,
        host: 'smtp.example.test',
        port: 25,
        from: 'webmanage@example.test',
        to: 'admins@example.test'
      },
      webhook: {
        enabled: false
      }
    }
  }));

  vi.doMock('../../src/server/utils/webhookNotifier.js', () => ({
    sendWebhookNotification: vi.fn()
  }));

  const mod = await import('../../src/server/utils/notificationService.js');

  return {
    notificationService: mod.default,
    NOTIFICATION_TYPES: mod.NOTIFICATION_TYPES,
    sendMailMock,
    createTransportMock
  };
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('notificationService email delivery', () => {
  it('sends host action notifications by email only', async () => {
    const { notificationService, NOTIFICATION_TYPES, sendMailMock, createTransportMock } =
      await buildNotificationService();

    await notificationService.sendNotification(NOTIFICATION_TYPES.ACTION, {
      action: 'open_hosts',
      host: 'node001',
      user: 'operator',
      result: 'SUCCESS - Host node001 opened by operator.',
      isError: false
    });

    expect(createTransportMock).toHaveBeenCalledWith({
      host: 'smtp.example.test',
      port: 25,
      secure: false,
      tls: {
        rejectUnauthorized: true
      },
      requireTLS: true,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000
    });
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock).toHaveBeenCalledWith(expect.objectContaining({
      from: 'webmanage@example.test',
      to: 'admins@example.test',
      subject: '[Host Management] Host(s) Opened - node001',
      text: expect.stringContaining('Action:     Host(s) Opened')
    }));
    expect(sendMailMock.mock.calls[0][0].text).toContain('By User:    Operator');
    expect(sendMailMock.mock.calls[0][0].text).toContain('  - node001');
    expect(sendMailMock.mock.calls[0][0].text).toContain('Status:     Host node001 opened by operator.');

    const stats = notificationService.getNotificationStats();
    expect(stats.byChannel).toEqual({ email: 1 });
  });
});
