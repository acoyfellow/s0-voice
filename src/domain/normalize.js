// normalize.js — written text -> speakable words, with source offsets. Pure ES module, zero imports.
//
// speechTokens("Call 911.") -> [
//   { start: 0, end: 4, say: ["call"] },
//   { start: 5, end: 8, say: ["nine", "one", "one"] },
//   { start: 8, end: 9, punct: "." } ]
//
// Offsets index the ORIGINAL string, so a page can highlight each word as it is spoken.
// A single uppercase letter in `say` ("B") means "say the letter's name"; everything else is a lowercase word.

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven",
  "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion"];
const ORDINAL = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Digit by digit: "911" -> nine one one. */
export const digitWords = (s) => s.replace(/\D/g, "").split("").map((d) => ONES[+d]);

/** Cardinal: "1200" -> one thousand two hundred. Leading zeros and very long strings are read digit by digit. */
export function numberWords(digits) {
  const s = String(digits).replace(/,/g, "");
  if (s.length > 15 || (s.length > 1 && s[0] === "0")) return digitWords(s);
  let n = Number(s);
  if (n === 0) return ["zero"];
  const out = [];
  for (let scale = 0; n > 0; scale++, n = Math.floor(n / 1000)) {
    const g = n % 1000;
    if (!g) continue;
    const part = [];
    if (g >= 100) part.push(ONES[Math.floor(g / 100)], "hundred");
    const r = g % 100;
    if (r >= 20) { part.push(TENS[Math.floor(r / 10)]); if (r % 10) part.push(ONES[r % 10]); } else if (r) part.push(ONES[r]);
    if (SCALES[scale]) part.push(SCALES[scale]);
    out.unshift(...part);
  }
  return out;
}

export function ordinalWords(digits) {
  const w = numberWords(digits), last = w.pop();
  return [...w, ORDINAL[last] || (last.endsWith("y") ? last.slice(0, -1) + "ieth" : last + "th")];
}

/** 1984 -> nineteen eighty four; 2026 -> twenty twenty six; 2005 -> two thousand five. */
export function yearWords(s) {
  const n = +s, hi = Math.floor(n / 100), lo = n % 100;
  if (n >= 2000 && n < 2010) return numberWords(s);
  if (lo === 0) return n % 1000 === 0 ? numberWords(s) : [...numberWords(hi), "hundred"];
  return [...numberWords(hi), ...(lo < 10 ? ["oh", ONES[lo]] : numberWords(lo))];
}

function decimalWords(s) {
  const neg = /^[-\u2212]/.test(s), [int, frac] = s.replace(/^[-\u2212]/, "").split(".");
  return [...(neg ? ["minus"] : []), ...numberWords(int || "0"), ...(frac ? ["point", ...digitWords(frac)] : [])];
}

// unit after a number -> [singular, plural]
const UNITS = {
  mg: ["milligram", "milligrams"], mcg: ["microgram", "micrograms"], "\u00b5g": ["microgram", "micrograms"], g: ["gram", "grams"],
  kg: ["kilogram", "kilograms"], ml: ["milliliter", "milliliters"], mL: ["milliliter", "milliliters"], L: ["liter", "liters"],
  mm: ["millimeter", "millimeters"], cm: ["centimeter", "centimeters"], m: ["meter", "meters"], km: ["kilometer", "kilometers"],
  ft: ["foot", "feet"], lb: ["pound", "pounds"], lbs: ["pound", "pounds"], oz: ["ounce", "ounces"], mi: ["mile", "miles"],
  mph: ["mile per hour", "miles per hour"], "km/h": ["kilometer per hour", "kilometers per hour"], bpm: ["beat per minute", "beats per minute"],
  ms: ["millisecond", "milliseconds"], s: ["second", "seconds"], sec: ["second", "seconds"], min: ["minute", "minutes"],
  mins: ["minute", "minutes"], h: ["hour", "hours"], hr: ["hour", "hours"], hrs: ["hour", "hours"],
  B: ["byte", "bytes"], KB: ["kilobyte", "kilobytes"], kB: ["kilobyte", "kilobytes"], MB: ["megabyte", "megabytes"],
  GB: ["gigabyte", "gigabytes"], TB: ["terabyte", "terabytes"], Hz: ["hertz", "hertz"], kHz: ["kilohertz", "kilohertz"],
  W: ["watt", "watts"], V: ["volt", "volts"], "%": ["percent", "percent"], "\u00b0": ["degree", "degrees"],
  "\u00b0C": ["degree celsius", "degrees celsius"], "\u00b0F": ["degree fahrenheit", "degrees fahrenheit"], x: ["times", "times"], "\u00d7": ["times", "times"]
};
const UNIT_RE = Object.keys(UNITS).sort((a, b) => b.length - a.length).join("|");
const CURRENCY = { $: ["dollar", "dollars", "cent", "cents"], "\u00a3": ["pound", "pounds", "penny", "pence"], "\u20ac": ["euro", "euros", "cent", "cents"] };

const ABBREV = {
  mr: "mister", mrs: "missus", ms: "miz", prof: "professor", jr: "junior", sr: "senior", vs: "versus", etc: "etcetera",
  approx: "approximately", dept: "department", appt: "appointment", tel: "telephone", ext: "extension", ave: "avenue", rd: "road", blvd: "boulevard", apt: "apartment",
  jan: "january", feb: "february", mar: "march", apr: "april", jun: "june", jul: "july", aug: "august", sep: "september",
  sept: "september", oct: "october", nov: "november", dec: "december"
};
const SPELL = new Set(("AM PM ID TV ER ICU AI PC IP UN EU UK HR MRI DNA RNA CPR CPU GPU PWA TTS SMS GPS PDF FAQ DIY VIP CEO CTO ATM EMT IV " +
  "HIV LED USB URL API SQL HTTP HTTPS HTML CSS SDK CLI MCP DNS SSH VPN KB MB GB RPC ARM ELF WAL PR QA UI UX S0 IT US").split(" "));
const SPELL_LOWER = new Set("tv cpu gpu pwa tts sms gps pdf usb url api sql http https html css sdk cli mcp dns ssh vpn ui ux".split(" "));
const EMERGENCY = new Set(["911", "988"]);
const SHORT_CODE = new Set(["112", "999", "000", "211", "311", "411", "511", "611", "711", "811", "111", "101"]);
const SYMBOL = { "&": "and", "+": "plus", "=": "equals", "@": "at" };

const letters = (s) => s.toUpperCase().replace(/[^A-Z]/g, "").split("");
const fold = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u00df/g, "ss").replace(/\u00e6/gi, "ae")
  .replace(/\u00f8/gi, "o").replace(/\u0153/gi, "oe").replace(/\u0142/gi, "l").toLowerCase();

function hostWords(s) {
  const out = [];
  for (const m of s.match(/[A-Za-z]+|\d+|[.@_-]/g) || []) {
    if (m === ".") out.push("dot"); else if (m === "@") out.push("at"); else if (m === "-") out.push("dash"); else if (m === "_") out.push("underscore");
    else if (/\d/.test(m)) out.push(...numberWords(m));
    else if (/^(www)$/i.test(m) || m.length === 1) out.push(...letters(m));
    else out.push(m.toLowerCase());
  }
  return out;
}

// One word as written -> words to say. `mixed` = the text has lowercase letters, so ALL CAPS means an initialism.
function wordSay(raw, mixed) {
  const w = raw.replace(/^'+|'+$/g, "");
  const folded = fold(w);
  if (!folded || !/[a-z]/.test(folded)) return [];
  if (/^[A-Z]{2,}(s|'s)?$/.test(w)) {
    const core = w.replace(/'?s$/, "");
    if (core === "OK") return ["okay"];
    const isSpelled = SPELL.has(core) && (mixed || !/^(IT|US|ARM)$/.test(core));
    if (isSpelled || !/[AEIOUY]/.test(core)) return w === core ? letters(core) : [letters(core).join("") + "+s"];
    return [w === core ? "?" + folded : folded];
  }
  if (SPELL_LOWER.has(folded)) return letters(folded);
  // camelCase: WebGPU, GitHub, iPhone, OAuth (but not McDonald)
  if (/[a-z][A-Z]/.test(w) && !/^Ma?c[A-Z]/.test(w)) return w.split(/(?<=[a-z])(?=[A-Z])/).flatMap((p) => (p.length === 1 ? [p.toUpperCase()] : wordSay(p, true)));
  if (!/[aeiouy]/.test(folded) && folded.length <= 5 && !/^(hm+|sh+|psst|mm+|brr+|nth)$/.test(folded)) return letters(folded);
  return [folded];
}

const L = "\\p{L}\\p{M}";
// Order matters: the first pattern that matches at the cursor wins.
const PATTERNS = [
  ["url", /(?:https?:\/\/|www\.)[^\s<>"]*[^\s<>".,!?;:)]/y],
  ["email", /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/y],
  ["phone", /(?:\+?\d{1,2}[ .-])?(?:\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4}(?!\d)|\d{3}-\d{4}(?!\d)/y],
  ["iso", /(\d{4})-(\d{2})-(\d{2})(?!\d)/y],
  ["time", /(\d{1,2}):([0-5]\d)(?!\d)(?:\s?([ap])\.?m\b\.?)?/iy],
  ["hour", /(\d{1,2})\s?([ap])\.?m\b\.?/iy],
  ["money", /([$\u00a3\u20ac])(\d[\d,]*)(?:\.(\d+))?(?:\s?(thousand|million|billion|trillion|[kKMB])\b)?/y],
  ["ordinal", /(\d[\d,]*)(?:st|nd|rd|th)\b/iy],
  ["fraction", /(1\/2|1\/3|2\/3|1\/4|3\/4)(?![\d/])/y],
  ["unit", new RegExp(`([-\\u2212]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?)\\s?(${UNIT_RE})(?![${L}\\d])`, "yu")],
  ["range", /(\d+)\s?[-\u2013]\s?(\d+)(?![\d-])/y],
  ["number", /(?:[-\u2212](?=\d))?(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?/y],
  ["initials", /(?:[A-Za-z]\.){2,}/y],
  ["abbrev", /(dr|st|no|mr|mrs|ms|prof|jr|sr|vs|etc|approx|dept|appt|tel|ext|ave|rd|blvd|apt|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\./iy],
  ["word", new RegExp(`[${L}](?:[${L}']*[${L}])?`, "yu")],
  ["ellipsis", /\.{2,}|\u2026/y],
  ["dash", /\s[-\u2013]+\s|\s?\u2014\s?|--+/y],
  ["punct", /[.,!?;:]+/y],
  ["break", /\s*\n\s*/y],
  ["paren", /[()[\]]/y],
  ["symbol", /[&+=@]/y],
  ["hash", /#(?=[\p{L}\d])/yu],
  ["skip", /[\s\S]/y]
];

const YEAR_LEAD = new Set(["in", "since", "by", "until", "till", "from", "year", "before", "after", "during", "circa", ...MONTHS]);
const CALL_LEAD = new Set(["call", "dial", "text", "ring", "phone", "calling", "dialing", "called"]);

/** Written text -> tokens { start, end, say: string[] } | { start, end, punct } | { start, end, unspoken }. */
export function speechTokens(text) {
  const source = String(text ?? "");
  // same-length replacements only, so offsets stay valid
  const s = source.replace(/[\u2018\u2019\u02bc\u2032\uff07`]/g, "'").replace(/[\u00a0\u2009\u202f]/g, " ").replace(/[\u2010\u2011]/g, "-");
  const mixed = /\p{Ll}/u.test(s);
  const out = [];
  const lastWord = () => { for (let i = out.length - 1; i >= 0; i--) if (out[i].say) return out[i]; return null; };
  const lastSaid = () => { const t = lastWord(); return t ? t.say[t.say.length - 1] : ""; };
  const add = (start, end, say) => { if (say.length) out.push({ start, end, say }); };
  const pause = (start, end, punct) => {
    const p = out[out.length - 1];
    if (!p || p.punct) { if (p && ".!?".includes(punct) && !".!?".includes(p.punct)) p.punct = punct; return; }
    out.push({ start, end, punct });
  };

  for (let i = 0; i < s.length; ) {
    let kind, m;
    for (const [k, re] of PATTERNS) { re.lastIndex = i; m = re.exec(s); if (m) { kind = k; break; } }
    const start = i, end = i + m[0].length;
    i = end;
    const x = m[0];
    switch (kind) {
      case "url": add(start, end, hostWords(x.replace(/^https?:\/\//, "").replace(/[/?#].*$/, ""))); break;
      case "email": add(start, end, hostWords(x)); break;
      case "phone": {
        const groups = x.match(/\d+/g);
        let at = start;
        groups.forEach((g, k) => {
          const gs = s.indexOf(g, at); at = gs + g.length;
          add(gs, at, g === "800" ? ["eight", "hundred"] : digitWords(g));
          if (k < groups.length - 1) pause(at, at, ",");
        });
        break;
      }
      case "iso":
        if (+m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) add(start, end, [MONTHS[+m[2] - 1], ...ordinalWords(String(+m[3])), ...yearWords(m[1])]);
        else add(start, end, digitWords(x));
        break;
      case "time": {
        const h = numberWords(String(+m[1])), min = +m[2];
        const tail = min === 0 ? (m[3] || +m[1] > 12 ? [] : ["o'clock"]) : min < 10 ? ["oh", ONES[min]] : numberWords(m[2]);
        add(start, end, [...h, ...tail, ...(m[3] ? [m[3].toUpperCase(), "M"] : [])]);
        if (/m\.$/i.test(x) && /^\s*($|[A-Z\n])/.test(s.slice(end))) pause(end - 1, end, ".");
        break;
      }
      case "hour":
        add(start, end, [...numberWords(m[1]), m[2].toUpperCase(), "M"]);
        if (/m\.$/i.test(x) && /^\s*($|[A-Z\n])/.test(s.slice(end))) pause(end - 1, end, ".");
        break;
      case "money": {
        const [one, many, cent, cents] = CURRENCY[m[1]], n = m[2].replace(/,$/, ""), scale = { k: "thousand", K: "thousand", M: "million", B: "billion" }[m[4]] || m[4];
        if (m[2].endsWith(",")) { i = start + 1 + n.length; add(start, i, [...numberWords(n), n === "1" ? one : many]); break; }
        if (scale) add(start, end, [...decimalWords(n + (m[3] ? "." + m[3] : "")), scale, many]);
        else if (m[3] && m[3].length === 2) {
          const c = +m[3], whole = +n.replace(/,/g, "");
          add(start, end, [...(whole || !c ? [...numberWords(n), whole === 1 ? one : many] : []), ...(c ? [...(whole ? ["and"] : []), ...numberWords(String(c)), c === 1 ? cent : cents] : [])]);
        } else add(start, end, [...decimalWords(n.replace(/,/g, "") + (m[3] ? "." + m[3] : "")), n === "1" && !m[3] ? one : many]);
        break;
      }
      case "ordinal": add(start, end, ordinalWords(m[1])); break;
      case "fraction": {
        const f = { "1/2": ["one", "half"], "1/3": ["one", "third"], "2/3": ["two", "thirds"], "1/4": ["one", "quarter"], "3/4": ["three", "quarters"] }[m[1]];
        const mixedNumber = /\d\s$/.test(s.slice(0, start)) ? ["and", ...(f[0] === "one" ? ["a"] : [f[0]]), f[1]] : f;
        add(start, end, mixedNumber); break;
      }
      case "unit": {
        // "2 x 4", "in 5 m" are fine; an inch mark or a bare "s" after a decade ("1990s") is not a unit
        if (m[2] === "s" && /^(1|2)\d\d0$/.test(m[1])) {
          const y = yearWords(m[1]), last = y.pop();
          add(start, end, [...y, last.endsWith("y") ? last.slice(0, -1) + "ies" : last + "s"]); break;
        }
        const n = m[1].replace(/,/g, "").replace("\u2212", "-");
        add(start, end, [...decimalWords(n), ...UNITS[m[2]][n === "1" ? 0 : 1].split(" ")]); break;
      }
      case "range":
        if (/[\p{L}-]$/u.test(s.slice(0, start))) { i = start + m[1].length; add(start, i, numberWords(m[1])); }
        else add(start, end, [...numberWords(m[1]), "to", ...numberWords(m[2])]);
        break;
      case "number": {
        let n = x;
        let from = start;
        if (/^[-\u2212]/.test(n) && /[\p{L}\d]$/u.test(s.slice(0, start))) { n = n.slice(1); from++; } // SHA-256
        const p = lastWord(), lead = p ? s.slice(p.start, p.end).toLowerCase() : "";
        if (EMERGENCY.has(n) || (SHORT_CODE.has(n) && CALL_LEAD.has(lead))) add(from, end, digitWords(n));
        else if (/^(1[1-9]|20)\d\d$/.test(n) && (YEAR_LEAD.has(lead) || YEAR_LEAD.has(lastSaid()) || dateBefore(out))) add(from, end, yearWords(n));
        else if (/^([1-9]|[12]\d|3[01])$/.test(n) && MONTHS.includes(lastSaid()) && p.say.length === 1 && !(lastSaid() === "may" && lead[0] === "m" && s[p.start] === "m") && /^\s+$/.test(s.slice(p.end, from).replace(".", ""))) add(from, end, ordinalWords(n));
        else add(from, end, decimalWords(n.replace(/,/g, "")));
        break;
      }
      case "initials": {
        const l = x.toLowerCase();
        if (l === "e.g.") add(start, end, ["for", "example"]);
        else if (l === "i.e.") add(start, end, ["that", "is"]);
        else add(start, end, letters(x));
        if (/^\s*($|\n)/.test(s.slice(end))) pause(end - 1, end, ".");
        break;
      }
      case "abbrev": {
        const a = m[1].toLowerCase(), rest = s.slice(end);
        // only an abbreviation if it is not mid-word, and "no."/"mar."/"sr." need context
        const midWord = start > 0 && /[\p{L}\d]/u.test(s[start - 1]);
        const nextCap = /^\s+[A-Z]/.test(rest), nextNum = /^\s*\d/.test(rest);
        let say = null;
        if (!midWord) {
          if (a === "dr") say = nextCap ? "doctor" : "drive";
          else if (a === "st") say = nextCap && !/\p{L}\s$/u.test(s.slice(0, start)) ? "saint" : nextCap && !/[A-Z][a-z]+\s$/.test(s.slice(0, start)) ? "saint" : "street";
          else if (a === "no") say = nextNum ? "number" : null;
          else say = ABBREV[a] || null;
        }
        if (say) { add(start, end, [say]); if (/^\s*($|\n)/.test(rest)) pause(end - 1, end, "."); }
        else { i = start + m[1].length; add(start, i, wordSay(m[1], mixed)); }
        break;
      }
      case "word": {
        const say = wordSay(x, mixed);
        if (say.length) add(start, end, say); else out.push({ start, end, unspoken: x });
        break;
      }
      case "ellipsis": pause(start, end, "."); break;
      case "dash": case "paren": if (kind === "dash" || out.length) pause(start, end, ","); break;
      case "punct": pause(start, end, /\?/.test(x) ? "?" : /!/.test(x) ? "!" : x[0]); break;
      case "break": pause(start, end, "."); break;
      case "symbol": add(start, end, [SYMBOL[x]]); break;
      case "hash": add(start, end, [/\d/.test(s[end]) ? "number" : "hashtag"]); break;
      default: break;
    }
  }
  return out;
}

// "July 4, 2026": month, day, comma, then this number
function dateBefore(out) {
  const t = out.filter((x) => x.say).slice(-2);
  return t.length === 2 && MONTHS.includes(t[0].say[0]) && t[0].say.length === 1;
}

/**
 * Split tokens into sentences no longer than `maxWords` spoken words, so the first sound never waits for a paragraph.
 * Long sentences break at the last comma, else at a word boundary.
 */
export function splitSentences(tokens, maxWords = 28) {
  const all = [];
  let cur = [], n = 0, comma = -1;
  const flush = (upTo = cur.length) => {
    const head = cur.slice(0, upTo);
    if (head.some((t) => t.say)) all.push(head);
    cur = cur.slice(upTo); comma = -1;
    n = cur.reduce((s, t) => s + (t.say ? t.say.length : 0), 0);
  };
  for (const t of tokens) {
    cur.push(t);
    if (t.say) n += t.say.length;
    else if (t.punct) { if (".!?".includes(t.punct)) { flush(); continue; } comma = cur.length; }
    if (n > maxWords) flush(comma > 0 ? comma : cur.length);
  }
  flush();
  return all;
}
