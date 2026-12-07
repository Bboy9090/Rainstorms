/**
 * On-device manuscript analysis for Bobby's Story Bench Studio.
 *
 * Everything here is deterministic and runs locally: no network, no AI.
 * Passive voice is detected with a heuristic (a form of "to be", optionally
 * followed by an adverb, then a past participle). It flags likely passives
 * for a writer to review; it is not a full grammatical parser.
 */

export type SentenceFinding = {
  index: number;
  text: string;
  words: number;
  passive: string | null;
  long: boolean;
};

export type ManuscriptAnalysis = {
  words: number;
  sentences: number;
  paragraphs: number;
  syllables: number;
  avgWordsPerSentence: number;
  /** Flesch Reading Ease, 0–100+ (higher is easier). */
  readingEase: number;
  /** Flesch–Kincaid grade level. */
  gradeLevel: number;
  readingLevel: string;
  readingMinutes: number;
  passiveCount: number;
  passivePercent: number;
  longSentenceCount: number;
  findings: SentenceFinding[];
};

/** Sentences longer than this are flagged for young readers. */
export const LONG_SENTENCE_WORDS = 20;

const BE_FORMS = new Set([
  "am",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "isn't",
  "aren't",
  "wasn't",
  "weren't",
]);

// Common irregular past participles. Regular ones are caught by "-ed".
const IRREGULAR_PARTICIPLES = new Set(
  (
    "arisen awoken beaten become begun bent bet bitten bled blown broken " +
    "brought built burnt bought caught chosen come cut dealt done drawn " +
    "dreamt driven drunk eaten fallen fed felt fought found flown forbidden " +
    "forgotten forgiven frozen given gone ground grown hung heard hidden hit " +
    "held hurt kept known laid led left lent let lain lit lost made meant " +
    "met paid put read ridden rung risen run said seen sought sold sent set " +
    "shaken shed shone shot shown shut sung sunk sat slain slept slid spoken " +
    "spent spun split spread stood stolen stuck stung struck sworn swept " +
    "swum swung taken taught torn told thought thrown understood woken worn " +
    "woven won wound written"
  ).split(" "),
);

// "-ed" words that are usually adjectives after "be", to cut false positives.
const ADJECTIVE_ED = new Set([
  "tired",
  "excited",
  "scared",
  "bored",
  "worried",
  "interested",
  "surprised",
  "pleased",
  "married",
  "ashamed",
  "supposed",
  "used",
  "red",
  "bed",
  "shed",
  "sled",
  "naked",
  "wicked",
  "sacred",
  "rugged",
]);

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? []).filter(
    Boolean,
  );
}

export function countSyllables(word: string): number {
  let w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, "");
  w = w.replace(/^y/, "");
  const groups = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function isParticiple(word: string): boolean {
  if (IRREGULAR_PARTICIPLES.has(word)) return true;
  return word.length > 3 && word.endsWith("ed") && !ADJECTIVE_ED.has(word);
}

/** Returns the passive phrase (e.g. "was carried") or null. */
export function findPassive(sentence: string): string | null {
  const words = tokenize(sentence);
  for (let i = 0; i < words.length - 1; i++) {
    if (!BE_FORMS.has(words[i])) continue;
    let j = i + 1;
    // Allow one adverb or "not" between the auxiliary and the participle.
    if (
      j < words.length - 1 &&
      (words[j].endsWith("ly") || words[j] === "not" || words[j] === "never")
    ) {
      j += 1;
    }
    if (isParticiple(words[j])) {
      return words.slice(i, j + 1).join(" ");
    }
  }
  return null;
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…])["'”’)]*\s+(?=["'“‘(]*[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => /[A-Za-z0-9]/.test(s));
}

function readingLevelLabel(grade: number): string {
  if (grade < 1) return "Picture book (Pre-K–K)";
  if (grade < 3) return "Early reader (Grades 1–2)";
  if (grade < 5) return "Chapter book (Grades 3–4)";
  if (grade < 8) return "Middle grade (Grades 5–7)";
  if (grade < 11) return "Young adult (Grades 8–10)";
  return "Adult";
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function analyzeManuscript(text: string): ManuscriptAnalysis {
  // Markdown headings are titles, not prose.
  const prose = text
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
  const paragraphs = prose
    .split(/\n\s*\n/)
    .filter((p) => p.trim().length > 0).length;
  const sentences = splitSentences(prose);
  const allWords = tokenize(prose);
  const syllables = allWords.reduce((sum, w) => sum + countSyllables(w), 0);

  const findings: SentenceFinding[] = sentences.map((s, index) => {
    const words = tokenize(s).length;
    return {
      index,
      text: s,
      words,
      passive: findPassive(s),
      long: words > LONG_SENTENCE_WORDS,
    };
  });

  const wordCount = allWords.length;
  const sentenceCount = sentences.length;
  const wps = sentenceCount ? wordCount / sentenceCount : 0;
  const spw = wordCount ? syllables / wordCount : 0;
  const readingEase = wordCount ? 206.835 - 1.015 * wps - 84.6 * spw : 0;
  const gradeLevel = wordCount
    ? Math.max(0, 0.39 * wps + 11.8 * spw - 15.59)
    : 0;
  const passiveCount = findings.filter((f) => f.passive).length;

  return {
    words: wordCount,
    sentences: sentenceCount,
    paragraphs,
    syllables,
    avgWordsPerSentence: round1(wps),
    readingEase: round1(readingEase),
    gradeLevel: round1(gradeLevel),
    readingLevel: wordCount ? readingLevelLabel(gradeLevel) : "—",
    readingMinutes: Math.max(1, Math.round(wordCount / 200)),
    passiveCount,
    passivePercent: sentenceCount
      ? Math.round((passiveCount / sentenceCount) * 100)
      : 0,
    longSentenceCount: findings.filter((f) => f.long).length,
    findings,
  };
}
