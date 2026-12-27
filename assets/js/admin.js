/* ============================================================================
 * admin.js - CTF Analyst Academy admin console
 * ----------------------------------------------------------------------------
 * Standalone console (admin/index.html) that is NOT deployed to the client
 * app: the client never loads or links this file. It runs on the same origin
 * so it shares the browser-local storage of the lab:
 *
 *   - Admin auth: a separate admin account (created on first visit with a
 *     setup form, then username/password sign-in), stored under its own key.
 *   - Account monitoring: lists every learner account plus each account's
 *     progress (XP, level, points, solved count, badges, sessions, last
 *     played) and flags ACTIVE / IDLE learners.
 *   - Challenge authoring: adds CTF questions into any of the lab
 *     categories. Saved challenges are persisted and the client app merges
 *     them automatically (CTF.loadAdminChallenges), so new questions appear
 *     in the lab without touching the client code.
 *
 * Built with CTF.el (text-only builder) - no innerHTML anywhere.
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";
  var CTF = root.CTF;
  var el = CTF.el;

  var ADMIN_KEY = "ctf-analyst-academy.admin.v1";
  var ADMIN_SESSION_KEY = "ctf-analyst-academy.admin.session.v1";
  var THEME_KEY = "ctf-theme";
  var ACTIVE_DAYS = 7;
  var MIN_PASS = 6;

  var THEMES = [
    { id: "night", label: "NIGHT", ico: "🌙" },
    { id: "ocean", label: "OCEAN", ico: "🌊" },
    { id: "blue",  label: "BLUE",  ico: "🔵" },
    { id: "white", label: "WHITE", ico: "☀️" }
  ];

  var ui = {
    view: "dashboard",
    filter: "",
    error: ""
  };

  /* ── storage helpers ──────────────────────────────────────────────────── */
  function readAdmin() {
    try {
      var raw = root.localStorage.getItem(ADMIN_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeAdmin(data) {
    try {
      root.localStorage.setItem(ADMIN_KEY, JSON.stringify(data));
    } catch (e) { /* ignore */ }
  }

  function getSession() {
    try {
      return root.localStorage.getItem(ADMIN_SESSION_KEY);
    } catch (e) {
      return null;
    }
  }

  function setSession(name) {
    try {
      if (name) root.localStorage.setItem(ADMIN_SESSION_KEY, name);
      else root.localStorage.removeItem(ADMIN_SESSION_KEY);
    } catch (e) { /* ignore */ }
  }

  /* ── admin auth ───────────────────────────────────────────────────────── */
  function isAdminSetup() {
    var data = readAdmin();
    return !!(data.username && data.salt && data.hash);
  }

  function isAdmin() {
    var name = getSession();
    if (!name) return false;
    return name === readAdmin().username;
  }

  function hashPassword(salt, password) {
    return CTF.auth.sha256(salt + "\u0000" + String(password || ""));
  }

  function setupAdmin(username, password) {
    var name = String(username || "").trim().toLowerCase();
    if (!/^[a-z0-9_-]{3,20}$/.test(name)) {
      return { ok: false, error: "username: 3-20 chars, letters, digits, _ or -" };
    }
    if (String(password || "").length < MIN_PASS) {
      return { ok: false, error: "password: at least " + MIN_PASS + " characters" };
    }
    if (isAdminSetup()) return { ok: false, error: "admin account already exists" };

    var salt = "";
    for (var i = 0; i < 16; i++) salt += Math.floor(Math.random() * 16).toString(16);
    writeAdmin({ username: name, salt: salt, hash: hashPassword(salt, password), created: new Date().toISOString() });
    setSession(name);
    return { ok: true, user: name };
  }

  function loginAdmin(username, password) {
    var data = readAdmin();
    var name = String(username || "").trim().toLowerCase();
    if (!data.username || name !== data.username) {
      return { ok: false, error: "no such admin account" };
    }
    if (hashPassword(data.salt, password) !== data.hash) {
      return { ok: false, error: "wrong password" };
    }
    setSession(name);
    return { ok: true, user: name };
  }

  function logoutAdmin() {
    setSession(null);
  }


  /* ── account monitoring ──────────────────────────────────────────────── */

  /**
   * List every learner account from the account store, with progress stats
   * read from each account's progress key.
   * @returns {Array} Account rows: { name, guest, created, xp, level, points,
   *   solved, badges, sessions, lastPlayed, active }
   */
  function accountRows() {
    var rows = [];
    try {
      var raw = root.localStorage.getItem("ctf-analyst-academy.accounts.v1");
      var data = raw ? JSON.parse(raw) : {};
      var users = data && data.users ? data.users : {};

      Object.keys(users).forEach(function (name) {
        var meta = users[name] || {};
        var row = {
          name: name,
          guest: !!meta.guest,
          created: meta.created || null,
          xp: 0,
          level: 1,
          points: 0,
          solved: 0,
          badges: 0,
          sessions: 0,
          lastPlayed: null,
          active: false
        };

        var progressRaw = root.localStorage.getItem(CTF.progressKeyFor(name));
        if (progressRaw) {
          try {
            var progress = JSON.parse(progressRaw);
            row.xp = progress.xp || 0;
            row.level = CTF.levelFromXp ? CTF.levelFromXp(row.xp).level : 1;
            row.points = progress.points || 0;
            row.solved = Object.keys(progress.solved || {}).length;
            row.badges = Object.keys(progress.badges || {}).length;
            row.sessions = progress.sessions || 0;
            row.lastPlayed = progress.lastPlayed || null;
            row.active = isActive(row.lastPlayed);
          } catch (e) { /* keep zeros */ }
        }
        rows.push(row);
      });
    } catch (e) { /* ignore */ }

    rows.sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return String(b.lastPlayed || "").localeCompare(String(a.lastPlayed || ""));
    });
    return rows;
  }

  function isActive(iso) {
    if (!iso) return false;
    var then = Date.parse(iso);
    if (isNaN(then)) return false;
    return (Date.now() - then) <= ACTIVE_DAYS * 24 * 60 * 60 * 1000;
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    return d.toISOString().replace("T", " ").slice(0, 16) + "Z";
  }

  /* ── theme (shared with the client) ───────────────────────────────────── */
  function getTheme() {
    try { return root.localStorage.getItem(THEME_KEY) || "white"; }
    catch (e) { return "white"; }
  }

  function applyTheme(id) {
    var t = THEMES.filter(function (x) { return x.id === id; })[0] || THEMES[0];
    var rootEl = root.document.documentElement;
    rootEl.classList.add("theme-anim");
    rootEl.setAttribute("data-theme", t.id);
    var ico = root.document.getElementById("admin-theme-ico");
    var label = root.document.getElementById("admin-theme-label");
    if (ico) ico.textContent = t.ico;
    if (label) label.textContent = t.label;
    root.setTimeout(function () { rootEl.classList.remove("theme-anim"); }, 500);
  }

  function initTheme() {
    applyTheme(getTheme());
    var btn = root.document.getElementById("admin-theme-toggle");
    if (btn) {
      btn.addEventListener("click", function () {
        var cur = getTheme();
        var idx = -1;
        THEMES.forEach(function (t, i) { if (t.id === cur) idx = i; });
        var next = THEMES[(idx + 1) % THEMES.length];
        try { root.localStorage.setItem(THEME_KEY, next.id); } catch (e) { /* ignore */ }
        applyTheme(next.id);
      });
    }
  }

  /* ── auth screen ──────────────────────────────────────────────────────── */
  function renderAuth() {
    var host = root.document.getElementById("admin-root");
    host.textContent = "";

    var setup = !isAdminSetup();
    var error = ui.error;

    var card = el("div", { class: "admin-auth-card" }, [
      el("div", { class: "admin-auth-brand" }, [
        el("span", { class: "admin-auth-ico", text: "🛡️" }),
        el("div", {}, [
          el("h1", { class: "admin-auth-title", text: "CTF ANALYST · ADMIN" }),
          el("p", { class: "admin-auth-sub", text: setup
            ? "Create the admin account to open the console."
            : "Sign in to the admin console." })
        ])
      ]),
      el("form", {
        class: "admin-auth-form",
        onsubmit: function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          var userInput = root.document.getElementById("admin-auth-user");
          var passInput = root.document.getElementById("admin-auth-pass");
          var confirmInput = root.document.getElementById("admin-auth-confirm");
          var user = userInput ? userInput.value : "";
          var pass = passInput ? passInput.value : "";
          var confirm = confirmInput ? confirmInput.value : "";

          if (setup) {
            if (confirm !== pass) {
              ui.error = "passwords do not match";
              renderAuth();
              return;
            }
            var res = setupAdmin(user, pass);
            if (!res.ok) {
              ui.error = res.error;
              renderAuth();
              return;
            }
          } else {
            var res2 = loginAdmin(user, pass);
            if (!res2.ok) {
              ui.error = res2.error;
              renderAuth();
              return;
            }
          }
          ui.error = "";
          renderShell();
        }
      }, [
        el("div", { class: "field" }, [
          el("label", { class: "field-label", text: "USERNAME" }),
          el("input", { class: "input", id: "admin-auth-user", type: "text", autocomplete: "username", placeholder: "admin" })
        ]),
        el("div", { class: "field" }, [
          el("label", { class: "field-label", text: "PASSWORD" }),
          el("input", { class: "input", id: "admin-auth-pass", type: "password", autocomplete: "current-password", placeholder: "••••••" })
        ]),
        setup ? el("div", { class: "field" }, [
          el("label", { class: "field-label", text: "CONFIRM PASSWORD" }),
          el("input", { class: "input", id: "admin-auth-confirm", type: "password", autocomplete: "new-password", placeholder: "••••••" })
        ]) : null,
        error ? el("div", { class: "admin-auth-error", text: error }) : null,
        el("button", { class: "btn primary big", type: "submit", text: setup ? "CREATE ADMIN ACCOUNT" : "SIGN IN" }),
        setup ? el("p", { class: "admin-auth-note", text: "The console is a separate admin page; the learner lab never links to it." }) : null
      ])
    ]);

    host.appendChild(card);
    var first = root.document.getElementById("admin-auth-user");
    if (first && first.focus) first.focus();
  }

  /* ── console shell ────────────────────────────────────────────────────── */
  function renderShell() {
    var host = root.document.getElementById("admin-root");
    host.textContent = "";

    var topbar = el("header", { class: "admin-topbar" }, [
      el("div", { class: "admin-brand" }, [
        el("span", { class: "admin-brand-ico", text: "🛡️" }),
        el("span", { class: "admin-brand-name", text: "CTF ANALYST · ADMIN CONSOLE" })
      ]),
      el("div", { class: "admin-topbar-tools" }, [
        el("div", { class: "admin-theme-pill" }, [
          el("span", { id: "admin-theme-ico", text: "" }),
          el("span", { id: "admin-theme-label", text: "" }),
          el("button", { class: "theme-toggle", id: "admin-theme-toggle", type: "button", text: "THEME" })
        ]),
        el("div", { class: "admin-user-chip" }, [
          el("span", { class: "admin-user-name", text: readAdmin().username || "admin" }),
          el("button", {
            class: "btn tiny ghost",
            type: "button",
            text: "LOGOUT",
            onclick: function () {
              logoutAdmin();
              ui.view = "dashboard";
              ui.error = "";
              renderAuth();
            }
          })
        ])
      ])
    ]);

    var nav = el("nav", { class: "admin-nav" }, [
      navBtn("dashboard", "DASHBOARD", "📊"),
      navBtn("accounts", "ACCOUNTS", "👥"),
      navBtn("challenges", "QUESTIONS", "🧩"),
      navBtn("add", "ADD QUESTION", "➕")
    ]);

    var main = el("main", { class: "admin-main", id: "admin-main" });
    host.appendChild(topbar);
    host.appendChild(nav);
    host.appendChild(main);

    renderView();
  }

  function navBtn(view, label, ico) {
    return el("button", {
      class: "nav-btn admin-nav-btn" + (ui.view === view ? " active" : ""),
      type: "button",
      onclick: function () {
        ui.view = view;
        renderShell();
      }
    }, [
      el("span", { class: "admin-nav-ico", text: ico }),
      el("span", { text: label })
    ]);
  }

  /* ── views ────────────────────────────────────────────────────────────── */
  function renderView() {
    var main = root.document.getElementById("admin-main");
    if (!main) return;
    main.textContent = "";

    if (ui.view === "dashboard") viewDashboard(main);
    else if (ui.view === "accounts") viewAccounts(main);
    else if (ui.view === "challenges") viewChallenges(main);
    else if (ui.view === "add") viewAddChallenge(main);
  }

  function statCard(label, value, sub) {
    return el("div", { class: "stat-card admin-stat" }, [
      el("div", { class: "stat-label", text: label }),
      el("div", { class: "stat-value", text: String(value) }),
      sub ? el("div", { class: "stat-sub", text: sub }) : null
    ]);
  }

  function sectionTitle(text, hint) {
    return el("div", { class: "admin-section-head" }, [
      el("h2", { class: "admin-section-title", text: text }),
      hint ? el("p", { class: "admin-section-hint", text: hint }) : null
    ]);
  }

  function viewDashboard(main) {
    var rows = accountRows();
    var activeCount = rows.filter(function (r) { return r.active; }).length;
    var totalSolved = rows.reduce(function (sum, r) { return sum + r.solved; }, 0);
    var totalXp = rows.reduce(function (sum, r) { return sum + r.xp; }, 0);
    var adminCount = CTF.adminChallenges ? CTF.adminChallenges().length : 0;

    main.appendChild(sectionTitle("CONSOLE OVERVIEW", "Lab accounts, activity and authored questions at a glance."));

    main.appendChild(el("div", { class: "admin-stat-grid" }, [
      statCard("ACCOUNTS", rows.length, rows.length + " registered learners"),
      statCard("ACTIVE", activeCount, "active within " + ACTIVE_DAYS + " days"),
      statCard("SOLVED", totalSolved, "total challenges solved"),
      statCard("XP", totalXp, "total experience earned"),
      statCard("QUESTIONS", CTF.DB.length, adminCount + " authored by admin")
    ]));

    var recent = rows.slice(0, 6);
    main.appendChild(sectionTitle("RECENT Activity"));
    if (recent.length === 0) {
      main.appendChild(emptyNote("No learner accounts yet. Sign in to the lab to create one."));
    } else {
      main.appendChild(el("div", { class: "admin-table-wrap" }, [
        accountTable(recent)
      ]));
    }
  }

  function emptyNote(text) {
    return el("div", { class: "admin-empty", text: text });
  }

  function accountTable(rows) {
    var head = el("thead", {}, [
      el("tr", {}, [
        el("th", { text: "ACCOUNT" }),
        el("th", { text: "XP" }),
        el("th", { text: "LVL" }),
        el("th", { text: "SOLVED" }),
        el("th", { text: "SESS" }),
        el("th", { text: "LAST PLAYED" }),
        el("th", { text: "STATUS" })
      ])
    ]);
    var body = el("tbody", {}, rows.map(function (r) {
      return el("tr", {}, [
        el("td", {}, [
          el("span", { class: "admin-cell-strong", text: r.name }),
          r.guest ? el("span", { class: "chip guest", text: "GUEST" }) : null
        ]),
        el("td", { class: "mono", text: String(r.xp) }),
        el("td", { class: "mono", text: String(r.level) }),
        el("td", { class: "mono", text: String(r.solved) }),
        el("td", { class: "mono", text: String(r.sessions) }),
        el("td", { class: "mono", text: fmtDate(r.lastPlayed) }),
        el("td", {}, [
          el("span", { class: "chip " + (r.active ? "ok" : "idle"), text: r.active ? "ACTIVE" : "IDLE" })
        ])
      ]);
    }));
    return el("table", { class: "admin-table" }, [head, body]);
  }

  function viewAccounts(main) {
    var rows = accountRows();
    var filter = ui.filter.trim().toLowerCase();
    var shown = filter
      ? rows.filter(function (r) { return r.name.indexOf(filter) !== -1; })
      : rows;

    main.appendChild(sectionTitle("ACCOUNTS", "Every learner account with its progress from the lab."));

    var search = el("div", { class: "field admin-search" }, [
      el("input", {
        class: "input",
        type: "search",
        placeholder: "Filter accounts by name…",
        value: ui.filter,
        oninput: function (ev) {
          ui.filter = ev && ev.target ? ev.target.value : "";
          renderView();
          var again = root.document.querySelector(".admin-search input");
          if (again) {
            again.value = ui.filter;
            again.focus();
          }
        }
      })
    ]);
    main.appendChild(search);

    if (shown.length === 0) {
      main.appendChild(emptyNote(filter ? "No accounts match “" + ui.filter + "”. " : "No learner accounts yet. "));
    } else {
      main.appendChild(el("div", { class: "admin-table-wrap" }, [accountTable(shown)]));
      main.appendChild(el("p", { class: "admin-section-hint", text: shown.length + " of " + rows.length + " accounts shown." }));
    }
  }

  function viewChallenges(main) {
    var list = CTF.adminChallenges ? CTF.adminChallenges() : [];

    main.appendChild(sectionTitle("AUTHORED QUESTIONS", "Questions added here are merged into the lab automatically."));

    main.appendChild(el("div", { class: "admin-actions-row" }, [
      el("button", {
        class: "btn primary",
        type: "button",
        text: "➕ ADD NEW QUESTION",
        onclick: function () { ui.view = "add"; renderShell(); }
      }),
      el("span", { class: "admin-section-hint", text: CTF.DB.length + " total questions in the lab" })
    ]));

    if (list.length === 0) {
      main.appendChild(emptyNote("No admin-authored questions yet. Use ADD NEW QUESTION to create one."));
      return;
    }

    var head = el("thead", {}, [
      el("tr", {}, [
        el("th", { text: "ID" }),
        el("th", { text: "TITLE" }),
        el("th", { text: "CATEGORY" }),
        el("th", { text: "DIFFICULTY" }),
        el("th", { text: "POINTS" }),
        el("th", { text: "HINTS" }),
        el("th", { text: "" })
      ])
    ]);
    var body = el("tbody", {}, list.map(function (c) {
      return el("tr", {}, [
        el("td", { class: "mono", text: c.id }),
        el("td", {}, [el("span", { class: "admin-cell-strong", text: c.title })]),
        el("td", {}, [el("span", { class: "chip", text: c.category })]),
        el("td", {}, [el("span", { class: "chip", text: c.difficulty })]),
        el("td", { class: "mono", text: String(c.points) }),
        el("td", { class: "mono", text: String((c.hints || []).length) }),
        el("td", {}, [
          el("button", {
            class: "btn tiny danger",
            type: "button",
            text: "DELETE",
            onclick: function () {
              CTF.removeAdminChallenge(c.id);
              renderView();
            }
          })
        ])
      ]);
    }));
    main.appendChild(el("div", { class: "admin-table-wrap" }, [
      el("table", { class: "admin-table" }, [head, body])
    ]));
  }

  function difficultyOptions(selected) {
    return CTF.DIFFICULTIES.map(function (d) {
      return el("option", {
        value: d.id,
        text: d.label,
        selected: d.id === selected ? true : undefined
      });
    });
  }

  function categoryOptions(selected) {
    return CTF.CATEGORIES.map(function (c) {
      return el("option", {
        value: c.id,
        text: c.icon + "  " + c.id,
        selected: c.id === selected ? true : undefined
      });
    });
  }

  function viewAddChallenge(main) {
    main.appendChild(sectionTitle("ADD CTF QUESTION", "The question appears in the lab for every learner after saving."));

    var form = el("form", { class: "admin-form", onsubmit: function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      submitAddChallenge();
    } }, [
      el("div", { class: "admin-form-grid" }, [
        field("TITLE", el("input", { class: "input", id: "adm-title", type: "text", placeholder: "The Shifted Message" })),
        field("CATEGORY", el("select", { class: "input", id: "adm-category" }, categoryOptions("Cryptography"))),
        field("DIFFICULTY", el("select", { class: "input", id: "adm-difficulty" }, difficultyOptions("Easy"))),
        field("POINTS (0 = difficulty default)", el("input", { class: "input", id: "adm-points", type: "number", min: "0", value: "0" }))
      ]),
      el("div", { class: "field" }, [
        el("label", { class: "field-label", text: "OBJECTIVE" }),
        el("textarea", { class: "input", id: "adm-objective", rows: "2", placeholder: "What should the learner figure out?" })
      ]),
      el("div", { class: "field" }, [
        el("label", { class: "field-label", text: "DESCRIPTION (story / scenario)" }),
        el("textarea", { class: "input", id: "adm-description", rows: "3", placeholder: "The scenario the learner reads when opening the question." })
      ]),
      el("div", { class: "admin-form-grid" }, [
        field("FLAG / ANSWER", el("input", { class: "input", id: "adm-flag", type: "text", placeholder: "CTF{...}" })),
        field("EVIDENCE TEXT (what the learner inspects)", el("textarea", { class: "input", id: "adm-text", rows: "4", placeholder: "The artifact content shown as EVIDENCE in the lab." }))
      ]),
      el("div", { class: "field" }, [
        el("label", { class: "field-label", text: "HINTS (one per line, up to 4)" }),
        el("textarea", { class: "input", id: "adm-hints", rows: "3", placeholder: "First hint…\nSecond hint…\nThird hint…" })
      ]),
      el("div", { class: "field" }, [
        el("label", { class: "field-label", text: "EXPLANATION (shown after a correct solve)" }),
        el("textarea", { class: "input", id: "adm-explanation", rows: "3", placeholder: "How the answer is reached." })
      ]),
      ui.error ? el("div", { class: "admin-auth-error", text: ui.error }) : null,
      el("div", { class: "admin-actions-row" }, [
        el("button", { class: "btn primary big", type: "submit", text: "SAVE QUESTION" }),
        el("button", {
          class: "btn ghost",
          type: "button",
          text: "CANCEL",
          onclick: function () { ui.view = "challenges"; ui.error = ""; renderShell(); }
        })
      ])
    ]);
    main.appendChild(form);
  }

  function field(label, control) {
    return el("div", { class: "field" }, [
      el("label", { class: "field-label", text: label }),
      control
    ]);
  }

  function submitAddChallenge() {
    var val = function (id) {
      var node = root.document.getElementById(id);
      return node ? node.value : "";
    };
    var title = val("adm-title");
    var category = val("adm-category");
    var difficulty = val("adm-difficulty");
    var points = val("adm-points");
    var flag = val("adm-flag");
    var hintsRaw = val("adm-hints");

    var hints = hintsRaw.split("\n").map(function (h) { return h.trim(); }).filter(Boolean).slice(0, 4);

    var result = CTF.addAdminChallenge({
      title: title,
      category: category,
      difficulty: difficulty,
      points: points === "" ? 0 : Number(points),
      objective: val("adm-objective"),
      description: val("adm-description"),
      explanation: val("adm-explanation"),
      flag: flag,
      hints: hints,
      data: { artifact: "text", text: val("adm-text") }
    });

    if (!result.ok) {
      ui.error = result.error;
      renderView();
      return;
    }

    ui.error = "";
    ui.view = "challenges";
    renderShell();
  }

  /* ── boot ─────────────────────────────────────────────────────────────── */
  function boot() {
    initTheme();
    if (isAdmin()) {
      renderShell();
    } else {
      ui.error = "";
      renderAuth();
    }
  }

  CTF.admin = {
    isAdmin: isAdmin,
    setupAdmin: setupAdmin,
    loginAdmin: loginAdmin,
    logoutAdmin: logoutAdmin,
    accountRows: accountRows,
    isActive: isActive,
    render: function () { return isAdmin() ? renderShell() : renderAuth(); }
  };

  if (root.document && root.document.addEventListener) {
    root.document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
