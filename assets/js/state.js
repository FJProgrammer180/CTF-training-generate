/* ============================================================================
 * state.js - progress, XP, points, hints, badges, daily/random selection
 * ----------------------------------------------------------------------------
 * Everything persists to localStorage (with a safe in-memory fallback when
 * storage is unavailable, e.g. some file:// setups) and can be exported to /
 * imported from a JSON file. Nothing is ever sent anywhere.
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";
  var CTF = (root.CTF = root.CTF || {});

  /** localStorage key used for all persisted progress data (pre-login/global) */
  var KEY = "ctf-analyst-academy.progress.v1";

  /** localStorage key holding the active account name (written by login.js) */
  var SESSION_KEY = "ctf-analyst-academy.session.v1";

  /** Active account name, or null before anyone signs in. */
  var activeUser = null;

  /**
   * Storage key for the active account's progress: the global key before
   * sign-in, `KEY@<username>` once an account (or guest) is active.
   * @returns {string}
   */
  function progressKey() {
    return activeUser ? KEY + "@" + activeUser : KEY;
  }

  /**
   * True when a raw progress payload contains real learner data. Used to
   * decide whether pre-login progress should be claimed by the first
   * account that signs in on this browser.
   * @param {string} raw - JSON string read from storage
   * @returns {boolean}
   */
  function hasProgress(raw) {
    try {
      var parsed = JSON.parse(raw);
      return !!(
        (parsed.xp || 0) > 0 ||
        (parsed.points || 0) > 0 ||
        (parsed.generatorSolved || 0) > 0 ||
        Object.keys(parsed.solved || {}).length > 0 ||
        Object.keys(parsed.badges || {}).length > 0 ||
        Object.keys(parsed.writeups || {}).length > 0
      );
    } catch (e) {
      return false;
    }
  }

  // ── Storage Backend ──────────────────────────────────────────────────────

  /** In-memory fallback store when localStorage is unavailable */
  var memoryStore = {};

  /**
   * Detects whether localStorage is usable, and falls back to an in-memory
   * object that exposes the same getItem / setItem / removeItem interface.
   */
  var storage = (function () {
    try {
      var probe = "__ctf_probe__";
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

  CTF.storageBackend = storage === root.localStorage
    ? "localStorage"
    : "in-memory (storage blocked)";

  // ── Fresh State Factory ──────────────────────────────────────────────────

  /**
   * Returns a blank progress object with all fields initialised to defaults.
   * @returns {object} Default state structure
   */
  function freshState() {
    return {
      version: 1,
      createdAt: new Date().toISOString(),
      xp: 0,
      points: 0,
      solved: {},            // id -> { at, points, xp, hintsUsed, attempts, perfect, firstSolve, daily, generated }
      badges: {},            // id -> { at }
      missions: {},          // learning-path mission id -> { at, xp, hintsUsed, attempts }
      daily: {},             // "YYYY-MM-DD" -> challenge id
      dailyDone: {},         // "YYYY-MM-DD" -> true
      writeups: {},          // id -> learner notes (markdown-ish plain text)
      noHintStreak: 0,
      sessions: 0,
      lastPlayed: null,
      generatorSolved: 0,
      guideDone: false
    };
  }

  /** Active in-memory state, initialised from freshState() */
  var state = freshState();

  // ── Load / Save / Reset ──────────────────────────────────────────────────

  /**
   * Loads progress from storage, merging into a fresh baseline.
   * Increments the session counter and updates `lastPlayed`.
   * @returns {object} The loaded (or freshly initialised) state
   */
  CTF.loadState = function () {
    var raw = storage.getItem(progressKey());

    if (!raw) {
      state = freshState();
      return state;
    }

    try {
      var parsed = JSON.parse(raw);
      state = Object.assign(freshState(), parsed);

      // Ensure nested objects are never null/undefined after merge
      state.solved = parsed.solved || {};
      state.badges = parsed.badges || {};
      state.missions = parsed.missions || {};
      state.daily = parsed.daily || {};
      state.dailyDone = parsed.dailyDone || {};
      state.writeups = parsed.writeups || {};
    } catch (e) {
      state = freshState();
    }

    state.sessions = (state.sessions || 0) + 1;
    state.lastPlayed = new Date().toISOString();
    CTF.saveState();
    return state;
  };

  /**
   * Persists the current state to storage.
   * @returns {boolean} True if the write succeeded, false on error
   */
  CTF.saveState = function () {
    try {
      storage.setItem(progressKey(), JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  };

  /**
   * Returns a direct reference to the current state object.
   * @returns {object} The active state
   */
  CTF.getState = function () {
    return state;
  };

  /**
   * Resets all progress to a blank state and persists it.
   * @returns {object} The new blank state
   */
  CTF.resetState = function () {
    state = freshState();
    CTF.saveState();
    return state;
  };

  /**
   * Returns the active account name, or null before sign-in.
   * @returns {string|null}
   */
  CTF.activeUser = function () {
    return activeUser;
  };

  /**
   * Switches the active account and reloads its progress from storage.
   * The first account to sign in on this browser claims any pre-login
   * progress (moved from the global key into that account's namespace),
   * so upgrades keep the learner's existing XP and solves.
   * @param {string|null} user - Account name, or null to return to the
   *                              pre-login (global) namespace.
   * @returns {string|null} The active account after the switch
   */
  CTF.setUser = function (user) {
    user = user || null;
    if (user && !storage.getItem(KEY + "@" + user)) {
      var legacy = storage.getItem(KEY);
      if (legacy && hasProgress(legacy)) {
        storage.setItem(KEY + "@" + user, legacy);
        storage.removeItem(KEY);
      }
    }
    activeUser = user;
    CTF.loadState();
    return activeUser;
  };

  /**
   * Serialises the current state to a pretty-printed JSON string.
   * @returns {string} JSON representation of the state
   */
  CTF.exportState = function () {
    return JSON.stringify(state, null, 2);
  };

  /**
   * Build the per-account progress storage key for a username.
   * @param {string} user - Account name
   * @returns {string} The storage key (`...progress.v1@<user>`)
   */
  CTF.progressKeyFor = function (user) {
    return KEY + "@" + user;
  };

  // ══════════════════════════════════════════════════════════════════════════
  // ── Admin-authored challenge store ───────────────────────────────────────
  // Separate persistence from user progress: challenges an admin adds in the
  // admin console are kept under their own key and merged into the live
  // challenge DB on every page load (client + admin).
  // ══════════════════════════════════════════════════════════════════════════

  var ADMIN_CHALLENGES_KEY = "ctf-analyst-academy.admin.challenges.v1";

  /**
   * Read the raw admin-authored challenge list from storage.
   * @returns {Array} Challenge descriptors (empty array when none stored)
   */
  CTF.adminChallenges = function () {
    try {
      var raw = storage.getItem(ADMIN_CHALLENGES_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  };

  /**
   * Validate and persist an admin-authored challenge, then return its id.
   * @param {Object} challenge - Challenge descriptor (id optional: auto-generated)
   * @returns {{ok: boolean, id?: string, error?: string}}
   */
  CTF.addAdminChallenge = function (challenge) {
    if (!challenge || typeof challenge !== "object") {
      return { ok: false, error: "challenge object required" };
    }
    var title = String(challenge.title || "").trim();
    if (!title) return { ok: false, error: "title is required" };

    var category = String(challenge.category || "").trim();
    if (!CTF.CATEGORIES || !CTF.categoryById(category)) {
      return { ok: false, error: "unknown category: " + category };
    }

    var difficulty = String(challenge.difficulty || "").trim();
    var difficultyKnown = CTF.DIFFICULTIES && CTF.DIFFICULTIES.some(function (d) {
      return d.id === difficulty;
    });
    if (!difficultyKnown) {
      return { ok: false, error: "unknown difficulty: " + difficulty };
    }

    var flag = String(challenge.flag || "").trim();
    if (!flag) return { ok: false, error: "flag/answer is required" };

    var list = CTF.adminChallenges();
    var id = String(challenge.id || "").trim();
    if (!id) {
      id = "ADM-" + String(list.length + 1).padStart(3, "0");
    }
    if (CTF.byId(id)) return { ok: false, error: "challenge id already exists: " + id };
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return { ok: false, error: "challenge id already exists: " + id };
    }

    var hints = Array.isArray(challenge.hints)
      ? challenge.hints.map(function (h) { return String(h).trim(); }).filter(Boolean)
      : [];
    var skills = Array.isArray(challenge.skills)
      ? challenge.skills.map(function (s) { return String(s).trim(); }).filter(Boolean)
      : [];
    var points = Number(challenge.points);
    if (!isFinite(points) || points <= 0) {
      points = CTF.difficulty(difficulty).xp;
    }

    var record = {
      id: id,
      title: title,
      category: category,
      difficulty: difficulty,
      points: points,
      objective: String(challenge.objective || "").trim(),
      description: String(challenge.description || "").trim(),
      explanation: String(challenge.explanation || "").trim(),
      skills: skills,
      hints: hints,
      flag: flag,
      answer: { expects: flag },
      data: {
        artifact: String((challenge.data && challenge.data.artifact) || "text"),
        text: String((challenge.data && challenge.data.text) || "")
      }
    };
    list.push(record);
    try {
      storage.setItem(ADMIN_CHALLENGES_KEY, JSON.stringify(list));
    } catch (e) {
      return { ok: false, error: "storage write failed" };
    }
    return { ok: true, id: id };
  };

  /**
   * Remove an admin-authored challenge by id (storage + live DB).
   * @param {string} id - Challenge id
   * @returns {boolean} True when a challenge was removed
   */
  CTF.removeAdminChallenge = function (id) {
    var list = CTF.adminChallenges();
    var next = list.filter(function (c) { return c.id !== id; });
    if (next.length === list.length) return false;
    storage.setItem(ADMIN_CHALLENGES_KEY, JSON.stringify(next));
    if (CTF.DB) {
      for (var i = CTF.DB.length - 1; i >= 0; i--) {
        if (CTF.DB[i].id === id) CTF.DB.splice(i, 1);
      }
    }
    return true;
  };

  /**
   * Clear every admin-authored challenge (test/reset helper).
   */
  CTF.resetAdminChallenges = function () {
    storage.removeItem(ADMIN_CHALLENGES_KEY);
  };

  /**
   * Merge admin-authored challenges into the live challenge DB.
   * Called on client boot and admin boot; dedupes by id.
   * @returns {number} How many admin challenges are registered
   */
  CTF.loadAdminChallenges = function () {
    var list = CTF.adminChallenges();
    list.forEach(function (challenge) {
      if (!CTF.byId(challenge.id)) CTF.register(challenge);
    });
    return list.length;
  };

  /**
   * Replaces the current state by parsing a JSON string, then persists.
   * @param {string} text - JSON string previously exported via `exportState`
   * @returns {object} The imported (and now active) state
   * @throws {Error} If `text` is not a valid progress object
   */
  CTF.importState = function (text) {
    var parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("not a progress file");
    }
    state = Object.assign(freshState(), parsed);
    CTF.saveState();
    return state;
  };

  // ── Lookups ──────────────────────────────────────────────────────────────

  /**
   * Checks whether a challenge has been solved.
   * @param {string} id - Challenge identifier
   * @returns {boolean} True if the challenge is recorded as solved
   */
  CTF.isSolved = function (id) {
    return !!state.solved[id];
  };

  // ── Learner Notes (Write-ups) ────────────────────────────────────────────

  /**
   * Returns the stored write-up text for a challenge, or empty string.
   * @param {string} id - Challenge identifier
   * @returns {string} The learner's notes
   */
  CTF.getWriteup = function (id) {
    return (state.writeups || {})[id] || "";
  };

  /**
   * Saves a write-up for a challenge and persists to storage.
   * @param {string} id   - Challenge identifier
   * @param {string} text - Write-up content (plain text / markdown-ish)
   * @returns {string} The stored text
   */
  CTF.setWriteup = function (id, text) {
    state.writeups = state.writeups || {};
    state.writeups[id] = String(
      text === undefined || text === null ? "" : text
    );
    CTF.saveState();
    return state.writeups[id];
  };

  /**
   * Returns IDs of challenges that have non-empty write-ups.
   * @returns {string[]} Array of challenge IDs
   */
  CTF.writeupIds = function () {
    return Object.keys(state.writeups || {}).filter(function (id) {
      return String(state.writeups[id]).trim().length > 0;
    });
  };

  // ── Solve Statistics ─────────────────────────────────────────────────────

  /**
   * Returns all solved challenge IDs.
   * @returns {string[]} Array of challenge IDs
   */
  CTF.solvedIds = function () {
    return Object.keys(state.solved);
  };

  /**
   * Counts how many challenges have been solved, optionally in a category.
   * @param {string} [category] - If provided, only count solves in this category
   * @returns {number} Number of solved challenges
   */
  CTF.solvedCount = function (category) {
    return CTF.solvedIds().filter(function (id) {
      var challenge = CTF.byId(id);
      return challenge && (!category || challenge.category === category);
    }).length;
  };

  /**
   * Counts solves within a specific category.
   * @param {string} category - Category name (e.g. "Cryptography")
   * @returns {number} Number of solved challenges in that category
   */
  CTF.solvedInCategory = function (category) {
    return CTF.solvedIds().filter(function (id) {
      var challenge = CTF.byId(id);
      return challenge && challenge.category === category;
    }).length;
  };

  /**
   * Counts solves where no hints were used.
   * @returns {number} Number of no-hint solves
   */
  CTF.noHintSolves = function () {
    return Object.keys(state.solved).filter(function (id) {
      return !state.solved[id].hintsUsed;
    }).length;
  };

  /**
   * Counts "perfect" solves (first attempt, no hints).
   * @returns {number} Number of perfect solves
   */
  CTF.perfectSolves = function () {
    return Object.keys(state.solved).filter(function (id) {
      return state.solved[id].perfect;
    }).length;
  };

  /**
   * Returns the cumulative point total.
   * @returns {number} Total points earned
   */
  CTF.totalPoints = function () {
    return state.points;
  };

  /**
   * Returns the cumulative XP total.
   * @returns {number} Total XP earned
   */
  CTF.totalXp = function () {
    return state.xp;
  };

  /**
   * Computes progress summary for a campaign (multi-stage challenge set).
   * @param {string} campaignId - Identifier of the campaign
   * @returns {object} Progress object with stages, done count, points, etc.
   */
  CTF.campaignProgress = function (campaignId) {
    var stages = CTF.DB
      .filter(function (challenge) {
        return challenge.campaign === campaignId;
      })
      .sort(function (a, b) {
        return a.stage - b.stage;
      });

    var done = stages.filter(function (stage) {
      return CTF.isSolved(stage.id);
    }).length;

    var totalPoints = stages.reduce(function (sum, stage) {
      return sum + stage.points;
    }, 0);

    var earned = stages
      .filter(function (stage) {
        return CTF.isSolved(stage.id);
      })
      .reduce(function (sum, stage) {
        return sum + (state.solved[stage.id].points || 0);
      }, 0);

    return {
      id: campaignId,
      stages: stages,
      done: done,
      total: stages.length,
      points: totalPoints,
      earned: earned,
      complete: done === stages.length
    };
  };

  // ── Scoring a Solve ──────────────────────────────────────────────────────

  /**
   * Records a solve and returns the award breakdown.
   * If the challenge was already solved, returns `{ repeat: true }` instead.
   *
   * @param {object} challenge - Challenge descriptor from CTF.DB
   * @param {object} [opts]    - Solve context options
   * @param {number} [opts.hintsUsed]  - Number of hints revealed (0–3)
   * @param {number} [opts.attempts]   - Number of answer attempts (≥1)
   * @param {boolean} [opts.daily]     - Whether this solve is for the daily challenge
   * @param {boolean} [opts.generated] - Whether this is a procedurally generated challenge
   * @returns {object} Award breakdown (points, xp, bonuses, newBadges, level, etc.)
   */
  CTF.recordSolve = function (challenge, opts) {
    opts = opts || {};

    var hintsUsed = Math.min(3, opts.hintsUsed || 0); // cap at 3 hints max
    var attempts = Math.max(1, opts.attempts || 1);    // at least 1 attempt
    var alreadySolved = state.solved[challenge.id];

    if (alreadySolved) {
      return { repeat: true, previous: alreadySolved };
    }

    var firstSolve = Object.keys(state.solved).length === 0;
    var perfect = attempts === 1 && hintsUsed === 0;
    var points = CTF.awardedPoints(challenge, hintsUsed);
    var xp = CTF.xpFor(challenge.difficulty);
    var bonuses = [];

    // ── Bonus XP awards ──
    if (firstSolve) {
      xp += CTF.BONUS_XP.firstSolve;
      bonuses.push({ label: "FIRST SOLVE", xp: CTF.BONUS_XP.firstSolve });
    }

    if (hintsUsed === 0) {
      xp += CTF.BONUS_XP.noHint;
      bonuses.push({ label: "NO HINT", xp: CTF.BONUS_XP.noHint });
    }

    if (perfect) {
      xp += CTF.BONUS_XP.perfectInvestigation;
      bonuses.push({
        label: "PERFECT INVESTIGATION",
        xp: CTF.BONUS_XP.perfectInvestigation
      });
    }

    if (opts.generated) {
      // procedural practice: XP only, database points stay untouched
      points = 0;
      state.generatorSolved = (state.generatorSolved || 0) + 1;
    } else {
      state.points += points;
    }

    state.xp += xp;

    if (hintsUsed === 0) {
      state.noHintStreak = (state.noHintStreak || 0) + 1;
    } else {
      state.noHintStreak = 0;
    }

    state.solved[challenge.id] = {
      at: new Date().toISOString(),
      points: points,
      xp: xp,
      hintsUsed: hintsUsed,
      attempts: attempts,
      perfect: perfect,
      firstSolve: firstSolve,
      daily: !!opts.daily,
      generated: !!opts.generated,
      difficulty: challenge.difficulty,
      category: challenge.category,
      skills: (challenge.skills || []).slice(0)
    };

    // ── Daily challenge bookkeeping ──
    if (opts.daily) {
      var dateKey = CTF.todayKey();
      state.dailyDone[dateKey] = true;
      state.daily[dateKey] = challenge.id;
    }

    var newBadges = CTF.evaluateBadges();
    CTF.saveState();

    return {
      repeat: false,
      points: points,
      xp: xp,
      bonuses: bonuses,
      hintsUsed: hintsUsed,
      attempts: attempts,
      perfect: perfect,
      firstSolve: firstSolve,
      newBadges: newBadges,
      level: CTF.levelFromXp(state.xp)
    };
  };

  // ── Badge Rules ──────────────────────────────────────────────────────────

  /** @constant {number} CATEGORY_BADGE_THRESHOLD - Solves needed per category badge */
  var CATEGORY_BADGE_THRESHOLD = 5;

  // ── Guided Learning Path ────────────────────────────────────────────────

  /**
   * Checks whether a Guided Learning Path mission is completed.
   * @param {string} missionId - Mission id (e.g. "lp-cf-1")
   * @returns {boolean} True if the mission is recorded as completed
   */
  CTF.isMissionDone = function (missionId) {
    return !!state.missions[missionId];
  };

  /**
   * Returns the completion records for every completed mission, keyed by id.
   * @returns {Object} id -> { at, xp, hintsUsed, attempts }
   */
  CTF.completedMissions = function () {
    return state.missions || {};
  };

  /**
   * Returns the completion status of a mission: "completed", "available",
   * or "locked". A mission is available when its category is unlocked and the
   * previous mission in the same category is completed (first mission of a
   * category is available once the category itself is unlocked).
   * @param {Object} mission - Mission object from CTF.LEARNING_MISSIONS
   * @returns {string} "completed" | "available" | "locked"
   */
  CTF.missionStatus = function (mission) {
    if (!mission) return "locked";
    if (CTF.isMissionDone(mission.id)) return "completed";

    var catMissions = (CTF.LEARNING_BY_CATEGORY || {})[mission.category] || [];
    var idx = catMissions.findIndex(function (m) { return m.id === mission.id; });
    if (idx < 0) return "locked";

    // First mission of the category: category must be unlocked
    if (idx === 0) {
      return CTF.categoryUnlocked(mission.category) ? "available" : "locked";
    }

    // Later mission: previous mission in the category must be completed
    var prev = catMissions[idx - 1];
    return CTF.isMissionDone(prev.id) ? "available" : "locked";
  };

  /**
   * Determines whether a curriculum category is unlocked. The first category
   * is always unlocked; each later category unlocks once the previous
   * category is fully completed. The Final Analyst Mission unlocks after all
   * earlier categories are fully completed.
   * @param {string} categoryId - Category id
   * @returns {boolean} True if the category is unlocked
   */
  CTF.categoryUnlocked = function (categoryId) {
    var cats = CTF.LEARNING_CATEGORIES || [];
    var idx = cats.findIndex(function (c) { return c.id === categoryId; });
    if (idx <= 0) return true;

    var prevCat = cats[idx - 1];
    var prevMissions = (CTF.LEARNING_BY_CATEGORY || {})[prevCat.id] || [];
    return prevMissions.every(function (m) { return CTF.isMissionDone(m.id); });
  };

  /**
   * Returns per-category completion progress for the Guided Learning Path.
   * @returns {Array} Array of { id, icon, blurb, total, done, complete, unlocked }
   */
  CTF.learningProgress = function () {
    return (CTF.LEARNING_CATEGORIES || []).map(function (cat) {
      var missions = (CTF.LEARNING_BY_CATEGORY || {})[cat.id] || [];
      var done = missions.filter(function (m) { return CTF.isMissionDone(m.id); }).length;
      return {
        id: cat.id,
        icon: cat.icon,
        blurb: cat.blurb,
        total: missions.length,
        done: done,
        complete: missions.length > 0 && done === missions.length,
        unlocked: CTF.categoryUnlocked(cat.id)
      };
    });
  };

  /**
   * Returns the next available mission after a given mission, walking
   * the curriculum in category order. Returns null if there is no next.
   * @param {string} missionId - Current mission id.
   * @returns {Object|null} The next mission object or null.
   */
  CTF.nextMission = function (missionId) {
    var all = CTF.LEARNING_MISSIONS || [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === missionId) {
        // Look ahead for the next mission that is now unlocked/available
        for (var j = i + 1; j < all.length; j++) {
          var status = CTF.missionStatus(all[j]);
          if (status === "available") return all[j];
        }
        return null;
      }
    }
    return null;
  };

  /**
   * Returns the first mission that is currently available (in progress).
   * @returns {Object|null} The mission object or null if none available
   */
  CTF.currentMission = function () {
    var cats = CTF.LEARNING_CATEGORIES || [];
    for (var i = 0; i < cats.length; i++) {
      var missions = (CTF.LEARNING_BY_CATEGORY || {})[cats[i].id] || [];
      for (var j = 0; j < missions.length; j++) {
        if (CTF.missionStatus(missions[j]) === "available") {
          return missions[j];
        }
      }
    }
    return null;
  };

  /**
   * Records completion of a Guided Learning Path mission, awards XP and any
   * mission badge, and unlocks the next mission. Mirrors recordSolve's
   * persistence so progress survives reloads.
   * @param {Object} mission - Mission object
   * @param {Object} [opts] - { hintsUsed, attempts }
   * @returns {Object} { repeat, xp, badge, level, already }
   */
  CTF.completeMission = function (mission, opts) {
    opts = opts || {};
    if (!mission) return { repeat: true, already: true, xp: 0, badge: null };

    var already = !!state.missions[mission.id];
    if (already) {
      return {
        repeat: true,
        already: true,
        xp: 0,
        badge: null,
        previous: state.missions[mission.id]
      };
    }

    var hintsUsed = Math.min(3, opts.hintsUsed || 0);
    var attempts = Math.max(1, opts.attempts || 1);
    var xp = mission.xp || 0;

    // Optional no-hint bonus to encourage independent solving
    var bonuses = [];
    if (hintsUsed === 0) {
      var bonus = Math.round(xp * 0.1);
      if (bonus > 0) {
        xp += bonus;
        bonuses.push({ label: "NO HINT", xp: bonus });
      }
    }

    state.xp += xp;

    state.missions[mission.id] = {
      at: new Date().toISOString(),
      xp: xp,
      hintsUsed: hintsUsed,
      attempts: attempts
    };

    // Award mission badge if defined and not already earned
    var newBadge = null;
    if (mission.badge && !state.badges[mission.badge]) {
      state.badges[mission.badge] = { at: new Date().toISOString() };
      var desc = (CTF.BADGES || []).filter(function (b) {
        return b.id === mission.badge;
      })[0];
      if (desc) newBadge = desc;
    }

    CTF.saveState();

    return {
      repeat: false,
      already: false,
      xp: xp,
      bonuses: bonuses,
      badge: newBadge,
      level: CTF.levelFromXp(state.xp),
      hintsUsed: hintsUsed,
      attempts: attempts
    };
  };

  CTF.BADGE_RULES = {
    // ── Milestone badges ──
    FIRST_BLOOD: function () {
      return CTF.solvedIds().length >= 1;
    },
    CTF_VETERAN: function () {
      return CTF.solvedIds().length >= 25;
    },
    MASTER_ANALYST: function () {
      return CTF.solvedIds().length >= 50;
    },

    // ── Category mastery badges (5 solves each) ──
    CRYPTO_KID: function () {
      return CTF.solvedInCategory("Cryptography") >= CATEGORY_BADGE_THRESHOLD;
    },
    NETWORK_SCOUT: function () {
      return CTF.solvedInCategory("Networking") >= CATEGORY_BADGE_THRESHOLD;
    },
    FORENSIC_DETECTIVE: function () {
      return CTF.solvedInCategory("Digital Forensics") >= CATEGORY_BADGE_THRESHOLD;
    },
    LINUX_RANGER: function () {
      return CTF.solvedInCategory("Linux") >= CATEGORY_BADGE_THRESHOLD;
    },
    WEB_ANALYST: function () {
      return CTF.solvedInCategory("Web Security") >= CATEGORY_BADGE_THRESHOLD;
    },
    STEGO_HUNTER: function () {
      return CTF.solvedInCategory("Steganography") >= CATEGORY_BADGE_THRESHOLD;
    },
    CODE_SMITH: function () {
      return CTF.solvedInCategory("Programming") >= CATEGORY_BADGE_THRESHOLD;
    },
    REVERSE_ADEPT: function () {
      return CTF.solvedInCategory("Reverse Engineering") >= CATEGORY_BADGE_THRESHOLD;
    },
    OSINT_TRACKER: function () {
      return CTF.solvedInCategory("OSINT") >= CATEGORY_BADGE_THRESHOLD;
    },
    DECODER_RING: function () {
      return CTF.solvedInCategory("Encoding") >= CATEGORY_BADGE_THRESHOLD;
    },

    // ── Campaign badges ──
    CASE_FILE_CLOSER: function () {
      return (CTF.CAMPAIGN_META || []).some(function (meta) {
        return CTF.campaignProgress(meta.id).complete;
      });
    },
    ARCHIVIST: function () {
      var metas = CTF.CAMPAIGN_META || [];
      return metas.length > 0 && metas.every(function (meta) {
        return CTF.campaignProgress(meta.id).complete;
      });
    },

    // ── Skill / play-style badges ──
    NO_HINT: function () {
      return CTF.noHintSolves() >= 10;
    },
    PERFECTIONIST: function () {
      return CTF.perfectSolves() >= 5;
    },
    EXPERT_TRACK: function () {
      return CTF.solvedIds().filter(function (id) {
        var challenge = CTF.byId(id);
        return challenge && challenge.difficulty === "Expert";
      }).length >= 3;
    },
    POLYGLOT: function () {
      var categories = {};
      CTF.solvedIds().forEach(function (id) {
        var challenge = CTF.byId(id);
        if (challenge) {
          categories[challenge.category] = true;
        }
      });
      return Object.keys(categories).length >= 8; // 8 distinct categories
    },
    DAILY_ANALYST: function () {
      return Object.keys(state.dailyDone || {}).length >= 3;
    },
    NIGHT_OWL: function () {
      var NIGHT_START = 0;  // midnight
      var NIGHT_END = 5;    // 5 AM
      return CTF.solvedIds().filter(function (id) {
        var hour = new Date(state.solved[id].at).getHours();
        return hour >= NIGHT_START && hour < NIGHT_END;
      }).length >= 5;
    },
    GENERATOR_ADEPT: function () {
      return (state.generatorSolved || 0) >= 10;
    }
  };

  // ── Badge Progress ───────────────────────────────────────────────────────

  /**
   * Returns a { have, need } progress object for the given badge.
   * `have` is capped at `need` so progress bars never exceed 100%.
   *
   * @param {string} badgeId - Badge identifier (e.g. "CRYPTO_KID")
   * @returns {{ have: number, need: number }} Current vs required count
   */
  CTF.badgeProgress = function (badgeId) {
    var totalSolved = CTF.solvedIds().length;

    /** Helper: solved count in a category, capped at a threshold */
    var categoryCount = function (name) {
      return CTF.solvedInCategory(name);
    };

    switch (badgeId) {
      // ── Milestone badges ──
      case "FIRST_BLOOD":
        return { have: Math.min(totalSolved, 1), need: 1 };
      case "CTF_VETERAN":
        return { have: Math.min(totalSolved, 25), need: 25 };
      case "MASTER_ANALYST":
        return { have: Math.min(totalSolved, 50), need: 50 };

      // ── Category mastery badges ──
      case "CRYPTO_KID":
        return { have: Math.min(categoryCount("Cryptography"), 5), need: 5 };
      case "NETWORK_SCOUT":
        return { have: Math.min(categoryCount("Networking"), 5), need: 5 };
      case "FORENSIC_DETECTIVE":
        return { have: Math.min(categoryCount("Digital Forensics"), 5), need: 5 };
      case "LINUX_RANGER":
        return { have: Math.min(categoryCount("Linux"), 5), need: 5 };
      case "WEB_ANALYST":
        return { have: Math.min(categoryCount("Web Security"), 5), need: 5 };
      case "STEGO_HUNTER":
        return { have: Math.min(categoryCount("Steganography"), 5), need: 5 };
      case "CODE_SMITH":
        return { have: Math.min(categoryCount("Programming"), 5), need: 5 };
      case "REVERSE_ADEPT":
        return { have: Math.min(categoryCount("Reverse Engineering"), 5), need: 5 };
      case "OSINT_TRACKER":
        return { have: Math.min(categoryCount("OSINT"), 5), need: 5 };
      case "DECODER_RING":
        return { have: Math.min(categoryCount("Encoding"), 5), need: 5 };

      // ── Skill / play-style badges ──
      case "NO_HINT":
        return { have: Math.min(CTF.noHintSolves(), 10), need: 10 };
      case "PERFECTIONIST":
        return { have: Math.min(CTF.perfectSolves(), 5), need: 5 };
      case "DAILY_ANALYST":
        return { have: Math.min(Object.keys(state.dailyDone || {}).length, 3), need: 3 };

      case "EXPERT_TRACK": {
        var expertSolves = CTF.solvedIds().filter(function (id) {
          var challenge = CTF.byId(id);
          return challenge && challenge.difficulty === "Expert";
        }).length;
        return { have: Math.min(expertSolves, 3), need: 3 };
      }

      case "POLYGLOT": {
        var distinctCategories = {};
        CTF.solvedIds().forEach(function (id) {
          var challenge = CTF.byId(id);
          if (challenge) {
            distinctCategories[challenge.category] = true;
          }
        });
        var categoryCountTotal = Object.keys(distinctCategories).length;
        return { have: Math.min(categoryCountTotal, 8), need: 8 };
      }

      case "NIGHT_OWL": {
        var NIGHT_START = 0;  // midnight
        var NIGHT_END = 5;    // 5 AM
        var nightSolves = CTF.solvedIds().filter(function (id) {
          var hour = new Date(state.solved[id].at).getHours();
          return hour >= NIGHT_START && hour < NIGHT_END;
        }).length;
        return { have: Math.min(nightSolves, 5), need: 5 };
      }

      case "GENERATOR_ADEPT":
        return { have: Math.min(state.generatorSolved || 0, 10), need: 10 };

      // ── Campaign badges ──
      case "CASE_FILE_CLOSER": {
        var completedCampaigns = (CTF.CAMPAIGN_META || []).filter(function (meta) {
          return CTF.campaignProgress(meta.id).complete;
        }).length;
        return { have: Math.min(completedCampaigns, 1), need: 1 };
      }
      case "ARCHIVIST": {
        var allCompleted = (CTF.CAMPAIGN_META || []).filter(function (meta) {
          return CTF.campaignProgress(meta.id).complete;
        }).length;
        return { have: Math.min(allCompleted, 5), need: 5 };
      }

      default:
        return { have: 0, need: 1 };
    }
  };

  // ── Badge Evaluation ─────────────────────────────────────────────────────

  /**
   * Awards any newly satisfied badges; returns the list of newly earned ones.
   * Persists state if any badges were awarded.
   *
   * @returns {object[]} Array of newly earned badge descriptor objects
   */
  CTF.evaluateBadges = function () {
    var earned = [];

    CTF.BADGES.forEach(function (badge) {
      // Skip badges already earned
      if (state.badges[badge.id]) return;

      var rule = CTF.BADGE_RULES[badge.id];
      if (!rule) return;

      var satisfied = false;
      try {
        satisfied = !!rule();
      } catch (e) {
        satisfied = false;
      }

      if (satisfied) {
        state.badges[badge.id] = { at: new Date().toISOString() };
        earned.push(badge);
      }
    });

    if (earned.length) {
      CTF.saveState();
    }
    return earned;
  };

  // ── Random & Daily Challenge Selection ───────────────────────────────────

  /**
   * Formats a Date as a "YYYY-MM-DD" key string for daily challenge tracking.
   * @param {Date} [d] - Date to format (defaults to now)
   * @returns {string} Date key in "YYYY-MM-DD" format
   */
  CTF.todayKey = function (d) {
    var now = d || new Date();
    var month = String(now.getMonth() + 1).padStart(2, "0");
    var day = String(now.getDate()).padStart(2, "0");
    return now.getFullYear() + "-" + month + "-" + day;
  };

  /**
   * Deterministic 32-bit string hash (FNV-1a).
   * Used for the daily challenge pick and generator seeds.
   *
   * @param {string} str - Input string to hash
   * @returns {number} Unsigned 32-bit hash value
   */
  CTF.hashString = function (str) {
    var FNV_OFFSET_BASIS = 2166136261 >>> 0;
    var FNV_PRIME = 16777619;

    var hash = FNV_OFFSET_BASIS;
    for (var i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, FNV_PRIME) >>> 0;
    }
    return hash >>> 0;
  };

  /**
   * Returns unsolved challenges, optionally filtered by category/difficulty.
   * @param {object} [filter]            - Optional filter criteria
   * @param {string} [filter.category]   - Category name or "ALL"
   * @param {string} [filter.difficulty] - Difficulty name or "ALL"
   * @returns {object[]} Array of matching unsolved challenge descriptors
   */
  CTF.unsolved = function (filter) {
    return CTF.DB.filter(function (challenge) {
      if (CTF.isSolved(challenge.id)) return false;

      if (filter && filter.category && filter.category !== "ALL" &&
          challenge.category !== filter.category) {
        return false;
      }

      if (filter && filter.difficulty && filter.difficulty !== "ALL" &&
          challenge.difficulty !== filter.difficulty) {
        return false;
      }

      return true;
    });
  };

  /**
   * Picks a random unsolved challenge (or any challenge if all are solved).
   * @param {object} [filter] - Optional category/difficulty filter
   * @returns {object|null} A randomly selected challenge, or null if DB is empty
   */
  CTF.randomChallenge = function (filter) {
    var pool = CTF.unsolved(filter);

    // Fall back to all challenges (possibly filtered by category) if none unsolved
    if (!pool.length) {
      pool = CTF.DB.filter(function (challenge) {
        return !filter || !filter.category ||
          filter.category === "ALL" ||
          challenge.category === filter.category;
      });
    }

    if (!pool.length) return null;
    return pool[Math.floor(Math.random() * pool.length)];
  };

  /**
   * One challenge per local day, chosen deterministically from the local
   * database (no network, no external "word of the day" service).
   *
   * @param {string} [dateKey] - Date key in "YYYY-MM-DD" format (defaults to today)
   * @returns {object} The daily challenge descriptor
   */
  CTF.dailyChallenge = function (dateKey) {
    var key = dateKey || CTF.todayKey();

    // Return the cached daily pick if it still exists in the database
    if (state.daily[key] && CTF.byId(state.daily[key])) {
      return CTF.byId(state.daily[key]);
    }

    var seed = CTF.hashString("daily:" + key);
    var pool = CTF.DB.slice();

    // Prefer something not yet solved, but always return a challenge
    var unsolvedPool = pool.filter(function (challenge) {
      return !CTF.isSolved(challenge.id);
    });

    var pickPool = unsolvedPool.length ? unsolvedPool : pool;
    var pick = pickPool[seed % pickPool.length];

    state.daily[key] = pick.id;
    CTF.saveState();
    return pick;
  };

  /**
   * Checks whether the daily challenge has been completed for a given date.
   * @param {string} [dateKey] - Date key (defaults to today)
   * @returns {boolean} True if the daily challenge was completed
   */
  CTF.dailyIsDone = function (dateKey) {
    return !!(state.dailyDone[dateKey || CTF.todayKey()]);
  };

  // ── Challenge Filtering & Sorting ────────────────────────────────────────

  /**
   * Filters the full challenge database by multiple criteria.
   *
   * @param {object} [f]              - Filter criteria
   * @param {string} [f.category]     - Category name or "ALL"
   * @param {string} [f.difficulty]   - Difficulty name or "ALL"
   * @param {string} [f.status]       - "SOLVED", "UNSOLVED", or omit for both
   * @param {number} [f.pointsMin]    - Minimum point value
   * @param {number} [f.pointsMax]    - Maximum point value
   * @param {boolean} [f.campaignOnly] - If true, only return campaign challenges
   * @param {string} [f.query]        - Free-text search string
   * @returns {object[]} Matching challenge descriptors
   */
  CTF.filterChallenges = function (f) {
    f = f || {};
    var query = (f.query || "").trim().toLowerCase();

    return CTF.DB.filter(function (challenge) {
      if (f.category && f.category !== "ALL" && challenge.category !== f.category) return false;
      if (f.difficulty && f.difficulty !== "ALL" && challenge.difficulty !== f.difficulty) return false;
      if (f.status === "SOLVED" && !CTF.isSolved(challenge.id)) return false;
      if (f.status === "UNSOLVED" && CTF.isSolved(challenge.id)) return false;

      if (f.pointsMin !== undefined && f.pointsMin !== null && challenge.points < f.pointsMin) return false;
      if (f.pointsMax !== undefined && f.pointsMax !== null && challenge.points > f.pointsMax) return false;

      if (f.campaignOnly && !challenge.campaign) return false;

      // Free-text search across multiple fields
      if (query) {
        var haystack = [
          challenge.id,
          challenge.title,
          challenge.category,
          challenge.difficulty,
          (challenge.objective || ""),
          (challenge.skills || []).join(" ")
        ].join(" ").toLowerCase();

        if (haystack.indexOf(query) < 0) return false;
      }

      return true;
    });
  };

  /**
   * Sorts a list of challenges by the given mode.
   *
   * @param {object[]} list - Array of challenge descriptors
   * @param {string} [mode] - Sort mode: "points-desc", "points-asc",
   *                          "difficulty", "category", "id", or "default"
   * @returns {object[]} A sorted shallow copy of the list
   */
  CTF.sortChallenges = function (list, mode) {
    var out = list.slice();

    /** Maps difficulty names to numeric order for sorting */
    var difficultyOrder = {
      Beginner: 0,
      Easy: 1,
      Medium: 2,
      Hard: 3,
      Expert: 4
    };

    switch (mode) {
      case "points-desc":
        out.sort(function (a, b) { return b.points - a.points; });
        break;

      case "points-asc":
        out.sort(function (a, b) { return a.points - b.points; });
        break;

      case "difficulty":
        out.sort(function (a, b) {
          return difficultyOrder[a.difficulty] - difficultyOrder[b.difficulty];
        });
        break;

      case "category":
        out.sort(function (a, b) {
          return a.category.localeCompare(b.category) || a.id.localeCompare(b.id);
        });
        break;

      case "id":
        out.sort(function (a, b) { return a.id.localeCompare(b.id); });
        break;

      default:
        // Default: unsolved first, then by difficulty, then by ID
        out.sort(function (a, b) {
          var solvedA = CTF.isSolved(a.id) ? 1 : 0;
          var solvedB = CTF.isSolved(b.id) ? 1 : 0;
          return solvedA - solvedB ||
            difficultyOrder[a.difficulty] - difficultyOrder[b.difficulty] ||
            a.id.localeCompare(b.id);
        });
    }

    return out;
  };

  /**
   * Finds the next unsolved challenge in a sensible learning order,
   * starting after the given challenge ID.
   *
   * @param {string} [fromId] - Challenge ID to start searching after
   * @returns {object|null} The next unsolved challenge, or null if all are solved
   */
  CTF.nextChallenge = function (fromId) {
    var ordered = CTF.sortChallenges(CTF.DB, "default");

    var startIndex = fromId
      ? ordered.findIndex(function (challenge) { return challenge.id === fromId; })
      : -1;

    // Search forward from the current position
    for (var i = startIndex + 1; i < ordered.length; i++) {
      if (!CTF.isSolved(ordered[i].id)) return ordered[i];
    }

    // Wrap around to the beginning
    for (var j = 0; j < ordered.length; j++) {
      if (!CTF.isSolved(ordered[j].id)) return ordered[j];
    }

    return null;
  };

  // ── Initialisation ───────────────────────────────────────────────────────

  /* Restore the active account (written by login.js) before the first load,
     so a returning learner lands directly in their own progress namespace. */
  try {
    activeUser = storage.getItem(SESSION_KEY);
  } catch (e) {
    activeUser = null;
  }

  CTF.loadState();
})(typeof globalThis !== "undefined" ? globalThis : window);
