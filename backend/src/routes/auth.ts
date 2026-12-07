import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { prisma, isTransientConnectionError, withDbRetry } from '../config/db';
import { ENV } from '../config/env';
import { authenticateJwt, AuthRequest } from '../middleware/auth';
import { calculateProfileCompleteness } from '../services/studentProfileService';

const googleClient = new OAuth2Client(ENV.GOOGLE_CLIENT_ID || undefined);

const router = Router();

function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function generateStudentCode(): string {
  return `STU-${Math.floor(100000 + Math.random() * 900000)}`;
}

function buildProfileNestedCreate(
  role: string,
  email: string,
  input: {
    fullName?: string;
    studentCode?: string;
    department?: string;
    passingYear?: any;
    cgpa?: any;
    backlogs?: any;
    bio?: string;
    phone?: string;
    linkedinUrl?: string;
    githubUrl?: string;
    portfolioUrl?: string;
    preferredDomains?: any;
    preferredMode?: string;
    preferredLocations?: any;
    skills?: any;
    companyName?: string;
    industry?: string;
    location?: string;
    website?: string;
    description?: string;
    mentorTitle?: string;
  } = {}
) {
  const defaultName = input.fullName?.trim() || email.split('@')[0];

  if (role === 'STUDENT') {
    const parsedCgpa = input.cgpa !== undefined ? parseFloat(input.cgpa) : 8.0;
    const parsedBacklogs = input.backlogs !== undefined ? parseInt(input.backlogs, 10) : 0;
    const parsedYear = input.passingYear !== undefined ? parseInt(input.passingYear, 10) : 2026;
    const domainsStr = Array.isArray(input.preferredDomains)
      ? JSON.stringify(input.preferredDomains)
      : (input.preferredDomains || null);
    const locsStr = Array.isArray(input.preferredLocations)
      ? JSON.stringify(input.preferredLocations)
      : (input.preferredLocations || null);

    const skillRows = Array.isArray(input.skills)
      ? input.skills
          .map((s: any) => ({
            skillName: typeof s === 'string' ? s.trim() : String(s?.skillName || '').trim(),
            proficiency: typeof s === 'object' && s?.proficiency ? s.proficiency : 'INTERMEDIATE',
          }))
          .filter((s: any) => s.skillName.length > 0)
      : [];

    return {
      studentProfile: {
        create: {
          studentCode: input.studentCode || generateStudentCode(),
          fullName: input.fullName?.trim() || defaultName || 'New Student',
          department: input.department || 'CSE',
          passingYear: isNaN(parsedYear) ? 2026 : parsedYear,
          cgpa: isNaN(parsedCgpa) ? 8.0 : parsedCgpa,
          backlogs: isNaN(parsedBacklogs) ? 0 : parsedBacklogs,
          bio: input.bio || null,
          phone: input.phone || null,
          linkedinUrl: input.linkedinUrl || null,
          githubUrl: input.githubUrl || null,
          portfolioUrl: input.portfolioUrl || null,
          preferredDomains: domainsStr,
          preferredMode: input.preferredMode || 'ANY',
          preferredLocations: locsStr,
          ...(skillRows.length > 0 ? { skills: { create: skillRows } } : {}),
        },
      },
    };
  }

  if (role === 'COMPANY') {
    return {
      companyProfile: {
        create: {
          name: input.companyName?.trim() || input.fullName?.trim() || `${defaultName} Enterprise`,
          industry: input.industry || null,
          location: input.location || null,
          website: input.website || null,
          phone: input.phone || null,
          description: input.description || null,
          contactName: input.fullName?.trim() || defaultName || 'Company HR',
          contactEmail: email,
        },
      },
    };
  }

  if (role === 'MENTOR') {
    return {
      mentorProfile: {
        create: {
          fullName: input.fullName?.trim() || defaultName || 'Faculty Mentor',
          department: input.department || 'CSE',
          designation: input.mentorTitle || 'Assistant Professor',
        },
      },
    };
  }

  return {};
}

async function ensureRoleProfile(
  tx: any,
  user: { id: string; email: string; role: string },
  input: {
    fullName?: string;
    studentCode?: string;
    department?: string;
    passingYear?: any;
    cgpa?: any;
    backlogs?: any;
    bio?: string;
    phone?: string;
    linkedinUrl?: string;
    githubUrl?: string;
    portfolioUrl?: string;
    preferredDomains?: any;
    preferredMode?: string;
    preferredLocations?: any;
    skills?: any;
    companyName?: string;
    industry?: string;
    location?: string;
    website?: string;
    description?: string;
    mentorTitle?: string;
  } = {},
  isNewUser = false
) {
  const defaultName = input.fullName?.trim() || user.email.split('@')[0];

  if (user.role === 'STUDENT') {
    const existing = isNewUser ? null : await tx.studentProfile.findUnique({ where: { userId: user.id } });
    if (!existing) {
      const parsedCgpa = input.cgpa !== undefined ? parseFloat(input.cgpa) : 8.0;
      const parsedBacklogs = input.backlogs !== undefined ? parseInt(input.backlogs, 10) : 0;
      const parsedYear = input.passingYear !== undefined ? parseInt(input.passingYear, 10) : 2026;
      const domainsStr = Array.isArray(input.preferredDomains)
        ? JSON.stringify(input.preferredDomains)
        : (input.preferredDomains || null);
      const locsStr = Array.isArray(input.preferredLocations)
        ? JSON.stringify(input.preferredLocations)
        : (input.preferredLocations || null);

      const studentProfile = await tx.studentProfile.create({
        data: {
          userId: user.id,
          studentCode: input.studentCode || generateStudentCode(),
          fullName: input.fullName?.trim() || defaultName || 'New Student',
          department: input.department || 'CSE',
          passingYear: isNaN(parsedYear) ? 2026 : parsedYear,
          cgpa: isNaN(parsedCgpa) ? 8.0 : parsedCgpa,
          backlogs: isNaN(parsedBacklogs) ? 0 : parsedBacklogs,
          bio: input.bio || null,
          phone: input.phone || null,
          linkedinUrl: input.linkedinUrl || null,
          githubUrl: input.githubUrl || null,
          portfolioUrl: input.portfolioUrl || null,
          preferredDomains: domainsStr,
          preferredMode: input.preferredMode || 'ANY',
          preferredLocations: locsStr,
        },
      });

      if (Array.isArray(input.skills) && input.skills.length > 0) {
        const skillRows = input.skills
          .map((s: any) => ({
            studentId: studentProfile.id,
            skillName: typeof s === 'string' ? s.trim() : String(s?.skillName || '').trim(),
            proficiency: typeof s === 'object' && s?.proficiency ? s.proficiency : 'INTERMEDIATE',
          }))
          .filter((s: any) => s.skillName.length > 0);

        if (skillRows.length > 0) {
          await tx.studentSkill.createMany({ data: skillRows });
        }
      }
    }
  } else if (user.role === 'COMPANY') {
    const existing = isNewUser ? null : await tx.companyProfile.findUnique({ where: { userId: user.id } });
    if (!existing) {
      await tx.companyProfile.create({
        data: {
          userId: user.id,
          name: input.companyName?.trim() || input.fullName?.trim() || `${defaultName} Enterprise`,
          industry: input.industry || null,
          location: input.location || null,
          website: input.website || null,
          phone: input.phone || null,
          description: input.description || null,
          contactName: input.fullName?.trim() || defaultName || 'Company HR',
          contactEmail: user.email,
        },
      });
    }
  } else if (user.role === 'MENTOR') {
    const existing = isNewUser ? null : await tx.mentorProfile.findUnique({ where: { userId: user.id } });
    if (!existing) {
      await tx.mentorProfile.create({
        data: {
          userId: user.id,
          fullName: input.fullName?.trim() || defaultName || 'Faculty Mentor',
          department: input.department || 'CSE',
          designation: input.mentorTitle || 'Assistant Professor',
        },
      });
    }
  }
}

const USER_PROFILE_INCLUDE = {
  studentProfile: {
    include: { skills: true, projects: true, experiences: true, certifications: true },
  },
  companyProfile: true,
  mentorProfile: true,
};

async function fetchUserWithProfiles(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    include: USER_PROFILE_INCLUDE,
  });
}

async function fetchUserByEmailWithProfiles(email: string) {
  return prisma.user.findUnique({
    where: { email },
    include: USER_PROFILE_INCLUDE,
  });
}

async function buildFormattedUser(user: any, knownDocCount?: number) {
  let profileData: any = null;
  let studentProfileWithCompleteness = user.studentProfile || null;

  if (user.role === 'STUDENT' && user.studentProfile) {
    const docCount =
      typeof knownDocCount === 'number'
        ? knownDocCount
        : await prisma.document.count({ where: { ownerUserId: user.id } });
    const completeness = calculateProfileCompleteness(user.studentProfile, docCount);
    studentProfileWithCompleteness = { ...user.studentProfile, completeness };
    profileData = studentProfileWithCompleteness;
  } else if (user.role === 'COMPANY') {
    profileData = user.companyProfile || null;
  } else if (user.role === 'MENTOR') {
    profileData = user.mentorProfile || null;
  }

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    profile: profileData,
    studentProfile: studentProfileWithCompleteness,
    companyProfile: user.companyProfile || null,
    mentorProfile: user.mentorProfile || null,
  };
}

function handleAuthError(res: any, context: string, error: any, fallbackMessage: string) {
  console.error(`${context}:`, error);

  if (error?.code === 'P2002') {
    return res.status(409).json({
      success: false,
      error: { code: 'USER_EXISTS', message: 'An account with this email already exists.' },
    });
  }

  if (isTransientConnectionError(error)) {
    return res.status(503).json({
      success: false,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database connection was interrupted. Please try again in a moment.',
      },
    });
  }

  return res.status(500).json({
    success: false,
    error: { code: 'SERVER_ERROR', message: fallbackMessage },
  });
}

async function verifyGoogleCredentials(body: {
  credential?: string;
  idToken?: string;
  accessToken?: string;
  email?: string;
  name?: string;
  googleId?: string;
}): Promise<{ email: string; name: string; googleId: string } | { errorStatus: number; errorCode: string; errorMessage: string }> {
  const idToken = body.credential || body.idToken;
  if (idToken) {
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken,
        audience: ENV.GOOGLE_CLIENT_ID || undefined,
      });
      const payload = ticket.getPayload();
      if (!payload?.email || payload.email_verified === false) {
        return {
          errorStatus: 401,
          errorCode: 'INVALID_GOOGLE_TOKEN',
          errorMessage: 'Google account email could not be verified.',
        };
      }
      return {
        email: normalizeEmail(payload.email),
        name: payload.name || payload.email.split('@')[0],
        googleId: payload.sub,
      };
    } catch {
      return {
        errorStatus: 401,
        errorCode: 'INVALID_GOOGLE_TOKEN',
        errorMessage: 'Invalid or expired Google credential.',
      };
    }
  }

  if (body.accessToken) {
    try {
      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${body.accessToken}` },
      });
      if (!userInfoRes.ok) {
        return {
          errorStatus: 401,
          errorCode: 'INVALID_GOOGLE_TOKEN',
          errorMessage: 'Google session expired or invalid. Please try signing in again.',
        };
      }
      const userInfo: any = await userInfoRes.json();
      if (!userInfo?.email || userInfo.email_verified === false) {
        return {
          errorStatus: 401,
          errorCode: 'INVALID_GOOGLE_TOKEN',
          errorMessage: 'Google account email could not be verified.',
        };
      }
      return {
        email: normalizeEmail(userInfo.email),
        name: userInfo.name || userInfo.email.split('@')[0],
        googleId: userInfo.sub || body.googleId || '',
      };
    } catch {
      return {
        errorStatus: 502,
        errorCode: 'GOOGLE_VERIFICATION_FAILED',
        errorMessage: 'Could not reach Google to verify your account. Please try again.',
      };
    }
  }

  // Fallback for automated tests or local dev when no token was supplied
  if (process.env.NODE_ENV === 'production' && ENV.GOOGLE_CLIENT_ID) {
    return {
      errorStatus: 401,
      errorCode: 'GOOGLE_TOKEN_REQUIRED',
      errorMessage: 'Google authentication token is required.',
    };
  }

  const normalizedEmail = normalizeEmail(body.email);
  if (!normalizedEmail) {
    return {
      errorStatus: 400,
      errorCode: 'VALIDATION_ERROR',
      errorMessage: 'Email is required for Google sign-in',
    };
  }

  return {
    email: normalizedEmail,
    name: body.name || normalizedEmail.split('@')[0],
    googleId: body.googleId || '',
  };
}

// POST /api/v1/auth/register
router.post('/register', async (req, res) => {
  try {
    const {
      email: rawEmail,
      password,
      role,
      fullName,
      studentCode,
      department,
      passingYear,
      cgpa,
      backlogs,
      bio,
      phone,
      linkedinUrl,
      githubUrl,
      portfolioUrl,
      preferredDomains,
      preferredMode,
      preferredLocations,
      skills,
      companyName,
      industry,
      location,
      website,
      description,
      mentorTitle,
    } = req.body;

    const email = normalizeEmail(rawEmail);

    if (!email || !password || !role) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Email, password and role are required' },
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid email address format' },
      });
    }

    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Password must be at least 6 characters long' },
      });
    }

    const allowedRoles = ['STUDENT', 'COMPANY', 'TNP', 'MENTOR', 'ADMIN'];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: `Invalid role. Must be one of: ${allowedRoles.join(', ')}` },
      });
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        error: { code: 'USER_EXISTS', message: 'Email already registered' },
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const createdUser = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role,
        status: 'ACTIVE',
        ...buildProfileNestedCreate(role, email, {
          fullName,
          studentCode,
          department,
          passingYear,
          cgpa,
          backlogs,
          bio,
          phone,
          linkedinUrl,
          githubUrl,
          portfolioUrl,
          preferredDomains,
          preferredMode,
          preferredLocations,
          skills,
          companyName,
          industry,
          location,
          website,
          description,
          mentorTitle,
        }),
      },
      include: USER_PROFILE_INCLUDE,
    });

    const formattedUser = await buildFormattedUser(createdUser, 0);
    const token = jwt.sign(
      { id: formattedUser.id, email: formattedUser.email, role: formattedUser.role },
      ENV.JWT_SECRET,
      { expiresIn: (ENV.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'] }
    );

    return res.status(201).json({
      success: true,
      data: {
        token,
        user: formattedUser,
      },
    });
  } catch (error: any) {
    return handleAuthError(res, 'Registration error', error, 'Failed to create account. Please try again.');
  }
});

// POST /api/v1/auth/google
router.post('/google', async (req, res) => {
  try {
    const { credential, idToken, accessToken, email, name, googleId, role } = req.body;

    const verified = await verifyGoogleCredentials({
      credential,
      idToken,
      accessToken,
      email,
      name,
      googleId,
    });

    if ('errorStatus' in verified) {
      return res.status(verified.errorStatus).json({
        success: false,
        error: { code: verified.errorCode, message: verified.errorMessage },
      });
    }

    const googleEmail = verified.email;
    const googleName = verified.name;

    let user = await fetchUserByEmailWithProfiles(googleEmail);

    let isNewGoogleUser = false;
    if (!user) {
      isNewGoogleUser = true;
      const assignedRole = (role || 'STUDENT').toUpperCase();
      const allowedRoles = ['STUDENT', 'COMPANY', 'TNP', 'MENTOR'];
      if (!allowedRoles.includes(assignedRole)) {
        return res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: `Invalid role. Must be one of: ${allowedRoles.join(', ')}` },
        });
      }

      const passwordHash = await bcrypt.hash(`google_${verified.googleId || Date.now()}_${Math.random()}`, 10);

      user = await prisma.user.create({
        data: {
          email: googleEmail,
          passwordHash,
          role: assignedRole,
          status: 'ACTIVE',
          ...buildProfileNestedCreate(assignedRole, googleEmail, {
            fullName: googleName,
            cgpa: 8.5,
            industry: 'Technology',
            location: 'India',
          }),
        },
        include: USER_PROFILE_INCLUDE,
      });
    } else if (
      (user.role === 'STUDENT' && !user.studentProfile) ||
      (user.role === 'COMPANY' && !user.companyProfile) ||
      (user.role === 'MENTOR' && !user.mentorProfile)
    ) {
      // Self-heal missing profile if a previous partial registration occurred
      await ensureRoleProfile(prisma, user, { fullName: googleName, cgpa: 8.5 });
      user = await fetchUserWithProfiles(user.id);
    }

    const formattedUser = await buildFormattedUser(user, isNewGoogleUser ? 0 : undefined);
    const token = jwt.sign(
      { id: formattedUser.id, email: formattedUser.email, role: formattedUser.role },
      ENV.JWT_SECRET,
      { expiresIn: (ENV.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'] }
    );

    return res.json({
      success: true,
      data: {
        token,
        user: formattedUser,
      },
    });
  } catch (error: any) {
    return handleAuthError(res, 'Google Auth error', error, 'Failed to authenticate with Google. Please try again.');
  }
});

// POST /api/v1/auth/login
router.post('/login', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Email and password required' },
      });
    }

    let user = await fetchUserByEmailWithProfiles(email);

    if (!user) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }

    if (
      (user.role === 'STUDENT' && !user.studentProfile) ||
      (user.role === 'COMPANY' && !user.companyProfile) ||
      (user.role === 'MENTOR' && !user.mentorProfile)
    ) {
      await ensureRoleProfile(prisma, user);
      user = await fetchUserWithProfiles(user.id);
    }

    const formattedUser = await buildFormattedUser(user);
    const token = jwt.sign(
      { id: formattedUser.id, email: formattedUser.email, role: formattedUser.role },
      ENV.JWT_SECRET,
      { expiresIn: (ENV.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'] }
    );

    return res.json({
      success: true,
      data: {
        token,
        user: formattedUser,
      },
    });
  } catch (error: any) {
    return handleAuthError(res, 'Login error', error, 'Failed to sign in. Please try again.');
  }
});

// GET /api/v1/auth/me
router.get('/me', authenticateJwt, async (req: AuthRequest, res) => {
  try {
    const user = await fetchUserWithProfiles(req.user!.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'User not found' },
      });
    }

    const formattedUser = await buildFormattedUser(user);

    return res.json({
      success: true,
      data: formattedUser,
    });
  } catch (error: any) {
    return handleAuthError(res, 'Fetch current user error', error, 'Failed to fetch user profile.');
  }
});

export default router;
