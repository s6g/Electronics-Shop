// cart.js: the Customer's Cart (kept in this browser, ADR 0003) and Place Order.
// Names and prices come from GET /api/products and are for display only: JavaScript never
// decides anything with them. At Place Order the server works out the real Order Total itself.
// Product names are added as text (textContent / append), never as HTML.

const template = document.getElementById("line-template");
const linesBody = document.getElementById("cart-lines");
const cartFilled = document.getElementById("cart-filled");
const emptyText = document.getElementById("cart-empty");
const itemCount = document.getElementById("item-count");
const orderTotalText = document.getElementById("order-total");
const cartMessage = document.getElementById("cart-message");
const checkout = document.getElementById("checkout");
const balanceText = document.getElementById("balance");
const balanceUsed = document.getElementById("balance-used");
const balanceAfter = document.getElementById("balance-after");
const placeButton = document.getElementById("place-order");
const placedText = document.getElementById("order-placed");

let products = {};        // Product ID → the Product as GET /api/products sent it
let balanceCents = null;  // null = "no value yet" (set on purpose); undefined = "never set", e.g. products[999]
let placing = false;      // true while a Place Order request is out
const rows = new Map();   // Product ID → its <tr>


// ── Small helpers ──────────────────────────────────────────────────────────

// Function expressions: stored in a const, and (unlike declarations) usable only after this line.
// "24.50" → 2450: whole cents, so the display never shows 0.1 + 0.2 = 0.30000000000000004
const toCents = function (price) {
  return Math.round(parseFloat(price) * 100);
};

const isValidQuantity = function (value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_QUANTITY;
};

function money(cents) {
  return "$" + (cents / 100).toFixed(2);
}

function showError(message) {
  const box = document.getElementById("page-error");
  box.textContent = message;
  box.hidden = false;
}

function hideError() {
  document.getElementById("page-error").hidden = true;
}

// A failed request: a lost session (401) goes to Log in, anything else is shown at the top
function showFailure(result) {
  if (result.status === 401) {
    window.location.href = "/pages/login.html";
    return;
  }
  showError(result.data?.error || "Something went wrong. Please try again.");
}

// The Cart line of the row this element is in. The row's hidden input says which Product it is.
function findLine(element) {
  const productId = Number(element.closest("tr").querySelector('input[name="productId"]').value);
  const cart = readCart();
  return { cart: cart, line: cart.find((item) => item.productId === productId) };
}


// ── Who may see this page ──────────────────────────────────────────────────
me.then(async (user) => {
  if (user === null) {
    showError("Can't reach the shop. Please try again.");
    return;
  }
  if (user.role !== "Customer") {        // Visitor → Log in, Admin → their own page
    window.location.href = user.role === "Admin" ? "/admin" : "/pages/login.html";
    return;
  }
  if (await loadData()) {
    buildRows();
  }
});

// Products (names and prices, display only) and the Balance. Returns false if either failed.
async function loadData() {
  const [productsResult, profileResult] = await Promise.all([
    api("GET", "/api/products"),
    api("GET", "/api/customer/profile"),
  ]);
  if (!productsResult.ok) {
    showFailure(productsResult);
    return false;
  }
  if (!profileResult.ok) {
    showFailure(profileResult);
    return false;
  }
  products = {};
  for (const product of productsResult.data) {
    products[product.id] = product;
  }
  balanceCents = toCents(profileResult.data.balance);

  // A Product ID the shop doesn't sell (the Cart was edited by hand) could never be ordered: drop it
  const cart = readCart();
  const known = cart.filter((line) => products[line.productId] !== undefined);
  if (known.length !== cart.length) {
    saveCart(known);
  }
  return true;
}


// ── Showing the Cart ───────────────────────────────────────────────────────

// One row per Cart line, from the <template> in cart.html
function buildRows() {
  linesBody.replaceChildren();
  rows.clear();
  for (const line of readCart()) {
    const product = products[line.productId];
    const row = template.content.firstElementChild.cloneNode(true);
    row.querySelector('input[name="productId"]').value = line.productId;
    row.querySelector(".name").append(product.name);           // added as text, never as HTML
    row.querySelector(".price").textContent = money(toCents(product.price));
    row.querySelector('input[name="quantity"]').setAttribute("aria-label", "Quantity of " + product.name);
    row.querySelector(".minus").setAttribute("aria-label", "One less " + product.name);
    row.querySelector(".plus").setAttribute("aria-label", "One more " + product.name);
    row.querySelector(".remove").setAttribute("aria-label", "Remove " + product.name);
    linesBody.appendChild(row);
    rows.set(line.productId, row);
  }
  refresh();
}

// Works out every number on the page again from the saved Cart. Display only.
function refresh() {
  const cart = readCart();
  let totalCents = 0;
  let items = 0;
  for (const line of cart) {
    let lineCents = toCents(products[line.productId].price);
    lineCents *= line.quantity;
    totalCents += lineCents;
    items += line.quantity;
    const row = rows.get(line.productId);
    row.querySelector('input[name="quantity"]').value = line.quantity;
    row.querySelector(".line-total").textContent = money(lineCents);
  }

  cartFilled.hidden = cart.length === 0;
  emptyText.hidden = cart.length !== 0;
  itemCount.textContent = items + (items === 1 ? " item" : " items");
  orderTotalText.textContent = money(totalCents);
  balanceText.textContent = money(balanceCents);

  let afterCents = balanceCents;
  afterCents -= totalCents;
  const tooLow = totalCents > balanceCents;

  // The bar shows how much of the Balance the Order uses, and can't be fuller than 100%.
  // Math.max: a Balance of $0.00 must not divide by zero.
  const usedPercent = Math.min(100, Math.round(totalCents * 100 / Math.max(balanceCents, 1)));
  balanceUsed.style.width = usedPercent + "%";   // CSSOM is allowed by the strict CSP (only style="" in HTML is blocked)
  checkout.classList.toggle("too-low", tooLow);
  if (tooLow) {
    balanceAfter.textContent = "Your Balance is too low: you need " + money(-afterCents) +
      " more. Remove an item or lower a quantity.";
  } else {
    balanceAfter.textContent = "Balance after this Order: " + money(afterCents);
  }

  // Convenience only (anyone can re-enable it): the server refuses an Order the Balance can't cover
  placeButton.disabled = placing || tooLow || cart.length === 0;
}


// ── Changing the Cart ──────────────────────────────────────────────────────

// + / − / Remove: one listener for every row. Buttons stay enabled so keyboard focus isn't lost.
linesBody.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button === null) {
    return;
  }
  const { cart, line } = findLine(button);
  if (line === undefined) {
    return;
  }
  cartMessage.textContent = "";

  if (button.classList.contains("plus")) {
    if (line.quantity < MAX_QUANTITY) {
      line.quantity++;
    } else {
      cartMessage.textContent = "Max " + MAX_QUANTITY + " of each Product.";
    }
  } else if (button.classList.contains("minus")) {
    if (line.quantity > 1) {
      line.quantity--;
    } else {
      cartMessage.textContent = "At least 1. Use Remove to take it out of the Cart.";
    }
  } else if (button.classList.contains("remove")) {
    removeLine(cart, line);
    return;
  }
  saveCart(cart);
  refresh();
});

function removeLine(cart, line) {
  const row = rows.get(line.productId);
  const next = row.nextElementSibling ?? row.previousElementSibling;
  cart.splice(cart.indexOf(line), 1);
  saveCart(cart);
  row.remove();
  rows.delete(line.productId);
  refresh();
  // Keep keyboard focus nearby: another line's Remove, or the "Browse" link once the Cart is empty
  if (next !== null) {
    next.querySelector(".remove").focus();
  } else {
    emptyText.querySelector("a").focus();
  }
}

// A quantity typed into the box. Bad input is rejected with a message, never changed into something else.
linesBody.addEventListener("change", (event) => {
  const { cart, line } = findLine(event.target);
  if (line === undefined) {
    return;
  }
  const quantity = event.target.valueAsNumber;   // NaN if the box is empty or not a number
  if (isValidQuantity(quantity)) {
    line.quantity = quantity;
    saveCart(cart);
    cartMessage.textContent = "";
  } else {
    cartMessage.textContent = "Quantity: a whole number from 1 to " + MAX_QUANTITY + ".";
  }
  refresh();                                     // also puts the saved quantity back after a bad one
});

// The Cart changed in another tab (e.g. Add to Cart on Home): show it again.
// The browser sends this event to the other tabs, never to the tab that made the change.
window.addEventListener("storage", async (event) => {
  if (event.key === CART_KEY && !placing && await loadData()) {
    buildRows();
  }
});


// ── Place Order ────────────────────────────────────────────────────────────
placeButton.addEventListener("click", async () => {
  placing = true;
  placeButton.disabled = true;           // one click only: a double click must not send two Orders
  hideError();
  placedText.hidden = true;
  const result = await api("POST", "/api/customer/orders", { items: readCart() });
  placing = false;

  if (result.ok) {
    const order = result.data;           // the server's own Order Total and the new Balance
    clearCart();
    balanceCents = toCents(order.balance);
    alert("Order placed!\n\nOrder #" + order.orderId + "\nOrder Total: $" + order.total +
      "\nNew Balance: $" + order.balance);
    showPlaced(order);
    buildRows();                         // the Cart is empty now
    return;
  }
  if (result.status === 401) {
    window.location.href = "/pages/login.html";
    return;
  }
  // 409: Balance too low. 400: names the bad field (e.g. a Product no longer sold).
  showError(result.status === 400 ? "Can't place this Order: " + result.data.error + "." : result.data?.error);
  // A price or the Balance may have changed since this page loaded: show the server's values again
  if (result.status !== 0) {
    await loadData();
  }
  buildRows();
});

function showPlaced(order) {
  const link = document.createElement("a");
  link.href = "dashboard.html";
  link.textContent = "See it on My Dashboard";
  placedText.replaceChildren("Order #" + order.orderId + " placed: $" + order.total +
    ". Your new Balance is $" + order.balance + ". ", link);
  placedText.hidden = false;
}
