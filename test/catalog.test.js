// Checks every catalogue listed in exams/index.json and the conversion of the iSAQB XML format.
// Catalogues with a URL as base (the official iSAQB mock exam) are fetched from GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { buildCatalog, parseQuestion, validateCatalog, findEntry, fileUrl } from '../js/catalog.js';
import { scoreQuestion, correctAnswer, encodeAnswer, decodeAnswer } from '../js/scoring.js';

const parser = new DOMParser({ onError: () => {} }); // quiet; parse errors still throw
const dir = new URL('../exams/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8'));

async function load(id) {
  const entry = findEntry(index, id);
  const texts = await Promise.all(entry.files.map(async (f) => {
    if (/^https?:/.test(entry.base)) {
      const res = await fetch(fileUrl(entry, f));
      assert.ok(res.ok, `${f}: HTTP ${res.status}`);
      return [f, await res.text()];
    }
    return [f, readFileSync(new URL(entry.base + f, dir), 'utf8')];
  }));
  return buildCatalog(entry, texts, parser);
}

for (const entry of index) {
  test(`catalogue ${entry.id} is valid`, async () => {
    const cat = await load(entry.id);
    assert.deepEqual(validateCatalog(cat), []);
    for (const q of cat.questions) {
      const best = correctAnswer(q);
      assert.equal(scoreQuestion(q, best), q.points, `${q.id}: correct answer must give full points`);
      assert.deepEqual(decodeAnswer(q, encodeAnswer(q, best)), best, `${q.id}: encoding`);
    }
  });
}

test('the CPSA-F mock exam has 38 questions and 52 points', async () => {
  const cat = await load('cpsa-f-mock-2026.2');
  assert.equal(cat.questions.length, 38);
  assert.equal(cat.questions.reduce((s, q) => s + q.points, 0), 52);
  // question types as in the official exam (A: one correct option, P: several)
  assert.equal(cat.questions.map((q) => q.type).join(''), 'APPKPPKPKPPKKKPPPPPPAPAKPKKPPPKKKKAPPP');
});

test('the GREEN sample questions have 10 questions and 17 points, each with an explanation', async () => {
  const cat = await load('green-beispielfragen-2027.1');
  assert.equal(cat.questions.length, 10);
  assert.equal(cat.questions.reduce((s, q) => s + q.points, 0), 17);
  for (const q of cat.questions) assert.ok(q.explanation?.de && q.explanation?.en, `${q.id}: explanation`);
});

test('old session references find the catalogue (aliases)', () => {
  assert.equal(findEntry(index, 'cpsa-f-mock-2026.2.yaml')?.id, 'cpsa-f-mock-2026.2');
  assert.equal(findEntry(index, 'unknown'), undefined);
});

const NS = 'xmlns="https://www.isaqb.org/ns/exam/foundation/v1"';
const t = (de, en) => `<text xml:lang="de">${de}</text><text xml:lang="en">${en}</text>`;

test('pickQuestion with one correct option is an A-question, with several a P-question', () => {
  const pick = (marks) => `<pickQuestion ${NS} id="x" points="2"><refersToLgs><lg curriculumVersion="2025.1" lg="01-01"/></refersToLgs>
    <stem>${t('  Frage\n   mit Umbruch ', 'Question')}</stem><pickOptions>${marks.map((m, i) =>
      `<option ${m ? 'correct="correct"' : 'distractor="distractor"'} identifier="${'ABCD'[i]}">${t('o' + i, 'o' + i)}</option>`).join('')}
    </pickOptions><explanation>${t('Weil.', 'Because.')}</explanation></pickQuestion>`;
  const a = parseQuestion(pick([0, 1, 0]), parser);
  assert.equal(a.type, 'A');
  assert.equal(a.text.de, 'Frage mit Umbruch');
  assert.deepEqual(a.lgs, [{ curriculumVersion: '2025.1', lg: '01-01' }]);
  assert.equal(a.explanation.en, 'Because.');
  const p = parseQuestion(pick([1, 0, 1, 1]), parser);
  assert.equal(p.type, 'P');
  assert.equal(p.pick, 3);
  assert.deepEqual(correctAnswer(p), [0, 2, 3]);
});

test('categoryQuestion becomes a K-question; statements point to the column of their category', () => {
  const q = parseQuestion(`<categoryQuestion ${NS} id="k" points="1"><refersToLgs><lg curriculumVersion="2025.1" lg="01-01"/></refersToLgs>
    <stem>${t('F', 'Q')}</stem><categoryStatements>
    <categories><category label="a">${t('Richtig', 'true')}</category><category label="b">${t('Falsch', 'false')}</category></categories>
    <statements><statement correctCategory="b" identifier="A">${t('s1', 's1')}</statement>
      <statement correctCategory="a" identifier="B">${t('s2', 's2')}</statement></statements>
    </categoryStatements></categoryQuestion>`, parser);
  assert.equal(q.type, 'K');
  assert.deepEqual(q.categories.de, ['Richtig', 'Falsch']);
  assert.deepEqual(q.rows.map((r) => r.answer), [1, 0]);
  assert.equal(q.explanation, undefined);
});

test('validation finds errors', () => {
  const bad = { questions: [{ id: 'x', type: 'P', points: 1, pick: 2, text: { de: 'a', en: 'b' }, options: [{ de: 'a', en: 'a', correct: true }, { de: 'b', en: 'b' }] }] };
  assert.equal(validateCatalog(bad).length, 1);
  assert.throws(() => parseQuestion('<pickQuestion', parser));
});
