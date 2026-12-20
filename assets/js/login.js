/* ============================================================================
 * login.js - account gate: login / register / one-click guest
 * ----------------------------------------------------------------------------
 * Everything is local to this browser: accounts live in localStorage under
 * `ctf-analyst-academy.accounts.v1`, the active name in
 * `ctf-analyst-academy.session.v1`, and progress is namespaced per account by
 * state.js (`ctf-analyst-academy.progress.v1@<user>`). Passwords are stored
 * as salted SHA-256 digests. Nothing is ever sent anywhere - this is a
 * convenience gate for a local training app, not server-side auth.
 *
 * Script order: runs after state.js/app.js so it can switch progress
 * namespaces (CTF.setUser) and re-render (CTF.render / CTF.go).
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";

  var CTF = (root.CTF = root.CTF || {});

  var ACCOUNTS_KEY = "ctf-analyst-academy.accounts.v1";
  var SESSION_KEY = "ctf-analyst-academy.session.v1";
  var GUEST_NAME = "guest";
  var MIN_PASS = 4;
  var USER_RE = /^[a-z0-9][a-z0-9_-]{2,19}$/;

  // ── Tiny storage wrapper (mirrors state.js: falls back to memory) ────────

  var memoryStore = {};
  var storage = (function () {
    try {
      var probe = "__auth_probe__";
      root.localStorage.setItem(probe, "1");
      root.localStorage.removeItem(probe);
      return root.localStorage;
    } catch (e) {
      return {
        getItem: function (key) {
          return Object.prototype.hasOwnProperty.call(memoryStore, key)
            ? memoryStore[key]
            : null;
        },
        setItem: function (key, value) {
          memoryStore[key] = String(value);
        },
        removeItem: function (key) {
          delete memoryStore[key];
        }
      };
    }
  })();

  // ── SHA-256 (sync, dependency-free) ──────────────────────────────────────

  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  /** UTF-8 encode a string into a byte array (handles surrogate pairs). */
  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        var c2 = str.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return out;
  }

  /**
   * Synchronous SHA-256 of a UTF-8 string, as lowercase hex.
   * @param {string} str - Input string
   * @returns {string} 64-character hex digest
   */
  function sha256(str) {
    var bytes = utf8Bytes(str);
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var hi = Math.floor(bitLen / 4294967296);
    var lo = bitLen >>> 0;
    bytes.push(
      (hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff,
      (lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff
    );

    var H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    var w = new Array(64);

    for (var off = 0; off < bytes.length; off += 64) {
      for (var t = 0; t < 16; t++) {
        w[t] = (
          (bytes[off + t * 4] << 24) |
          (bytes[off + t * 4 + 1] << 16) |
          (bytes[off + t * 4 + 2] << 8) |
          bytes[off + t * 4 + 3]
        ) | 0;
      }
      for (t = 16; t < 64; t++) {
        var s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        var s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }

      var a = H[0], b = H[1], c = H[2], d = H[3];
      var e = H[4], f = H[5], g = H[6], h = H[7];

      for (t = 0; t < 64; t++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e;
        e = (d + temp1) | 0;
        d = c; c = b; b = a;
        a = (temp1 + temp2) | 0;
      }

      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0;
      H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0;
      H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }

    var hex = "";
    for (var i = 0; i < 8; i++) {
      hex += ("00000000" + (H[i] >>> 0).toString(16)).slice(-8);
    }
    return hex;
  }

  // ── Account store ────────────────────────────────────────────────────────

  function readAccounts() {
    try {
      var parsed = JSON.parse(storage.getItem(ACCOUNTS_KEY) || "{}");
      return parsed && typeof parsed === "object" && parsed.users ? parsed : { users: {} };
    } catch (e) {
      return { users: {} };
    }
  }

  function writeAccounts(data) {
    try {
      storage.setItem(ACCOUNTS_KEY, JSON.stringify(data));
    } catch (e) { /* memory fallback already handled inside storage */ }
  }

  function makeSalt() {
    var s = "";
    for (var i = 0; i < 16; i++) {
      s += Math.floor(Math.random() * 16).toString(16);
    }
    return s;
  }

  function hashPassword(salt, password) {
    return sha256(salt + "\u0000" + password);
  }

  function getSession() {
    try {
      return storage.getItem(SESSION_KEY);
    } catch (e) {
      return null;
    }
  }

  function setSession(user) {
    try {
      if (user) storage.setItem(SESSION_KEY, user);
      else storage.removeItem(SESSION_KEY);
    } catch (e) { /* ignore */ }
  }

  // ── UI glue ──────────────────────────────────────────────────────────────

  /** Set by useServerSession(): when present, LOGOUT hits the PHP endpoint. */
  var serverLogoutUrl = "";

  function $(sel) {
    return root.document ? root.document.querySelector(sel) : null;
  }

  function showScreen(show) {
    var screen = $("#auth-screen");
    if (screen) screen.hidden = !show;
  }

  function updateChip(user) {
    var chip = $("#topbar-user");
    var label = $("#who-am-i");
    if (label) label.textContent = user || "-";
    if (chip) chip.hidden = !user;
  }

  function showError(message) {
    var box = $("#auth-error");
    if (!box) return;
    box.textContent = message || "";
    box.hidden = !message;
  }

  /**
   * Apply an authentication result to the app: switch the progress
   * namespace, toggle the gate, refresh the chip and re-render.
   * @param {string|null} user - Signed-in account, or null after logout
   */
  function finish(user) {
    if (typeof CTF.setUser === "function") CTF.setUser(user);
    showScreen(!user);
    updateChip(user);
    showError("");
    if (user && typeof CTF.render === "function") CTF.render();
    if (!user && typeof CTF.go === "function") CTF.go("dashboard");
  }

  /**
   * Apply a server-side (PHP) session: namespace progress under the server
   * account, hide the local gate, show the session display name in the chip
   * and point LOGOUT at the PHP endpoint. Called automatically at boot when
   * window.__CTF_PHP__ is injected by index.php; exposed for tests.
   *
   * @param {{name: string, display?: string, logoutUrl?: string}} session
   * @returns {boolean} True when a usable server session was applied
   */
  function useServerSession(session) {
    var name = String((session && session.name) || "");
    if (!name) return false;
    var display = String((session && session.display) || name);
    serverLogoutUrl = String((session && session.logoutUrl) || "");

    if (typeof CTF.setUser === "function" && CTF.activeUser() !== name) {
      CTF.setUser(name);
    }
    showScreen(false);
    updateChip(display);
    showError("");

    // Re-render only when the app has already booted (post-boot calls);
    // during page parse the boot sequence will render with the right state.
    if (root.document && root.document.readyState !== "loading"
        && typeof CTF.render === "function") {
      CTF.render();
    }
    return true;
  }

  // ── Public auth API ──────────────────────────────────────────────────────

  /**
   * Authentication facade. All operations are synchronous and local.
   * Every result is `{ ok: boolean, user?: string, error?: string }`.
   */
  CTF.auth = {
    sha256: sha256,

    /** Currently signed-in account name, or null. */
    current: function () {
      var session = getSession();
      if (!session) return null;
      if (!readAccounts().users[session]) {
        setSession(null);
        return null;
      }
      return session;
    },

    /** Create a new account and sign in to it. */
    register: function (username, password) {
      var name = String(username || "").trim().toLowerCase();
      if (!USER_RE.test(name)) {
        return { ok: false, error: "username: 3-20 chars, letters, digits, _ or -" };
      }
      if (name === GUEST_NAME) {
        return { ok: false, error: "'guest' is reserved - use the guest button" };
      }
      if (String(password || "").length < MIN_PASS) {
        return { ok: false, error: "password: at least " + MIN_PASS + " characters" };
      }
      var data = readAccounts();
      if (data.users[name]) {
        return { ok: false, error: "username already taken" };
      }
      var salt = makeSalt();
      data.users[name] = {
        s: salt,
        h: hashPassword(salt, password),
        guest: false,
        created: new Date().toISOString()
      };
      writeAccounts(data);
      setSession(name);
      finish(name);
      return { ok: true, user: name };
    },

    /** Sign in with username + password. */
    login: function (username, password) {
      var name = String(username || "").trim().toLowerCase();
      var data = readAccounts();
      var account = data.users[name];
      if (!account || account.guest) {
        return { ok: false, error: "no such account" };
      }
      if (hashPassword(account.s, String(password || "")) !== account.h) {
        return { ok: false, error: "wrong password" };
      }
      setSession(name);
      finish(name);
      return { ok: true, user: name };
    },

    /** One-click guest entry - creates the guest account on first use. */
    guest: function () {
      var data = readAccounts();
      if (!data.users[GUEST_NAME]) {
        data.users[GUEST_NAME] = {
          guest: true,
          created: new Date().toISOString()
        };
        writeAccounts(data);
      }
      setSession(GUEST_NAME);
      finish(GUEST_NAME);
      return { ok: true, user: GUEST_NAME };
    },

    /** Sign out and return to the gate (progress stays with the account). */
    logout: function () {
      setSession(null);
      finish(null);
      return { ok: true };
    },

    /** Apply a server-side (PHP) session - see useServerSession(). */
    useServerSession: useServerSession
  };

  // ── Screen wiring ────────────────────────────────────────────────────────

  function doLogin() {
    var userField = $("#auth-user");
    var passField = $("#auth-pass");
    var result = CTF.auth.login(
      userField ? userField.value : "",
      passField ? passField.value : ""
    );
    if (!result.ok) showError(result.error);
  }

  function doRegister() {
    var userField = $("#auth-user");
    var passField = $("#auth-pass");
    var result = CTF.auth.register(
      userField ? userField.value : "",
      passField ? passField.value : ""
    );
    if (!result.ok) showError(result.error);
  }

  function wire() {
    var loginBtn = $("#auth-login");
    if (loginBtn) loginBtn.addEventListener("click", doLogin);

    var registerBtn = $("#auth-register");
    if (registerBtn) registerBtn.addEventListener("click", doRegister);

    var guestBtn = $("#auth-guest");
    if (guestBtn) {
      guestBtn.addEventListener("click", function () {
        CTF.auth.guest();
      });
    }

    var passField = $("#auth-pass");
    if (passField) {
      passField.addEventListener("keydown", function (event) {
        if (event.key === "Enter") doLogin();
      });
    }

    var userField = $("#auth-user");
    if (userField) {
      userField.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          if (passField && !passField.value && userField.value) {
            passField.focus && passField.focus();
          } else {
            doLogin();
          }
        }
      });
    }

    var logoutBtn = $("#nav-logout");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", function () {
        if (serverLogoutUrl && root.location) {
          // PHP session mode: destroy the server session, then come back
          root.location.href = serverLogoutUrl;
          return;
        }
        CTF.auth.logout();
      });
    }
  }

  // ── Boot: restore session or show the gate ───────────────────────────────

  function boot() {
    wire();

    // PHP deploy path: index.php injects the server session before login.js
    var phpSession = root.__CTF_PHP__;
    if (phpSession && phpSession.name) {
      useServerSession(phpSession);
      return;
    }

    var user = CTF.auth.current();
    if (user) {
      showScreen(false);
      updateChip(user);
    } else {
      if (getSession() && typeof CTF.setUser === "function") {
        // session pointed at an account that no longer exists
        setSession(null);
        CTF.setUser(null);
      }
      showScreen(true);
      updateChip(null);
    }
  }

  boot();
})(typeof globalThis !== "undefined" ? globalThis : window);
