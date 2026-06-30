/* =========================================================
   Nimbus Auth — app.js
   The Express app itself, with no app.listen() call here so
   it can be reused two ways:
     - server.js     → local development (node server.js)
     - api/index.js  → Vercel serverless function

   Storage:  in-memory array (resets on every cold start when
             deployed to Vercel — see the README note about
             swapping this for a real database before
             relying on it in production).
   Auth:     JWT (access token), bcrypt password hashing.
   ========================================================= */

const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const path = require('path');
const crypto = require('crypto');

const app = express();

// In production (Vercel), set JWT_SECRET as a real environment variable —
// see Vercel Project Settings → Environment Variables. Without it, a random
// secret is generated per cold start, which means tokens issued by one
// function instance won't verify against another (you'll get spurious
// "Invalid or expired token" errors). This fallback is fine for local dev.
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(48).toString('hex');
const JWT_EXPIRES_IN = '2h';

/* ---------------------------------------------------------
   In-memory "database"
   SWAP-IN-A-DB: replace this array + the helper functions
   below with real queries (e.g. Vercel Postgres, Prisma,
   MongoDB Atlas) and the route handlers stay almost
   identical. This is the most important change to make
   before treating signups as durable on Vercel, since
   serverless functions don't reliably keep memory between
   invocations.
   --------------------------------------------------------- */
const users = []; // { id, fullName, username, email, passwordHash, createdAt }
let nextId = 1;

function findUserByEmail(email) {
  return users.find((u) => u.email.toLowerCase() === email.toLowerCase());
}
function findUserByUsername(username) {
  return users.find((u) => u.username.toLowerCase() === username.toLowerCase());
}
function findUserById(id) {
  return users.find((u) => u.id === id);
}
function toPublicUser(user) {
  const { passwordHash, ...rest } = user;
  return rest;
}

/* ---------------------------------------------------------
   Middleware
   --------------------------------------------------------- */
app.use(cors());
app.use(express.json());

// Basic brute-force protection on the auth endpoints.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
});

// Serve the static frontend when run locally (node server.js). On Vercel,
// vercel.json routes everything outside /api straight to the static files
// instead, so this line is simply unused there — harmless either way.
app.use(express.static(path.join(__dirname)));

/* ---------------------------------------------------------
   Validation helpers (mirrors the frontend rules so the
   server never trusts client-side checks alone)
   --------------------------------------------------------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STRONG_PW_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const USERNAME_RE = /^[a-zA-Z0-9_]{3,}$/;

function validateSignupPayload(body) {
  const errors = {};
  const { fullName, username, email, password, confirmPassword } = body;

  if (!fullName || !fullName.trim()) errors.fullName = 'Full name is required.';
  if (!username || !USERNAME_RE.test(username.trim())) {
    errors.username = 'Username must be 3+ characters (letters, numbers, underscores only).';
  }
  if (!email || !EMAIL_RE.test(email.trim())) errors.email = 'Enter a valid email address.';
  if (!password || !STRONG_PW_RE.test(password)) {
    errors.password = 'Password needs 8+ chars with upper, lower, number, and special character.';
  }
  if (password !== confirmPassword) errors.confirmPassword = 'Passwords do not match.';

  return errors;
}

function validateLoginPayload(body) {
  const errors = {};
  const { email, password } = body;
  if (!email || !EMAIL_RE.test(email.trim())) errors.email = 'Enter a valid email address.';
  if (!password) errors.password = 'Password is required.';
  return errors;
}

/* ---------------------------------------------------------
   JWT helpers
   --------------------------------------------------------- */
function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing or invalid authorization header.' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = findUserById(payload.sub);
    if (!user) return res.status(401).json({ error: 'User no longer exists.' });
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

/* ---------------------------------------------------------
   Routes
   --------------------------------------------------------- */

// POST /api/signup
app.post('/api/signup', authLimiter, async (req, res) => {
  const errors = validateSignupPayload(req.body);
  if (Object.keys(errors).length > 0) {
    return res.status(400).json({ errors });
  }

  const { fullName, username, email, password } = req.body;

  if (findUserByEmail(email)) {
    return res.status(409).json({ errors: { email: 'An account with this email already exists.' } });
  }
  if (findUserByUsername(username)) {
    return res.status(409).json({ errors: { username: 'That username is taken.' } });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = {
    id: nextId++,
    fullName: fullName.trim(),
    username: username.trim(),
    email: email.trim().toLowerCase(),
    passwordHash,
    createdAt: new Date().toISOString(),
  };
  users.push(user);

  const token = signToken(user);
  return res.status(201).json({ token, user: toPublicUser(user) });
});

// POST /api/login
app.post('/api/login', authLimiter, async (req, res) => {
  const errors = validateLoginPayload(req.body);
  if (Object.keys(errors).length > 0) {
    return res.status(400).json({ errors });
  }

  const { email, password } = req.body;
  const user = findUserByEmail(email);

  // Same error for "no such user" and "wrong password" — avoids leaking
  // which emails are registered.
  const genericError = { errors: { password: 'Incorrect email or password.' } };
  if (!user) return res.status(401).json(genericError);

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) return res.status(401).json(genericError);

  const token = signToken(user);
  return res.status(200).json({ token, user: toPublicUser(user) });
});

// GET /api/me — example protected route, used to verify a token works
app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: toPublicUser(req.user) });
});

// POST /api/forgot-password — stub endpoint matching the "Forgot password?" link
app.post('/api/forgot-password', authLimiter, (req, res) => {
  const { email } = req.body;
  if (!email || !EMAIL_RE.test(email.trim())) {
    return res.status(400).json({ errors: { email: 'Enter a valid email address.' } });
  }
  // Always respond the same way whether or not the email exists,
  // to avoid revealing registered accounts.
  return res.json({ message: 'If that email exists, a reset link has been sent.' });
});

// Health check — also reports whether this invocation still remembers any
// users, which is a quick way to see the in-memory-on-serverless tradeoff
// in action once this is deployed.
app.get('/api/health', (req, res) => res.json({ status: 'ok', userCount: users.length }));

module.exports = app;
