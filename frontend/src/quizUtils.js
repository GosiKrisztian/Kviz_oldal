export const QUESTION_TYPES = [
  { value: 'text', label: 'Saját válasz' },
  { value: 'multiple_choice', label: '4 opciós választás' },
  { value: 'true_false', label: 'Igaz / Hamis' },
  { value: 'order', label: 'Sorba rendezés' },
];

export const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

const VALID_TYPES = new Set(QUESTION_TYPES.map((t) => t.value));

export function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function createEmptyQuestion(durationSec = 30) {
  const duration = Math.max(1, Math.round(Number(durationSec) || 30));
  return {
    id: generateId(),
    type: 'text',
    promptText: '',
    durationSec: duration,
    correctText: '',
    correctBoolean: true,
    options: ['', '', '', ''],
    correctOptionIndex: 0,
    orderItems: ['', '', ''],
    questionMediaUrl: '',
    answerMediaUrl: '',
  };
}

export function normalizeQuestion(q, fallbackDurationSec = 30) {
  const type = VALID_TYPES.has(q?.type) ? q.type : 'text';
  const duration = Math.max(
    1,
    Math.round(Number(q?.durationSec) > 0 ? Number(q.durationSec) : fallbackDurationSec)
  );

  const rawOptions = Array.isArray(q?.options) ? q.options : [];
  const options = Array.from({ length: 4 }, (_, idx) =>
    typeof rawOptions[idx] === 'string' ? rawOptions[idx] : ''
  );

  const rawCorrectIdx = Number(q?.correctOptionIndex);
  const correctOptionIndex =
    Number.isInteger(rawCorrectIdx) && rawCorrectIdx >= 0 && rawCorrectIdx <= 3
      ? rawCorrectIdx
      : 0;

  const rawOrderItems = Array.isArray(q?.orderItems) ? q.orderItems : [];
  const clippedOrder = rawOrderItems
    .slice(0, 4)
    .map((item) => (typeof item === 'string' ? item : ''));
  while (clippedOrder.length < 3) {
    clippedOrder.push('');
  }

  return {
    id: q?.id || generateId(),
    type,
    promptText: typeof q?.promptText === 'string' ? q.promptText : '',
    durationSec: duration,
    correctText: typeof q?.correctText === 'string' ? q.correctText : '',
    correctBoolean: typeof q?.correctBoolean === 'boolean' ? q.correctBoolean : true,
    options,
    correctOptionIndex,
    orderItems: clippedOrder,
    questionMediaUrl: typeof q?.questionMediaUrl === 'string' ? q.questionMediaUrl.trim() : '',
    answerMediaUrl: typeof q?.answerMediaUrl === 'string' ? q.answerMediaUrl.trim() : '',
  };
}

export function normalizeQuestions(rawQuestions, fallbackDurationSec = 30) {
  if (!Array.isArray(rawQuestions)) return [];
  return rawQuestions.map((q) => normalizeQuestion(q, fallbackDurationSec));
}

export function normalizeRounds(rawRounds) {
  if (!Array.isArray(rawRounds)) return [];
  return rawRounds
    .filter((round) => !round?.__isBonusBucket)
    .map((round, rIdx) => {
      const defaultDur = Math.max(
        1,
        Math.round(Number(round?.defaultDurationSec) > 0 ? Number(round.defaultDurationSec) : 30)
      );
      const rawQuestions = Array.isArray(round?.questions) ? round.questions : [];
      return {
        id: round?.id || generateId(),
        title: typeof round?.title === 'string' ? round.title : `${rIdx + 1}. Kör`,
        defaultDurationSec: defaultDur,
        questions: normalizeQuestions(rawQuestions, defaultDur),
      };
    });
}

const IMAGE_EXT_REGEX = /\.(jpg|jpeg|png|webp|gif)$/i;
const AUDIO_EXT_REGEX = /\.(mp3|wav|ogg)$/i;

export function getMediaType(url) {
  if (typeof url !== 'string' || !url.trim()) return null;
  const cleanPath = url.split('?')[0].split('#')[0].trim();
  if (IMAGE_EXT_REGEX.test(cleanPath)) return 'image';
  if (AUDIO_EXT_REGEX.test(cleanPath)) return 'audio';
  return null;
}

function hashString(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function deterministicShuffle(items, seedKey) {
  if (!Array.isArray(items) || items.length <= 1) {
    return Array.isArray(items) ? [...items] : [];
  }

  const indices = items.map((_, i) => i);
  const rand = mulberry32(hashString(String(seedKey || 'quiz-seed')));

  for (let i = indices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }

  const isUnchanged = indices.every((val, idx) => val === idx);
  if (isUnchanged) {
    indices.push(indices.shift());
  }

  return indices.map((idx) => items[idx]);
}
