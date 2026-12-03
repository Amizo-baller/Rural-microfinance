import { createHash } from 'crypto';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma.service';
import { JwtService } from '@nestjs/jwt';
import { NotificationsService } from '../notifications/notifications.service';

jest.mock('@nestjs/jwt', () => ({ JwtService: class JwtService {} }));

describe('Production password reset email', () => {
  const keys = ['NODE_ENV', 'PASSWORD_RESET_PROVIDER', 'RESEND_API_KEY', 'PASSWORD_RESET_FROM', 'PASSWORD_RESET_WEBHOOK_URL'];
  let saved: Record<string, string | undefined>;
  let fetchMock: jest.SpyInstance;
  const account = { id: 'member-1', email: 'member@example.com', phone: null };
  const prisma = {
    user: { findFirst: jest.fn() },
    authToken: { create: jest.fn(), update: jest.fn() },
  };
  let service: AuthService;

  beforeEach(() => {
    saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    keys.forEach(key => delete process.env[key]);
    Object.assign(process.env, {
      NODE_ENV: 'production', PASSWORD_RESET_PROVIDER: 'resend',
      RESEND_API_KEY: 'test-key-not-real', PASSWORD_RESET_FROM: 'Microfinance <reset@example.com>',
    });
    jest.clearAllMocks();
    prisma.user.findFirst.mockResolvedValue(account);
    prisma.authToken.create.mockResolvedValue({ id: 'reset-1' });
    fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ id: 'email-1' }), { status: 200 }));
    service = new AuthService(prisma as unknown as PrismaService, {} as JwtService, {} as NotificationsService);
  });
  afterEach(() => {
    fetchMock.mockRestore();
    keys.forEach(key => { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; });
  });

  it('emails the registered recipient a usable code, stores only its digest, and never returns it', async () => {
    const result = await service.forgot({ identifier: account.email });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    const body = JSON.parse(options.body);
    expect(body.to).toEqual([account.email]);
    const code = body.text.match(/\b[a-f0-9]{64}\b/)[0];
    const record = prisma.authToken.create.mock.calls[0][0].data;
    expect(record.tokenHash).toBe(createHash('sha256').update(code).digest('hex'));
    expect(record.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(options.redirect).toBe('error');
    expect(options.signal).toBeDefined();
    expect(result).not.toHaveProperty('resetToken');
    expect(JSON.stringify(result)).not.toContain(code);
    expect(prisma.authToken.update).not.toHaveBeenCalled();
  });

  it.each(['missing-key', 'missing-sender', 'rejected', 'network', 'missing-email', 'malformed-success'])('revokes the reset token when delivery fails: %s', async failure => {
    if (failure === 'missing-key') delete process.env.RESEND_API_KEY;
    if (failure === 'missing-sender') delete process.env.PASSWORD_RESET_FROM;
    if (failure === 'missing-email') prisma.user.findFirst.mockResolvedValue({ ...account, email: null });
    if (failure === 'rejected') fetchMock.mockResolvedValue(new Response('private provider error', { status: 403 }));
    if (failure === 'network') fetchMock.mockRejectedValue(new Error('private provider error'));
    if (failure === 'malformed-success') fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    await expect(service.forgot({ identifier: account.email })).rejects.toThrow(/Password reset delivery|registered email/);
    expect(prisma.authToken.update).toHaveBeenCalledWith({ where: { id: 'reset-1' }, data: { revokedAt: expect.any(Date) } });
    if (failure.startsWith('missing')) expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not send email or generate a token for an unknown account', async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(service.forgot({ identifier: 'unknown@example.com' })).resolves.not.toHaveProperty('resetToken');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prisma.authToken.create).not.toHaveBeenCalled();
  });
});
