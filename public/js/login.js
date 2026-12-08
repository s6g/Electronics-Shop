// login.js: the Log in and Create an account forms on login.html.
// The browser checks only save a round trip: the server repeats every check (server/routes/accounts.js).

const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");

const BAD_LOGIN = "Email or password is incorrect";
const ERROR_SHOW_MS = 5000;              // errors hide themselves after 5 s
const hideTimers = {};                   // one timer per error box, so a new error isn't hidden early

// The same rules and messages as accounts.js. Each returns "" when the value is fine.
const NAME = /^[A-Za-z][A-Za-z' -]{0,49}$/;
const PHONE = /^\d{1,15}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RULES = {
  firstName: (value) => NAME.test(value) ? "" : "First name: letters, spaces, apostrophes and hyphens only, up to 50 characters.",
  lastName: (value) => NAME.test(value) ? "" : "Last name: letters, spaces, apostrophes and hyphens only, up to 50 characters.",
  email: (value) => value.length <= 100 && EMAIL.test(value) ? "" : "Email: enter a valid email address, up to 100 characters.",
  phone: (value) => PHONE.test(value) ? "" : "Phone: digits only, up to 15.",
  address: (value) => value.trim() !== "" && value.length <= 200 ? "" : "Address: required, up to 200 characters.",
  password: passwordMessage,
};


// Already logged in? This page isn't for you.
me.then((user) => {
  if (user && user.role !== undefined) {
    goToStart(user.role);
  }
});

function goToStart(role) {
  window.location.href = role === "Admin" ? "/admin" : "/index.html";
}


// Shows a message in the box with id `${id}-error`, then hides it after 5 s
function showError(id, message) {
  const box = document.getElementById(id + "-error");
  box.textContent = message;             // textContent: never innerHTML
  box.hidden = false;
  clearTimeout(hideTimers[id]);
  hideTimers[id] = setTimeout(function () {
    box.hidden = true;
  }, ERROR_SHOW_MS);
}

function hideErrors(form) {
  for (const box of form.querySelectorAll(".error")) {
    box.hidden = true;
  }
}


// Password rule: counts each kind of character, then lists what is missing (one per line)
function passwordMessage(password) {
  let letters = 0;
  let digits = 0;
  let symbols = 0;
  let others = 0;                        // spaces and anything not on an English keyboard
  let i = 0;
  while (i < password.length) {
    const ch = password[i];
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
      letters++;
    } else if (ch >= "0" && ch <= "9") {
      digits++;
    } else if (ch >= "!" && ch <= "~") { // the rest of the printable English keyboard
      symbols++;
    } else {
      others++;
    }
    i++;
  }

  let missing = "";
  if (password.length < 8 || password.length > 64) {
    missing += "\n• 8 to 64 characters (now " + password.length + ")";
  }
  if (letters === 0) missing += "\n• a letter";
  if (digits === 0) missing += "\n• a number";
  if (symbols === 0) missing += "\n• a symbol, e.g. ! # @ ?";
  if (others > 0) missing += "\n• English keyboard characters only, no spaces";
  return missing === "" ? "" : "Password needs:" + missing;
}

// Checks every Register field; shows each problem next to its field. Returns true if all are fine.
function validateForm(form) {
  let valid = true;
  for (const field of Object.keys(RULES)) {
    const input = form.elements[field];
    const message = RULES[field](input.value);
    if (message !== "") {
      showError("register-" + field, message);
      if (valid) {
        input.focus();                   // jump to the first problem
      }
      valid = false;
    }
  }
  return valid;
}


// ── Log in ─────────────────────────────────────────────────────────────────
loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();                // we send JSON with fetch instead
  hideErrors(loginForm);
  const button = loginForm.querySelector('[type="submit"]');
  button.disabled = true;                // one attempt at a time (each counts toward the limit)

  const result = await api("POST", "/api/login", {
    email: loginForm.elements.email.value,
    password: loginForm.elements.password.value,
  });
  button.disabled = false;

  if (result.ok) {
    goToStart(result.data.role);
    return;
  }
  // 401 is always the same vague message; 429 (too many attempts) and 0 (no server) keep their own
  const message = result.status === 401 ? BAD_LOGIN : result.data?.error || BAD_LOGIN;
  showError("login", message);
});


// ── Create an account ──────────────────────────────────────────────────────
registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideErrors(registerForm);
  if (!validateForm(registerForm)) {
    return;
  }
  const button = registerForm.querySelector('[type="submit"]');
  button.disabled = true;

  // The six named fields, exactly as typed (bad input is rejected, never rewritten)
  const result = await api("POST", "/api/register", Object.fromEntries(new FormData(registerForm)));
  button.disabled = false;

  if (result.ok) {
    goToStart(result.data.role);         // registering also logs the new Customer in
    return;
  }
  // 400 and 409 name the field; anything else (429, no server) goes under the buttons
  const field = result.data?.field;
  const where = RULES[field] !== undefined ? "register-" + field : "register";
  showError(where, result.data?.error || "Something went wrong. Please try again.");
});

registerForm.addEventListener("reset", () => {
  hideErrors(registerForm);
});
