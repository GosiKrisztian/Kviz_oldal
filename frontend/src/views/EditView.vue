<script setup>
import { ref, reactive, computed, onMounted, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getQuiz, updateQuiz, deleteQuiz, uploadMedia } from '../api';
import { saveQuizEntry, removeSavedQuiz } from '../storage';
import ConfirmModal from '../components/ConfirmModal.vue';
import {
  QUESTION_TYPES,
  OPTION_LETTERS,
  generateId,
  createEmptyQuestion,
  normalizeRounds,
  normalizeQuestions,
  getMediaType,
} from '../quizUtils';

const route = useRoute();
const router = useRouter();

const isLoading = ref(true);
const isSaving = ref(false);
const loadError = ref('');
const saveError = ref('');
const saveSuccess = ref('');
const isDirty = ref(false);

const title = ref('');
const rulesText = ref('');
const rounds = ref([]);
const bonusQuestions = ref([]);

// 'round' | 'bonus'
const activeTab = ref('round');
const activeRoundIndex = ref(0);

const uploadingMedia = reactive({});
const mediaErrors = reactive({});

const confirmModal = reactive({
  open: false,
  title: '',
  message: '',
  confirmLabel: 'Törlés',
  isBusy: false,
  onConfirm: null,
});

const MEDIA_SLOTS = [
  {
    field: 'questionMediaUrl',
    label: 'Kérdés média (kép vagy hang)',
    hint: 'A kérdés vetítésekor jelenik meg (max. 20 MB)',
  },
  {
    field: 'answerMediaUrl',
    label: 'Válasz média (kép vagy hang)',
    hint: 'A helyes válasz vetítésekor jelenik meg (max. 20 MB)',
  },
];

const isBonusTabActive = computed(() => activeTab.value === 'bonus');
const activeRound = computed(() =>
  !isBonusTabActive.value ? rounds.value[activeRoundIndex.value] || null : null
);
const activeQuestions = computed(() =>
  isBonusTabActive.value
    ? bonusQuestions.value
    : activeRound.value?.questions || []
);

function resizeTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.max(80, el.scrollHeight)}px`;
}

const vAutogrow = {
  mounted(el) {
    el._autogrowHandler = () => resizeTextarea(el);
    el.addEventListener('input', el._autogrowHandler);
    nextTick(() => resizeTextarea(el));
  },
  updated(el) {
    nextTick(() => resizeTextarea(el));
  },
  unmounted(el) {
    if (el._autogrowHandler) {
      el.removeEventListener('input', el._autogrowHandler);
    }
  },
};

function clampActiveRoundIndex() {
  if (rounds.value.length === 0) {
    activeRoundIndex.value = 0;
  } else if (activeRoundIndex.value >= rounds.value.length) {
    activeRoundIndex.value = rounds.value.length - 1;
  } else if (activeRoundIndex.value < 0) {
    activeRoundIndex.value = 0;
  }
}

async function fetchQuizData() {
  isLoading.value = true;
  loadError.value = '';
  saveError.value = '';
  saveSuccess.value = '';

  try {
    const quiz = await getQuiz(route.params.id);
    title.value = quiz.title || 'Új kocsmakvíz';
    rulesText.value = quiz.rules_text || '';
    rounds.value = normalizeRounds(quiz.rounds);
    bonusQuestions.value = normalizeQuestions(quiz.bonusQuestions, 30);
    activeTab.value = rounds.value.length === 0 && bonusQuestions.value.length > 0 ? 'bonus' : 'round';
    activeRoundIndex.value = 0;
    isDirty.value = false;

    saveQuizEntry({
      id: quiz.id,
      title: title.value,
      edit_token: route.params.token,
    });
  } catch (err) {
    console.error(err);
    loadError.value =
      err.response?.data?.error || 'Nem sikerült betölteni a kvízt.';
  } finally {
    isLoading.value = false;
  }
}

onMounted(() => {
  fetchQuizData();
});

watch(
  [title, rulesText, rounds, bonusQuestions],
  () => {
    if (!isLoading.value) {
      isDirty.value = true;
      saveSuccess.value = '';
    }
  },
  { deep: true }
);

function openConfirmModal({ title: modalTitle, message, confirmLabel = 'Törlés', onConfirm }) {
  confirmModal.title = modalTitle;
  confirmModal.message = message;
  confirmModal.confirmLabel = confirmLabel;
  confirmModal.isBusy = false;
  confirmModal.onConfirm = onConfirm;
  confirmModal.open = true;
}

function closeConfirmModal() {
  if (confirmModal.isBusy) return;
  confirmModal.open = false;
  confirmModal.onConfirm = null;
}

async function executeConfirmModal() {
  if (typeof confirmModal.onConfirm !== 'function' || confirmModal.isBusy) return;
  await confirmModal.onConfirm();
}

function swapItems(list, indexA, indexB) {
  if (indexA < 0 || indexB < 0 || indexA >= list.length || indexB >= list.length) {
    return false;
  }
  const temp = list[indexA];
  list[indexA] = list[indexB];
  list[indexB] = temp;
  return true;
}

function addRound() {
  const nextNumber = rounds.value.length + 1;
  rounds.value.push({
    id: generateId(),
    title: `${nextNumber}. Kör: `,
    defaultDurationSec: 30,
    questions: [createEmptyQuestion(30)],
  });
  activeTab.value = 'round';
  activeRoundIndex.value = rounds.value.length - 1;
}

function selectRound(index) {
  if (index >= 0 && index < rounds.value.length) {
    activeTab.value = 'round';
    activeRoundIndex.value = index;
  }
}

function selectBonusTab() {
  activeTab.value = 'bonus';
}

function prevRound() {
  if (activeRoundIndex.value > 0) {
    activeRoundIndex.value -= 1;
  }
}

function nextRound() {
  if (activeRoundIndex.value < rounds.value.length - 1) {
    activeRoundIndex.value += 1;
  }
}

function moveRound(roundIndex, direction) {
  const targetIndex = roundIndex + direction;
  if (swapItems(rounds.value, roundIndex, targetIndex)) {
    activeRoundIndex.value = targetIndex;
  }
}

function requestRemoveRound(roundIndex) {
  const targetRound = rounds.value[roundIndex];
  if (!targetRound) return;
  const roundLabel = (targetRound.title || '').trim() || `${roundIndex + 1}. Kör`;
  const count = targetRound.questions?.length || 0;

  openConfirmModal({
    title: 'Kör törlése',
    message: `Biztosan törölni szeretnéd a(z) „${roundLabel}” kört?\nA kör és a benne lévő összes kérdés (${count} db) végleg törlődik.`,
    confirmLabel: 'Kör törlése',
    onConfirm: () => {
      rounds.value.splice(roundIndex, 1);
      clampActiveRoundIndex();
      confirmModal.open = false;
      confirmModal.onConfirm = null;
    },
  });
}

function addQuestionToActiveList() {
  if (isBonusTabActive.value) {
    bonusQuestions.value.push(createEmptyQuestion(30));
  } else if (activeRound.value) {
    const duration =
      Number(activeRound.value.defaultDurationSec) > 0
        ? Number(activeRound.value.defaultDurationSec)
        : 30;
    activeRound.value.questions.push(createEmptyQuestion(duration));
  }
}

function requestRemoveQuestion(questionIndex) {
  const targetList = isBonusTabActive.value
    ? bonusQuestions.value
    : activeRound.value?.questions;
  if (!targetList) return;

  const isBonus = isBonusTabActive.value;
  openConfirmModal({
    title: isBonus ? 'Bónusz kérdés törlése' : 'Kérdés törlése',
    message: isBonus
      ? `Biztosan törölni szeretnéd a(z) ${questionIndex + 1}. bónusz kérdést?`
      : `Biztosan törölni szeretnéd a(z) ${questionIndex + 1}. kérdést ebből a körből?`,
    confirmLabel: 'Kérdés törlése',
    onConfirm: () => {
      targetList.splice(questionIndex, 1);
      confirmModal.open = false;
      confirmModal.onConfirm = null;
    },
  });
}

function moveActiveQuestion(questionIndex, direction) {
  const targetList = isBonusTabActive.value
    ? bonusQuestions.value
    : activeRound.value?.questions;
  if (targetList) {
    swapItems(targetList, questionIndex, questionIndex + direction);
  }
}

function requestDeleteQuiz() {
  const quizName = title.value.trim() || 'Új kocsmakvíz';
  openConfirmModal({
    title: 'Kvíz végleges törlése',
    message: `Biztosan törölni szeretnéd a(z) „${quizName}” kvízt?\nA teljes kvíz, valamint minden benne lévő kör és kérdés végleg törlődik.`,
    confirmLabel: 'Kvíz végleges törlése',
    onConfirm: async () => {
      confirmModal.isBusy = true;
      saveError.value = '';
      try {
        await deleteQuiz(route.params.id, route.params.token);
        removeSavedQuiz(route.params.id);
        confirmModal.isBusy = false;
        confirmModal.open = false;
        router.push('/');
      } catch (err) {
        if (err.response?.status === 404) {
          removeSavedQuiz(route.params.id);
          confirmModal.isBusy = false;
          confirmModal.open = false;
          router.push('/');
        } else {
          console.error(err);
          saveError.value =
            err.response?.data?.error || 'Nem sikerült törölni a kvízt.';
          confirmModal.isBusy = false;
          confirmModal.open = false;
        }
      }
    },
  });
}

function addOrderItem(question) {
  if (!Array.isArray(question.orderItems)) {
    question.orderItems = ['', '', ''];
  }
  if (question.orderItems.length < 4) {
    question.orderItems.push('');
  }
}

function removeOrderItem(question, itemIndex) {
  if (Array.isArray(question.orderItems) && question.orderItems.length > 3) {
    question.orderItems.splice(itemIndex, 1);
  }
}

function mediaKey(questionId, field) {
  return `${questionId}:${field}`;
}

async function handleMediaUpload(question, field, event) {
  const file = event.target?.files?.[0];
  if (event.target) {
    event.target.value = '';
  }
  if (!file) return;

  const key = mediaKey(question.id, field);
  uploadingMedia[key] = true;
  mediaErrors[key] = '';

  try {
    const result = await uploadMedia(file);
    question[field] = result.url;
  } catch (err) {
    console.error(err);
    mediaErrors[key] =
      err.response?.data?.error || 'Nem sikerült feltölteni a fájlt.';
  } finally {
    uploadingMedia[key] = false;
  }
}

function clearMedia(question, field) {
  const key = mediaKey(question.id, field);
  question[field] = '';
  mediaErrors[key] = '';
}

function sanitizeQuestion(q, defaultDur) {
  const base = {
    id: q.id || generateId(),
    type: q.type || 'text',
    promptText: (q.promptText || '').trim(),
    durationSec: Math.max(1, Math.round(Number(q.durationSec) || defaultDur)),
    questionMediaUrl: (q.questionMediaUrl || '').trim(),
    answerMediaUrl: (q.answerMediaUrl || '').trim(),
  };

  if (base.type === 'multiple_choice') {
    const options = Array.from({ length: 4 }, (_, idx) => (q.options?.[idx] || '').trim());
    const idx = Number(q.correctOptionIndex);
    return {
      ...base,
      options,
      correctOptionIndex: Number.isInteger(idx) && idx >= 0 && idx <= 3 ? idx : 0,
    };
  }

  if (base.type === 'true_false') {
    return {
      ...base,
      correctBoolean: typeof q.correctBoolean === 'boolean' ? q.correctBoolean : true,
    };
  }

  if (base.type === 'order') {
    const rawItems = Array.isArray(q.orderItems) ? q.orderItems : ['', '', ''];
    const orderItems = rawItems.slice(0, 4).map((item) => (item || '').trim());
    while (orderItems.length < 3) {
      orderItems.push('');
    }
    return {
      ...base,
      orderItems,
    };
  }

  return {
    ...base,
    correctText: (q.correctText || '').trim(),
  };
}

async function handleSave() {
  if (isSaving.value) return;
  saveError.value = '';
  saveSuccess.value = '';

  const trimmedTitle = title.value.trim();
  if (!trimmedTitle) {
    saveError.value = 'A kvíz címe nem lehet üres.';
    return;
  }

  const sanitizedRounds = rounds.value.map((round, rIdx) => {
    const defaultDur = Math.max(1, Math.round(Number(round.defaultDurationSec) || 30));
    return {
      id: round.id || generateId(),
      title: (round.title || '').trim() || `${rIdx + 1}. Kör`,
      defaultDurationSec: defaultDur,
      questions: (round.questions || []).map((q) => sanitizeQuestion(q, defaultDur)),
    };
  });

  const sanitizedBonus = bonusQuestions.value.map((q) => sanitizeQuestion(q, 30));

  isSaving.value = true;
  try {
    const updated = await updateQuiz(route.params.id, {
      editToken: route.params.token,
      title: trimmedTitle,
      rules_text: rulesText.value,
      rounds: sanitizedRounds,
      bonusQuestions: sanitizedBonus,
    });

    title.value = updated.title;
    rulesText.value = updated.rules_text || '';
    rounds.value = normalizeRounds(updated.rounds);
    bonusQuestions.value = normalizeQuestions(updated.bonusQuestions, 30);
    clampActiveRoundIndex();
    isDirty.value = false;
    saveSuccess.value = 'Sikeresen mentve!';

    saveQuizEntry({
      id: updated.id,
      title: updated.title,
      edit_token: route.params.token,
    });
  } catch (err) {
    console.error(err);
    saveError.value =
      err.response?.data?.error || 'Hiba történt a mentés során.';
  } finally {
    isSaving.value = false;
  }
}

function getTabLabel(round, index) {
  const base = `${index + 1}. Kör`;
  const cleanTitle = (round?.title || '').trim();
  if (!cleanTitle) return base;
  const stripped = cleanTitle.replace(/^\d+\.\s*kör\s*:?\s*/i, '').trim();
  return stripped ? `${base}: ${stripped}` : base;
}
</script>

<template>
  <div class="min-h-screen bg-[#F7F3EB] pb-20 text-[#1C1917]">
    <!-- Sticky Top Bar -->
    <header class="sticky top-0 z-20 border-b-2 border-stone-800/15 bg-[#F7F3EB]/95 backdrop-blur">
      <div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        <div class="flex flex-wrap items-center gap-3">
          <router-link
            to="/"
            class="inline-flex items-center rounded-xl border-2 border-stone-800/15 bg-white px-3.5 py-1.5 text-sm font-bold text-[#1C1917] transition hover:bg-stone-100"
          >
            ← Főoldal
          </router-link>
          <span
            v-if="isDirty"
            class="rounded-full border border-amber-500/40 bg-amber-100 px-3 py-0.5 text-xs font-bold text-amber-900"
          >
            Nem mentett módosítások
          </span>
          <span
            v-else-if="saveSuccess"
            class="rounded-full border border-emerald-500/40 bg-emerald-100 px-3 py-0.5 text-xs font-bold text-emerald-800"
          >
            ✓ {{ saveSuccess }}
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <button
            v-if="!isLoading && !loadError"
            type="button"
            @click="requestDeleteQuiz"
            class="inline-flex cursor-pointer items-center rounded-xl border-2 border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-bold text-rose-700 transition hover:bg-rose-100"
          >
            Kvíz törlése
          </button>

          <router-link
            :to="`/play/${route.params.id}`"
            class="inline-flex items-center rounded-xl border-2 border-emerald-600/30 bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700"
          >
            Játék indítása
          </router-link>

          <button
            type="button"
            :disabled="isSaving || isLoading"
            @click="handleSave"
            class="inline-flex cursor-pointer items-center rounded-xl bg-[#D97706] px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {{ isSaving ? 'Mentés...' : 'Mentés' }}
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-5xl px-4 pt-8 sm:px-6">
      <!-- Loading / Error -->
      <div
        v-if="isLoading"
        class="rounded-2xl border-2 border-stone-800/15 bg-white p-10 text-center font-semibold text-stone-500"
      >
        Kvíz betöltése...
      </div>

      <div
        v-else-if="loadError"
        class="rounded-2xl border-2 border-rose-300 bg-rose-50 p-8 text-center"
      >
        <p class="text-lg font-bold text-rose-800">{{ loadError }}</p>
        <router-link
          to="/"
          class="mt-4 inline-flex rounded-xl border-2 border-stone-800/15 bg-white px-4 py-2 text-sm font-bold text-[#1C1917] hover:bg-stone-100"
        >
          Vissza a főoldalra
        </router-link>
      </div>

      <template v-else>
        <!-- Feedback banners -->
        <div
          v-if="saveSuccess"
          class="mb-6 rounded-xl border-2 border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800"
        >
          ✓ {{ saveSuccess }}
        </div>
        <div
          v-if="saveError"
          class="mb-6 rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800"
        >
          {{ saveError }}
        </div>

        <!-- Quiz Metadata -->
        <section class="rounded-2xl border-2 border-stone-800/15 bg-white p-6 shadow-xs">
          <h1 class="font-display text-lg font-bold text-[#1C1917]">Alapadatok</h1>

          <div class="mt-4 space-y-4">
            <div>
              <label for="quiz-title" class="block text-sm font-semibold text-stone-700">
                Kvíz címe
              </label>
              <input
                id="quiz-title"
                v-model="title"
                type="text"
                maxlength="255"
                placeholder="Pl. Péntek esti kocsmakvíz"
                class="mt-1.5 w-full rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB]/60 px-4 py-2.5 text-base font-bold text-[#1C1917] placeholder-stone-400 focus:border-[#D97706] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label for="quiz-rules" class="block text-sm font-semibold text-stone-700">
                Szabályok (a játék indításakor jelenik meg a kivetítőn)
              </label>
              <textarea
                id="quiz-rules"
                v-model="rulesText"
                v-autogrow
                rows="3"
                placeholder="Pl. Írjátok a válaszokat a csapatlapra! Telefonhasználat tilos. Minden helyes válasz 1 pont."
                class="mt-1.5 min-h-[80px] w-full resize-none overflow-hidden rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB]/60 px-4 py-2.5 text-sm leading-relaxed text-[#1C1917] placeholder-stone-400 focus:border-[#D97706] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </section>

        <!-- Tabbed Rounds & Bonus Questions Section -->
        <section class="mt-8">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="font-display text-xl font-bold text-[#1C1917]">Körök és kérdések</h2>
              <p class="text-sm text-stone-600">
                Válaszd ki a szerkeszteni kívánt kört a fülek segítségével, vagy szerkeszd a döntetlen-feloldó bónusz kérdéseket.
              </p>
            </div>
          </div>

          <!-- Horizontal Round + Bonus Tabs Bar -->
          <div class="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-stone-800/15 bg-white p-2.5 shadow-xs">
            <div class="flex flex-wrap items-center gap-2">
              <button
                v-for="(round, rIdx) in rounds"
                :key="round.id"
                type="button"
                @click="selectRound(rIdx)"
                class="inline-flex max-w-[230px] cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-bold transition"
                :class="
                  !isBonusTabActive && rIdx === activeRoundIndex
                    ? 'bg-[#D97706] text-white shadow-sm'
                    : 'border border-stone-800/15 bg-[#F7F3EB] text-[#1C1917] hover:bg-stone-200/70'
                "
                :title="round.title || `${rIdx + 1}. Kör`"
              >
                <span class="truncate">{{ getTabLabel(round, rIdx) }}</span>
                <span
                  class="shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-extrabold"
                  :class="
                    !isBonusTabActive && rIdx === activeRoundIndex
                      ? 'bg-white/25 text-white'
                      : 'bg-stone-800/10 text-stone-700'
                  "
                >
                  {{ round.questions.length }}
                </span>
              </button>

              <button
                type="button"
                @click="addRound"
                class="inline-flex cursor-pointer items-center rounded-xl border-2 border-dashed border-[#D97706]/50 bg-amber-50 px-3.5 py-2 text-sm font-bold text-amber-800 transition hover:bg-amber-100"
              >
                + Új kör
              </button>
            </div>

            <!-- Highlighted Bonus Questions Tab -->
            <button
              type="button"
              @click="selectBonusTab"
              class="inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition"
              :class="
                isBonusTabActive
                  ? 'bg-[#1C1917] text-amber-300 shadow-sm'
                  : 'border-2 border-amber-500/40 bg-amber-50 text-amber-900 hover:bg-amber-100'
              "
            >
              <span>★ Bónusz kérdések (Döntetlenhez)</span>
              <span
                class="rounded-full px-1.5 py-0.5 text-[11px] font-extrabold"
                :class="
                  isBonusTabActive
                    ? 'bg-amber-400/20 text-amber-200'
                    : 'bg-amber-200/80 text-amber-900'
                "
              >
                {{ bonusQuestions.length }}
              </span>
            </button>
          </div>

          <!-- Empty State if on Round tab with 0 rounds -->
          <div
            v-if="!isBonusTabActive && rounds.length === 0"
            class="mt-4 rounded-2xl border-2 border-dashed border-stone-800/20 bg-white/80 p-10 text-center"
          >
            <p class="font-semibold text-stone-700">Még nincs egyetlen kör sem ebben a kvízben.</p>
            <button
              type="button"
              @click="addRound"
              class="mt-4 inline-flex cursor-pointer items-center rounded-xl bg-[#D97706] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-amber-700"
            >
              + Első kör hozzáadása
            </button>
          </div>

          <!-- Active Round OR Bonus Questions Panel -->
          <article
            v-else-if="isBonusTabActive || activeRound"
            :key="isBonusTabActive ? 'bonus-tab' : activeRound.id"
            class="mt-5 rounded-2xl border-2 border-stone-800/15 bg-white p-6 shadow-xs"
          >
            <!-- Normal Round Pager + Settings -->
            <template v-if="!isBonusTabActive && activeRound">
              <div class="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4">
                <button
                  type="button"
                  :disabled="activeRoundIndex === 0"
                  @click="prevRound"
                  class="inline-flex cursor-pointer items-center rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB] px-3.5 py-2 text-xs font-bold text-[#1C1917] transition hover:bg-stone-200/70 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ← Előző kör
                </button>

                <span class="rounded-full border border-amber-500/30 bg-amber-100/70 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-amber-900">
                  {{ activeRoundIndex + 1 }} / {{ rounds.length }}. kör
                </span>

                <button
                  type="button"
                  :disabled="activeRoundIndex === rounds.length - 1"
                  @click="nextRound"
                  class="inline-flex cursor-pointer items-center rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB] px-3.5 py-2 text-xs font-bold text-[#1C1917] transition hover:bg-stone-200/70 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Következő kör →
                </button>
              </div>

              <!-- Active Round Settings -->
              <div class="flex flex-col gap-4 border-b border-stone-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
                <div class="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-4">
                  <div class="sm:col-span-3">
                    <label class="block text-xs font-bold uppercase tracking-wider text-amber-800">
                      {{ activeRoundIndex + 1 }}. kör címe
                    </label>
                    <input
                      v-model="activeRound.title"
                      type="text"
                      placeholder="Pl. 1. Kör: Általános műveltség"
                      class="mt-1.5 w-full rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB]/60 px-3.5 py-2 text-base font-bold text-[#1C1917] placeholder-stone-400 focus:border-[#D97706] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label class="block text-xs font-bold uppercase tracking-wider text-stone-600">
                      Alap idő (mp)
                    </label>
                    <input
                      v-model.number="activeRound.defaultDurationSec"
                      type="number"
                      min="1"
                      max="600"
                      class="mt-1.5 w-full rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB]/60 px-3.5 py-2 text-base font-bold text-[#1C1917] focus:border-[#D97706] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div class="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    title="Kör mozgatása előrébb"
                    :disabled="activeRoundIndex === 0"
                    @click="moveRound(activeRoundIndex, -1)"
                    class="inline-flex cursor-pointer items-center justify-center rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB] px-2.5 py-2 text-xs font-bold text-[#1C1917] transition hover:bg-stone-200/70 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    ← Előrébb
                  </button>
                  <button
                    type="button"
                    title="Kör mozgatása hátrébb"
                    :disabled="activeRoundIndex === rounds.length - 1"
                    @click="moveRound(activeRoundIndex, 1)"
                    class="inline-flex cursor-pointer items-center justify-center rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB] px-2.5 py-2 text-xs font-bold text-[#1C1917] transition hover:bg-stone-200/70 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Hátrébb →
                  </button>
                  <button
                    type="button"
                    @click="requestRemoveRound(activeRoundIndex)"
                    class="inline-flex cursor-pointer items-center justify-center rounded-xl border-2 border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                  >
                    Kör törlése
                  </button>
                </div>
              </div>
            </template>

            <!-- Bonus Tab Header -->
            <div
              v-else
              class="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-5"
            >
              <div>
                <span class="inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-amber-900">
                  ★ Döntetlen-feloldó
                </span>
                <h3 class="mt-2 font-display text-lg font-bold text-[#1C1917]">
                  Bónusz kérdések (Döntetlenhez)
                </h3>
                <p class="mt-1 text-sm text-stone-600">
                  Ezek a kérdések nem a normál körökben futnak, hanem a játék végi záróképernyőről indíthatók el külön, ha holtverseny alakul ki.
                </p>
              </div>
            </div>

            <!-- Questions List (Shared between Active Round & Bonus Tab) -->
            <div class="mt-5 space-y-4">
              <div
                v-if="activeQuestions.length === 0"
                class="rounded-xl border-2 border-dashed border-stone-800/15 bg-[#F7F3EB]/70 p-6 text-center text-sm font-medium text-stone-600"
              >
                {{
                  isBonusTabActive
                    ? 'Még nincs megadva egyetlen bónusz kérdés sem.'
                    : 'Nincs még kérdés ebben a körben.'
                }}
              </div>

              <div
                v-for="(question, qIdx) in activeQuestions"
                :key="question.id"
                class="rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB]/55 p-4"
              >
                <!-- Question Top Controls -->
                <div class="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-stone-800/10 pb-3">
                  <div class="flex flex-wrap items-center gap-3">
                    <span class="inline-flex items-center rounded-lg bg-[#1C1917] px-2.5 py-1 text-xs font-bold text-white">
                      {{ isBonusTabActive ? `${qIdx + 1}. bónusz` : `${qIdx + 1}. kérdés` }}
                    </span>

                    <select
                      v-model="question.type"
                      class="rounded-lg border-2 border-stone-800/15 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 focus:border-[#D97706] focus:outline-none"
                    >
                      <option
                        v-for="qt in QUESTION_TYPES"
                        :key="qt.value"
                        :value="qt.value"
                      >
                        {{ qt.label }}
                      </option>
                    </select>
                  </div>

                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      title="Kérdés fel"
                      :disabled="qIdx === 0"
                      @click="moveActiveQuestion(qIdx, -1)"
                      class="cursor-pointer rounded-lg border border-stone-800/15 bg-white px-2.5 py-1 text-xs font-bold text-[#1C1917] transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      title="Kérdés le"
                      :disabled="qIdx === activeQuestions.length - 1"
                      @click="moveActiveQuestion(qIdx, 1)"
                      class="cursor-pointer rounded-lg border border-stone-800/15 bg-white px-2.5 py-1 text-xs font-bold text-[#1C1917] transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      @click="requestRemoveQuestion(qIdx)"
                      class="cursor-pointer rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                    >
                      Kérdés törlése
                    </button>
                  </div>
                </div>

                <!-- Prompt + Duration -->
                <div class="grid grid-cols-1 gap-3 md:grid-cols-12">
                  <div class="md:col-span-10">
                    <label class="block text-xs font-semibold text-stone-600">
                      Kérdés szövege
                    </label>
                    <textarea
                      v-model="question.promptText"
                      v-autogrow
                      rows="2"
                      placeholder="Írd ide a kérdést..."
                      class="mt-1 min-h-[80px] w-full resize-none overflow-hidden rounded-xl border-2 border-stone-800/15 bg-white px-3 py-2 text-sm leading-relaxed text-[#1C1917] placeholder-stone-400 focus:border-[#D97706] focus:outline-none"
                    />
                  </div>

                  <div class="md:col-span-2">
                    <label class="block text-xs font-semibold text-stone-600">
                      Időtartam (mp)
                    </label>
                    <input
                      v-model.number="question.durationSec"
                      type="number"
                      min="1"
                      max="600"
                      class="mt-1 w-full rounded-xl border-2 border-stone-800/15 bg-white px-3 py-2 text-sm font-bold text-[#1C1917] focus:border-[#D97706] focus:outline-none"
                    />
                  </div>
                </div>

                <!-- Type: text -->
                <div v-if="question.type === 'text'" class="mt-3">
                  <label class="block text-xs font-bold text-emerald-800">
                    Helyes válasz
                  </label>
                  <textarea
                    v-model="question.correctText"
                    v-autogrow
                    rows="2"
                    placeholder="A kör végén megjelenő helyes válasz..."
                    class="mt-1 min-h-[80px] w-full resize-none overflow-hidden rounded-xl border-2 border-emerald-600/25 bg-white px-3 py-2 text-sm leading-relaxed text-[#1C1917] placeholder-stone-400 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                <!-- Type: true_false -->
                <div v-else-if="question.type === 'true_false'" class="mt-4">
                  <label class="block text-xs font-bold text-emerald-800">
                    Helyes válasz kiválasztása
                  </label>
                  <div class="mt-2 grid grid-cols-2 gap-3 sm:max-w-sm">
                    <button
                      type="button"
                      @click="question.correctBoolean = true"
                      class="cursor-pointer rounded-xl border-2 px-4 py-2.5 text-sm font-extrabold transition"
                      :class="
                        question.correctBoolean === true
                          ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                          : 'border-stone-800/15 bg-white text-[#1C1917] hover:bg-stone-100'
                      "
                    >
                      ✓ Igaz
                    </button>
                    <button
                      type="button"
                      @click="question.correctBoolean = false"
                      class="cursor-pointer rounded-xl border-2 px-4 py-2.5 text-sm font-extrabold transition"
                      :class="
                        question.correctBoolean === false
                          ? 'border-rose-600 bg-rose-600 text-white shadow-xs'
                          : 'border-stone-800/15 bg-white text-[#1C1917] hover:bg-stone-100'
                      "
                    >
                      ✕ Hamis
                    </button>
                  </div>
                </div>

                <!-- Type: multiple_choice -->
                <div v-else-if="question.type === 'multiple_choice'" class="mt-4">
                  <label class="block text-xs font-bold text-emerald-800">
                    4 opció (jelöld be rádiógombbal a helyes választ)
                  </label>
                  <div class="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div
                      v-for="(letter, oIdx) in OPTION_LETTERS"
                      :key="letter"
                      class="flex items-center gap-2.5 rounded-xl border-2 px-3 py-2 transition"
                      :class="
                        question.correctOptionIndex === oIdx
                          ? 'border-emerald-600 bg-emerald-50'
                          : 'border-stone-800/15 bg-white'
                      "
                    >
                      <input
                        :id="`q-${question.id}-opt-${oIdx}`"
                        v-model="question.correctOptionIndex"
                        type="radio"
                        :name="`correct-opt-${question.id}`"
                        :value="oIdx"
                        class="h-4 w-4 cursor-pointer accent-emerald-600"
                      />
                      <label
                        :for="`q-${question.id}-opt-${oIdx}`"
                        class="cursor-pointer text-xs font-extrabold"
                        :class="
                          question.correctOptionIndex === oIdx
                            ? 'text-emerald-800'
                            : 'text-stone-500'
                        "
                      >
                        {{ letter }}
                      </label>
                      <input
                        v-model="question.options[oIdx]"
                        type="text"
                        :placeholder="`${letter} opció szövege`"
                        class="w-full bg-transparent text-sm font-medium text-[#1C1917] placeholder-stone-400 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <!-- Type: order -->
                <div v-else-if="question.type === 'order'" class="mt-4">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <label class="block text-xs font-bold text-amber-900">
                      Elemek a HELYES sorrendben (3–4 elem; a vetítésnél összekeverve jelenik meg)
                    </label>
                    <button
                      v-if="question.orderItems.length < 4"
                      type="button"
                      @click="addOrderItem(question)"
                      class="cursor-pointer rounded-lg border border-[#D97706]/40 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 transition hover:bg-amber-100"
                    >
                      + Elem hozzáadása
                    </button>
                  </div>

                  <div class="mt-2 space-y-2">
                    <div
                      v-for="(_, itemIdx) in question.orderItems"
                      :key="itemIdx"
                      class="flex items-center gap-2.5"
                    >
                      <span class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#1C1917] text-xs font-bold text-amber-300">
                        {{ itemIdx + 1 }}.
                      </span>
                      <input
                        v-model="question.orderItems[itemIdx]"
                        type="text"
                        :placeholder="`${itemIdx + 1}. helyes elem`"
                        class="w-full rounded-xl border-2 border-stone-800/15 bg-white px-3 py-1.5 text-sm font-medium text-[#1C1917] placeholder-stone-400 focus:border-[#D97706] focus:outline-none"
                      />
                      <button
                        v-if="question.orderItems.length > 3"
                        type="button"
                        @click="removeOrderItem(question, itemIdx)"
                        class="cursor-pointer rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                      >
                        Törlés
                      </button>
                    </div>
                  </div>
                </div>

                <!-- Multimedia Upload Slots -->
                <div class="mt-4 grid grid-cols-1 gap-3 border-t border-stone-800/10 pt-4 md:grid-cols-2">
                  <div
                    v-for="slot in MEDIA_SLOTS"
                    :key="slot.field"
                    class="rounded-xl border border-stone-800/15 bg-white p-3"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p class="text-xs font-bold text-[#1C1917]">{{ slot.label }}</p>
                        <p class="text-[11px] text-stone-500">{{ slot.hint }}</p>
                      </div>

                      <label
                        class="inline-flex cursor-pointer items-center rounded-lg border border-stone-800/15 bg-[#F7F3EB] px-3 py-1.5 text-xs font-bold text-[#1C1917] transition hover:bg-stone-200/70"
                        :class="{ 'pointer-events-none opacity-60': uploadingMedia[mediaKey(question.id, slot.field)] }"
                      >
                        <span>
                          {{
                            uploadingMedia[mediaKey(question.id, slot.field)]
                              ? 'Feltöltés...'
                              : question[slot.field]
                                ? 'Csere'
                                : 'Fájl feltöltése'
                          }}
                        </span>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.gif,.mp3,.wav,.ogg,image/*,audio/*"
                          class="hidden"
                          @change="handleMediaUpload(question, slot.field, $event)"
                        />
                      </label>
                    </div>

                    <p
                      v-if="mediaErrors[mediaKey(question.id, slot.field)]"
                      class="mt-2 text-xs font-semibold text-rose-700"
                    >
                      {{ mediaErrors[mediaKey(question.id, slot.field)] }}
                    </p>

                    <div
                      v-if="question[slot.field]"
                      class="mt-3 flex flex-col gap-2.5 rounded-lg border border-stone-800/10 bg-[#F7F3EB]/70 p-2.5"
                    >
                      <img
                        v-if="getMediaType(question[slot.field]) === 'image'"
                        :src="question[slot.field]"
                        :alt="slot.label"
                        class="max-h-36 w-auto self-start rounded border border-stone-800/15 object-contain"
                      />

                      <audio
                        v-else-if="getMediaType(question[slot.field]) === 'audio'"
                        controls
                        :src="question[slot.field]"
                        class="w-full"
                      />

                      <a
                        v-else
                        :href="question[slot.field]"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="truncate text-xs font-semibold text-[#D97706] underline"
                      >
                        {{ question[slot.field] }}
                      </a>

                      <div>
                        <button
                          type="button"
                          @click="clearMedia(question, slot.field)"
                          class="cursor-pointer rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                        >
                          Média törlése
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Active Panel Footer Controls -->
              <div class="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-4">
                <button
                  type="button"
                  @click="addQuestionToActiveList"
                  class="inline-flex cursor-pointer items-center rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB] px-4 py-2 text-sm font-bold text-[#1C1917] transition hover:bg-stone-200/70"
                >
                  {{ isBonusTabActive ? '+ Új bónusz kérdés' : '+ Új kérdés' }}
                </button>

                <div class="flex flex-wrap items-center gap-2">
                  <template v-if="!isBonusTabActive">
                    <button
                      type="button"
                      :disabled="activeRoundIndex === 0"
                      @click="prevRound"
                      class="inline-flex cursor-pointer items-center rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB] px-3.5 py-2 text-xs font-bold text-[#1C1917] transition hover:bg-stone-200/70 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      ← Előző kör
                    </button>
                    <button
                      type="button"
                      :disabled="activeRoundIndex === rounds.length - 1"
                      @click="nextRound"
                      class="inline-flex cursor-pointer items-center rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB] px-3.5 py-2 text-xs font-bold text-[#1C1917] transition hover:bg-stone-200/70 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Következő kör →
                    </button>
                  </template>
                  <button
                    type="button"
                    :disabled="isSaving"
                    @click="handleSave"
                    class="inline-flex cursor-pointer items-center rounded-xl bg-[#D97706] px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-60"
                  >
                    {{ isSaving ? 'Mentés...' : 'Mentés' }}
                  </button>
                </div>
              </div>
            </div>
          </article>
        </section>
      </template>
    </main>

    <!-- Shared Confirmation Modal -->
    <ConfirmModal
      :open="confirmModal.open"
      :title="confirmModal.title"
      :message="confirmModal.message"
      :confirm-label="confirmModal.confirmLabel"
      :is-busy="confirmModal.isBusy"
      @confirm="executeConfirmModal"
      @cancel="closeConfirmModal"
    />
  </div>
</template>
