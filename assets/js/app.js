/* ============================================================================
 * app.js - UI controller: navigation, challenge flow, hints, writeups, HUD
 * ----------------------------------------------------------------------------
 * Plain DOM, no framework, no build step, no network. Works from file:// as
 * well as from a static server.
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";
  var CTF = root.CTF;
  var el = CTF.el;

  // ── DOM Helpers ──────────────────────────────────────────────────────────

  /**
   * Shorthand querySelector on the document.
   * @param {string} selector - CSS selector string.
   * @returns {Element|null} The first matching element, or null.
   */
  function $(selector) {
    return document.querySelector(selector);
  }

  /**
   * Remove all child nodes from an element.
   * @param {Element} node - The DOM node to empty.
   * @returns {Element} The same node, now empty.
   */
  function clear(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
    return node;
  }

  // ── UI Session State ────────────────────────────────────────────────────

  /** @type {Object} Mutable session state shared across all views. */
  var ui = {
    view: "dashboard",
    param: null,
    filters: {
      category: "ALL",
      difficulty: "ALL",
      status: "ALL",
      pointsMin: null,
      pointsMax: null,
      query: ""
    },
    sort: "default",
    challenge: null,          // challenge object currently open (curated or generated)
    generated: false,
    hintsUsed: 0,
    revealed: [false, false, false],
    attempts: 0,
    missionHints: {}, // learning-path mission id -> hints used
    missionAttempts: {}, // learning-path mission id -> attempts,
    guidePrompted: false, // first-run guide already shown this entry
    handles: null, // artifact handles (terminal / labs)
    lastResult: null,
    toastTimer: null
  };
  CTF.ui = ui;

  // ── Toast Notifications ─────────────────────────────────────────────────

  /** Duration in ms before a toast auto-removes itself. */
  var TOAST_LIFETIME_MS = 6000;

  /**
   * Display a temporary toast notification.
   * @param {string|string[]} lines - One message string, or an array of lines.
   * @param {string}          [kind="info"] - Toast variant: "info", "badge", "bad".
   */
  function toast(lines, kind) {
    var box = $("#toast-zone");
    if (!box) return;

    var lineArray = Array.isArray(lines) ? lines : [lines];
    var node = el("div", { class: "toast " + (kind || "info") }, lineArray.map(function (line) {
      return el("div", { text: String(line) });
    }));

    box.appendChild(node);

    setTimeout(function removeToast() {
      if (node.parentNode) {
        node.parentNode.removeChild(node);
      }
    }, TOAST_LIFETIME_MS);
  }
  CTF.toast = toast;

  /**
   * Show a toast for each newly-earned badge.
   * @param {Array} badges - Array of badge objects with {icon, name, desc}.
   */
  function announceBadges(badges) {
    if (!badges || !badges.length) return;

    var messages = ["BADGE UNLOCKED"].concat(
      badges.map(function (badge) {
        return badge.icon + "  " + badge.name + " - " + badge.desc;
      })
    );
    toast(messages, "badge");
  }

  // ── HUD (Heads-Up Display) ──────────────────────────────────────────────

  /**
   * Refresh all HUD elements (level, XP, points, solved count, badges, footer).
   */
  function renderHud() {
    var state = CTF.getState();
    var level = CTF.levelFromXp(state.xp);
    var xpPercent = Math.min(100, Math.round((level.into / level.needed) * 100));

    /**
     * Set the text content of an element found by selector.
     * @param {string} selector - CSS selector.
     * @param {string} text     - Text to assign.
     */
    var setText = function (selector, text) {
      var node = $(selector);
      if (node) node.textContent = text;
    };

    setText("#hud-level", "LEVEL " + level.level);
    setText("#hud-xp", state.xp + " XP");
    setText("#hud-points", state.points + " PTS");
    setText("#hud-solved", CTF.solvedIds().length + "/" + CTF.DB.length);
    setText("#hud-badges", Object.keys(state.badges).length + "/" + CTF.BADGES.length);

    var xpBar = $("#hud-xp-bar");
    if (xpBar) xpBar.style.width = xpPercent + "%";

    var rankNode = $("#hud-rank");
    if (rankNode) {
      rankNode.textContent = "next level in " + (level.needed - level.into) + " XP";
    }

    setText(
      "#footer-counts",
      CTF.DB.length + " challenges - " +
      CTF.CATEGORIES.length + " categories - " +
      CTF.DIFFICULTIES.length + " difficulty tiers - " +
      (CTF.CAMPAIGN_META || []).length + " campaigns - " +
      CTF.BADGES.length + " badges - " +
      CTF.stats().points.toLocaleString("en-US") + " points"
    );
  }

  // ── Navigation ──────────────────────────────────────────────────────────

  /**
   * Navigate to a view, optionally with a parameter (e.g. campaign id).
   * @param {string} view  - View name: "dashboard", "challenges", "challenge", etc.
   * @param {*}      [param] - Optional parameter passed to the view.
   */
  function go(view, param) {
    ui.view = view;
    ui.param = param === undefined ? null : param;

    if (view !== "challenge") {
      ui.challenge = null;
      ui.generated = false;
    }

    render();

    var main = $("#main");
    if (main && main.scrollIntoView) {
      try { root.scrollTo(0, 0); } catch (scrollError) { }
    }
  }
  CTF.go = go;

  /**
   * Open a specific challenge in the challenge view.
   * Resets all per-challenge session state (hints, attempts, result).
   * @param {Object}  challenge  - Challenge data object.
   * @param {boolean} generated  - True if this is a procedurally generated challenge.
   */
  function openChallenge(challenge, generated) {
    ui.challenge = challenge;
    ui.generated = !!generated;
    ui.hintsUsed = 0;
    ui.revealed = [false, false, false];
    ui.attempts = 0;
    ui.lastResult = null;
    ui.view = "challenge";
    ui.param = challenge.id;
    render();
  }
  CTF.openChallenge = openChallenge;

  // ── Shared Widgets ──────────────────────────────────────────────────────

  /**
   * Create a small label chip element.
   * @param {string} text      - Display text for the chip.
   * @param {string} [cssClass] - Additional CSS class (e.g. "skill").
   * @returns {Element} The chip <span>.
   */
  function chip(text, cssClass) {
    return el("span", { class: "chip " + (cssClass || ""), text: text });
  }

  /**
   * Create a chip element styled for a difficulty level.
   * @param {string} difficultyId - Difficulty identifier (e.g. "Beginner", "Expert").
   * @returns {Element} The styled difficulty chip.
   */
  function difficultyChip(difficultyId) {
    var info = CTF.difficulty(difficultyId);
    return el("span", {
      class: "chip diff",
      text: info.label,
      style: "border-color:" + info.color + ";color:" + info.color
    });
  }

  /**
   * Build a clickable challenge card for grid display.
   * @param {Object} challengeData        - The challenge object.
   * @param {Object} [opts]               - Display options.
   * @param {boolean} [opts.showCampaign] - If true, show campaign/stage info.
   * @returns {Element} The card element.
   */
  function challengeCard(challengeData, opts) {
    opts = opts || {};
    var category = CTF.categoryById(challengeData.category) || { icon: "", short: challengeData.category };
    var solved = CTF.isSolved(challengeData.id);

    var cardClasses = "card challenge-card" +
      (solved ? " solved" : "") +
      (challengeData.difficulty === "Expert" ? " expert" : "");

    var card = el("div", {
      class: cardClasses,
      tabindex: "0",
      role: "button",
      onclick: function handleCardClick() {
        openChallenge(challengeData, !!challengeData.generated);
      },
      onkeydown: function handleCardKeydown(event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openChallenge(challengeData, !!challengeData.generated);
        }
      }
    }, [
      /* Top row: ID + status badges */
      el("div", { class: "card-top" }, [
        el("span", { class: "card-id mono", text: challengeData.id }),
        solved
          ? el("span", { class: "card-solved", text: "SOLVED" })
          : null,
        challengeData.generated
          ? el("span", { class: "card-gen", text: "PRACTICE" })
          : null
      ]),

      /* Title */
      el("div", { class: "card-title", text: challengeData.title }),

      /* Metadata row: category, difficulty, points */
      el("div", { class: "card-meta" }, [
        el("span", { class: "chip cat", text: category.icon + " " + category.short }),
        difficultyChip(challengeData.difficulty),
        el("span", { class: "chip pts", text: challengeData.points + " pts" })
      ]),

      /* Objective summary */
      el("div", { class: "card-objective", text: challengeData.objective || "" }),

      /* Campaign info (optional) */
      (opts.showCampaign && challengeData.campaign)
        ? el("div", {
          class: "card-campaign mono",
          text: challengeData.campaign + " - stage " + challengeData.stage + " of 5"
        })
        : null
    ]);

    return card;
  }

  /**
   * Build a small statistics card with value, label, and optional subtitle.
   * @param {string}        label - Stat label (e.g. "LEVEL").
   * @param {string|number} value - Stat value.
   * @param {string}        [sub] - Subtitle text.
   * @returns {Element} The stat card element.
   */
  function statCard(label, value, sub) {
    return el("div", { class: "stat-card" }, [
      el("div", { class: "stat-value", text: String(value) }),
      el("div", { class: "stat-label", text: label }),
      sub ? el("div", { class: "stat-sub", text: sub }) : null
    ]);
  }

  // ══════════════════════════════════════════════════════════════════════════
  //  VIEWS
  // ══════════════════════════════════════════════════════════════════════════

  // ── Daily quotes ("kata kata harian") ───────────────────────────────────

  /** Rotating analyst/hacker-themed quotes, one per day (deterministic). */
  var DAILY_QUOTES = [
    { text: "Every challenge solved is a checkpoint saved on your map.", by: "CTF Analyst Academy" },
    { text: "Analysis is the art of asking the right questions.", by: "CTF Analyst Academy" },
    { text: "Read the data, follow the trail, trust the evidence.", by: "CTF Analyst Academy" },
    { text: "A hacker is cooked when the details stop hiding.", by: "CTF Analyst Academy" },
    { text: "Learn by doing, win by thinking.", by: "CTF Analyst Academy" },
    { text: "The flag is never hidden - only mislabeled.", by: "CTF Analyst Academy" },
    { text: "Patience and curiosity: the analyst's sharpest tools.", by: "CTF Analyst Academy" },
    { text: "Every error message is a hint waiting to be read.", by: "CTF Analyst Academy" },
    { text: "Small steps, sharp focus, steady progress.", by: "CTF Analyst Academy" },
    { text: "Verify before you trust - that is the analyst mindset.", by: "CTF Analyst Academy" }
  ];

  /** Pick the quote for today, stable for the whole day. */
  function dailyQuote() {
    var day = CTF.todayKey();
    var idx = Math.abs(CTF.hashString(day)) % DAILY_QUOTES.length;
    return DAILY_QUOTES[idx];
  }

  // ── Dashboard View ──────────────────────────────────────────────────────

  /**
   * Render the main dashboard: hero stats, campaigns, categories, recent solves.
   * @param {Element} host - Container element to append into.
   */
  function viewDashboard(host) {
    var state = CTF.getState();
    var level = CTF.levelFromXp(state.xp);
    var daily = CTF.dailyChallenge();
    var dailyDone = CTF.dailyIsDone();
    var nextChallenge = CTF.nextChallenge(ui.challenge ? ui.challenge.id : null);
    var solvedList = CTF.solvedIds();

    /* Last 6 solved challenges, most recent first */
    var recentlySolved = solvedList.slice(-6).reverse().map(function (id) {
      return CTF.byId(id);
    }).filter(Boolean);

    // ── Hero section ──

    host.appendChild(el("section", { class: "panel hero" }, [
      el("div", { class: "hero-left" }, [
        el("h1", { text: "CTF ANALYST ACADEMY" }),
        el("div", { class: "welcome-banner" }, [
          el("span", { class: "welcome-label mono", text: "// WELCOME" }),
          el("span", { class: "welcome-text" }, [
            document.createTextNode("Welcome to CTF Analyst, "),
            el("strong", { text: CTF.activeUser() || "analyst" }),
            document.createTextNode(" — make hacker cooked!")
          ])
        ]),
        el("p", {
          class: "lede",
          text: CTF.DB.length + " offline challenges across " +
            CTF.CATEGORIES.length + " categories, " +
            (CTF.CAMPAIGN_META || []).length + " multi-stage mystery campaigns, " +
            CTF.BADGES.length + " badges and a procedural practice generator."
        }),
        (function () {
          var q = dailyQuote();
          return el("div", { class: "quote-card" }, [
            el("span", { class: "quote-mark mono", text: "“" }),
            el("p", { class: "quote-text", text: q.text }),
            el("p", { class: "quote-by mono", text: "— " + q.by + " · " + CTF.todayKey() })
          ]);
        })(),

        /* Summary stat cards */
        el("div", { class: "hero-stats" }, [
          statCard("LEVEL", level.level, level.into + " / " + level.needed + " XP"),
          statCard("POINTS", state.points, "database points earned"),
          statCard("SOLVED", solvedList.length + " / " + CTF.DB.length, CTF.noHintSolves() + " without a hint"),
          statCard("BADGES",
            Object.keys(state.badges).length + " / " + CTF.BADGES.length,
            CTF.perfectSolves() + " perfect investigations"
          )
        ]),

        /* Action buttons */
        el("div", { class: "hero-actions" }, [
          el("button", {
            class: "btn primary",
            text: "DAILY CHALLENGE",
            onclick: function handleDailyClick() {
              openChallenge(CTF.dailyChallenge(), false);
            }
          }),
          el("button", {
            class: "btn",
            text: "RANDOM UNSOLVED",
            onclick: function handleRandomClick() {
              var randomChallenge = CTF.randomChallenge(ui.filters);
              if (randomChallenge) {
                openChallenge(randomChallenge, false);
              } else {
                toast("Nothing left in that filter - well played.");
              }
            }
          }),
          nextChallenge
            ? el("button", {
              class: "btn",
              text: "CONTINUE: " + nextChallenge.id,
              onclick: function handleContinueClick() {
                openChallenge(nextChallenge, false);
              }
            })
            : null,
          el("button", {
            class: "btn ghost",
            text: "PRACTICE GENERATOR",
            onclick: function handlePracticeClick() {
              go("practice");
            }
          })
        ])
      ]),

      /* Daily challenge sidebar */
      el("div", { class: "hero-right" }, [
        el("div", { class: "daily-card" }, [
          el("div", {
            class: "daily-head",
            text: dailyDone ? "DAILY COMPLETE" : "TODAY'S DAILY"
          }),
          el("div", { class: "mono daily-date", text: CTF.todayKey() }),
          el("div", { class: "daily-title", text: daily.title }),
          el("div", { class: "card-meta" }, [
            el("span", { class: "chip cat", text: daily.category }),
            difficultyChip(daily.difficulty),
            el("span", { class: "chip pts", text: daily.points + " pts" })
          ]),
          el("div", {
            class: "daily-note",
            text: "Chosen deterministically from the local database - " +
              "the same challenge for everyone on this date, no network involved."
          }),
          el("button", {
            class: "btn primary",
            text: dailyDone ? "REVIEW" : "START DAILY",
            onclick: function handleStartDailyClick() {
              openChallenge(daily, false);
            }
          })
        ])
      ])
    ]));

    // ── Campaigns section ──

    var campaignSection = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { text: "MYSTERY ARCHIVE" }),
        el("button", {
          class: "btn tiny ghost",
          text: "ALL CAMPAIGNS",
          onclick: function handleAllCampaignsClick() {
            go("campaigns");
          }
        })
      ])
    ]);

    var campaignGrid = el("div", { class: "grid campaigns" });
    (CTF.CAMPAIGN_META || []).forEach(function (meta) {
      var progress = CTF.campaignProgress(meta.id);
      var progressPercent = Math.round((progress.done / progress.total) * 100);

      campaignGrid.appendChild(el("div", {
        class: "card campaign-card" + (progress.complete ? " complete" : ""),
        tabindex: "0",
        role: "button",
        onclick: function handleCampaignCardClick() {
          go("campaign", meta.id);
        },
        onkeydown: function handleCampaignCardKeydown(event) {
          if (event.key === "Enter") go("campaign", meta.id);
        }
      }, [
        el("div", { class: "card-top" }, [
          el("span", { class: "card-id mono", text: meta.id }),
          el("span", { class: "chip pts", text: meta.points + " pts" })
        ]),
        el("div", { class: "card-title", text: meta.title }),
        el("div", { class: "card-objective", text: meta.summary }),
        el("div", { class: "progress" }, [
          el("div", {
            class: "progress-bar",
            style: "width:" + progressPercent + "%"
          })
        ]),
        el("div", {
          class: "progress-label mono",
          text: progress.done + " / " + progress.total + " stages  -  " +
            progress.earned + " / " + progress.points + " pts"
        })
      ]));
    });
    campaignSection.appendChild(campaignGrid);
    host.appendChild(campaignSection);

    // ── Categories section ──

    var categorySection = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { text: "CATEGORIES" })
      ])
    ]);

    var categoryGrid = el("div", { class: "grid cats" });
    CTF.CATEGORIES.forEach(function (category) {
      var allInCategory = CTF.DB.filter(function (challenge) {
        return challenge.category === category.id;
      });
      var doneCount = CTF.solvedInCategory(category.id);
      var completionPercent = allInCategory.length
        ? Math.round((doneCount / allInCategory.length) * 100)
        : 0;

      categoryGrid.appendChild(el("div", {
        class: "card cat-card",
        tabindex: "0",
        role: "button",
        onclick: function handleCategoryClick() {
          ui.filters.category = category.id;
          go("challenges");
        },
        onkeydown: function handleCategoryKeydown(event) {
          if (event.key === "Enter") {
            ui.filters.category = category.id;
            go("challenges");
          }
        }
      }, [
        el("div", { class: "cat-icon", text: category.icon }),
        el("div", { class: "cat-name", text: category.id }),
        el("div", { class: "cat-blurb", text: category.blurb }),
        el("div", { class: "progress" }, [
          el("div", {
            class: "progress-bar",
            style: "width:" + completionPercent + "%"
          })
        ]),
        el("div", {
          class: "progress-label mono",
          text: doneCount + " / " + allInCategory.length + " solved"
        })
      ]));
    });
    categorySection.appendChild(categoryGrid);
    host.appendChild(categorySection);

    // ── Recently solved section ──

    if (recentlySolved.length) {
      var recentSection = el("section", { class: "panel" }, [
        el("div", { class: "panel-head" }, [
          el("h2", { text: "RECENTLY SOLVED" })
        ])
      ]);

      var recentList = el("div", { class: "list" });
      recentlySolved.forEach(function (challenge) {
        var record = state.solved[challenge.id];
        recentList.appendChild(el("div", { class: "list-row" }, [
          el("span", { class: "mono row-id", text: challenge.id }),
          el("span", { class: "row-title", text: challenge.title }),
          el("span", {
            class: "row-award mono",
            text: "+" + record.xp + " XP  +" + record.points + " PTS" +
              (record.perfect ? "  PERFECT" : "")
          })
        ]));
      });

      recentSection.appendChild(recentList);
      host.appendChild(recentSection);
    }
  }

  // ── Challenges List View ────────────────────────────────────────────────

  /**
   * Render the filterable, sortable challenge database list.
   * @param {Element} host - Container element to append into.
   */
  function viewChallenges(host) {
    var filters = ui.filters;
    var toolbar = el("div", { class: "toolbar" });

    /* Search input */
    var searchInput = el("input", {
      class: "input search",
      type: "search",
      placeholder: "search id, title, skill, objective...",
      value: filters.query,
      "aria-label": "search challenges"
    });
    searchInput.addEventListener("input", function handleSearchInput() {
      filters.query = searchInput.value;
      refreshResults();
    });

    /**
     * Build a labelled <select> dropdown for the filter toolbar.
     * @param {string}   label   - Visible label text.
     * @param {string}   value   - Currently selected value.
     * @param {Array}    options - Array of {value, label} option descriptors.
     * @param {Function} onPick  - Callback receiving the new value on change.
     * @returns {Element} The wrapping <label> element.
     */
    function select(label, value, options, onPick) {
      var selectEl = el("select", { class: "input", "aria-label": label });

      options.forEach(function (option) {
        var optionEl = el("option", { value: option.value, text: option.label });
        if (option.value === value) optionEl.selected = true;
        selectEl.appendChild(optionEl);
      });

      selectEl.addEventListener("change", function handleSelectChange() {
        onPick(selectEl.value);
        refreshResults();
      });

      return el("label", { class: "field" }, [
        el("span", { class: "field-label", text: label }),
        selectEl
      ]);
    }

    /* Assemble toolbar controls */
    toolbar.appendChild(searchInput);

    toolbar.appendChild(select(
      "category",
      filters.category,
      [{ value: "ALL", label: "all categories" }].concat(
        CTF.CATEGORIES.map(function (cat) {
          return { value: cat.id, label: cat.icon + " " + cat.id };
        })
      ),
      function onCategoryPick(value) { filters.category = value; }
    ));

    toolbar.appendChild(select(
      "difficulty",
      filters.difficulty,
      [{ value: "ALL", label: "all difficulties" }].concat(
        CTF.DIFFICULTIES.map(function (diff) {
          return { value: diff.id, label: diff.label + " (" + diff.min + "-" + diff.max + " pts)" };
        })
      ),
      function onDifficultyPick(value) { filters.difficulty = value; }
    ));

    toolbar.appendChild(select(
      "status",
      filters.status,
      [
        { value: "ALL", label: "solved + unsolved" },
        { value: "UNSOLVED", label: "unsolved only" },
        { value: "SOLVED", label: "solved only" }
      ],
      function onStatusPick(value) { filters.status = value; }
    ));

    toolbar.appendChild(select(
      "points",
      (filters.pointsMin || "") + "-" + (filters.pointsMax || ""),
      [
        { value: "-", label: "any points" },
        { value: "50-150", label: "50 - 150 (beginner/easy)" },
        { value: "200-300", label: "200 - 300 (medium)" },
        { value: "350-500", label: "350 - 500 (hard)" },
        { value: "600-1000", label: "600 - 1000 (expert)" }
      ],
      function onPointsPick(value) {
        if (value === "-") {
          filters.pointsMin = null;
          filters.pointsMax = null;
        } else {
          var parts = value.split("-");
          filters.pointsMin = +parts[0];
          filters.pointsMax = +parts[1];
        }
      }
    ));

    toolbar.appendChild(select(
      "sort",
      ui.sort,
      [
        { value: "default", label: "recommended order" },
        { value: "difficulty", label: "difficulty" },
        { value: "points-asc", label: "points (low to high)" },
        { value: "points-desc", label: "points (high to low)" },
        { value: "category", label: "category" },
        { value: "id", label: "id" }
      ],
      function onSortPick(value) { ui.sort = value; }
    ));

    toolbar.appendChild(el("button", {
      class: "btn ghost tiny",
      text: "RESET FILTERS",
      onclick: function handleResetFilters() {
        ui.filters = {
          category: "ALL",
          difficulty: "ALL",
          status: "ALL",
          pointsMin: null,
          pointsMax: null,
          query: ""
        };
        ui.sort = "default";
        render();
      }
    }));

    var resultCount = el("div", { class: "result-count mono" });
    var challengeGrid = el("div", { class: "grid challenges" });

    /**
     * Re-filter and re-render the challenge grid based on current filter state.
     */
    function refreshResults() {
      var matchingChallenges = CTF.sortChallenges(CTF.filterChallenges(filters), ui.sort);
      clear(challengeGrid);

      var solvedCount = matchingChallenges.filter(function (challenge) {
        return CTF.isSolved(challenge.id);
      }).length;

      resultCount.textContent =
        matchingChallenges.length + " challenge" +
        (matchingChallenges.length === 1 ? "" : "s") +
        "  |  " + solvedCount + " solved";

      matchingChallenges.forEach(function (challenge) {
        challengeGrid.appendChild(challengeCard(challenge, { showCampaign: true }));
      });

      if (!matchingChallenges.length) {
        challengeGrid.appendChild(el("div", {
          class: "empty",
          text: "No challenge matches those filters."
        }));
      }
    }

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { text: "CHALLENGE DATABASE" }),
        resultCount
      ]),
      toolbar,
      challengeGrid
    ]));

    refreshResults();
  }

  // ── Challenge Detail View ───────────────────────────────────────────────

  /**
   * Build an ASCII art box summarising a successful solve.
   * @param {Object} award     - Award data: {xp, points, bonuses}.
   * @param {Object} challenge - The solved challenge object.
   * @returns {string} Multi-line ASCII art string.
   */
  function asciiSolvedBox(award, challenge) {
    var skills = (challenge.skills || []).join(", ");

    var lines = [
      "CHALLENGE SOLVED",
      "",
      "FLAG ACCEPTED",
      "+" + award.xp + " XP",
      "+" + award.points + " POINTS",
      "SKILLS: " + (skills || "-")
    ];

    if (award.bonuses && award.bonuses.length) {
      lines.push("");
      award.bonuses.forEach(function (bonus) {
        lines.push("BONUS: " + bonus.label + " (+" + bonus.xp + " XP)");
      });
    }

    /* Determine box width from the longest line */
    var longestLineLength = Math.max.apply(null, lines.map(function (line) {
      return line.length;
    }));
    var MIN_BOX_WIDTH = 34;
    var boxWidth = Math.max(longestLineLength, MIN_BOX_WIDTH);

    var horizontalRule = "+" + new Array(boxWidth + 3).join("-") + "+";
    var outputLines = [horizontalRule];

    lines.forEach(function (line, index) {
      var padding = new Array(Math.max(0, boxWidth - line.length + 1)).join(" ");

      if (index === 0) {
        /* Center the title line */
        var leftPad = new Array(Math.floor((boxWidth - line.length) / 2 + 1)).join(" ");
        outputLines.push("| " + leftPad + line + padding + " |");
      } else {
        outputLines.push("| " + line + padding + " |");
      }
    });

    outputLines.push(horizontalRule);
    return outputLines.join("\n");
  }

  /**
   * Build the ASCII success box shown when a Guided Learning Path mission
   * is completed. Shows XP, bonuses and any badge awarded.
   * @param {Object} award   - Result from CTF.completeMission.
   * @param {Object} mission - The mission object.
   * @returns {string} Boxed ASCII text.
   */
  function asciiMissionBox(award, mission) {
    var lines = [
      "MISSION COMPLETE",
      "",
      "FLAG ACCEPTED",
      "+" + award.xp + " XP",
      "MISSION: " + mission.title
    ];

    if (award.badge) {
      lines.push("BADGE: " + award.badge.icon + " " + award.badge.name);
    }

    var longestLineLength = Math.max.apply(null, lines.map(function (line) {
      return line.length;
    }));
    var MIN_BOX_WIDTH = 34;
    var boxWidth = Math.max(longestLineLength, MIN_BOX_WIDTH);

    var horizontalRule = "+" + new Array(boxWidth + 3).join("-") + "+";
    var outputLines = [horizontalRule];

    lines.forEach(function (line, index) {
      var padding = new Array(Math.max(0, boxWidth - line.length + 1)).join(" ");
      if (index === 0) {
        var leftPad = new Array(Math.floor((boxWidth - line.length) / 2 + 1)).join(" ");
        outputLines.push("| " + leftPad + line + padding + " |");
      } else {
        outputLines.push("| " + line + padding + " |");
      }
    });

    outputLines.push(horizontalRule);
    return outputLines.join("\n");
  }

  /**
   * Render the full challenge detail view: header, briefing, evidence,
   * answer form, hints, and writeup.
   * @param {Element} host      - Container element.
   * @param {Object}  challenge - The challenge to display.
   */
  function viewChallenge(host, challenge) {
    if (!challenge) {
      host.appendChild(el("div", {
        class: "panel empty",
        text: "That challenge is not in the database."
      }));
      return;
    }

    var state = CTF.getState();
    var record = state.solved[challenge.id];
    var category = CTF.categoryById(challenge.category) || { icon: "", short: challenge.category };

    // ── Challenge header ──

    host.appendChild(el("section", { class: "panel challenge-head" }, [
      /* Breadcrumb navigation */
      el("div", { class: "crumbs" }, [
        el("button", {
          class: "btn tiny ghost",
          text: "<- BACK TO CTF",
          onclick: function handleBackClick() {
            go("challenges");
          }
        }),
        challenge.campaign
          ? el("button", {
            class: "btn tiny ghost",
            text: challenge.campaign + " STAGE " + challenge.stage,
            onclick: function handleCampaignBreadcrumbClick() {
              go("campaign", challenge.campaign);
            }
          })
          : null
      ]),

      /* Title row */
      el("div", { class: "challenge-title-row" }, [
        el("h1", { text: challenge.title }),
        record
          ? el("span", { class: "solved-tag", text: "SOLVED" })
          : null,
        challenge.generated
          ? el("span", { class: "solved-tag gen", text: "PRACTICE (XP ONLY)" })
          : null
      ]),

      /* Metadata chips */
      el("div", { class: "card-meta" }, [
        el("span", { class: "chip cat", text: category.icon + " " + challenge.category }),
        difficultyChip(challenge.difficulty),
        el("span", { class: "chip pts", text: challenge.points + " pts" }),
        el("span", { class: "chip mono", text: challenge.id }),
        el("span", { class: "chip xp", text: CTF.xpFor(challenge.difficulty) + " xp base" })
      ]),

      /* Learning objective */
      el("div", { class: "objective" }, [
        el("span", { class: "objective-label", text: "LEARNING OBJECTIVE" }),
        el("span", { class: "objective-text", text: challenge.objective || "" })
      ]),

      /* Skill tags */
      el("div", { class: "skills-row" }, (challenge.skills || []).map(function (skill) {
        return chip(skill, "skill");
      })),

      /* Procedural generation note */
      challenge.generated
        ? el("div", {
          class: "gen-note mono",
          text: "procedurally generated - seed " + challenge.seed +
            " - regenerate for a fresh item"
        })
        : null
    ]));

    // ── Briefing section ──

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "BRIEFING" })]),
      el("pre", { class: "mono briefing", text: challenge.description })
    ]));

    // ── Evidence / Lab section ──

    var artifactHost = el("div", { class: "artifact-host" });
    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "EVIDENCE / LAB" })]),
      artifactHost
    ]));

    try {
      ui.handles = CTF.renderArtifact(artifactHost, challenge);
    } catch (artifactError) {
      var errorMessage = artifactError && artifactError.message
        ? artifactError.message
        : artifactError;
      artifactHost.appendChild(el("div", {
        class: "error mono",
        text: "artifact renderer error: " + errorMessage
      }));
    }

    // ── Answer submission section ──

    var answerPanel = el("section", { class: "panel answer-panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "SUBMIT YOUR ANSWER" })])
    ]);
    var feedbackZone = el("div", { class: "feedback" });
    var solvedZone = el("div", { class: "solved-zone" });

    var isCodeChallenge = challenge.answer && challenge.answer.type === "code";
    var answerInput;

    if (isCodeChallenge) {
      answerInput = el("textarea", {
        class: "input mono code-input",
        rows: "12",
        spellcheck: "false",
        "aria-label": "your code solution",
        placeholder: "// write your function here and run the tests"
      });
      answerInput.value = (challenge.data && challenge.data.code) || "";
    } else {
      answerInput = el("textarea", {
        class: "input mono answer-input",
        rows: "2",
        spellcheck: "false",
        "aria-label": "your answer",
        placeholder: "FLAG{...} or the exact value the briefing asks for"
      });
    }

    var testOutputZone = el("div", { class: "test-output" });

    /**
     * Execute all test cases against the user's code and render results.
     * @returns {boolean} True if all tests passed.
     */
    function runTests() {
      var tests = (challenge.answer && challenge.answer.tests) || [];
      clear(testOutputZone);
      var allPassed = true;

      tests.forEach(function (testCase) {
        var result = CTF.runCode(answerInput.value + "\n__result = (" + testCase.call + ");");
        var passed = !result.error && String(result.result) === String(testCase.expect);

        if (!passed) allPassed = false;

        var statusText = passed ? "PASS  " : "FAIL  ";
        var detailText;
        if (passed) {
          detailText = "= " + result.result;
        } else if (result.error) {
          detailText = "error: " + result.error;
        } else {
          detailText = "got " + result.result + ", want " + testCase.expect;
        }

        testOutputZone.appendChild(el("div", {
          class: "test-row " + (passed ? "pass" : "fail")
        }, [
          el("span", { class: "mono", text: statusText + testCase.call }),
          el("span", { class: "mono", text: detailText })
        ]));
      });

      return allPassed;
    }

    /**
     * Handle answer submission: check correctness, record solve, show feedback.
     */
    function submitAnswer() {
      var userAnswer = answerInput.value;
      var isCorrect;

      if (isCodeChallenge) {
        var allTestsPassed = runTests();
        isCorrect = allTestsPassed && CTF.checkAnswer(challenge, userAnswer);
      } else {
        isCorrect = CTF.checkAnswer(challenge, userAnswer);
      }

      ui.attempts++;

      if (isCorrect) {
        var award = CTF.recordSolve(challenge, {
          hintsUsed: ui.hintsUsed,
          attempts: ui.attempts,
          daily: !challenge.generated && CTF.dailyChallenge().id === challenge.id,
          generated: !!challenge.generated
        });
        ui.lastResult = award;
        renderHud();

        /* Duplicate solve - no new award */
        if (award.repeat) {
          clear(feedbackZone);
          feedbackZone.appendChild(el("div", {
            class: "ok-line",
            text: "Already solved on " +
              new Date(award.previous.at).toLocaleString() +
              " - no duplicate award."
          }));
          return;
        }

        /* First-time solve */
        clear(feedbackZone);
        feedbackZone.appendChild(el("div", {
          class: "ok-line",
          text: "CORRECT on attempt " + ui.attempts + "."
        }));

        clear(solvedZone);
        solvedZone.appendChild(el("pre", {
          class: "mono ascii-box",
          text: asciiSolvedBox(award, challenge)
        }));
        solvedZone.appendChild(el("div", { class: "solved-actions" }, [
          el("button", {
            class: "btn primary",
            text: "VIEW WRITEUP",
            onclick: function handleViewWriteupClick() {
              showWriteup(true);
            }
          }),
          el("button", {
            class: "btn",
            text: "NEXT CHALLENGE",
            onclick: function handleNextChallengeClick() {
              var nextInCampaign;
              if (challenge.campaign) {
                /* Try the next campaign stage first */
                nextInCampaign = CTF.DB.filter(function (candidate) {
                  return candidate.campaign === challenge.campaign &&
                    candidate.stage === challenge.stage + 1;
                })[0];
              }
              var target = nextInCampaign || CTF.nextChallenge(challenge.id);

              if (target) {
                openChallenge(target, false);
              } else if (challenge.generated) {
                go("practice");
              } else {
                toast("That was the last unsolved challenge in this order.");
              }
            }
          }),
          el("button", {
            class: "btn ghost",
            text: "BACK TO CTF",
            onclick: function handleBackFromSolvedClick() {
              go(challenge.campaign ? "campaigns" : "challenges");
            }
          })
        ]));

        announceBadges(award.newBadges);
        CTF.evaluateBadges();
      } else {
        /* Incorrect answer */
        clear(feedbackZone);
        feedbackZone.appendChild(el("div", {
          class: "bad-line",
          text: "Not accepted yet (attempt " + ui.attempts +
            "). Re-read the briefing: the answer format is part of the task."
        }));

        var HINT_NUDGE_THRESHOLD = 2; // suggest hints after this many failed attempts
        if (ui.attempts >= HINT_NUDGE_THRESHOLD && ui.hintsUsed === 0) {
          feedbackZone.appendChild(el("div", {
            class: "hint-nudge",
            text: "Two attempts in - a hint is available, but hint 2 costs " +
              "10% of the points and hint 3 costs 25%."
          }));
        }
      }
    }

    var submitBtn = el("button", {
      class: "btn primary big",
      text: isCodeChallenge ? "RUN TESTS + SUBMIT" : "SUBMIT ANSWER",
      onclick: submitAnswer
    });

    answerInput.addEventListener("keydown", function handleAnswerKeydown(event) {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        submitAnswer();
      }
    });

    answerPanel.appendChild(el("div", { class: "answer-row" }, [answerInput, submitBtn]));
    answerPanel.appendChild(el("div", {
      class: "answer-help mono",
      text: isCodeChallenge
        ? "Ctrl/Cmd + Enter submits. Code runs in a sandboxed Function scope: no DOM, no network, no globals."
        : "Ctrl/Cmd + Enter submits. Comparison ignores case, spaces, underscores and quotes."
    }));
    answerPanel.appendChild(testOutputZone);
    answerPanel.appendChild(feedbackZone);
    answerPanel.appendChild(solvedZone);
    host.appendChild(answerPanel);

    // ── Hints section ──

    /** Penalty descriptions for each hint slot (indices 0, 1, 2). */
    var hintPenalties = ["free", "-10% of points", "-25% of points"];

    var hintPanel = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { text: "HINTS" }),
        el("span", { class: "mono hint-state", text: "" })
      ])
    ]);

    var hintStateLabel = hintPanel.querySelector(".hint-state");

    /**
     * Update the hint state label to show how many hints are used
     * and how many points remain if solved now.
     */
    function refreshHintState() {
      var awardedPoints = CTF.awardedPoints(challenge, ui.hintsUsed);
      hintStateLabel.textContent =
        ui.hintsUsed + " of 3 used  |  points if solved now: " +
        awardedPoints + " / " + challenge.points;
    }

    (challenge.hints || []).forEach(function (hintText, hintIndex) {
      var hintBody = el("div", { class: "hint-body mono", text: hintText });
      hintBody.style.display = "none";

      var hintButton = el("button", {
        class: "btn tiny",
        text: "HINT " + (hintIndex + 1) + " (" + hintPenalties[hintIndex] + ")",
        onclick: function handleHintClick() {
          /* Toggle visibility if already revealed */
          if (ui.revealed[hintIndex]) {
            hintBody.style.display =
              hintBody.style.display === "none" ? "block" : "none";
            return;
          }

          /* Confirm before revealing */
          var pointsBefore = CTF.awardedPoints(challenge, ui.hintsUsed);
          var pointsAfter = CTF.awardedPoints(challenge, ui.hintsUsed + 1);
          var confirmMsg =
            "Reveal hint " + (hintIndex + 1) + " of 3?\n\n" +
            "Cost: " + hintPenalties[hintIndex] + ".\n" +
            (hintIndex === 0
              ? "The first hint is free."
              : "Points on solve drop from " + pointsBefore + " to " + pointsAfter + ".");

          var confirmed = true;
          try { confirmed = root.confirm(confirmMsg); } catch (confirmError) { confirmed = true; }
          if (!confirmed) return;

          ui.revealed[hintIndex] = true;
          ui.hintsUsed = Math.max(ui.hintsUsed, hintIndex + 1);
          hintBody.style.display = "block";
          hintButton.textContent = "HINT " + (hintIndex + 1) + " (shown)";
          refreshHintState();
        }
      });

      var hintRowClass = "hint-row" + (ui.revealed[hintIndex] ? " revealed" : "");
      hintPanel.appendChild(el("div", { class: hintRowClass }, [hintButton, hintBody]));

      if (ui.revealed[hintIndex]) {
        hintBody.style.display = "block";
      }
    });

    refreshHintState();
    host.appendChild(hintPanel);

    // ── Writeup section ──

    var writeupPanel = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "WRITEUP" })])
    ]);
    var writeupBody = el("div", { class: "writeup-body" });
    writeupPanel.appendChild(writeupBody);
    host.appendChild(writeupPanel);

    /**
     * Render the writeup section content. Shows a locked message until solved
     * unless forced, then shows the reference writeup, solution steps, and
     * user notes.
     * @param {boolean} force - If true, show writeup even if not solved.
     */
    function showWriteup(force) {
      clear(writeupBody);

      if (!record && !force && !CTF.isSolved(challenge.id)) {
        /* Writeup is locked until solve */
        writeupBody.appendChild(el("div", {
          class: "locked",
          text: "The reference writeup unlocks when you solve this challenge. " +
            "Your own notes below are always available."
        }));
      } else {
        /* Reference writeup */
        writeupBody.appendChild(el("div", { class: "sub-head", text: "REFERENCE WRITEUP" }));
        writeupBody.appendChild(el("div", { class: "writeup-text", text: challenge.explanation || "" }));

        /* Solution steps (if any) */
        if (challenge.solutionSteps && challenge.solutionSteps.length) {
          writeupBody.appendChild(el("div", { class: "sub-head", text: "SOLUTION PATH" }));
          writeupBody.appendChild(el("ol", { class: "steps" },
            challenge.solutionSteps.map(function (step) {
              return el("li", { text: step });
            })
          ));
        }

        /* Flag reveal */
        writeupBody.appendChild(el("div", { class: "sub-head", text: "FLAG" }));
        writeupBody.appendChild(el("div", { class: "mono flag-line", text: challenge.flag || "" }));
      }

      /* User's own notes (always available) */
      writeupBody.appendChild(el("div", { class: "sub-head", text: "YOUR NOTES" }));
      var notesArea = el("textarea", {
        class: "input mono notes",
        rows: "8",
        spellcheck: "false",
        placeholder: "What did you try first? Which artifact mattered? " +
          "What would you write in a report?",
        "aria-label": "your writeup notes"
      });
      notesArea.value = CTF.getWriteup(challenge.id) || "";
      notesArea.addEventListener("input", function handleNotesInput() {
        CTF.setWriteup(challenge.id, notesArea.value);
      });
      writeupBody.appendChild(notesArea);

      /* Copy as Markdown action */
      writeupBody.appendChild(el("div", { class: "writeup-actions" }, [
        el("button", {
          class: "btn tiny ghost",
          text: "COPY AS MARKDOWN",
          onclick: function handleCopyMarkdownClick() {
            var markdown =
              "# " + challenge.id + " - " + challenge.title + "\n\n" +
              "- category: " + challenge.category + "\n" +
              "- difficulty: " + challenge.difficulty + "\n" +
              "- points: " + challenge.points + "\n" +
              "- solved: " + (record ? new Date(record.at).toISOString() : "not yet") + "\n\n" +
              "## Objective\n" + (challenge.objective || "") + "\n\n" +
              "## My notes\n" + (notesArea.value || "") + "\n";

            if (record) {
              markdown += "\n## Reference\n" + (challenge.explanation || "") + "\n";
            }

            copyText(markdown);
            toast("Writeup markdown copied to the clipboard.");
          }
        })
      ]));
    }

    /**
     * Copy text to the clipboard using the modern API, with a fallback
     * to the legacy execCommand approach.
     * @param {string} text - Text to copy.
     */
    function copyText(text) {
      try {
        if (root.navigator &&
          root.navigator.clipboard &&
          root.navigator.clipboard.writeText) {
          root.navigator.clipboard.writeText(text);
          return;
        }
      } catch (clipboardError) { /* fall through to legacy method */ }

      var tempArea = document.createElement("textarea");
      tempArea.value = text;
      document.body.appendChild(tempArea);
      tempArea.select();
      try { document.execCommand("copy"); } catch (execError) { }
      document.body.removeChild(tempArea);
    }

    showWriteup(false);

    // ── Previously-solved review box ──

    if (record) {
      // show the award box again for an already solved challenge
      var pseudoAward = {
        xp: record.xp,
        points: record.points,
        bonuses: [],
        attempts: record.attempts
      };

      solvedZone.appendChild(el("pre", {
        class: "mono ascii-box",
        text: asciiSolvedBox(pseudoAward, challenge)
      }));

      solvedZone.appendChild(el("div", {
        class: "solved-again mono",
        text: "solved " + new Date(record.at).toLocaleString() +
          "  |  hints used: " + record.hintsUsed +
          "  |  attempts: " + record.attempts +
          (record.perfect ? "  |  PERFECT INVESTIGATION" : "")
      }));

      solvedZone.appendChild(el("div", { class: "solved-actions" }, [
        el("button", {
          class: "btn primary",
          text: "VIEW WRITEUP",
          onclick: function handleReviewWriteupClick() {
            showWriteup(true);
          }
        }),
        el("button", {
          class: "btn",
          text: "NEXT CHALLENGE",
          onclick: function handleReviewNextClick() {
            var nextUnsolved = CTF.nextChallenge(challenge.id);
            if (nextUnsolved) openChallenge(nextUnsolved, false);
          }
        }),
        el("button", {
          class: "btn ghost",
          text: "BACK TO CTF",
          onclick: function handleReviewBackClick() {
            go("challenges");
          }
        })
      ]));
    }
  }

  // ── Campaigns List View ─────────────────────────────────────────────────

  /**
   * Render the campaigns overview: all campaigns with their progress.
   * @param {Element} host - Container element.
   */
  function viewCampaigns(host) {
    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { text: "MYSTERY ARCHIVE - 5 CAMPAIGNS" })
      ]),
      el("p", {
        class: "lede",
        text: "Each campaign is one investigation told in five stages. " +
          "Stages must be worked in order: every stage hands you a value " +
          "the next one needs, and closing a campaign means writing the " +
          "convergence summary, not just collecting five flags."
      })
    ]));

    (CTF.CAMPAIGN_META || []).forEach(function (meta) {
      var progress = CTF.campaignProgress(meta.id);
      var progressPercent = Math.round((progress.done / progress.total) * 100);

      var panel = el("section", {
        class: "panel campaign-panel" + (progress.complete ? " complete" : "")
      }, [
        el("div", { class: "panel-head" }, [
          el("h2", { text: meta.id + " - " + meta.title }),
          el("span", {
            class: "mono",
            text: progress.done + "/5 stages  -  " +
              progress.earned + "/" + meta.points + " pts"
          })
        ]),
        el("p", { class: "lede", text: meta.summary }),
        el("div", {
          class: "campaign-arc mono",
          text: (meta.arc || []).join("  ->  ")
        }),
        el("div", { class: "progress" }, [
          el("div", {
            class: "progress-bar",
            style: "width:" + progressPercent + "%"
          })
        ])
      ]);

      /* Stage list */
      var stageList = el("div", { class: "stage-list" });

      progress.stages.forEach(function (stage, stageIndex) {
        var isSolved = CTF.isSolved(stage.id);
        var isLocked = stageIndex > 0 && !CTF.isSolved(progress.stages[stageIndex - 1].id);

        /* Determine display text for stage state */
        var stageStateText;
        if (isSolved) {
          stageStateText = "SOLVED";
        } else if (isLocked) {
          stageStateText = "LOCKED (finish the previous stage)";
        } else {
          stageStateText = "READY";
        }

        /* Determine button text and style */
        var buttonText;
        if (isSolved) {
          buttonText = "REVIEW";
        } else if (isLocked) {
          buttonText = "LOCKED";
        } else {
          buttonText = "OPEN";
        }

        stageList.appendChild(el("div", {
          class: "stage-row" +
            (isSolved ? " solved" : "") +
            (isLocked ? " locked" : "")
        }, [
          el("span", { class: "stage-no mono", text: "S" + stage.stage }),
          el("span", { class: "stage-title", text: stage.title.split(": ")[1] || stage.title }),
          difficultyChip(stage.difficulty),
          el("span", { class: "chip pts", text: stage.points + " pts" }),
          el("span", { class: "stage-state mono", text: stageStateText }),
          el("button", {
            class: "btn tiny" + (isLocked ? " ghost" : " primary"),
            text: buttonText,
            onclick: function handleStageClick() {
              if (!isLocked) {
                openChallenge(stage, false);
              } else {
                toast("Finish stage " + stage.stage +
                  " first - each stage hands the next one a value.");
              }
            }
          })
        ]));
      });

      panel.appendChild(stageList);
      host.appendChild(panel);
    });
  }

  // ── Badges View ─────────────────────────────────────────────────────────

  /**
   * Render the badges gallery with earned/unearned state and progress bars.
   * @param {Element} host - Container element.
   */
  function viewBadges(host) {
    var state = CTF.getState();

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { text: "BADGES" }),
        el("span", {
          class: "mono",
          text: Object.keys(state.badges).length + " / " + CTF.BADGES.length + " earned"
        })
      ])
    ]));

    var badgeGrid = el("div", { class: "grid badges" });

    CTF.BADGES.forEach(function (badge) {
      var isEarned = !!state.badges[badge.id];
      var progress = CTF.badgeProgress(badge.id);
      var progressPercent = Math.round((progress.have / progress.need) * 100);

      var progressLabelText;
      if (isEarned) {
        progressLabelText = "earned " + new Date(state.badges[badge.id].at).toLocaleDateString();
      } else {
        progressLabelText = progress.have + " / " + progress.need;
      }

      badgeGrid.appendChild(el("div", {
        class: "card badge-card" + (isEarned ? " earned" : "")
      }, [
        el("div", { class: "badge-icon", text: badge.icon }),
        el("div", { class: "badge-name", text: badge.name }),
        el("div", { class: "badge-desc", text: badge.desc }),
        el("div", { class: "progress" }, [
          el("div", {
            class: "progress-bar",
            style: "width:" + progressPercent + "%"
          })
        ]),
        el("div", { class: "progress-label mono", text: progressLabelText })
      ]));
    });

    host.appendChild(badgeGrid);
  }

  // ── Progress View ───────────────────────────────────────────────────────

  /**
   * Render the analyst progress view: overall stats, per-category and
   * per-difficulty breakdowns, skill cloud, solve log, and data controls.
   * @param {Element} host - Container element.
   */
  function viewProgress(host) {
    var state = CTF.getState();
    var stats = CTF.stats();
    var level = CTF.levelFromXp(state.xp);

    // ── Overall stats ──

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "ANALYST PROGRESS" })]),
      el("div", { class: "hero-stats" }, [
        statCard("LEVEL", level.level, level.into + " / " + level.needed + " XP to next"),
        statCard("TOTAL XP", state.xp, "including bonuses"),
        statCard(
          "POINTS",
          state.points + " / " + stats.points,
          Math.round((state.points / stats.points) * 100) + "% of the database"
        ),
        statCard(
          "SOLVED",
          CTF.solvedIds().length + " / " + stats.total,
          CTF.noHintSolves() + " with no hint"
        ),
        statCard("PERFECT", CTF.perfectSolves(), "first try, no hint"),
        statCard("PRACTICE", state.generatorSolved || 0, "generated items solved")
      ])
    ]));

    // ── Per-category breakdown ──

    var categoryPanel = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "BY CATEGORY" })])
    ]);

    CTF.CATEGORIES.forEach(function (category) {
      var allInCategory = CTF.DB.filter(function (challenge) {
        return challenge.category === category.id;
      });
      if (!allInCategory.length) return;

      var doneCount = CTF.solvedInCategory(category.id);
      var completionPercent = Math.round((doneCount / allInCategory.length) * 100);

      categoryPanel.appendChild(el("div", { class: "bar-row" }, [
        el("span", { class: "bar-label", text: category.icon + " " + category.id }),
        el("div", { class: "progress wide" }, [
          el("div", {
            class: "progress-bar",
            style: "width:" + completionPercent + "%"
          })
        ]),
        el("span", { class: "mono bar-value", text: doneCount + "/" + allInCategory.length })
      ]));
    });
    host.appendChild(categoryPanel);

    // ── Per-difficulty breakdown ──

    var difficultyPanel = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "BY DIFFICULTY" })])
    ]);

    CTF.DIFFICULTIES.forEach(function (difficulty) {
      var allAtDifficulty = CTF.DB.filter(function (challenge) {
        return challenge.difficulty === difficulty.id;
      });
      var doneCount = allAtDifficulty.filter(function (challenge) {
        return CTF.isSolved(challenge.id);
      }).length;

      var completionPercent = allAtDifficulty.length
        ? Math.round((doneCount / allAtDifficulty.length) * 100)
        : 0;

      difficultyPanel.appendChild(el("div", { class: "bar-row" }, [
        el("span", {
          class: "bar-label",
          text: difficulty.label + " (" + difficulty.xp + " xp)"
        }),
        el("div", { class: "progress wide" }, [
          el("div", {
            class: "progress-bar",
            style: "width:" + completionPercent + "%;background:" + difficulty.color
          })
        ]),
        el("span", {
          class: "mono bar-value",
          text: doneCount + "/" + allAtDifficulty.length
        })
      ]));
    });
    host.appendChild(difficultyPanel);

    // ── Skills cloud ──

    var skillCounts = {};
    CTF.solvedIds().forEach(function (id) {
      var challenge = CTF.byId(id);
      if (!challenge) return;

      (challenge.skills || []).forEach(function (skill) {
        skillCounts[skill] = (skillCounts[skill] || 0) + 1;
      });
    });

    var sortedSkills = Object.keys(skillCounts).sort(function (skillA, skillB) {
      return skillCounts[skillB] - skillCounts[skillA];
    });

    var MAX_DISPLAYED_SKILLS = 40;
    var skillPanel = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "SKILLS PRACTISED" })])
    ]);

    if (sortedSkills.length) {
      skillPanel.appendChild(
        el("div", { class: "skills-cloud" },
          sortedSkills.slice(0, MAX_DISPLAYED_SKILLS).map(function (skill) {
            return chip(skill + " x" + skillCounts[skill], "skill");
          })
        )
      );
    } else {
      skillPanel.appendChild(el("div", {
        class: "empty",
        text: "Solve a challenge to start building your skill profile."
      }));
    }
    host.appendChild(skillPanel);

    // ── Solve log table ──

    var logPanel = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "SOLVE LOG" })])
    ]);

    var solveRows = CTF.solvedIds().map(function (id) {
      var solveRecord = state.solved[id];
      var challenge = CTF.byId(id);
      return [
        id,
        challenge ? challenge.title : "(generated)",
        solveRecord.difficulty || "",
        "+" + solveRecord.xp,
        "+" + solveRecord.points,
        String(solveRecord.hintsUsed),
        String(solveRecord.attempts),
        new Date(solveRecord.at).toLocaleString()
      ];
    }).reverse();

    var TABLE_HEADERS = ["ID", "TITLE", "DIFFICULTY", "XP", "PTS", "HINTS", "TRIES", "WHEN"];

    if (solveRows.length) {
      logPanel.appendChild(
        el("table", { class: "data-table" }, [
          el("thead", {}, [
            el("tr", {}, TABLE_HEADERS.map(function (header) {
              return el("th", { text: header });
            }))
          ]),
          el("tbody", {}, solveRows.map(function (row) {
            return el("tr", {}, row.map(function (cell) {
              return el("td", { text: cell });
            }));
          }))
        ])
      );
    } else {
      logPanel.appendChild(el("div", { class: "empty", text: "Nothing solved yet." }));
    }
    host.appendChild(logPanel);

    // ── Data controls (export / import / reset) ──

    var dataPanel = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "YOUR DATA (LOCAL ONLY)" })])
    ]);

    dataPanel.appendChild(el("p", {
      class: "lede",
      text: "Progress lives in this browser's localStorage (" +
        CTF.storageBackend + "). Nothing is uploaded, and no challenge " +
        "needs a network connection. Export a JSON backup any time."
    }));

    var fileInput = el("input", { type: "file", accept: "application/json", class: "input" });
    fileInput.addEventListener("change", function handleFileSelect() {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;

      var reader = new FileReader();
      reader.onload = function handleFileLoad() {
        try {
          CTF.importState(String(reader.result));
          toast("Progress imported.");
          render();
        } catch (importError) {
          var errorMsg = importError && importError.message
            ? importError.message
            : importError;
          toast("Import failed: " + errorMsg, "bad");
        }
      };
      reader.readAsText(file);
    });

    /** Delay in ms before revoking the blob URL after download. */
    var BLOB_REVOKE_DELAY_MS = 2000;

    dataPanel.appendChild(el("div", { class: "hero-actions" }, [
      /* Export button */
      el("button", {
        class: "btn",
        text: "EXPORT PROGRESS (JSON)",
        onclick: function handleExportClick() {
          var blob = new Blob([CTF.exportState()], { type: "application/json" });
          var blobUrl = URL.createObjectURL(blob);
          var downloadLink = el("a", { href: blobUrl, download: "ctf-analyst-academy-progress.json" });

          document.body.appendChild(downloadLink);
          downloadLink.click();
          document.body.removeChild(downloadLink);

          setTimeout(function revokeBlob() {
            URL.revokeObjectURL(blobUrl);
          }, BLOB_REVOKE_DELAY_MS);

          toast("Progress exported.");
        }
      }),

      /* Import button */
      el("button", {
        class: "btn ghost",
        text: "IMPORT PROGRESS",
        onclick: function handleImportClick() {
          fileInput.click();
        }
      }),

      /* Reset button */
      el("button", {
        class: "btn danger",
        text: "RESET ALL PROGRESS",
        onclick: function handleResetClick() {
          var confirmed = true;
          try {
            confirmed = root.confirm(
              "Erase all progress, badges, writeups and practice counts? " +
              "This cannot be undone."
            );
          } catch (confirmError) {
            confirmed = true;
          }
          if (!confirmed) return;

          CTF.resetState();
          toast("Progress reset.");
          render();
        }
      }),

      fileInput
    ]));
    host.appendChild(dataPanel);
  }

  // ── Guided Learning Path Views ───────────────────────────────────────────

  /**
   * Render the Guided Learning Path dashboard: overall progress, per-category
   * progress bars, and a mission list with completed / available / locked
   * states. Clicking an available mission opens the mission detail view.
   * @param {Element} host - Container element.
   */
  function viewLearning(host) {
    var progress = CTF.learningProgress();
    var totalDone = progress.reduce(function (sum, cat) { return sum + cat.done; }, 0);
    var totalMissions = CTF.LEARNING_TOTAL;
    var pct = totalMissions ? Math.round((totalDone / totalMissions) * 100) : 0;

    // ── Overall progress header ──

    var current = CTF.currentMission();
    host.appendChild(el("section", { class: "panel learning-hero" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { text: "GUIDED LEARNING PATH" })
      ]),
      el("p", {
        class: "lede",
        text: "A curated curriculum that builds analyst skills step by step. " +
          "Complete each mission to unlock the next. Every scenario, host and " +
          "artifact here is fictional and simulated."
      }),
      el("div", { class: "hero-stats" }, [
        statCard("PATH", totalDone + " / " + totalMissions, pct + "% complete"),
        statCard("CURRENT", current ? "IN PROGRESS" : "COMPLETE", current ? current.title : "all missions done"),
        statCard("CATEGORIES", progress.filter(function (c) { return c.complete; }).length + " / " + progress.length, "fully cleared")
      ])
    ]));

    // ── Overall progress bar ──

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "OVERALL PROGRESS" })]),
      el("div", { class: "bar-row" }, [
        el("span", { class: "bar-label", text: "Learning Path" }),
        el("div", { class: "progress wide" }, [
          el("div", { class: "progress-bar", style: "width:" + pct + "%" })
        ]),
        el("span", { class: "mono bar-value", text: pct + "%" })
      ])
    ]));

    // ── Category sections ──

    progress.forEach(function (cat) {
      var catMissions = CTF.LEARNING_BY_CATEGORY[cat.id] || [];
      var catPct = cat.total ? Math.round((cat.done / cat.total) * 100) : 0;

      var catPanel = el("section", {
        class: "panel learning-category" + (cat.complete ? " complete" : "") +
          (cat.unlocked ? "" : " locked")
      }, [
        el("div", { class: "panel-head" }, [
          el("div", {}, [
            el("h2", { text: cat.icon + " " + cat.id }),
            el("p", { class: "lede", text: cat.blurb })
          ]),
          el("span", {
            class: "mono bar-value",
            text: cat.done + "/" + cat.total
          })
        ]),
        el("div", { class: "bar-row" }, [
          el("span", { class: "bar-label", text: cat.complete ? "COMPLETE" : "PROGRESS" }),
          el("div", { class: "progress wide" }, [
            el("div", { class: "progress-bar", style: "width:" + catPct + "%" })
          ]),
          el("span", { class: "mono bar-value", text: catPct + "%" })
        ])
      ]);

      if (!cat.unlocked) {
        catPanel.appendChild(el("div", {
          class: "empty mono",
          text: "🔒 Locked - complete the previous category to unlock."
        }));
      }

      // Mission rows
      var missionList = el("div", { class: "stage-list" });
      catMissions.forEach(function (mission) {
        var status = CTF.missionStatus(mission);
        var statusIcon = status === "completed" ? "✓" : (status === "available" ? "▶" : "🔒");
        var statusText = status === "completed" ? "COMPLETED" : (status === "available" ? "AVAILABLE" : "LOCKED");

        var row = el("div", {
          class: "stage-row mission-row mission-" + status + (status === "completed" ? " solved" : ""),
          role: "button",
          tabindex: status === "available" ? "0" : "-1",
          onclick: status === "available" ? function () { go("mission", mission.id); } : null,
          onkeydown: status === "available" ? function (event) {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              go("mission", mission.id);
            }
          } : null
        }, [
          el("span", { class: "mission-status-ico", text: statusIcon }),
          el("div", { class: "stage-title" }, [
            el("div", { class: "mission-title", text: mission.title }),
            el("div", { class: "mission-meta" }, [
              difficultyChip(mission.difficulty),
              el("span", { class: "chip xp", text: mission.xp + " xp" }),
              el("span", { class: "chip mono", text: mission.id })
            ])
          ]),
          el("span", { class: "stage-state", text: statusText })
        ]);

        missionList.appendChild(row);
      });

      catPanel.appendChild(missionList);
      host.appendChild(catPanel);
    });

    // ── Data note ──

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "YOUR PROGRESS (LOCAL ONLY)" })]),
      el("p", {
        class: "lede",
        text: "Learning Path progress is saved in this browser's localStorage " +
          "(" + CTF.storageBackend + ") and survives reloads. It does not " +
          "automatically sync between devices. Use the export / import backup " +
          "on the PROGRESS page to move your progress between browsers."
      })
    ]));
  }

  /**
   * Render the detail view for a single Guided Learning Path mission:
   * scenario, objective, briefing, hints, answer input, validation,
   * explanation on completion, and XP/badge rewards.
   * @param {Element} host - Container element.
   * @param {Object} mission - Mission object from CTF.LEARNING_MISSIONS.
   */
  function viewMission(host, mission) {
    if (!mission) {
      host.appendChild(el("div", {
        class: "panel empty",
        text: "That mission is not in the learning path."
      }));
      return;
    }

    var alreadyDone = CTF.isMissionDone(mission.id);
    var localHints = ui.missionHints || (ui.missionHints = {});
    if (localHints[mission.id] === undefined) localHints[mission.id] = 0;
    if (ui.missionAttempts === undefined) ui.missionAttempts = {};
    if (ui.missionAttempts[mission.id] === undefined) ui.missionAttempts[mission.id] = 0;
    var hintsUsed = localHints[mission.id];
    var attempts = ui.missionAttempts[mission.id];

    // ── Header ──

    host.appendChild(el("section", { class: "panel challenge-head" }, [
      el("div", { class: "crumbs" }, [
        el("button", {
          class: "btn tiny ghost",
          text: "<- BACK TO LEARNING",
          onclick: function handleBackClick() { go("learning"); }
        }),
        el("button", {
          class: "btn tiny ghost",
          text: mission.category,
          onclick: function handleCatClick() { go("learning"); }
        })
      ]),
      el("div", { class: "challenge-title-row" }, [
        el("h1", { text: mission.title }),
        alreadyDone ? el("span", { class: "solved-tag", text: "COMPLETED" }) : null
      ]),
      el("div", { class: "card-meta" }, [
        el("span", { class: "chip cat", text: mission.category }),
        difficultyChip(mission.difficulty),
        el("span", { class: "chip xp", text: mission.xp + " xp" }),
        el("span", { class: "chip mono", text: mission.id })
      ]),
      el("div", { class: "objective" }, [
        el("span", { class: "objective-label", text: "LEARNING OBJECTIVE" }),
        el("span", { class: "objective-text", text: mission.objective })
      ])
    ]));

    // ── Scenario ──

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "SCENARIO" })]),
      el("p", { class: "lede", text: mission.scenario })
    ]));

    // ── Briefing / evidence ──

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "BRIEFING & EVIDENCE" })]),
      el("pre", { class: "mono briefing", text: mission.brief })
    ]));

    // ── Answer submission ──

    var answerPanel = el("section", { class: "panel answer-panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "SUBMIT YOUR ANSWER" })])
    ]);

    var feedbackZone = el("div", { class: "feedback" });
    var solvedZone = el("div", { class: "solved-zone" });

    var answerInput = el("textarea", {
      class: "input mono answer-input",
      rows: "2",
      spellcheck: "false",
      "aria-label": "your answer",
      placeholder: "FLAG{...} or the exact value the briefing asks for"
    });

    answerPanel.appendChild(el("div", { class: "answer-row" }, [
      answerInput,
      el("button", {
        class: "btn primary big",
        text: "SUBMIT ANSWER",
        onclick: submitMissionAnswer
      })
    ]));
    answerPanel.appendChild(el("div", {
      class: "answer-help mono",
      text: "Ctrl/Cmd + Enter submits. Comparison ignores case, spaces, underscores and quotes."
    }));
    answerInput.addEventListener("keydown", function handleKeydown(event) {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        submitMissionAnswer();
      }
    });
    answerPanel.appendChild(feedbackZone);
    answerPanel.appendChild(solvedZone);
    host.appendChild(answerPanel);

    // ── Hints ──

    var hintsPanel = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [
        el("h2", { text: "HINTS" }),
        el("span", { class: "mono hint-state", text: "" })
      ])
    ]);
    var hintStateLabel = hintsPanel.querySelector(".hint-state");
    var hintPenalties = ["free", "-10% of points", "-25% of points"];

    function refreshHintState() {
      var remaining = (mission.hints || []).length - hintsUsed;
      hintStateLabel.textContent =
        hintsUsed + " of " + (mission.hints || []).length + " used  |  " +
        (remaining > 0 ? remaining + " hint(s) left" : "all hints used");
    }

    (mission.hints || []).forEach(function (hintText, hintIndex) {
      var hintBody = el("div", { class: "hint-body mono", text: hintText });
      hintBody.style.display = "none";

      var hintButton = el("button", {
        class: "btn tiny",
        text: "HINT " + (hintIndex + 1) + " (free)",
        onclick: function handleHintClick() {
          if (hintsUsed > hintIndex) {
            hintBody.style.display = hintBody.style.display === "none" ? "block" : "none";
            return;
          }
          if (hintsUsed < hintIndex) return;

          var confirmed = true;
          try { confirmed = root.confirm("Reveal hint " + (hintIndex + 1) + "?\n\n" + hintPenalties[hintIndex] + "."); } catch (e) { confirmed = true; }
          if (!confirmed) return;

          localHints[mission.id] = Math.max(localHints[mission.id], hintIndex + 1);
          hintsUsed = localHints[mission.id];
          hintBody.style.display = "block";
          hintButton.textContent = "HINT " + (hintIndex + 1) + " (shown)";
          refreshHintState();
        }
      });

      var hintRowClass = "hint-row" + (hintsUsed > hintIndex ? " revealed" : "");
      hintsPanel.appendChild(el("div", { class: hintRowClass }, [hintButton, hintBody]));
      if (hintsUsed > hintIndex) hintBody.style.display = "block";
    });
    refreshHintState();
    host.appendChild(hintsPanel);

    // ── Submit logic ──

    function submitMissionAnswer() {
      var userAnswer = answerInput.value;
      var isCorrect = CTF.checkAnswer(mission, userAnswer);
      attempts++;
      ui.missionAttempts[mission.id] = attempts;

      if (isCorrect) {
        var award = CTF.completeMission(mission, {
          hintsUsed: hintsUsed,
          attempts: attempts
        });

        clear(feedbackZone);
        if (award.repeat) {
          feedbackZone.appendChild(el("div", {
            class: "ok-line",
            text: "Already completed - no duplicate award."
          }));
        } else {
          feedbackZone.appendChild(el("div", {
            class: "ok-line",
            text: "CORRECT on attempt " + attempts + ".  +" + award.xp + " XP"
          }));
          if (award.bonuses && award.bonuses.length) {
            award.bonuses.forEach(function (b) {
              feedbackZone.appendChild(el("div", { class: "ok-line", text: "  " + b.label + "  +" + b.xp + " XP" }));
            });
          }
          if (award.badge) {
            feedbackZone.appendChild(el("div", { class: "ok-line", text: "  " + award.badge.icon + "  " + award.badge.name + " unlocked!" }));
          }
          if (award.level) {
            feedbackZone.appendChild(el("div", { class: "ok-line", text: "  Level " + award.level.level + " (" + award.level.into + "/" + award.level.needed + " XP)" }));
          }

          clear(solvedZone);
          solvedZone.appendChild(el("div", { class: "solved-zone-inner" }, [
            el("pre", { class: "mono ascii-box", text: asciiMissionBox(award, mission) }),
            el("div", { class: "solved-actions" }, [
              el("button", {
                class: "btn primary",
                text: "EXPLANATION",
                onclick: function handleExpClick() { showExplanation(); }
              }),
              el("button", {
                class: "btn",
                text: "NEXT MISSION",
                onclick: function handleNextClick() {
                  var next = CTF.nextMission(mission.id);
                  if (next) { go("mission", next.id); }
                  else { toast("You have completed the entire Guided Learning Path!"); go("learning"); }
                }
              }),
              el("button", {
                class: "btn ghost",
                text: "BACK TO LEARNING",
                onclick: function handleBackClick() { go("learning"); }
              })
            ])
          ]));

          if (award.badge) announceBadges([award.badge]);
          renderHud();
        }
      } else {
        clear(feedbackZone);
        feedbackZone.appendChild(el("div", {
          class: "bad-line",
          text: "Not accepted yet (attempt " + attempts + "). Re-read the briefing."
        }));
        if (attempts >= 2 && hintsUsed === 0) {
          feedbackZone.appendChild(el("div", {
            class: "hint-nudge",
            text: "Two attempts in - a hint is available, free of XP penalty."
          }));
        }
      }
    }

    // ── Explanation (shown after completion) ──

    var explanationPanel = el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "EXPLANATION" })])
    ]);
    var explanationBody = el("div", { class: "writeup-body" });
    explanationPanel.appendChild(explanationBody);
    host.appendChild(explanationPanel);

    function showExplanation() {
      clear(explanationBody);
      explanationBody.appendChild(el("p", { class: "writeup-text", text: mission.explanation }));
    }

    if (alreadyDone) showExplanation();
  }

  // ── Practice Generator View ─────────────────────────────────────────────

  /**
   * Render the procedural practice generator: category/difficulty/seed
   * controls, generate and surprise buttons, and scoring explanation.
   * @param {Element} host - Container element.
   */
  function viewPractice(host) {
    var selectedCategory = ui.practiceCategory || "Cryptography";
    var selectedDifficulty = ui.practiceDifficulty || "Medium";
    var seed = ui.practiceSeed === undefined
      ? Math.floor(Math.random() * 1e9)
      : ui.practiceSeed;

    /* Intro panel */
    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "PRACTICE GENERATOR" })]),
      el("p", {
        class: "lede",
        text: "Procedural items built from local templates with a seeded random " +
          "generator - no network, no external question bank. Practice awards " +
          "XP only; it never changes your database point total. Every flag is " +
          "generated on the spot and is unique to that seed."
      }),
      el("div", {
        class: "mono gen-note",
        text: "categories: " + CTF.GENERATOR_CATEGORIES.join(", ")
      })
    ]));

    /* Controls toolbar */
    var controls = el("div", { class: "toolbar" });

    var categorySel = el("select", { class: "input", "aria-label": "practice category" });
    CTF.GENERATOR_CATEGORIES.forEach(function (categoryName) {
      var option = el("option", { value: categoryName, text: categoryName });
      if (categoryName === selectedCategory) option.selected = true;
      categorySel.appendChild(option);
    });

    var difficultySel = el("select", { class: "input", "aria-label": "practice difficulty" });
    CTF.DIFFICULTIES.forEach(function (difficulty) {
      var option = el("option", { value: difficulty.id, text: difficulty.label });
      if (difficulty.id === selectedDifficulty) option.selected = true;
      difficultySel.appendChild(option);
    });

    var seedInput = el("input", {
      class: "input mono seed",
      type: "text",
      value: String(seed),
      "aria-label": "seed"
    });

    controls.appendChild(el("label", { class: "field" }, [
      el("span", { class: "field-label", text: "category" }),
      categorySel
    ]));
    controls.appendChild(el("label", { class: "field" }, [
      el("span", { class: "field-label", text: "difficulty" }),
      difficultySel
    ]));
    controls.appendChild(el("label", { class: "field" }, [
      el("span", { class: "field-label", text: "seed" }),
      seedInput
    ]));

    /* Generate button */
    controls.appendChild(el("button", {
      class: "btn primary",
      text: "GENERATE",
      onclick: function handleGenerateClick() {
        ui.practiceCategory = categorySel.value;
        ui.practiceDifficulty = difficultySel.value;
        ui.practiceSeed = parseInt(seedInput.value, 10);

        if (isNaN(ui.practiceSeed)) {
          ui.practiceSeed = CTF.hashString(seedInput.value || "seed");
        }

        var generated = CTF.generateChallenge({
          category: ui.practiceCategory,
          difficulty: ui.practiceDifficulty,
          seed: ui.practiceSeed
        });

        if (!generated) {
          toast("That combination failed to generate - try another category.", "bad");
          return;
        }
        openChallenge(generated, true);
      }
    }));

    /* Surprise button */
    controls.appendChild(el("button", {
      class: "btn",
      text: "SURPRISE ME",
      onclick: function handleSurpriseClick() {
        var generated = CTF.generateChallenge({});
        if (!generated) return;

        ui.practiceSeed = generated.seed;
        openChallenge(generated, true);
      }
    }));
    host.appendChild(controls);

    /* Scoring explanation */
    var solvedCount = CTF.getState().generatorSolved || 0;
    var GENERATOR_BADGE_THRESHOLD = 10;

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "HOW PRACTICE SCORING WORKS" })]),
      el("ul", { class: "bullets" }, [
        el("li", {
          text: "XP is awarded exactly as in the main database: " +
            CTF.DIFFICULTIES.map(function (diff) {
              return diff.label + " " + diff.xp;
            }).join(", ") + "."
        }),
        el("li", {
          text: "Bonuses still apply: first solve of a session chain +50, " +
            "no hint +25, perfect investigation (first try, no hint) +100."
        }),
        el("li", {
          text: "Points are NOT awarded - the curated database total stays " +
            "honest. Practice solves count toward the Generator Adept badge (" +
            solvedCount + "/" + GENERATOR_BADGE_THRESHOLD + " so far)."
        }),
        el("li", {
          text: "The same seed always produces the same item, so you can " +
            "share a seed with a study partner without sharing a flag."
        })
      ])
    ]));
  }

  // ── About View ──────────────────────────────────────────────────────────

  /**
   * Render the "about" page with lab description, scoring rules,
   * and content disclaimers.
   * @param {Element} host - Container element.
   */
  function viewAbout(host) {
    var totalCampaignStages = (CTF.CAMPAIGN_META || []).reduce(function (sum, meta) {
      return sum + meta.stages;
    }, 0);

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "ABOUT THIS LAB" })]),
      el("ul", { class: "bullets" }, [
        el("li", {
          text: "Fully offline: no CDN, no API, no external target. " +
            "Open index.html from disk and it works."
        }),
        el("li", {
          text: CTF.DB.length + " challenges, " +
            CTF.CATEGORIES.length + " categories, 5 difficulty tiers, " +
            (CTF.CAMPAIGN_META || []).length + " campaigns (" +
            totalCampaignStages + " stages), " +
            CTF.BADGES.length + " badges."
        }),
        el("li", {
          text: "Scoring: hint 1 free, hint 2 costs 10% of the points, " +
            "hint 3 costs 25%. XP per difficulty " +
            CTF.DIFFICULTIES.map(function (diff) {
              return diff.label + "=" + diff.xp;
            }).join(", ") +
            ". Level n needs n x 250 XP."
        }),
        el("li", {
          text: "Everything is fictional: reserved .invalid hostnames, " +
            "documentation IP ranges (192.0.2.0/24, 198.51.100.0/24, " +
            "203.0.113.0/24), dummy secrets and invented identities."
        }),
        el("li", {
          text: "The Linux terminal, the web labs, the SQL lab and the XSS " +
            "sandbox are simulations. sudo only works inside the in-memory " +
            "image; no learner-supplied string is ever inserted as live HTML " +
            "or executed as a script."
        }),
        el("li", {
          text: "Purpose: learn to think like an analyst - classify, " +
            "correlate, verify, document. Not to attack real systems."
        })
      ])
    ]));
  }

  // ── Main Render Dispatcher ──────────────────────────────────────────────

  /**
   * Clear the view container and render the current view based on ui.view.
   * Also updates HUD and active nav button highlighting.
   */
  function render() {
    var host = clear($("#view"));
    if (!host) return;

    renderHud();
    document.body.setAttribute("data-view", ui.view);

    /* Highlight the active navigation button */
    Array.prototype.forEach.call(
      document.querySelectorAll(".nav-btn"),
      function (button) {
        button.classList.toggle("active", button.getAttribute("data-view") === ui.view);
      }
    );

    switch (ui.view) {
      case "challenges":
        viewChallenges(host);
        break;

      case "challenge":
        viewChallenge(host, ui.challenge || CTF.byId(ui.param));
        break;

      case "campaigns":
        viewCampaigns(host);
        break;

      case "campaign":
        var campaignMeta = (CTF.CAMPAIGN_META || []).filter(function (meta) {
          return meta.id === ui.param;
        })[0];

        if (campaignMeta) {
          var campaignProgress = CTF.campaignProgress(campaignMeta.id);
          viewSingleCampaign(host, campaignMeta, campaignProgress);
        } else {
          viewCampaigns(host);
        }
        break;

      case "badges":
        viewBadges(host);
        break;

      case "progress":
        viewProgress(host);
        break;

      case "practice":
        viewPractice(host);
        break;

      case "learning":
        viewLearning(host);
        break;

      case "mission":
        viewMission(host, CTF.LEARNING_BY_ID[ui.param]);
        break;

      case "about":
        viewAbout(host);
        break;

      default:
        viewDashboard(host);
    }

    /* First-run guide: shows once when a learner enters the lab. */
    maybeShowGuide();
  }
  CTF.render = render;

  // ── Single Campaign View ────────────────────────────────────────────────

  /**
   * Render a single campaign detail page with stage list and
   * optional "case closed" banner.
   * @param {Element} host     - Container element.
   * @param {Object}  meta     - Campaign metadata: {id, title, summary, arc, points}.
   * @param {Object}  progress - Progress data: {done, total, earned, points, complete, stages}.
   */
  function viewSingleCampaign(host, meta, progress) {
    /* Campaign header */
    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "crumbs" }, [
        el("button", {
          class: "btn tiny ghost",
          text: "<- ALL CAMPAIGNS",
          onclick: function handleAllCampaignsClick() {
            go("campaigns");
          }
        })
      ]),
      el("h1", { text: meta.id + " - " + meta.title }),
      el("p", { class: "lede", text: meta.summary }),
      el("div", {
        class: "campaign-arc mono",
        text: (meta.arc || []).join("  ->  ")
      }),
      el("div", { class: "hero-stats" }, [
        statCard(
          "STAGES",
          progress.done + " / " + progress.total,
          progress.complete ? "campaign closed" : "in progress"
        ),
        statCard(
          "POINTS",
          progress.earned + " / " + meta.points,
          Math.round((progress.earned / meta.points) * 100) + "%"
        ),
        statCard("CATEGORY", "Mystery Archive", "multi-stage investigation")
      ])
    ]));

    /* Stage list */
    var stageList = el("div", { class: "stage-list" });

    progress.stages.forEach(function (stage, stageIndex) {
      var isSolved = CTF.isSolved(stage.id);
      var isLocked = stageIndex > 0 && !CTF.isSolved(progress.stages[stageIndex - 1].id);

      stageList.appendChild(el("div", {
        class: "stage-row" +
          (isSolved ? " solved" : "") +
          (isLocked ? " locked" : "")
      }, [
        el("span", { class: "stage-no mono", text: "S" + stage.stage }),
        el("span", { class: "stage-title", text: stage.title.split(": ")[1] || stage.title }),
        difficultyChip(stage.difficulty),
        el("span", { class: "chip pts", text: stage.points + " pts" }),
        el("span", {
          class: "stage-state mono",
          text: isSolved ? "SOLVED" : (isLocked ? "LOCKED" : "READY")
        }),
        el("button", {
          class: "btn tiny" + (isLocked ? " ghost" : " primary"),
          text: isSolved ? "REVIEW" : "OPEN",
          onclick: function handleStageClick() {
            if (!isLocked) openChallenge(stage, false);
          }
        })
      ]));
    });

    host.appendChild(el("section", { class: "panel" }, [
      el("div", { class: "panel-head" }, [el("h2", { text: "STAGES" })]),
      stageList
    ]));

    /* Case closed banner (shown when all stages are complete) */
    if (progress.complete) {
      host.appendChild(el("section", { class: "panel closed" }, [
        el("div", { class: "panel-head" }, [el("h2", { text: "CASE CLOSED" })]),
        el("pre", {
          class: "mono ascii-box",
          text: asciiSolvedBox(
            { xp: CTF.xpFor("Expert"), points: 0, bonuses: [] },
            { skills: ["Multi Artifact Correlation", "Case Documentation", "Attribution"] }
          )
        }),
        el("p", {
          class: "lede",
          text: "All five stages of " + meta.id + " are complete. " +
            "Write the convergence summary in your notes: which artifacts " +
            "agreed, which value each one produced, and what you can now " +
            "assert rather than suggest."
        })
      ]));
    }
  }

  // ── Boot (Application Entry Point) ──────────────────────────────────────

  /**
   * Initialise event listeners on nav buttons, daily/random shortcuts,
   * global search, then evaluate badges and render the first view.
   */
  /* ── Theme switcher (shared with Portfolio via localStorage key) ───────── */
  var THEME_KEY = "ctf-theme";
  var THEMES = [
    { id: "night",  label: "NIGHT",  ico: "🌙" },
    { id: "ocean",  label: "OCEAN",  ico: "🌊" },
    { id: "blue",   label: "BLUE",   ico: "🔵" },
    { id: "white",  label: "WHITE",  ico: "☀️" }
  ];
  function getTheme() {
    return localStorage.getItem(THEME_KEY) || "white";
  }
  function applyTheme(id) {
    var t = THEMES.filter(function (x) { return x.id === id; })[0] || THEMES[0];
    // Smooth transition: add the theme-anim class before switching so the
    // color tokens animate instead of snapping, then remove it after the
    // transition finishes (no lingering transitions on later interactions).
    var root = document.documentElement;
    root.classList.add("theme-anim");
    root.setAttribute("data-theme", t.id);
    var ico = document.getElementById("theme-ico");
    var label = document.getElementById("theme-label");
    if (ico) ico.textContent = t.ico;
    if (label) label.textContent = t.label;
    setTimeout(function removeThemeAnim() {
      root.classList.remove("theme-anim");
    }, 500);
  }
  function initTheme() {
    applyTheme(getTheme());
    var btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.addEventListener("click", function cycleTheme() {
        var cur = getTheme();
        var idx = -1;
        THEMES.forEach(function (t, i) { if (t.id === cur) idx = i; });
        var next = THEMES[(idx + 1) % THEMES.length];
        localStorage.setItem(THEME_KEY, next.id);
        applyTheme(next.id);
      });
    }
  }

  /* ── First-run lab guide ─────────────────────────────────────────────────
   * Shown automatically the first time a learner enters the lab (signed in
   * and guideDone is false). Explains how the LAB works and what each part
   * of the dashboard does. Dismissing it (Got it or Skip) sets guideDone so
   * it never nags again; the GUIDE button in the topbar reopens it anytime. */

  var GUIDE_STEPS = [
    {
      icon: "🧪",
      title: "WELCOME TO THE LAB",
      body: "CTF Analyst Academy is a fully simulated training lab. Every host, " +
        "identity, credential and flag is fictional - nothing here touches a " +
        "real system. Your job is to learn analyst thinking: classify, " +
        "correlate, verify, document.",
      bullets: [
        "Terminals, web labs and forensics are all safe simulations.",
        "Hostnames use the .invalid TLD; addresses are documentation IPs.",
        "Progress is saved in this browser only."
      ]
    },
    {
      icon: "🎯",
      title: "HOW THE LAB WORKS",
      body: "Each challenge hands you a scenario, a briefing with evidence, " +
        "and a flag to recover. Read the objective, study the artifact, then " +
        "submit your answer.",
      bullets: [
        "Answers are validated automatically (case, spaces and quotes are ignored).",
        "Use the 3-tier hint system if you are stuck - hints cost XP.",
        "A correct solve awards XP, points and can unlock badges."
      ]
    },
    {
      icon: "📊",
      title: "YOUR DASHBOARD",
      body: "The dashboard is your command centre. The HUD at the top tracks " +
        "your level, XP, points, solved count and badges in real time.",
      bullets: [
        "DAILY - today's deterministic challenge, same for everyone.",
        "RANDOM - an unsolved challenge picked for you.",
        "CONTINUE - jump back into your next unsolved challenge.",
        "PRACTICE GENERATOR - procedurally generated challenges, endless replay."
      ]
    },
    {
      icon: "🧭",
      title: "NAVIGATION & TOOLS",
      body: "The nav bar moves between the main areas of the lab, and the " +
        "topbar holds your tools.",
      bullets: [
        "CHALLENGES, MYSTERY ARCHIVE, PRACTICE, BADGES, PROGRESS, LEARNING, ABOUT.",
        "The search bar filters the whole database by name.",
        "The theme toggle cycles 4 looks - one switch syncs the Portfolio too."
      ]
    },
    {
      icon: "🛡",
      title: "PROGRESS & SAFETY",
      body: "Everything you earn stays local. When you are ready, explore the " +
        "Guided Learning Path - a curated, progression-gated curriculum.",
      bullets: [
        "PROGRESS lets you export and import a JSON backup of your save.",
        "Data is local to this browser and does not sync across devices.",
        "The LAB is a simulation: safe to explore, built for learning."
      ]
    }
  ];

  var guideOverlay = null;
  var guideStep = 0;

  function closeGuide(markDone) {
    if (!guideOverlay) return;
    if (guideOverlay.parentNode) guideOverlay.parentNode.removeChild(guideOverlay);
    guideOverlay = null;
    guideStep = 0;
    /* Closing the guide is remembered for this account ("ingat ini baik baik"):
       finishing or skipping both count, so it never auto-shows again. */
    var st = CTF.getState();
    if (markDone || st.guideDone !== true) {
      st.guideDone = true;
      CTF.saveState();
    }
    /* Allow the auto-prompt to fire again on the next session/login. */
    ui.guidePrompted = false;
  }

  function showGuide() {
    if (guideOverlay) return;
    guideStep = 0;

    var dots = GUIDE_STEPS.map(function (_, i) {
      return el("span", { class: "guide-dot" });
    });

    var bodyHost = el("div", { class: "guide-body" });
    var counter = el("span", { class: "guide-counter mono", text: "1 / " + GUIDE_STEPS.length });

    function renderStep() {
      var step = GUIDE_STEPS[guideStep];
      clear(bodyHost);
      bodyHost.appendChild(el("div", { class: "guide-icon", text: step.icon }));
      bodyHost.appendChild(el("h2", { class: "guide-title", text: step.title }));
      bodyHost.appendChild(el("p", { class: "guide-text", text: step.body }));
      if (step.bullets && step.bullets.length) {
        bodyHost.appendChild(el("ul", { class: "guide-bullets" },
          step.bullets.map(function (b) {
            return el("li", { text: b });
          })
        ));
      }
      counter.textContent = (guideStep + 1) + " / " + GUIDE_STEPS.length;
      dots.forEach(function (d, i) {
        d.className = "guide-dot" + (i === guideStep ? " active" : "");
      });
      nextBtn.textContent = guideStep === GUIDE_STEPS.length - 1 ? "GOT IT" : "NEXT";
      backBtn.disabled = guideStep === 0;
    }

    var backBtn = el("button", {
      class: "btn tiny ghost",
      text: "BACK",
      onclick: function handleGuideBack() {
        if (guideStep > 0) { guideStep--; renderStep(); }
      }
    });
    var nextBtn = el("button", {
      class: "btn primary",
      text: "NEXT",
      onclick: function handleGuideNext() {
        if (guideStep >= GUIDE_STEPS.length - 1) {
          closeGuide(true);
        } else {
          guideStep++;
          renderStep();
        }
      }
    });
    var skipBtn = el("button", {
      class: "btn tiny ghost",
      text: "SKIP",
      onclick: function handleGuideSkip() { closeGuide(true); }
    });

    var card = el("div", { class: "guide-card" }, [
      el("div", { class: "guide-head" }, [counter, skipBtn]),
      bodyHost,
      el("div", { class: "guide-dots" }, dots),
      el("div", { class: "guide-actions" }, [backBtn, nextBtn])
    ]);

    guideOverlay = el("div", { class: "guide-overlay", role: "dialog", "aria-modal": "true", "aria-label": "lab guide" }, [card]);
    guideOverlay.addEventListener("click", function handleOverlayClick(event) {
      if (event.target === guideOverlay) closeGuide(true);
    });
    document.body.appendChild(guideOverlay);
    renderStep();
  }

  /* Show the guide once per entry: signed in, not yet done, not already open. */
  function maybeShowGuide() {
    if (guideOverlay) return;
    if (!CTF.activeUser()) return;
    if (CTF.getState().guideDone) return;
    if (ui.guidePrompted) return;
    ui.guidePrompted = true;
    showGuide();
  }
  CTF.showGuide = showGuide;
  CTF.closeGuide = closeGuide;

  function boot() {
    initTheme();
    /* Merge admin-authored challenges into the live DB (from the admin
       console) so they appear in the challenges list and views. */
    if (typeof CTF.loadAdminChallenges === "function") {
      CTF.loadAdminChallenges();
    }
    /* Attach click handlers to all nav buttons */
    Array.prototype.forEach.call(
      document.querySelectorAll(".nav-btn"),
      function (button) {
        button.addEventListener("click", function handleNavClick() {
          go(button.getAttribute("data-view"));
        });
      }
    );

    /* Daily challenge shortcut */
    var dailyBtn = $("#nav-daily");
    if (dailyBtn) {
      dailyBtn.addEventListener("click", function handleDailyNavClick() {
        openChallenge(CTF.dailyChallenge(), false);
      });
    }

    /* Random challenge shortcut */
    var randomBtn = $("#nav-random");
    if (randomBtn) {
      randomBtn.addEventListener("click", function handleRandomNavClick() {
        var randomChallenge = CTF.randomChallenge(ui.filters);
        if (randomChallenge) {
          openChallenge(randomChallenge, false);
        } else {
          toast("Nothing matches that filter.");
        }
      });
    }

    /* Lab guide shortcut: reopens the first-run guide anytime */
    var guideBtn = $("#nav-guide");
    if (guideBtn) {
      guideBtn.addEventListener("click", function handleGuideNavClick() {
        showGuide();
      });
    }

    /* Global search bar: Enter triggers challenge view with search query */
    var globalSearch = $("#global-search");
    if (globalSearch) {
      globalSearch.addEventListener("keydown", function handleGlobalSearchKeydown(event) {
        if (event.key === "Enter") {
          ui.filters.query = globalSearch.value;
          go("challenges");
        }
      });
    }

    CTF.evaluateBadges();
    render();
  }
  CTF.boot = boot;

  /* Start the app when the DOM is ready */
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
