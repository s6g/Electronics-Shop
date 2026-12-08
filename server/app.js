// app.js: Express setup, security headers, HTTPS and the error handler.
// Runs in the web container (ADR 0004): .env arrives through Compose, the certificate is mounted at /certs.
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const auth = require('./auth');
const catalog = require('./routes/catalog');
const accounts = require('./routes/accounts');
const orders = require('./routes/orders');
const admin = require('./routes/admin');

// Refuse to start without the database password rather than fail on the first request
if (!process.env.DB_APP_PASSWORD) {
  console.error('DB_APP_PASSWORD is missing from .env');
  process.exit(1);
}

const app = express();

// Security headers (Security Ch. 4 and 7). helmet also removes X-Powered-By and sends
// Strict-Transport-Security. Its default CSP allows inline styles; ours doesn't (ADR 0002).
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      'style-src': ["'self'"],
      'font-src': ["'self'"],
    },
  },
}));

// API responses are never cached by the browser
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
// Sessions (only logged-in users get one), then the CSRF checks BEFORE any request body is read,
// then JSON bodies up to 10 KB (every route's input is far smaller)
app.use(auth.session);
app.use('/api', auth.csrfCheck);
app.use('/api', express.json({ limit: '10kb' }));

// One role check per route prefix, before any route (Security Ch. 3). It covers every HTTP method, HEAD included.
app.use('/api/customer', auth.requireCustomer);
app.use('/api/admin', auth.requireAdmin);

app.use('/api', catalog);
app.use('/api', accounts);
app.use('/api', orders);
app.use('/api/admin', admin.api);

// The Admin page (private/), only for the Admin; everyone else gets the 404 and keeps their session
app.use('/admin', auth.adminPageOnly, admin.page);

// The pages: only public/ is served. Dotfiles are ignored, so they get the 404 below.
app.use(express.static(path.join(__dirname, '..', 'public'), { dotfiles: 'ignore' }));

// Any route or method not listed in the design → 404
app.use((req, res) => {
  res.status(404).type('text').send('Not found');
});

// One generic error handler: the details go to the log, never to the browser (Security Ch. 4)
app.use((err, req, res, next) => {
  // Broken JSON or a body over 10 KB is the browser's fault: 400/413, not 500.
  // Never log err.message here: for broken JSON it quotes the body, which may hold a password.
  if (err.status >= 400 && err.status < 500) {
    console.warn(`Rejected ${req.method} ${req.path}: ${err.type ?? 'bad request'}`);
    return res.status(err.status).json({ error: 'Invalid request.' });
  }
  console.error(`ERROR ${req.method} ${req.path}: ${err.message}`);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

// HTTPS only, no HTTP port. Listen on all interfaces so Docker can forward 127.0.0.1:3443 to it.
const server = https.createServer({
  key: fs.readFileSync('/certs/key.pem'),
  cert: fs.readFileSync('/certs/cert.pem'),
}, app);

server.listen(3443, () => {
  console.log('Electronics Shop running at https://localhost:3443');
});
