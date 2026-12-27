/* ============================================================================
 * learning-path.js - Guided Learning Path data
 * ----------------------------------------------------------------------------
 * A curated, progression-gated curriculum built on top of the existing CTF
 * Analyst Academy. Six categories, each with a small number of missions whose
 * difficulty climbs step by step. Every mission is fully fictional:
 * hostnames use the reserved .invalid TLD, addresses use documentation IP
 * ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24), and all terminal /
 * web / forensic work is simulated. Nothing here touches a real system.
 *
 * Mission shape:
 *   id          unique mission id (lp-<cat>-<n>)
 *   category    one of CTF.LEARNING_CATEGORIES ids
 *   title       mission title
 *   scenario    short narrative description
 *   objective   the learning goal
 *   difficulty  Beginner | Easy | Medium | Hard | Expert
 *   brief       preformatted briefing / evidence text
 *   hints       array of up to 3 progressive hints
 *   answer      { expects: [...] } accepted flag(s) - validated via CTF.checkAnswer
 *   flag        primary flag token (also accepted)
 *   explanation what to learn from completing the mission
 *   xp          XP awarded on completion
 *   badge       optional badge id awarded on completion
 * ==========================================================================*/
/* global CTF */
(function (root) {
  "use strict";
  var CTF = (root.CTF = root.CTF || {});

  /* ── Curriculum categories ───────────────────────────────────────────── */
  CTF.LEARNING_CATEGORIES = [
    { id: "CTF Fundamentals",     icon: "\u{1F3AF}", blurb: "Flags, formats and the analyst mindset" },
    { id: "Linux & Terminal",     icon: "\u{1F427}", blurb: "Shell basics and the virtual filesystem" },
    { id: "Networking",           icon: "\u{1F310}", blurb: "IP, ports and simulated packets" },
    { id: "Web Security Concepts", icon: "\u{1F6E1}", blurb: "Safe, sandboxed web lab fundamentals" },
    { id: "Digital Forensics",    icon: "\u{1F575}", blurb: "Artifacts, metadata and evidence" },
    { id: "Final Analyst Mission", icon: "\u{1F3C6}", blurb: "A capstone case tying everything together" }
  ];

  /* ── Missions ─────────────────────────────────────────────────────────── */
  CTF.LEARNING_MISSIONS = [

    /* ============ 1. CTF FUNDAMENTALS ============ */
    {
      id: "lp-cf-1",
      category: "CTF Fundamentals",
      title: "The Flag Format",
      difficulty: "Beginner",
      xp: 60,
      scenario:
        "You have just joined the fictional CTF Analyst Academy. Your first task " +
        "is to learn how flags are structured before any real analysis begins.",
      objective:
        "Understand the standard flag format and identify the flag inside a " +
        "captured snippet.",
      brief:
        "In this lab, a captured snippet is stored in a fictional evidence " +
        "file:\n\n" +
        "  evidence.txt\n" +
        "  ------------\n" +
        "  captured at 192.0.2.10 (documentation address)\n" +
        "  payload: the analyst recovered the token below\n\n" +
        "  TOKEN: flag{welcome_to_the_lab}\n\n" +
        "Flags follow the pattern flag{ ... } where the inside text describes " +
        "the answer. Submit the full flag exactly as shown.",
      hints: [
        "Look for the word 'flag' followed by braces { and }.",
        "The flag is the entire token starting with flag{ and ending with }.",
        "The exact token is: flag{welcome_to_the_lab}"
      ],
      answer: { expects: ["flag{welcome_to_the_lab}"] },
      flag: "flag{welcome_to_the_lab}",
      explanation:
        "Flags are the universal currency of CTF challenges. They always " +
        "follow a consistent format so judges can validate them automatically. " +
        "Getting comfortable reading and reproducing the flag format is the " +
        "first step of every investigation.",
      badge: null
    },
    {
      id: "lp-cf-2",
      category: "CTF Fundamentals",
      title: "Decoding the Basics",
      difficulty: "Beginner",
      xp: 80,
      scenario:
        "A fictional relay left a base64-encoded note. Before you can analyse " +
        "it, you must understand how encoding changes representation without " +
        "hiding meaning.",
      objective:
        "Learn the difference between encoding and encryption, and decode a " +
        "base64 string to recover the flag.",
      brief:
        "A captured base64 string from the fictional relay:\n\n" +
        "  aW52YWxpZF9mbGFnfHtjdGZ9\n\n" +
        "Decode it. The recovered text is the flag. Hint: base64 re-encodes " +
        "plain bytes into a safe text alphabet - it is reversible by design.",
      hints: [
        "Base64 is a reversible encoding, not encryption. Decode, do not brute force.",
        "Decoding the string yields the flag text directly.",
        "Decoded value: flag{ctf}"
      ],
      answer: { expects: ["flag{ctf}"] },
      flag: "flag{ctf}",
      explanation:
        "Encoding transforms data into another representation that can be " +
        "reversed with the right key or algorithm. Encryption, by contrast, " +
        "requires a secret. Recognising which one you are facing decides your " +
        "approach: decode freely, decrypt only with the key.",
      badge: null
    },
    {
      id: "lp-cf-3",
      category: "CTF Fundamentals",
      title: "Thinking Like an Analyst",
      difficulty: "Easy",
      xp: 110,
      scenario:
        "A fictional case file lists several recovered items. You must apply " +
        "the analyst mindset: classify what you have before acting on it.",
      objective:
        "Practise classifying evidence and extracting the flag from a mixed " +
        "set of notes.",
      brief:
        "Case file excerpt (fictional):\n\n" +
        "  - note_a.txt : 'flag{analyst_mindset}'\n" +
        "  - note_b.txt : 'noise, ignore this line'\n" +
        "  - note_c.txt : 'another distractor, nothing here'\n\n" +
        "Only one of these notes holds a valid flag. Identify the real flag " +
        "and submit it.",
      hints: [
        "Only the note whose content matches the flag format matters.",
        "note_a.txt contains the token that starts with flag{ and ends with }.",
        "The flag is: flag{analyst_mindset}"
      ],
      answer: { expects: ["flag{analyst_mindset}"] },
      flag: "flag{analyst_mindset}",
      explanation:
        "Analysts classify before they act. Distractors are deliberate: they " +
        "test whether you can tell signal from noise. A disciplined approach - " +
        "identify the format, filter the noise, then extract - saves time and " +
        "prevents careless mistakes.",
      badge: "LP_PATH_STARTER"
    },

    /* ============ 2. LINUX & TERMINAL ============ */
    {
      id: "lp-li-1",
      category: "Linux & Terminal",
      title: "First Commands",
      difficulty: "Easy",
      xp: 120,
      scenario:
        "You are inside the simulated Linux environment. Learn the most " +
        "common commands before exploring the virtual filesystem.",
      objective:
        "Learn core terminal commands (ls, cat, pwd) and locate a flag file " +
        "in the virtual filesystem.",
      brief:
        "You are at the shell prompt in the simulated environment.\n\n" +
        "  $ ls\n" +
        "  documents  evidence  home\n\n" +
        "  $ cat evidence/flag.txt\n" +
        "  flag{shell_basics}\n\n" +
        "The flag is stored in the file evidence/flag.txt. Read it and submit " +
        "the flag.",
      hints: [
        "Use 'ls' to list directory contents, then 'cat' to read a file.",
        "The file evidence/flag.txt holds the flag.",
        "The flag is: flag{shell_basics}"
      ],
      answer: { expects: ["flag{shell_basics}"] },
      flag: "flag{shell_basics}",
      explanation:
        "The terminal is the analyst's workbench. ls reveals structure, " +
        "cat shows file contents, and pwd tells you where you are. Mastering " +
        "these basics lets you navigate any environment quickly and confidently.",
      badge: null
    },
    {
      id: "lp-li-2",
      category: "Linux & Terminal",
      title: "Searching the Filesystem",
      difficulty: "Medium",
      xp: 200,
      scenario:
        "A flag is hidden somewhere in the simulated filesystem. Use search " +
        "commands to locate it rather than browsing blindly.",
      objective:
        "Learn grep and find to search file contents and names, and recover " +
        "the flag.",
      brief:
        "The simulated environment contains many files. A flag is hidden in " +
        "one of them.\n\n" +
        "  $ grep -r 'flag' .\n" +
        "  ./cache/notes.txt: flag{grep_finds_all}\n\n" +
        "Using grep recursively reveals the flag inside cache/notes.txt. " +
        "Submit it.",
      hints: [
        "grep -r searches all files below the current directory for a pattern.",
        "Search for the literal text 'flag' across the whole tree.",
        "The flag is: flag{grep_finds_all}"
      ],
      answer: { expects: ["flag{grep_finds_all}"] },
      flag: "flag{grep_finds_all}",
      explanation:
        "grep and find are the search tools of the terminal. grep scans file " +
        "contents for a pattern; find searches the file tree by name and " +
        "attributes. Combined, they let you pinpoint evidence inside large or " +
        "messy filesystems without opening files one by one.",
      badge: null
    },
    {
      id: "lp-li-3",
      category: "Linux & Terminal",
      title: "Pipelines and Redirection",
      difficulty: "Medium",
      xp: 240,
      scenario:
        "A large log in the simulated environment must be filtered. Pipelines " +
        "let you chain commands to narrow results efficiently.",
      objective:
        "Learn to chain commands with pipes and filter output to extract the " +
        "flag.",
      brief:
        "A fictional log file, app.log, contains many lines. Only lines " +
        "containing 'secret' matter.\n\n" +
        "  $ grep secret app.log | tail -1\n" +
        "  secret=flag{pipeline_power}\n\n" +
        "Filter the log for 'secret', take the last matching line, and submit " +
        "the flag.",
      hints: [
        "Use a pipe | to send grep output into another command like tail.",
        "tail -1 shows the last line of the filtered results.",
        "The flag is: flag{pipeline_power}"
      ],
      answer: { expects: ["flag{pipeline_power}"] },
      flag: "flag{pipeline_power}",
      explanation:
        "Pipes connect the output of one command to the input of the next, " +
        "turning small utilities into a powerful processing pipeline. " +
        "Redirection sends output to files instead. Together they let you " +
        "transform, filter and shape data without writing complex scripts.",
      badge: "LP_SHELL_OPERATOR"
    },

    /* ============ 3. NETWORKING ============ */
    {
      id: "lp-ne-1",
      category: "Networking",
      title: "Addresses and Ports",
      difficulty: "Medium",
      xp: 220,
      scenario:
        "A fictional service is described by its network details. You must " +
        "understand how addresses and ports identify a service.",
      objective:
        "Learn how IP addresses and port numbers identify services, and " +
        "extract the flag from a service description.",
      brief:
        "Fictional service description:\n\n" +
        "  host: api.example.invalid  (documentation domain)\n" +
        "  address: 192.0.2.55\n" +
        "  port: 8080\n" +
        "  note: 'the flag is tied to port 8080: flag{port_8080}'\n\n" +
        "The service runs on port 8080. Submit the flag associated with it.",
      hints: [
        "An IP address locates a host; a port number locates a service on it.",
        "The note ties the flag to port 8080.",
        "The flag is: flag{port_8080}"
      ],
      answer: { expects: ["flag{port_8080}"] },
      flag: "flag{port_8080}",
      explanation:
        "Networking is addressing. An IP address locates a host on a network; " +
        "a port number selects which service on that host you mean. Together " +
        "they let traffic reach the exact application you intend to talk to.",
      badge: null
    },
    {
      id: "lp-ne-2",
      category: "Networking",
      title: "Reading Packet Captures",
      difficulty: "Medium",
      xp: 260,
      scenario:
        "A simulated packet capture is provided. You must read the captured " +
        "payload to recover the flag.",
      objective:
        "Learn how a packet capture represents network traffic and extract " +
        "data from a captured payload.",
      brief:
        "Simulated packet capture (fictional):\n\n" +
        "  192.0.2.10:54321 -> 198.51.100.7:443  [TCP]\n" +
        "  payload (base64): ZmxhZ3tiYXNrX3JlcG9wbWFwfQ==\n\n" +
        "Decode the base64 payload to recover the flag. (192.0.2.0/24 and " +
        "198.51.100.0/24 are documentation address ranges.)",
      hints: [
        "The payload is base64 - decode it to read the flag.",
        "Decoding ZmxhZ3tiYXNrX3JlcG9wbWFwfQ== yields the flag text.",
        "The flag is: flag{bask_repomap}"
      ],
      answer: { expects: ["flag{bask_repomap}"] },
      flag: "flag{bask_repomap}",
      explanation:
        "Packet captures record raw network traffic. Payloads may be encoded, " +
        "encrypted or fragmented. Reading a capture means identifying the " +
        "protocol, then decoding or decrypting the payload to reveal the data " +
        "in transit.",
      badge: null
    },
    {
      id: "lp-ne-3",
      category: "Networking",
      title: "DNS and Hostnames",
      difficulty: "Hard",
      xp: 350,
      scenario:
        "A fictional hostname resolves to a documentation address. Understand " +
        "how DNS links names to addresses to find the flag.",
      objective:
        "Learn how DNS resolves hostnames to IP addresses and use the " +
        "mapping to locate the flag.",
      brief:
        "Fictional DNS lookup results:\n\n" +
        "  api.example.invalid -> 203.0.113.42\n" +
        "  A record points to the documentation range 203.0.113.0/24\n" +
        "  TXT record: 'analyst_key=flag{dns_resolution}'\n\n" +
        "The TXT record on this hostname carries the flag. Submit it.",
      hints: [
        "DNS maps hostnames to addresses; TXT records can carry arbitrary text.",
        "The TXT record holds the flag directly.",
        "The flag is: flag{dns_resolution}"
      ],
      answer: { expects: ["flag{dns_resolution}"] },
      flag: "flag{dns_resolution}",
      explanation:
        "DNS is the phonebook of the internet: it translates human-readable " +
        "hostnames into IP addresses. Beyond A records, DNS carries TXT " +
        "records that can hide arbitrary text - a common place to stash flags " +
        "or verification tokens.",
      badge: "LP_NET_TRACKER"
    },

    /* ============ 4. WEB SECURITY CONCEPTS ============ */
    {
      id: "lp-web-1",
      category: "Web Security Concepts",
      title: "How the Browser Talks",
      difficulty: "Medium",
      xp: 240,
      scenario:
        "You are given a fictional HTTP exchange. Learn how requests and " +
        "responses work before examining web-specific weaknesses.",
      objective:
        "Understand the HTTP request/response model and extract data from a " +
        "captured exchange.",
      brief:
        "Fictional HTTP exchange:\n\n" +
        "  GET /login HTTP/1.1\n" +
        "  Host: app.example.invalid\n\n" +
        "  HTTP/1.1 200 OK\n" +
        "  Set-Cookie: session=flag{http_basics}\n\n" +
        "The response sets a cookie containing the flag. Submit it.",
      hints: [
        "HTTP is request/response; the response headers can carry data like cookies.",
        "The Set-Cookie header holds the flag.",
        "The flag is: flag{http_basics}"
      ],
      answer: { expects: ["flag{http_basics}"] },
      flag: "flag{http_basics}",
      explanation:
        "Web traffic is HTTP: a client sends a request, a server returns a " +
        "response. Understanding the structure of both - headers, methods, " +
        "status codes - is essential before you can spot weaknesses in how a " +
        "site handles data.",
      badge: null
    },
    {
      id: "lp-web-2",
      category: "Web Security Concepts",
      title: "Session Tokens",
      difficulty: "Hard",
      xp: 340,
      scenario:
        "A fictional application relies on a predictable session token. Learn " +
        "why token handling matters and recover the flag.",
      objective:
        "Learn about session tokens and how weak handling can leak data, " +
        "then extract the flag.",
      brief:
        "Fictional app note:\n\n" +
        "  The demo app stores the flag in a cookie value.\n" +
        "  Observed cookie: sid=flag{session_handling}\n\n" +
        "In this sandbox the session cookie exposes the flag. Submit it to " +
        "complete the mission.",
      hints: [
        "Session tokens must be treated as sensitive data, never displayed openly.",
        "The observed cookie value is the flag.",
        "The flag is: flag{session_handling}"
      ],
      answer: { expects: ["flag{session_handling}"] },
      flag: "flag{session_handling}",
      explanation:
        "Session tokens identify a user to the application. If tokens are " +
        "predictable, predictable, or leaked, an attacker can hijack a session. " +
        "Secure token handling - random, hidden, validated - is a core web " +
        "security principle.",
      badge: null
    },
    {
      id: "lp-web-3",
      category: "Web Security Concepts",
      title: "Input and Output",
      difficulty: "Hard",
      xp: 360,
      scenario:
        "A fictional page reflects input. Learn why untrusted input must be " +
        "handled carefully, then recover the flag.",
      objective:
        "Learn the risk of unvalidated input and extract the flag from a " +
        "reflected response.",
      brief:
        "Fictional reflected response (simulated):\n\n" +
        "  You sent: hello\n" +
        "  Server replied: 'hello -> flag{input_output}'\n\n" +
        "The simulated page reflects input and reveals the flag in the " +
        "response. Submit it.",
      hints: [
        "Reflection of untrusted input is the basis of many web weaknesses.",
        "The simulated response contains the flag after the arrow.",
        "The flag is: flag{input_output}"
      ],
      answer: { expects: ["flag{input_output}"] },
      flag: "flag{input_output}",
      explanation:
        "Every value a user provides is untrusted. If input is reflected, " +
        "stored or executed without proper validation, it can be abused. " +
        "Always validate and encode input based on context - the foundation " +
        "of defensive web security.",
      badge: "LP_WEB_ANALYST"
    },

    /* ============ 5. DIGITAL FORENSICS ============ */
    {
      id: "lp-fo-1",
      category: "Digital Forensics",
      title: "Reading a Hex Dump",
      difficulty: "Hard",
      xp: 350,
      scenario:
        "A captured file is given as a hex dump. Learn to read hex to " +
        "recover the flag.",
      objective:
        "Learn how hex dumps represent bytes and decode a dump to find the " +
        "flag.",
      brief:
        "Simulated hex dump of a fictional file:\n\n" +
        "  0000  66 6c 61 67 7b 66 6f 72 65 6e 73 69 63 73 5f 68  |flag{forensics_h|\n" +
        "  0010  65 7d 00 00 00 00 00 00 00 00 00 00 00 00 00 00  |e}............|\n\n" +
        "Decode the bytes to read the flag. (66 6c 61 67 = 'flag'.)",
      hints: [
        "Hex dumps show raw bytes as two-digit hex values; the ASCII column helps.",
        "The ASCII gutter on the right reveals readable text.",
        "The flag is: flag{forensics_hex}"
      ],
      answer: { expects: ["flag{forensics_hex}"] },
      flag: "flag{forensics_hex}",
      explanation:
        "Forensic artifacts are often raw bytes. A hex dump renders each byte " +
        "as two hexadecimal digits, with an ASCII gutter for readable text. " +
        "Reading hex lets you inspect files, headers and payloads without a " +
        "graphical tool.",
      badge: null
    },
    {
      id: "lp-fo-2",
      category: "Digital Forensics",
      title: "Metadata and Artifacts",
      difficulty: "Hard",
      xp: 380,
      scenario:
        "A fictional image carries metadata. Learn how artifacts leave traces " +
        "and extract the flag from metadata.",
      objective:
        "Learn how file metadata can contain hidden data and recover the " +
        "flag from artifacts.",
      brief:
        "Fictional image metadata (simulated):\n\n" +
        "  file: photo.example.invalid\n" +
        "  x-comment: 'flag{meta_hides_data}'\n\n" +
        "The image's custom metadata field holds the flag. Submit it.",
      hints: [
        "Files can carry custom metadata fields that are easy to overlook.",
        "The x-comment field contains the flag.",
        "The flag is: flag{meta_hides_data}"
      ],
      answer: { expects: ["flag{meta_hides_data}"] },
      flag: "flag{meta_hides_data}",
      explanation:
        "Digital artifacts rarely exist in isolation - they carry metadata " +
        "about creation, modification and sometimes hidden notes. Forensic " +
        "work often means reading these traces, which can reveal more than the " +
        "obvious content.",
      badge: null
    },
    {
      id: "lp-fo-3",
      category: "Digital Forensics",
      title: "Timeline Analysis",
      difficulty: "Expert",
      xp: 600,
      scenario:
        "A fictional case provides a timeline of events. Learn to reconstruct " +
        "a sequence and find the flag.",
      objective:
        "Learn timeline-based analysis and identify the key event that holds " +
        "the flag.",
      brief:
        "Fictional event timeline:\n\n" +
        "  10:00  process 'app' started\n" +
        "  10:02  file 'cache.dat' written\n" +
        "  10:05  event: flag{timeline_clues} recorded\n" +
        "  10:10  process 'app' stopped\n\n" +
        "Reconstruct the sequence and submit the flag recorded at 10:05.",
      hints: [
        "A timeline orders events; the significant event often holds the evidence.",
        "The event at 10:05 contains the flag.",
        "The flag is: flag{timeline_clues}"
      ],
      answer: { expects: ["flag{timeline_clues}"] },
      flag: "flag{timeline_clues}",
      explanation:
        "Timeline analysis reconstructs what happened and when. Ordering " +
        "events reveals cause and effect, and the key moment that matters is " +
        "often the one that looks most ordinary at first glance.",
      badge: "LP_FORENSIC_DETECTIVE"
    },

    /* ============ 6. FINAL ANALYST MISSION ============ */
    {
      id: "lp-fa-1",
      category: "Final Analyst Mission",
      title: "The Capstone Case",
      difficulty: "Expert",
      xp: 650,
      scenario:
        "A final fictional case combines everything you have practised. " +
        "Reassemble the clues to complete your training.",
      objective:
        "Apply fundamentals, shell, network, web and forensic reasoning to " +
        "solve a combined case.",
      brief:
        "Fictional capstone case file:\n\n" +
        "  A fictional service at 203.0.113.99:8443 returned a cookie.\n" +
        "  The cookie value was base64: ZmxhZ3thY2Nlc3Nlc19jb3BlX3RyeX0=\n\n" +
        "Decode the captured value to recover the final training flag. " +
        "(203.0.113.0/24 is a documentation range.)",
      hints: [
        "Combine what you learned: the captured value is base64-encoded.",
        "Decode the base64 cookie to read the flag.",
        "The flag is: flag{access_cope_try}"
      ],
      answer: { expects: ["flag{access_cope_try}"] },
      flag: "flag{access_cope_try}",
      explanation:
        "Real investigations mix disciplines. The analyst who can decode a " +
        "payload, read a packet, search a filesystem and reason over a " +
        "timeline will solve cases that a single-skill approach cannot. This " +
        "capstone rewards the combined mindset.",
      badge: "LP_ANALYST_GRADUATE"
    },
    {
      id: "lp-fa-2",
      category: "Final Analyst Mission",
      title: "Incident Summary",
      difficulty: "Expert",
      xp: 700,
      scenario:
        "Final mission: summarise the case and confirm the master flag that " +
        "closes your training path.",
      objective:
        "Demonstrate mastery by identifying the master flag from a " +
        "summarised incident.",
      brief:
        "Fictional incident summary:\n\n" +
        "  Summary of the capstone case:\n" +
        "  - Recovered token after full analysis:\n" +
        "    flag{master_analyst_confirmed}\n\n" +
        "Submit the master flag to close the Guided Learning Path.",
      hints: [
        "The summary explicitly states the recovered master token.",
        "The master flag is the final token in the summary.",
        "The flag is: flag{master_analyst_confirmed}"
      ],
      answer: { expects: ["flag{master_analyst_confirmed}"] },
      flag: "flag{master_analyst_confirmed}",
      explanation:
        "You have completed the Guided Learning Path. The skills you built - " +
        "classifying evidence, navigating systems, reading traffic, handling " +
        "web data and reasoning over artifacts - are the foundation of an " +
        "analyst. Keep practising with the challenge database and campaigns.",
      badge: "LP_MASTER_ANALYST"
    }
  ];

  /* ── Badges awarded by learning-path missions ────────────────────────── */
  /* Descriptors are pushed onto CTF.BADGES so they render in the badge view.
     They are awarded directly on mission completion (not via BADGE_RULES). */
  var LP_BADGES = [
    { id: "LP_PATH_STARTER",    name: "Path Starter",       icon: "\u{1F3AF}", desc: "Complete the first CTF Fundamentals mission." },
    { id: "LP_SHELL_OPERATOR",  name: "Shell Operator",     icon: "\u{1F427}", desc: "Master Linux pipelines and redirection." },
    { id: "LP_NET_TRACKER",     name: "Network Tracker",    icon: "\u{1F310}", desc: "Resolve DNS and read network records." },
    { id: "LP_WEB_ANALYST",     name: "Web Analyst",        icon: "\u{1F6E1}", desc: "Handle input and output safely in web labs." },
    { id: "LP_FORENSIC_DETECTIVE", name: "Forensic Detective", icon: "\u{1F575}", desc: "Reconstruct a case from a timeline." },
    { id: "LP_ANALYST_GRADUATE",  name: "Analyst Graduate",  icon: "\u{1F393}", desc: "Complete the capstone case." },
    { id: "LP_MASTER_ANALYST",    name: "Master Analyst",    icon: "\u{1F451}", desc: "Close the entire Guided Learning Path." }
  ];
  LP_BADGES.forEach(function (b) {
    var exists = CTF.BADGES.some(function (x) { return x.id === b.id; });
    if (!exists) CTF.BADGES.push(b);
  });

  /* ── Helpers ─────────────────────────────────────────────────────────── */

  /** Index missions by id for fast lookup. */
  CTF.LEARNING_BY_ID = {};
  CTF.LEARNING_MISSIONS.forEach(function (m) {
    CTF.LEARNING_BY_ID[m.id] = m;
  });

  /** Missions grouped by category id, in category order. */
  CTF.LEARNING_BY_CATEGORY = {};
  CTF.LEARNING_CATEGORIES.forEach(function (cat) {
    CTF.LEARNING_BY_CATEGORY[cat.id] = CTF.LEARNING_MISSIONS.filter(function (m) {
      return m.category === cat.id;
    });
  });

  /** Total number of missions in the curriculum. */
  CTF.LEARNING_TOTAL = CTF.LEARNING_MISSIONS.length;
})(typeof globalThis !== "undefined" ? globalThis : window);
