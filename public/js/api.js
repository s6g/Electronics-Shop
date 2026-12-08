// api.js: loaded first on every page. Three shared parts:
//   1. who is logged in (me), and the menu bar that depends on it
//   2. api(): the one way pages talk to the server
//   3. the browser Cart (localStorage): Product IDs and quantities only, never prices (ADR 0003)
// Pages use these after their own script starts: e.g. `const user = await me;`


// The accent color preference (chosen on the Dashboard) applies on every page.
// localStorage can be edited by hand, so only a #rrggbb value is used.
// Setting a CSS property from JS is allowed by the strict CSP (only style="" in HTML is blocked).
const savedAccent = localStorage.getItem("accent");
if (/^#[0-9a-f]{6}$/i.test(savedAccent)) {
  document.documentElement.style.setProperty("--accent", savedAccent);
}


// ── 1. Who is logged in ────────────────────────────────────────────────────

// A Promise of { role, firstName } for a logged-in user, {} for a Visitor,
// or null if the server couldn't be reached (then we don't know, so nothing is changed)
const me = fetch("/api/me")
  .then((response) => (response.ok ? response.json() : null))
  .catch(() => null);

// The menu items that depend on the role, found by where they link to (the same on every page)
const menu = {
  cart: document.querySelector('#site-nav a[href$="cart.html"]').closest("li"),
  dashboard: document.querySelector('#site-nav a[href$="dashboard.html"]').closest("li"),
  admin: document.querySelector('#site-nav a[href$="admin"]').closest("li"),
  login: document.querySelector('#site-nav a[href$="login.html"]').closest("li"),
  logout: document.getElementById("logout-button").closest("li"),
};

// Hide them all until we know who is logged in, so nobody sees the wrong menu for a moment
for (const item of Object.values(menu)) {
  item.hidden = true;
}

// Show only what this role can use. Hiding is for convenience only:
// the server checks the role on every request (Security Ch. 3).
async function showMenu() {
  const user = await me;
  if (user === null) {
    menu.login.hidden = false;           // server unreachable: offer Log in, change nothing else
    return;
  }
  const role = user.role;                // undefined for a Visitor
  menu.cart.hidden = role !== "Customer";
  menu.dashboard.hidden = role !== "Customer";
  menu.admin.hidden = role !== "Admin";
  menu.login.hidden = role !== undefined;
  menu.logout.hidden = role === undefined;

  // Only a logged-in Customer has a Cart. If the session ended (30-minute timeout),
  // empty it so the next person to log in on this browser doesn't get it.
  if (role !== "Customer") {
    clearCart();
  }
  updateCartCount();
}

// Log out: end the session on the server, empty the Cart, go Home
document.getElementById("logout-button").addEventListener("click", async () => {
  await api("POST", "/api/logout");
  clearCart();
  window.location.href = "/index.html";
});


// ── 2. Talking to the server ───────────────────────────────────────────────

let csrfToken = null;   // fetched once per page, the first time a logged-in user changes something

// The CSRF token comes from the session (GET /api/csrf-token). Visitors have none:
// login and register are protected by the Origin and JSON checks instead.
async function getCsrfToken() {
  const user = await me;
  if (csrfToken === null && user !== null && user.role !== undefined) {
    const result = await api("GET", "/api/csrf-token");
    csrfToken = result.ok ? result.data.token : null;
  }
  return csrfToken;
}

// Every request goes through here. GET sends nothing; anything else sends JSON and the CSRF token.
// The browser adds the Origin header to non-GET requests by itself.
// Returns { ok, status, data }, where data is the server's JSON (or null), e.g.
//   const result = await api("POST", "/api/login", { email, password });
//   if (!result.ok) showError(result.data.error);
async function api(method, url, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET") {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body ?? {});
    const token = await getCsrfToken();
    if (token !== null) {
      options.headers["X-CSRF-Token"] = token;
    }
  }

  try {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => null);  // a 404 page is plain text, not JSON
    return { ok: response.ok, status: response.status, data: data };
  } catch (error) {
    // No answer at all (server down, no network)
    return { ok: false, status: 0, data: { error: "Can't reach the shop. Please try again." } };
  }
}


// ── 3. The browser Cart ────────────────────────────────────────────────────
// Kept as [{ productId, quantity }], the same shape Place Order sends.
// Anyone can edit localStorage, so the server re-checks every ID and quantity anyway.

const CART_KEY = "cart";
const MAX_QUANTITY = 10;

function readCart() {
  try {
    const cart = JSON.parse(localStorage.getItem(CART_KEY));
    if (!Array.isArray(cart)) {
      return [];
    }
    // Drop anything that isn't a valid line, rather than send it and get a 400
    return cart.filter((line) =>
      Number.isInteger(line?.productId) && line.productId > 0 &&
      Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= MAX_QUANTITY);
  } catch (error) {
    return [];                           // not JSON (edited by hand): start again with an empty Cart
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateCartCount();
}

function clearCart() {
  localStorage.removeItem(CART_KEY);
  updateCartCount();
}

// Adds one of this Product. Returns the new quantity, or 0 if it was already at the maximum.
function addToCart(productId) {
  const cart = readCart();
  const line = cart.find((item) => item.productId === productId);
  if (line === undefined) {
    cart.push({ productId: productId, quantity: 1 });
    saveCart(cart);
    return 1;
  }
  if (line.quantity >= MAX_QUANTITY) {
    return 0;
  }
  line.quantity++;
  saveCart(cart);
  return line.quantity;
}

// The badge in the menu: how many items in total
function updateCartCount() {
  let count = 0;
  for (const line of readCart()) {
    count += line.quantity;
  }
  document.getElementById("cart-count").textContent = count;
}


showMenu();
