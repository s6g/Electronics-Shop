// auth.js: sessions, password hashing, the CSRF checks, the login/register rate limit and the role checks.
// Every rule here comes from the design summary ("Sessions and login", "Security decisions").
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const session = require('express-session');
const { rateLimit } = require('express-rate-limit');

// Refuse to start without the session secret rather than run with a guessable one
if (!process.env.SESSION_SECRET) {
  console.error('SESSION_SECRET is missing from .env');
  process.exit(1);
}

const ORIGIN = 'https://localhost:3443';
const BCRYPT_COST = 12;
const COOKIE = { httpOnly: true, secure: true, sameSite: 'strict' };

// ── Sessions ───────────────────────────────────────────────────────────────
// Kept in server memory (a restart logs everyone out). rolling + maxAge = the 30-minute idle timeout.
// saveUninitialized: false means Visitors get no session and no cookie.
const sessionMiddleware = session({
  name: 'sid', // the default name "connect.sid" would advertise Express (Security Ch. 7)
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { ...COOKIE, maxAge: 30 * 60 * 1000 },
});

// Login: a NEW session ID (stops session fixation), then the user's details and a fresh CSRF token
function startSession(req, user) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = user.id;
      req.session.role = user.role;
      req.session.firstName = user.first_name;
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
      resolve();
    });
  });
}

// Logout (and tampering): destroy the session on the server and clear the cookie in the browser
function endSession(req, res) {
  return new Promise((resolve, reject) => {
    req.session.destroy((err) => {
      if (err) return reject(err);
      res.clearCookie('sid', COOKIE);
      resolve();
    });
  });
}

// ── Passwords ──────────────────────────────────────────────────────────────
// bcrypt adds a random salt per password and stores it inside the hash
function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_COST);
}

// For an unknown email (hash is null) we still run one bcrypt compare, so the
// response takes the same time and doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_COST);

async function checkPassword(password, hash) {
  const matches = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return matches && hash != null;
}

// ── CSRF (four layers; layer 1 is SameSite=Strict on the cookie above) ─────
// Runs on every /api request that changes something. Login and register have no session yet,
// so they get layers 2 and 3 only.
function csrfCheck(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();

  // Layer 2: the request must come from the shop's own pages
  if (req.get('Origin') !== ORIGIN) return blocked(req, res, 'wrong Origin');

  // Layer 3: JSON only (an HTML form on another site can't send this type without a CORS preflight)
  if (!/^application\/json\b/i.test(req.get('Content-Type') ?? '')) return blocked(req, res, 'not JSON');

  // Layer 4: once logged in, the token from GET /api/csrf-token must come back in X-CSRF-Token
  if (req.session.userId !== undefined) {
    const sent = Buffer.from(req.get('X-CSRF-Token') ?? '');
    const kept = Buffer.from(req.session.csrfToken);
    // timingSafeEqual throws on different lengths, so check that first
    if (sent.length !== kept.length || !crypto.timingSafeEqual(sent, kept)) {
      return blocked(req, res, 'bad CSRF token');
    }
  }
  next();
}

function blocked(req, res, reason) {
  console.warn(`ALERT blocked ${req.method} ${req.baseUrl}${req.path}: ${reason}`);
  res.status(403).json({ error: 'Request blocked.' });
}

// ── Per-IP limit on login and register (Security Ch. 2: reacting to attacks) ─
// ONE instance used on both routes, so they share one counter. No Lockout, so nobody can lock a Customer out.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (req, res) => {
    console.warn(`ALERT rate limit hit: ${req.method} ${req.baseUrl}${req.path} from ${req.ip}`);
    res.status(429).json({ error: 'Too many attempts. Please try again in 15 minutes.' });
  },
});

// ── Access control (Security Ch. 3) ────────────────────────────────────────
// The role comes from the session only, never from the request.
// Used once per route prefix with router.use(), so every HTTP method is covered.
async function requireCustomer(req, res, next) {
  if (req.session.role === 'Customer') return next();
  if (req.session.role === undefined) return res.status(401).json({ error: 'Please log in.' });
  await endTampering(req, res); // an Admin calling a Customer route
  res.status(403).json({ error: 'Not allowed.' });
}

// The Admin area is hidden: anyone who isn't the Admin gets the same 404 as a missing page
async function requireAdmin(req, res, next) {
  if (req.session.role === 'Admin') return next();
  if (req.session.role !== undefined) await endTampering(req, res); // a Customer calling an Admin route
  res.status(404).type('text').send('Not found');
}

// The Admin page (/admin): anyone who isn't the Admin gets the same 404, but keeps the session.
// A Customer can reach this page just by following a link, so it isn't treated as tampering
// (only /api/admin/* is: a browser never calls it by accident).
function adminPageOnly(req, res, next) {
  if (req.session.role === 'Admin') return next();
  res.status(404).type('text').send('Not found');
}

// Clear tampering ends the session (design: "Reacting to attacks")
async function endTampering(req, res) {
  console.warn(`ALERT ${req.session.role} ${req.session.userId} tried ${req.method} ${req.baseUrl}${req.path}; session ended`);
  await endSession(req, res);
}

module.exports = {
  session: sessionMiddleware,
  startSession,
  endSession,
  hashPassword,
  checkPassword,
  csrfCheck,
  authLimiter,
  requireCustomer,
  requireAdmin,
  adminPageOnly,
};
