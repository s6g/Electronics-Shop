// dashboard.js: the Customer's Balance, Orders (with Cancel and Print), profile and preferences.
// Everything shown comes from the server; anything a user typed is shown with textContent only.

const balanceText = document.getElementById("balance");
const ordersTable = document.getElementById("orders-table");
const ordersMessage = document.getElementById("orders-message");
const sinceForm = document.getElementById("since-form");
const sinceInput = document.getElementById("since");
const profileForm = document.getElementById("profile-form");
const savedText = document.getElementById("profile-saved");
const timerText = document.getElementById("session-timer");
const accentInput = document.getElementById("accent-color");

let orders = [];                         // the Customer's Orders as the server last sent them


// ── Who may see this page ──────────────────────────────────────────────────
me.then((user) => {
  if (user === null) {
    showError("page", "Can't reach the shop. Please try again.");
    return;
  }
  if (user.role !== "Customer") {        // Visitor → Log in, Admin → their own page
    window.location.href = user.role === "Admin" ? "/admin" : "/pages/login.html";
    return;
  }
  loadProfile();
  loadOrders();
});

// Shows a message in the box with id `${id}-error`
function showError(id, message) {
  const box = document.getElementById(id + "-error");
  box.textContent = message;
  box.hidden = false;
}

function hideErrors() {
  for (const box of document.querySelectorAll("#main-content .error")) {
    box.hidden = true;
  }
}

// A failed request: a lost session (401) goes to Log in, anything else is shown at the top
function showFailure(result) {
  if (result.status === 401) {
    window.location.href = "/pages/login.html";
    return;
  }
  showError("page", result.data?.error || "Something went wrong. Please try again.");
}

function showBalance(balance) {
  balanceText.textContent = "$" + balance;   // money arrives as text ("74.50"), shown as is
}


// ── Profile ────────────────────────────────────────────────────────────────
async function loadProfile() {
  const result = await api("GET", "/api/customer/profile");
  if (!result.ok) {
    showFailure(result);
    return;
  }
  const profile = result.data;
  profileForm.elements["profile-name"].value = profile.first_name + " " + profile.last_name;
  profileForm.elements["profile-email"].value = profile.email;
  profileForm.elements.phone.value = profile.phone;
  profileForm.elements.address.value = profile.address;
  showBalance(profile.balance);
}

// Phone and address only, with the same rules and messages as the server (accounts.js)
profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideErrors();
  savedText.textContent = "";
  const phone = profileForm.elements.phone.value;
  const address = profileForm.elements.address.value;
  if (!/^\d{1,15}$/.test(phone)) {
    showError("profile-phone", "Phone: digits only, up to 15.");
    return;
  }
  if (address.trim() === "" || address.length > 200) {
    showError("profile-address", "Address: required, up to 200 characters.");
    return;
  }

  const result = await api("PUT", "/api/customer/profile", { phone: phone, address: address });
  if (result.ok) {
    savedText.textContent = "Saved.";
    resetTimer();
  } else if (result.data?.field === "phone" || result.data?.field === "address") {
    showError("profile-" + result.data.field, result.data.error);
  } else {
    showFailure(result);
  }
});


// ── Orders ─────────────────────────────────────────────────────────────────
async function loadOrders() {
  const result = await api("GET", "/api/customer/orders");
  if (!result.ok) {
    showFailure(result);
    return;
  }
  orders = result.data;
  showOrders();
}

// Shows the Orders placed on or after the chosen date (all of them when no date is chosen)
function showOrders() {
  for (const old of ordersTable.querySelectorAll("tbody")) {
    old.remove();
  }
  const from = sinceInput.value === "" ? null : new Date(sinceInput.value + "T00:00"); // local midnight
  const shown = orders.filter((order) => from === null || new Date(order.placed_at) >= from);

  if (orders.length === 0) {
    ordersMessage.textContent = "No Orders yet.";
  } else if (shown.length === 0) {
    ordersMessage.textContent = "No Orders since that date.";
  } else {
    ordersMessage.textContent = "";
  }
  ordersTable.hidden = shown.length === 0;
  for (const order of shown) {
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

function makeButton(text, className) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  if (className !== "") {
    button.classList.add(className);
  }
  return button;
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
  addCell(row, order.status, "status");
  addCell(row, "$" + order.total, "");
  const actions = addCell(row, "", "actions");

  const printButton = makeButton("Print", "secondary");
  printButton.addEventListener("click", () => printOrder(group));
  actions.appendChild(printButton);

  if (order.status === "Placed") {       // only Placed Orders can be cancelled
    const cancelButton = makeButton("Cancel", "");
    cancelButton.addEventListener("click", () => cancelOrder(order, cancelButton));
    actions.appendChild(cancelButton);
  }

  for (const line of order.lines) {
    const lineRow = group.insertRow();
    lineRow.classList.add("line");
    addCell(lineRow, line.name + " × " + line.quantity, "").colSpan = 3;
    addCell(lineRow, "$" + line.purchase_price + " each", "");
    addCell(lineRow, "", "actions");
  }
  return group;
}

async function cancelOrder(order, button) {
  if (!confirm("Cancel this Order?\nOrder #" + order.id + ": $" + order.total + " goes back to your Balance.")) {
    return;
  }
  hideErrors();
  button.disabled = true;
  const result = await api("POST", "/api/customer/orders/" + order.id + "/cancel");
  if (result.ok) {
    showBalance(result.data.balance);
    resetTimer();
  } else if (result.status === 404) {
    showError("page", "This Order can't be cancelled any more (it may already be Cancelled).");
  } else {
    showFailure(result);
    button.disabled = false;
    return;
  }
  loadOrders();                          // the server's list is the truth (e.g. cancelled in another tab)
}

// Prints only this Order: the @media print rules hide the other <tbody> groups
function printOrder(group) {
  group.classList.add("print-this");
  document.body.classList.add("printing-one");
  window.print();                        // waits until the print dialog closes
  group.classList.remove("print-this");
  document.body.classList.remove("printing-one");
}

sinceInput.addEventListener("change", showOrders);
sinceForm.addEventListener("reset", () => {
  setTimeout(showOrders);                // the date is cleared only after the reset event
});
sinceForm.addEventListener("submit", (event) => {
  event.preventDefault();                // Enter in the date box must not reload the page
});


// ── Session-timeout countdown ──────────────────────────────────────────────
// The server ends a session after 30 idle minutes; every request starts the 30 minutes again.
// shortcut: counts only this page's requests (another tab can keep the session alive); fine for one tab.
const SESSION_MS = 30 * 60 * 1000;
let sessionEnds = Date.now() + SESSION_MS;     // the page load's /api/me just restarted it

function resetTimer() {
  sessionEnds = Date.now() + SESSION_MS;
}

const countdown = setInterval(function () {
  const left = Math.max(0, sessionEnds - Date.now());
  const minutes = Math.floor(left / 60000);
  const seconds = Math.floor(left / 1000) % 60;
  timerText.textContent = "If you stay idle, you'll be logged out in " +
    minutes + ":" + String(seconds).padStart(2, "0") + ".";
  if (left === 0) {
    clearInterval(countdown);
    timerText.textContent = "";
    showError("page", "Your session has ended. Please log in again.");
  }
}, 1000);


// ── Accent color (applied on every page by api.js) ─────────────────────────
const DEFAULT_ACCENT = accentInput.value;      // the HTML value: the Base --accent as hex
accentInput.value = document.documentElement.style.getPropertyValue("--accent") || DEFAULT_ACCENT;

accentInput.addEventListener("input", () => {
  localStorage.setItem("accent", accentInput.value);
  document.documentElement.style.setProperty("--accent", accentInput.value);
});

document.getElementById("accent-default").addEventListener("click", () => {
  localStorage.removeItem("accent");
  document.documentElement.style.removeProperty("--accent");
  accentInput.value = DEFAULT_ACCENT;
});
