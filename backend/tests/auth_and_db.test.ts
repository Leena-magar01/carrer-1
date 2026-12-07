import request from 'supertest';
import app from '../src/app';
import { prisma, getOptimizedDatabaseUrl, isTransientConnectionError, withDbRetry } from '../src/config/db';

jest.setTimeout(30000);

describe('Authentication & Database Connection Resilience', () => {
  const createdEmails: string[] = [];

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  describe('1. Neon Database URL & Transient Error Helpers', () => {
    it('should optimize Neon direct URLs to use -pooler and pgbouncer=true', () => {
      const raw = 'postgresql://user:pass@ep-cool-mountain-123.us-east-1.aws.neon.tech/neondb';
      const optimized = getOptimizedDatabaseUrl(raw);
      expect(optimized).toContain('ep-cool-mountain-123-pooler.us-east-1.aws.neon.tech');
      expect(optimized).toContain('pgbouncer=true');
      expect(optimized).toContain('sslmode=require');
      expect(optimized).toContain('connect_timeout=30');
    });

    it('should add pgbouncer=true to existing Neon -pooler URLs', () => {
      const raw = 'postgresql://user:pass@ep-cool-mountain-123-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require';
      const optimized = getOptimizedDatabaseUrl(raw);
      expect(optimized).toContain('pgbouncer=true');
      expect(optimized).toContain('connection_limit=5');
    });

    it('should detect transient connection errors and ignore non-transient errors', () => {
      expect(isTransientConnectionError({ message: 'Server has closed the connection.' })).toBe(true);
      expect(isTransientConnectionError({ code: 'P1017', message: 'Server closed' })).toBe(true);
      expect(isTransientConnectionError({ code: 'P1001', message: 'Cannot reach' })).toBe(true);
      expect(isTransientConnectionError({ code: 'P2002', message: 'Unique constraint' })).toBe(false);
      expect(isTransientConnectionError({ message: 'Invalid email or password' })).toBe(false);
    });

    it('should retry transient errors in withDbRetry and succeed', async () => {
      let attempts = 0;
      const result = await withDbRetry(async () => {
        attempts += 1;
        if (attempts < 2) {
          throw new Error('Server has closed the connection.');
        }
        return 'ok';
      });
      expect(result).toBe('ok');
      expect(attempts).toBe(2);
    });
  });

  describe('2. Sign Up, Sign In & Me Flows', () => {
    const uniqueSuffix = Date.now();
    const studentEmail = `Test.Student.${uniqueSuffix}@college.edu`;

    it('should register a student with normalized email and create studentProfile', async () => {
      createdEmails.push(studentEmail.toLowerCase());
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: `  ${studentEmail}  `,
          password: 'Password@123',
          role: 'STUDENT',
          fullName: 'Vaibhavi Test',
          department: 'CSE',
          passingYear: '2026',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.user.email).toBe(studentEmail.toLowerCase());
      expect(res.body.data.user.studentProfile).toBeDefined();
      expect(res.body.data.user.studentProfile.fullName).toBe('Vaibhavi Test');
    });

    it('should reject duplicate email registration with 409', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: studentEmail.toLowerCase(),
          password: 'Password@123',
          role: 'STUDENT',
          fullName: 'Duplicate User',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('USER_EXISTS');
    });

    it('should reject registration with short password (400)', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: `short.${uniqueSuffix}@college.edu`,
          password: '123',
          role: 'STUDENT',
          fullName: 'Short Pass',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should sign in existing student regardless of email case/whitespace', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: ` ${studentEmail.toUpperCase()} `,
          password: 'Password@123',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.user.profile.fullName).toBe('Vaibhavi Test');
    });

    it('should reject invalid password on sign in with 401', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: studentEmail,
          password: 'WrongPassword',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should fetch current user via GET /api/v1/auth/me', async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: studentEmail, password: 'Password@123' });

      const token = loginRes.body.data.token;
      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body.success).toBe(true);
      expect(meRes.body.data.email).toBe(studentEmail.toLowerCase());
      expect(meRes.body.data.studentProfile).toBeDefined();
    });
  });

  describe('3. Google Authentication Flow', () => {
    const uniqueSuffix = Date.now();
    const googleEmail = `google.user.${uniqueSuffix}@gmail.com`;

    it('should create user and role profile on first Google sign-in', async () => {
      createdEmails.push(googleEmail.toLowerCase());
      const res = await request(app)
        .post('/api/v1/auth/google')
        .send({
          email: googleEmail,
          name: 'Google Student',
          googleId: `gid_${uniqueSuffix}`,
          role: 'STUDENT',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.user.email).toBe(googleEmail);
      expect(res.body.data.user.role).toBe('STUDENT');
      expect(res.body.data.user.studentProfile).toBeDefined();
    });

    it('should sign in existing Google user cleanly on subsequent attempts', async () => {
      const res = await request(app)
        .post('/api/v1/auth/google')
        .send({
          email: googleEmail.toUpperCase(),
          name: 'Google Student',
          role: 'COMPANY',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe(googleEmail);
      expect(res.body.data.user.role).toBe('STUDENT');
    });

    it('should reject an invalid Google accessToken with 401', async () => {
      const originalFetch = global.fetch;
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: 'invalid_token' }),
      } as any);

      try {
        const res = await request(app)
          .post('/api/v1/auth/google')
          .send({
            accessToken: 'invalid-access-token',
            role: 'STUDENT',
          });

        expect(res.status).toBe(401);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('INVALID_GOOGLE_TOKEN');
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('should verify valid Google accessToken via Google userinfo and sign in', async () => {
      const verifiedEmail = `verified.google.${uniqueSuffix}@gmail.com`;
      createdEmails.push(verifiedEmail.toLowerCase());
      const originalFetch = global.fetch;
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          email: verifiedEmail,
          email_verified: true,
          name: 'Verified Google User',
          sub: `sub_${uniqueSuffix}`,
        }),
      } as any);

      try {
        const res = await request(app)
          .post('/api/v1/auth/google')
          .send({
            accessToken: 'valid-google-access-token',
            role: 'COMPANY',
          });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.user.email).toBe(verifiedEmail);
        expect(res.body.data.user.role).toBe('COMPANY');
        expect(res.body.data.user.companyProfile).toBeDefined();
      } finally {
        global.fetch = originalFetch;
      }
    });
  });
});
