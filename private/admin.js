// admin.js: the Admin Dashboard: all Orders (read only) and changing a Product's price.
// The server sends this page only to the Admin (everyone else gets the plain 404), so no redirect here.
// Everything from the server is shown with textContent only, never innerHTML.

const PRICE = /^\d{1,5}(\.\d{1,2})?$/;   // the server's rule: up to 99999.99, at most 2 decimals

const productSelect = document.getElementById("product-select");
const changeButton = document.getElementById("change-price");
const priceMessage = document.getElementById("price-message");
const ordersTable = document.getElementById("orders-table");
const ordersMessage = document.getElementById("orders-message");

let products = [];                        // as GET /api/products last sent them

function showError(message) {
  const box = document.getElementById("page-error");
  box.textContent = message;
  box.hidden = false;
}

function hideMessages() {
  document.getElementById("page-error").hidden = true;
  priceMessage.hidden = true;
}

// The Admin API answers anyone who isn't the Admin with the plain 404 page (not JSON),
// e.g. after the 30-minute timeout. A JSON 404 is a real answer ("No Product with that ID.").
function sessionEnded(result) {
  if (result.status === 404 && result.data === null) {
    window.location.href = "/pages/login.html";
    return true;
  }
  return false;
}


// ── Products and the price change ──────────────────────────────────────────
async function loadProducts() {
  const result = await api("GET", "/api/products?sort=name");
  if (!result.ok) {
    showError(result.data?.error || "Can't load the Products. Please reload the page.");
    return;
  }
  products = result.data;
  const chosen = productSelect.value;
  productSelect.length = 1;               // keep only the first option, "Choose a Product"
  for (const product of products) {
    const option = document.createElement("option");
    option.value = product.id;
    option.textContent = product.name + " ($" + product.price + ")";
    productSelect.appendChild(option);
  }
  productSelect.value = chosen;           // the same Product stays chosen after a reload
}

changeButton.addEventListener("click", async () => {
  hideMessages();
  const productId = parseInt(productSelect.value, 10);   // "" (nothing chosen) → NaN
  if (isNaN(productId)) {
    showError("Choose a Product first.");
    productSelect.focus();
    return;
  }
  const product = products.find((item) => item.id === productId);
  const answer = prompt("New price for " + product.name + " (now $" + product.price + ").\n" +
    "From 0.01 to 99999.99, at most 2 decimals:", product.price);
  if (answer === null) {                  // Cancel pressed: nothing to do
    return;
  }

  // parseFloat alone accepts "12abc" (→ 12) and "1e3", so the whole text must also match the rule.
  // Rejected, never rewritten: the server gets exactly what was typed, as text.
  const price = parseFloat(answer);
  if (isNaN(price) || !PRICE.test(answer) || price < 0.01) {
    showError("Price: a number from 0.01 to 99999.99 with at most 2 decimals, e.g. 24.50. Nothing was changed.");
    return;
  }

  changeButton.disabled = true;
  const result = await api("PUT", "/api/admin/products/" + productId + "/price", { price: answer });
  changeButton.disabled = false;
  if (sessionEnded(result)) {
    return;
  }
  if (result.ok) {
    priceMessage.textContent = result.data.name + ": $" + product.price + " → $" + result.data.price +
      ". Orders already placed keep their Purchase Prices.";
    priceMessage.hidden = false;
  } else {
    showError(result.data?.error || "Something went wrong. Please try again.");
  }
  loadProducts();                         // the server's prices are the truth (also after a 404)
});


// ── All Orders (read only) ─────────────────────────────────────────────────
async function loadOrders() {
  const result = await api("GET", "/api/admin/orders");
  if (sessionEnded(result)) {
    return;
  }
  if (!result.ok) {
    showError(result.data?.error || "Can't load the Orders. Please reload the page.");
    return;
  }
  const orders = result.data;
  ordersMessage.textContent = orders.length === 0 ? "No Orders yet." :
    orders.length + (orders.length === 1 ? " Order" : " Orders") + ", newest first.";
  ordersTable.hidden = orders.length === 0;
  for (const order of orders) {
    ordersTable.appendChild(makeOrderRows(order));
  }
}

function addCell(row, text, className) {
  const cell = row.insertCell();
  cell.textContent = text;
  if (className !== "") {
    cell.classList.add(className);
  }
  return cell;
}

// One <tbody> per Order: the Order's row, then one row per Order Line
function makeOrderRows(order) {
  const group = document.createElement("tbody");
  if (order.status === "Cancelled") {
    group.classList.add("cancelled");    // shown crossed out (CSS line-through)
  }

  const row = group.insertRow();
  addCell(row, "#" + order.id, "");
  addCell(row, new Date(order.placed_at).toLocaleString(), "");
  const customer = addCell(row, order.first_name + " " + order.last_name, "");
  const email = document.createElement("span");
  email.className = "email";
  email.textContent = order.email;
  customer.append(document.createElement("br"), email);
  addCell(row, order.status, "status");
  addCell(row, "$" + order.total, "");

  for (const line of order.lines) {
    const lineRow = group.insertRow();
    lineRow.classList.add("line");
    addCell(lineRow, line.name + " × " + line.quantity, "").colSpan = 4;
    addCell(lineRow, "$" + line.purchase_price + " each", "");
  }
  return group;
}

loadProducts();
loadOrders();
