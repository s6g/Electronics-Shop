// accounts.js: who is logged in, register, login, logout, the CSRF token, and the Customer's profile.
// /api/customer/* is already behind requireCustomer (one check for the whole prefix, in app.js).
// Input rules (design summary): bad input is rejected with 400, never stripped or rewritten.
const express = require('express');
const auth = require('../auth');
const db = require('../db');

const router = express.Router();

const NAME = /^[A-Za-z][A-Za-z' -]{0,49}$/; // letters, spaces, ' and -, so "O'Brien" works; up to 50
const PHONE = /^\d{1,15}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// English keyboard characters only, 8 to 64, with a letter, a number and a symbol (same rule as db/setup.js)
const PASSWORD = /^(?=.*[A-Za-z])(?=.*[0-9])(?=.*[!-\/:-@\[-`{-~])[!-~]{8,64}$/;
const BAD_LOGIN = 'Email or password is incorrect';

const MESSAGES = {
  firstName: 'First name: letters, spaces, apostrophes and hyphens only, up to 50 characters.',
  lastName: 'Last name: letters, spaces, apostrophes and hyphens only, up to 50 characters.',
  email: 'Email: enter a valid email address, up to 100 characters.',
  phone: 'Phone: digits only, up to 15.',
  address: 'Address: required, up to 200 characters.',
  password: 'Password: 8 to 64 English keyboard characters, with at least one letter, one number and one symbol.',
};

const isText = (value, max) => typeof value === 'string' && value.length <= max;
const isAddress = (value) => isText(value, 200) && value.trim() !== '';

// Logs the field name only, never the rejected value (Security Ch. 2: logging)
function reject(req, res, field) {
  console.warn(`Rejected ${req.method} ${req.baseUrl}${req.path}: bad ${field}`);
  res.status(400).json({ error: MESSAGES[field], field });
}

function loggedOutOnly(req, res, next) {
  if (req.session.userId !== undefined) return res.status(400).json({ error: 'You are already logged in.' });
  next();
}

function loggedInOnly(req, res, next) {
  if (req.session.userId === undefined) return res.status(401).json({ error: 'Please log in.' });
  next();
}

// Menu bar and Add to Cart: the role and first name, or {} for a Visitor
router.get('/me', (req, res) => {
  res.json(req.session.userId === undefined ? {} : { role: req.session.role, firstName: req.session.firstName });
});

// Only these six fields are read; a role or balance in the body is ignored
router.post('/register', auth.authLimiter, loggedOutOnly, async (req, res) => {
  const { firstName, lastName, email, phone, address, password } = req.body ?? {};
  if (!isText(firstName, 50) || !NAME.test(firstName)) return reject(req, res, 'firstName');
  if (!isText(lastName, 50) || !NAME.test(lastName)) return reject(req, res, 'lastName');
  if (!isText(email, 100) || !EMAIL.test(email)) return reject(req, res, 'email');
  if (!isText(phone, 15) || !PHONE.test(phone)) return reject(req, res, 'phone');
  if (!isAddress(address)) return reject(req, res, 'address');
  if (!isText(password, 64) || !PASSWORD.test(password)) return reject(req, res, 'password');

  const passwordHash = await auth.hashPassword(password);
  const user = await db.createCustomer({ firstName, lastName, email, passwordHash, phone, address });
  if (user === null) return res.status(409).json({ error: 'Email already registered.', field: 'email' });

  await auth.startSession(req, user); // registering also logs the new Customer in
  console.log(`Register: customer ${user.id}`);
  res.status(201).json({ role: user.role, firstName: user.first_name });
});

// Every failure gives the same message, and an unknown email still costs one bcrypt compare
router.post('/login', auth.authLimiter, loggedOutOnly, async (req, res) => {
  const { email, password } = req.body ?? {};
  const user = isText(email, 100) && isText(password, 64) ? await db.findUserByEmail(email) : null;
  const ok = await auth.checkPassword(typeof password === 'string' ? password : '', user?.password_hash ?? null);
  if (!ok) {
    console.warn(`Login failed from ${req.ip}`);
    return res.status(401).json({ error: BAD_LOGIN });
  }
  await auth.startSession(req, user);
  console.log(`Login: ${user.role} ${user.id}`);
  res.json({ role: user.role, firstName: user.first_name });
});

// The CSRF token was already checked by csrfCheck (app.js) before this runs
router.post('/logout', loggedInOnly, async (req, res) => {
  await auth.endSession(req, res);
  res.json({ ok: true });
});

router.get('/csrf-token', loggedInOnly, (req, res) => {
  res.json({ token: req.session.csrfToken });
});

router.get('/customer/profile', async (req, res) => {
  res.json(await db.getProfile(req.session.userId));
});

// Phone and address only: an email (or anything else) in the body is ignored
router.put('/customer/profile', async (req, res) => {
  const { phone, address } = req.body ?? {};
  if (!isText(phone, 15) || !PHONE.test(phone)) return reject(req, res, 'phone');
  if (!isAddress(address)) return reject(req, res, 'address');
  const updated = await db.updateProfile(req.session.userId, phone, address);
  console.log(`Profile changed: customer ${req.session.userId}`);
  res.json(updated);
});

module.exports = router;
