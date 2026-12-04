// Loading and checking question catalogues.
//
// Questions use the XML format of the iSAQB (https://github.com/isaqb-org/foundation-exam-questions,
// schema exam.rng): one file per question, <pickQuestion> or <categoryQuestion>.
// exams/index.json lists the catalogues: id, title, source, base (folder or URL of the files) and files.
// A catalogue is turned into the internal format that scoring.js and render.js use:
//   { id, title, source, questions: [{ id, type: 'A'|'P'|'K', points, pick?, text, options? | categories?, rows?,
//                                      explanation?, lgs }] }
// Texts are objects with one entry per language, e.g. { de: '…', en: '…', zh: '…' }.

export const LANGS = ['de', 'en'];
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

let indexPromise = null;
export function loadIndex(base = '.') {
  indexPromise ??= fetch(`${base}/exams/index.json`, { cache: 'no-cache' }).then((r) => r.json());
  return indexPromise;
}

// Finds a catalogue by its id; older sessions may still refer to it by a former name (aliases).
export function findEntry(index, key) {
  return index.find((c) => c.id === key || c.aliases?.includes(key));
}

// URL of a question file; a relative base is relative to the exams folder.
export function fileUrl(entry, file, base = '.') {
  const dir = /^https?:/.test(entry.base) ? entry.base : `${base}/exams/${entry.base}`;
  return dir.replace(/\/?$/, '/') + file;
}

const cache = new Map();
export async function loadCatalog(key, base = '.') {
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      const entry = findEntry(await loadIndex(base), key);
      if (!entry) throw new Error(`Catalogue ${key} not found`);
      const texts = await Promise.all(entry.files.map(async (f) => {
        const res = await fetch(fileUrl(entry, f, base));
        if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
        return [f, await res.text()];
      }));
      return buildCatalog(entry, texts);
    })());
    cache.get(key).catch(() => cache.delete(key));
  }
  return cache.get(key);
}

// entry: from index.json; texts: [[fileName, xmlText], ...]; parser: a DOMParser (default: the browser's)
export function buildCatalog(entry, texts, parser = new DOMParser()) {
  const questions = texts.map(([file, xml]) => {
    try {
      return parseQuestion(xml, parser);
    } catch (e) {
      throw new Error(`${file}: ${e.message}`);
    }
  });
  const cat = { id: entry.id, title: entry.title, source: entry.source, questions };
  const errors = validateCatalog(cat);
  if (errors.length) throw new Error(`Catalogue ${entry.id}:\n` + errors.join('\n'));
  return cat;
}

// ---------- XML -> internal format ----------

const kids = (el, name) => [...el.childNodes].filter((n) => n.nodeType === 1 && n.localName === name);
const kid = (el, name) => kids(el, name)[0];
const clean = (s) => s.replace(/\s+/g, ' ').trim();

// <text xml:lang="de">…</text> elements -> { de: '…', en: '…' }; texts marked outdated are skipped
function langTexts(el) {
  const out = {};
  for (const t of kids(el, 'text')) {
    if (t.getAttribute('outdated')) continue;
    const lang = t.getAttributeNS(XML_NS, 'lang') || t.getAttribute('xml:lang');
    if (lang) out[lang] = clean(t.textContent);
  }
  return out;
}

export function parseQuestion(xml, parser = new DOMParser()) {
  const doc = parser.parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (!root || root.localName === 'parsererror' || doc.getElementsByTagName('parsererror').length) {
    throw new Error('not well-formed XML');
  }
  const q = {
    id: root.getAttribute('id'),
    points: Number(root.getAttribute('points')),
    text: langTexts(kid(root, 'stem') ?? root),
    lgs: kids(kid(root, 'refersToLgs') ?? root, 'lg').map((lg) => ({
      curriculumVersion: lg.getAttribute('curriculumVersion'),
      lg: lg.getAttribute('lg'),
    })),
  };
  const expl = kid(root, 'explanation');
  if (expl) q.explanation = langTexts(expl);

  if (root.localName === 'pickQuestion') {
    q.options = kids(kid(root, 'pickOptions') ?? root, 'option').map((o) => ({
      ...langTexts(o),
      correct: o.getAttribute('correct') === 'correct',
    }));
    const nCorrect = q.options.filter((o) => o.correct).length;
    // one correct option: A-question (single choice); several: P-question (pick n)
    q.type = nCorrect === 1 ? 'A' : 'P';
    if (q.type === 'P') q.pick = nCorrect;
  } else if (root.localName === 'categoryQuestion') {
    q.type = 'K';
    const cs = kid(root, 'categoryStatements') ?? root;
    const cats = kids(kid(cs, 'categories') ?? cs, 'category');
    const labels = cats.map((c) => c.getAttribute('label'));
    const catTexts = cats.map(langTexts);
    q.categories = {};
    for (const l of new Set(catTexts.flatMap(Object.keys))) q.categories[l] = catTexts.map((t) => t[l]);
    q.rows = kids(kid(cs, 'statements') ?? cs, 'statement').map((s) => ({
      ...langTexts(s),
      answer: labels.indexOf(s.getAttribute('correctCategory')),
    }));
  } else {
    throw new Error(`unknown question element <${root.localName}>`);
  }
  return q;
}

// ---------- checks on the internal format ----------

// Returns a list of error messages (empty = ok).
export function validateCatalog(cat) {
  const err = [];
  const bilingual = (obj, where) => {
    for (const l of LANGS) if (typeof obj?.[l] !== 'string' || !obj[l].trim()) err.push(`${where}: text for "${l}" missing`);
  };
  if (!Array.isArray(cat?.questions) || !cat.questions.length) return ['no questions'];
  const ids = new Set();
  cat.questions.forEach((q, i) => {
    const w = `question ${i + 1} (${q.id ?? 'no id'})`;
    if (!q.id) err.push(`${w}: id missing`);
    else if (ids.has(q.id)) err.push(`${w}: duplicate id`);
    ids.add(q.id);
    if (!['A', 'P', 'K'].includes(q.type)) err.push(`${w}: type must be A, P or K`);
    if (!(q.points > 0)) err.push(`${w}: points missing`);
    bilingual(q.text, `${w} text`);
    if (q.explanation) bilingual(q.explanation, `${w} explanation`);
    if (q.type === 'A' || q.type === 'P') {
      if (!Array.isArray(q.options) || q.options.length < 2) { err.push(`${w}: at least two options needed`); return; }
      q.options.forEach((o, j) => bilingual(o, `${w} option ${j + 1}`));
      const nCorrect = q.options.filter((o) => o.correct === true).length;
      if (nCorrect < 1) err.push(`${w}: no correct option`);
      if (q.type === 'A' && nCorrect !== 1) err.push(`${w}: A-Question needs exactly one correct option (has ${nCorrect})`);
      if (q.type === 'P' && nCorrect !== q.pick) err.push(`${w}: pick is ${q.pick}, but ${nCorrect} options are marked correct`);
    }
    if (q.type === 'K') {
      // the app shows two columns (e.g. true/false); the iSAQB schema would allow more
      for (const l of LANGS) if (!Array.isArray(q.categories?.[l]) || q.categories[l].length !== 2 || q.categories[l].some((c) => !c)) err.push(`${w}: two categories needed for "${l}"`);
      if (!Array.isArray(q.rows) || q.rows.length < 1) { err.push(`${w}: statements missing`); return; }
      q.rows.forEach((r, j) => {
        bilingual(r, `${w} statement ${j + 1}`);
        if (r.answer !== 0 && r.answer !== 1) err.push(`${w} statement ${j + 1}: correctCategory does not name a category`);
      });
    }
  });
  return err;
}
