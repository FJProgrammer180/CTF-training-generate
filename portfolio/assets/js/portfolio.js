/* ============================================================================
 * portfolio.js - FAJRI — Developer Portfolio
 * ----------------------------------------------------------------------------
 * Data-driven sections. Edit the data arrays below to update content —
 * no HTML changes needed:
 *   - PROJECTS  : "Other Projects" gallery (filter + expandable cards)
 *   - SKILLS    : technical skills dashboard
 *   - JOURNEY   : learning journey timeline
 *   - CONTACT   : contact links
 * All interactions are real: nav, filters, expand/collapse, smooth scroll,
 * terminal typewriter, particle background, scroll reveal.
 * ==========================================================================*/

(function () {
  "use strict";

  /* --------------------------------------------------------- theme switcher */
  /* Shared with the CTF Academy via localStorage key "ctf-theme": one switch
     changes both sites. The portfolio defaults to the dark "night" theme. */
  var THEME_KEY = "ctf-theme";
  var THEMES = [
    { id: "night", label: "NIGHT", ico: "🌙", ac: "95,196,141", ac2: "111,184,214" },
    { id: "ocean", label: "OCEAN", ico: "🌊", ac: "95,184,214", ac2: "127,198,224" },
    { id: "blue",  label: "BLUE",  ico: "🔵", ac: "37, 99, 235", ac2: "14, 165, 233" },
    { id: "white", label: "WHITE", ico: "☀️", ac: "79, 70, 229", ac2: "6, 182, 212" }
  ];
  /* Particle canvas colors, updated when the theme changes */
  var themeColors = { a: "95,196,141", a2: "111,184,214" };

  function getTheme() {
    return localStorage.getItem(THEME_KEY) || "night";
  }
  function findTheme(id) {
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].id === id) return THEMES[i];
    }
    return THEMES[0];
  }
  function applyTheme(id) {
    var t = findTheme(id);
    // Smooth transition: add the theme-anim class before switching so the
    // color tokens animate instead of snapping, then remove it after the
    // transition finishes (no lingering transitions on later interactions).
    var root = document.documentElement;
    root.classList.add("theme-anim");
    root.setAttribute("data-theme", t.id);
    themeColors.a = t.ac.replace(/,\s*/g, ",");
    themeColors.a2 = t.ac2.replace(/,\s*/g, ",");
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

  /* ---------------------------------------------------------------- data */

  /** Other projects gallery. Add entries here to add projects. */
  var PROJECTS = [
    {
      name: "Project Placeholder",
      category: "Web Development",
      description:
        "An example project card. Replace this entry in portfolio.js with your real project: name, description, technology stack, links and status.",
      image: "",
      stack: ["HTML5", "CSS3", "JavaScript"],
      github: "",
      demo: "",
      status: "Planning"
    }
  ];

  /** Technical skills. Edit descriptions; do not fabricate proficiency. */
  var SKILLS = [
    { name: "Python", desc: "Programming language for scripting, tooling and automation." },
    { name: "JavaScript", desc: "Core language for interactive, browser-based applications." },
    { name: "HTML & CSS", desc: "Structure and styling for responsive, semantic web pages." },
    { name: "Web Development", desc: "Building complete web applications, front end to deployment." },
    { name: "Backend Development", desc: "Server-side logic, data handling and authentication." },
    { name: "AI Development", desc: "Working with AI tooling and model-based applications." },
    { name: "Linux Fundamentals", desc: "Command line, file systems and system basics." },
    { name: "Cybersecurity Fundamentals", desc: "Security concepts, analysis and defensive learning." },
    { name: "Networking Fundamentals", desc: "How data moves across networks and the protocols behind it." }
  ];

  /** Learning journey timeline. Add milestones here. */
  var JOURNEY = [
    {
      date: "START",
      title: "Starting the development journey",
      text: "Beginning with the fundamentals of programming and learning how software is built, step by step."
    },
    {
      date: "BUILD",
      title: "Building real projects",
      text: "Moving from learning to building — designing, implementing and deploying working software."
    },
    {
      date: "CTF",
      title: "Cybersecurity & CTF learning",
      text: "Exploring cybersecurity concepts and practicing CTF challenges to strengthen analytical thinking."
    },
    {
      date: "LAB",
      title: "Developing CTF Analyst Academy",
      text: "Building an original, browser-based CTF training platform with challenges, simulations and progress systems."
    },
    {
      date: "NEXT",
      title: "Continuing to learn & build",
      text: "Keeping the momentum: new projects, deeper skills, and future goals in development and security."
    }
  ];

  /** Contact links. Replace placeholders with your real details. */
  var CONTACT = [
    {
      name: "GitHub",
      value: "github.com/FJProgrammer180",
      href: "https://github.com/FJProgrammer180",
      icon: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 .5C5.4.5 0 5.9 0 12.6c0 5.3 3.4 9.8 8.2 11.4.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.3-1.8-1.3-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.7 1.6.3 2.8.1 3.1.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6 4.8-1.6 8.2-6.1 8.2-11.4C24 5.9 18.6.5 12 .5z"/></svg>'
    },
    {
      name: "Instagram",
      value: "fajrian_adith",
      href: "https://www.instagram.com/fajrian_adith/",
      icon: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1.2" fill="currentColor" stroke="none"/></svg>'
    },
    {
      name: "Gmail",
      value: "fajriansyah.adi11@gmail.com",
      href: "mailto:fajriansyah.adi11@gmail.com",
      icon: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>'
    }
  ];

  /* ------------------------------------------------------------- helpers */

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === "class") node.className = attrs[k];
        else if (k === "html") node.innerHTML = attrs[k];
        else if (k === "text") node.textContent = attrs[k];
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) {
      if (c) node.appendChild(c);
    });
    return node;
  }
  function tag(text) {
    return el("span", { class: "mono tag", text: text });
  }

  /* --------------------------------------------------- hero terminal typewriter */

  var TERMINAL_LINES = [
    "$ whoami",
    "> fajriansyah.adithama",
    "$ cat skills.txt",
    "> development · web · cybersecurity · ctf",
    "$ ls projects/",
    "> ctf-analyst-academy",
    "$ ./run --build --ship",
    "> building ideas into reality...",
    "$ cd ctf-academy && ./enter",
    "> welcome to the academy"
  ];

  function typeTerminal() {
    var box = $("#hero-term");
    if (!box) return;
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      box.textContent = TERMINAL_LINES.join("\n") + "\n";
      return;
    }
    var lines = TERMINAL_LINES.slice();
    box.textContent = "";
    var cursor = el("span", { class: "term-cursor", text: "_" });
    box.appendChild(cursor);

    function nextLine() {
      if (!lines.length) return;
      var line = lines.shift();
      var fragment = document.createTextNode(line + "\n");
      box.insertBefore(fragment, cursor);
      typeChars(line, function () {
        window.setTimeout(nextLine, 380);
      });
    }

    function typeChars(text, done) {
      var i = 0;
      (function step() {
        if (i >= text.length) { done(); return; }
        var ch = text.charAt(i);
        var node = document.createTextNode(ch);
        box.insertBefore(node, cursor);
        i++;
        window.setTimeout(step, 32 + Math.random() * 40);
      })();
    }

    window.setTimeout(nextLine, 600);
  }

  /* ------------------------------------------------------- particle canvas */

  function initParticles() {
    var canvas = $("#particles");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var w, h, particles = [];
    var COUNT = 55;

    function resize() {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    }
    function spawn() {
      particles = [];
      for (var i = 0; i < COUNT; i++) {
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.28,
          vy: (Math.random() - 0.5) * 0.28,
          r: Math.random() * 1.8 + 0.6
        });
      }
    }
    function tick() {
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > w) p.vx *= -1;
        if (p.y < 0 || p.y > h) p.vy *= -1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(" + themeColors.a + ", 0.55)";
        ctx.fill();
        for (var j = i + 1; j < particles.length; j++) {
          var q = particles[j];
          var dx = p.x - q.x, dy = p.y - q.y;
          var dist = dx * dx + dy * dy;
          if (dist < 14000) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = "rgba(" + themeColors.a2 + ", " + (0.14 * (1 - dist / 14000)).toFixed(3) + ")";
            ctx.stroke();
          }
        }
      }
      requestAnimationFrame(tick);
    }
    resize();
    spawn();
    window.addEventListener("resize", function () { resize(); spawn(); });
    if (reduced) return;
    tick();
  }

  /* ------------------------------------------------------------- reveal */

  function initReveal() {
    var items = document.querySelectorAll(".reveal");
    if (!("IntersectionObserver" in window)) {
      items.forEach(function (n) { n.classList.add("in"); });
      return;
    }
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          obs.unobserve(e.target);
        }
      });
    }, { threshold: 0.12 });
    items.forEach(function (n) { obs.observe(n); });
  }

  /* --------------------------------------------------------- nav behavior */

  function initNav() {
    var toggle = $("#nav-toggle");
    var links = $(".nav-links");
    if (toggle && links) {
      toggle.addEventListener("click", function () {
        var open = links.classList.toggle("open");
        toggle.classList.toggle("open", open);
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
      });
      links.querySelectorAll(".nav-btn").forEach(function (a) {
        a.addEventListener("click", function () {
          links.classList.remove("open");
          toggle.classList.remove("open");
          toggle.setAttribute("aria-expanded", "false");
        });
      });
    }
    // active link on scroll
    var btns = document.querySelectorAll("[data-nav]");
    var sections = [];
    btns.forEach(function (b) {
      var sec = document.querySelector(b.getAttribute("href"));
      if (sec) sections.push({ sec: sec, btn: b });
    });
    if ("IntersectionObserver" in window && sections.length) {
      var obs = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) {
            btns.forEach(function (b) { b.classList.remove("active"); });
            var match = sections.filter(function (s) { return s.sec === e.target; })[0];
            if (match) match.btn.classList.add("active");
          }
        });
      }, { rootMargin: "-45% 0px -50% 0px" });
      sections.forEach(function (s) { obs.observe(s.sec); });
    }
  }

  /* ------------------------------------------------------------- projects */

  function renderProjects() {
    var filters = $("#project-filters");
    var gallery = $("#project-gallery");
    if (!filters || !gallery) return;

    var categories = PROJECTS.map(function (p) { return p.category; })
      .filter(function (c, i, arr) { return arr.indexOf(c) === i; });
    categories.unshift("All");

    filters.innerHTML = "";
    categories.forEach(function (cat, idx) {
      var btn = el("button", {
        class: "filter-btn" + (idx === 0 ? " active" : ""),
        type: "button",
        text: cat
      });
      btn.addEventListener("click", function () {
        filters.querySelectorAll(".filter-btn").forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        renderCards(cat);
      });
      filters.appendChild(btn);
    });
    renderCards("All");

    function renderCards(cat) {
      gallery.innerHTML = "";
      var list = PROJECTS.filter(function (p) { return cat === "All" || p.category === cat; });
      if (!list.length) {
        gallery.appendChild(el("p", { class: "lede", text: "No projects in this category yet — add entries in portfolio.js." }));
        return;
      }
      list.forEach(function (p) {
        var img = p.image
          ? el("img", { class: "pcard-img", src: p.image, alt: p.name + " preview" })
          : el("div", { class: "pcard-img" });

        var stack = el("div", { class: "pcard-stack" });
        (p.stack || []).forEach(function (s) { stack.appendChild(tag(s)); });

        var links = el("div", { class: "pcard-links" });
        if (p.github) links.appendChild(el("a", { class: "pcard-link", href: p.github, target: "_blank", rel: "noopener", text: "GITHUB" }));
        if (p.demo) links.appendChild(el("a", { class: "pcard-link", href: p.demo, target: "_blank", rel: "noopener", text: "LIVE DEMO" }));

        var content = el("div", { class: "pcard-content" }, [
          el("p", { text: p.description }),
          stack,
          links,
          el("p", { class: "pcard-status", text: "Status: " + (p.status || "—") })
        ]);

        var body = el("div", { class: "pcard-body" }, [el("div", { class: "pcard-body-inner" }, [content])]);

        var head = el("div", { class: "pcard-head" }, [
          el("h4", { class: "pcard-title", text: p.name }),
          el("div", { class: "pcard-tools" }, [
            el("span", { class: "pcard-cat", text: p.category }),
            el("span", { class: "pcard-toggle", text: "+" })
          ])
        ]);

        var card = el("article", { class: "pcard" }, [img, head, body]);
        head.addEventListener("click", function () { card.classList.toggle("open"); });
        gallery.appendChild(card);
      });
    }
  }

  /* ---------------------------------------------------------------- skills */

  function renderSkills() {
    var grid = $("#skill-grid");
    if (!grid) return;
    grid.innerHTML = "";
    SKILLS.forEach(function (s) {
      grid.appendChild(el("div", { class: "skill-card" }, [
        el("div", { class: "skill-name", text: s.name }),
        el("p", { class: "skill-desc", text: s.desc })
      ]));
    });
  }

  /* --------------------------------------------------------------- journey */

  function renderJourney() {
    var tl = $("#timeline");
    if (!tl) return;
    tl.innerHTML = "";
    JOURNEY.forEach(function (m) {
      tl.appendChild(el("div", { class: "tl-item" }, [
        el("div", { class: "tl-date", text: m.date }),
        el("h4", { text: m.title }),
        el("p", { text: m.text })
      ]));
    });
  }

  /* --------------------------------------------------------------- contact */

  function renderContact() {
    var box = $("#contact-links");
    if (!box) return;
    box.innerHTML = "";
    CONTACT.forEach(function (c) {
      var href = c.href || "#";
      var card = el("a", { class: "contact-card", href: href, title: c.value }, [
        el("span", { html: c.icon }),
        el("span", { class: "cc-label" }, [
          el("span", { class: "cc-name", text: c.name }),
          el("span", { class: "cc-value", text: c.value })
        ])
      ]);
      if (!c.href) {
        card.setAttribute("aria-disabled", "true");
        card.style.opacity = "0.55";
        card.addEventListener("click", function (ev) { ev.preventDefault(); });
      }
      box.appendChild(card);
    });
  }

  /* ------------------------------------------------------------------- boot */

  function boot() {
    var year = $("#year");
    if (year) year.textContent = new Date().getFullYear();
    initTheme();
    typeTerminal();
    initParticles();
    initReveal();
    initNav();
    renderProjects();
    renderSkills();
    renderJourney();
    renderContact();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
