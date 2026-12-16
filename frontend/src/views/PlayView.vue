<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { useRoute } from 'vue-router';
import { getQuiz } from '../api';
import {
  OPTION_LETTERS,
  normalizeRounds,
  normalizeQuestions,
  deterministicShuffle,
  getMediaType,
} from '../quizUtils';

const route = useRoute();

const isLoading = ref(true);
const loadError = ref('');
const quiz = ref(null);

// Phases: 'rules' | 'round_intro' | 'question' | 'round_waiting' | 'answer' | 'finished' | 'bonus_question' | 'bonus_waiting' | 'bonus_answer'
const phase = ref('rules');
const roundIndex = ref(0);
const questionIndex = ref(0);
const answerIndex = ref(0);
const bonusIndex = ref(0);
const bonusAnswerIndex = ref(0);

const timeLeft = ref(0);
const totalDuration = ref(30);
const isPaused = ref(false);
const isFullscreen = ref(false);

// Audio state
const audioEl = ref(null);
const isAudioPlaying = ref(false);
const audioBlocked = ref(false);
const audioCurrentTime = ref(0);
const audioDuration = ref(0);

let timerHandle = null;

const rounds = computed(() => normalizeRounds(quiz.value?.rounds));
const bonusQuestions = computed(() => normalizeQuestions(quiz.value?.bonusQuestions, 30));

const currentRound = computed(() => rounds.value[roundIndex.value] || null);

const currentQuestions = computed(() =>
  Array.isArray(currentRound.value?.questions) ? currentRound.value.questions : []
);

const isBonusMode = computed(
  () =>
    phase.value === 'bonus_question' ||
    phase.value === 'bonus_waiting' ||
    phase.value === 'bonus_answer'
);

const isQuestionPhase = computed(
  () => phase.value === 'question' || phase.value === 'bonus_question'
);

const isWaitingPhase = computed(
  () => phase.value === 'round_waiting' || phase.value === 'bonus_waiting'
);

const isAnswerPhase = computed(
  () => phase.value === 'answer' || phase.value === 'bonus_answer'
);

const activeQuestionItem = computed(() => {
  if (phase.value === 'bonus_question') {
    return bonusQuestions.value[bonusIndex.value] || null;
  }
  if (phase.value === 'question') {
    return currentQuestions.value[questionIndex.value] || null;
  }
  return null;
});

const activeAnswerItem = computed(() => {
  if (phase.value === 'bonus_answer') {
    return bonusQuestions.value[bonusAnswerIndex.value] || null;
  }
  if (phase.value === 'answer') {
    return currentQuestions.value[answerIndex.value] || null;
  }
  return null;
});

const activeQuestionPosition = computed(() => {
  if (phase.value === 'bonus_question') {
    return { index: bonusIndex.value, total: bonusQuestions.value.length };
  }
  return { index: questionIndex.value, total: currentQuestions.value.length };
});

const activeAnswerPosition = computed(() => {
  if (phase.value === 'bonus_answer') {
    return { index: bonusAnswerIndex.value, total: bonusQuestions.value.length };
  }
  return { index: answerIndex.value, total: currentQuestions.value.length };
});

const activeMediaUrl = computed(() => {
  if (isQuestionPhase.value) {
    return activeQuestionItem.value?.questionMediaUrl || '';
  }
  if (isAnswerPhase.value) {
    return activeAnswerItem.value?.answerMediaUrl || '';
  }
  return '';
});

const activeMediaType = computed(() => getMediaType(activeMediaUrl.value));

const audioProgressPercent = computed(() => {
  if (!audioDuration.value || audioDuration.value <= 0) return 0;
  return Math.max(0, Math.min(100, (audioCurrentTime.value / audioDuration.value) * 100));
});

const shuffledOrderItems = computed(() => {
  const q = activeQuestionItem.value;
  if (!q || q.type !== 'order') return [];
  const items = (q.orderItems || []).map((item) => item.trim()).filter(Boolean);
  return deterministicShuffle(items, `${q.id || ''}-${q.promptText || ''}`);
});

const correctOrderItems = computed(() => {
  const q = activeAnswerItem.value;
  if (!q || q.type !== 'order') return [];
  return (q.orderItems || []).map((item) => item.trim()).filter(Boolean);
});

const totalQuestionsCount = computed(() =>
  rounds.value.reduce(
    (sum, r) => sum + (Array.isArray(r.questions) ? r.questions.length : 0),
    0
  )
);

const progressPercent = computed(() => {
  if (!totalDuration.value || totalDuration.value <= 0) return 0;
  return Math.max(0, Math.min(100, (timeLeft.value / totalDuration.value) * 100));
});

function formatSeconds(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function stopAudio() {
  const el = audioEl.value;
  if (el) {
    el.pause();
    el.currentTime = 0;
    el.removeAttribute('src');
    el.load();
  }
  isAudioPlaying.value = false;
  audioBlocked.value = false;
  audioCurrentTime.value = 0;
  audioDuration.value = 0;
}

async function startActiveAudio() {
  await nextTick();
  const el = audioEl.value;
  if (!el || activeMediaType.value !== 'audio' || !activeMediaUrl.value) return;

  el.src = activeMediaUrl.value;
  el.currentTime = 0;
  el.load();

  try {
    await el.play();
    isAudioPlaying.value = true;
    audioBlocked.value = false;
  } catch (err) {
    console.warn('Autoplay blocked or playback failed:', err);
    isAudioPlaying.value = false;
    audioBlocked.value = true;
  }
}

async function toggleAudioPlay() {
  const el = audioEl.value;
  if (!el || activeMediaType.value !== 'audio') return;

  if (el.paused) {
    try {
      await el.play();
      isAudioPlaying.value = true;
      audioBlocked.value = false;
    } catch (err) {
      console.warn('Audio play error:', err);
    }
  } else {
    el.pause();
    isAudioPlaying.value = false;
  }
}

async function replayAudio() {
  const el = audioEl.value;
  if (!el || activeMediaType.value !== 'audio') return;
  el.currentTime = 0;
  try {
    await el.play();
    isAudioPlaying.value = true;
    audioBlocked.value = false;
  } catch (err) {
    console.warn('Audio replay error:', err);
  }
}

function onAudioTimeUpdate() {
  if (audioEl.value) {
    audioCurrentTime.value = audioEl.value.currentTime || 0;
  }
}

function onAudioLoadedMetadata() {
  if (audioEl.value && Number.isFinite(audioEl.value.duration)) {
    audioDuration.value = audioEl.value.duration;
  }
}

function onAudioEnded() {
  isAudioPlaying.value = false;
}

watch(
  [phase, roundIndex, questionIndex, answerIndex, bonusIndex, bonusAnswerIndex, activeMediaUrl],
  () => {
    stopAudio();
    if (activeMediaType.value === 'audio' && activeMediaUrl.value) {
      startActiveAudio();
    }
  }
);

function clearTimer() {
  if (timerHandle !== null) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}

function startQuestionTimer() {
  clearTimer();
  const q = activeQuestionItem.value;
  if (!q) return;

  const fallbackDur =
    phase.value === 'bonus_question'
      ? 30
      : Number(currentRound.value?.defaultDurationSec) || 30;
  const duration = Math.max(1, Number(q.durationSec) || fallbackDur);
  totalDuration.value = duration;
  timeLeft.value = duration;
  isPaused.value = false;

  timerHandle = setInterval(() => {
    if (isPaused.value || !isQuestionPhase.value) return;

    if (timeLeft.value > 1) {
      timeLeft.value -= 1;
    } else {
      timeLeft.value = 0;
      handleTimerExpired();
    }
  }, 1000);
}

function handleTimerExpired() {
  clearTimer();
  if (phase.value === 'bonus_question') {
    if (bonusIndex.value < bonusQuestions.value.length - 1) {
      bonusIndex.value += 1;
      startQuestionTimer();
    } else {
      phase.value = 'bonus_waiting';
    }
    return;
  }

  if (questionIndex.value < currentQuestions.value.length - 1) {
    questionIndex.value += 1;
    startQuestionTimer();
  } else {
    phase.value = 'round_waiting';
  }
}

function startQuiz() {
  if (rounds.value.length === 0) return;
  roundIndex.value = 0;
  questionIndex.value = 0;
  answerIndex.value = 0;
  clearTimer();
  phase.value = 'round_intro';
}

function startCurrentRoundQuestions() {
  if (currentQuestions.value.length === 0) {
    clearTimer();
    phase.value = 'round_waiting';
    return;
  }
  questionIndex.value = 0;
  phase.value = 'question';
  startQuestionTimer();
}

function showWaitingAnswers() {
  clearTimer();
  if (phase.value === 'bonus_waiting') {
    if (bonusQuestions.value.length === 0) {
      phase.value = 'finished';
      return;
    }
    bonusAnswerIndex.value = 0;
    phase.value = 'bonus_answer';
    return;
  }

  if (currentQuestions.value.length === 0) {
    goToNextRoundOrFinish();
    return;
  }
  answerIndex.value = 0;
  phase.value = 'answer';
}

function goToNextRoundOrFinish() {
  clearTimer();
  if (roundIndex.value < rounds.value.length - 1) {
    roundIndex.value += 1;
    questionIndex.value = 0;
    answerIndex.value = 0;
    phase.value = 'round_intro';
  } else {
    phase.value = 'finished';
  }
}

function startBonusQuestions() {
  if (bonusQuestions.value.length === 0) return;
  bonusIndex.value = 0;
  bonusAnswerIndex.value = 0;
  phase.value = 'bonus_question';
  startQuestionTimer();
}

function nextStep() {
  if (phase.value === 'rules') {
    startQuiz();
  } else if (phase.value === 'round_intro') {
    startCurrentRoundQuestions();
  } else if (phase.value === 'question') {
    if (questionIndex.value < currentQuestions.value.length - 1) {
      questionIndex.value += 1;
      startQuestionTimer();
    } else {
      clearTimer();
      phase.value = 'round_waiting';
    }
  } else if (phase.value === 'answer') {
    if (answerIndex.value < currentQuestions.value.length - 1) {
      answerIndex.value += 1;
    } else {
      goToNextRoundOrFinish();
    }
  } else if (phase.value === 'bonus_question') {
    if (bonusIndex.value < bonusQuestions.value.length - 1) {
      bonusIndex.value += 1;
      startQuestionTimer();
    } else {
      clearTimer();
      phase.value = 'bonus_waiting';
    }
  } else if (phase.value === 'bonus_answer') {
    if (bonusAnswerIndex.value < bonusQuestions.value.length - 1) {
      bonusAnswerIndex.value += 1;
    } else {
      phase.value = 'finished';
    }
  }
}

function prevStep() {
  if (phase.value === 'round_intro') {
    clearTimer();
    if (roundIndex.value === 0) {
      phase.value = 'rules';
    } else {
      roundIndex.value -= 1;
      const prevQuestions = currentQuestions.value;
      if (prevQuestions.length > 0) {
        answerIndex.value = prevQuestions.length - 1;
        phase.value = 'answer';
      } else {
        phase.value = 'round_waiting';
      }
    }
  } else if (phase.value === 'question') {
    if (questionIndex.value > 0) {
      questionIndex.value -= 1;
      startQuestionTimer();
    } else {
      clearTimer();
      phase.value = 'round_intro';
    }
  } else if (phase.value === 'round_waiting') {
    if (currentQuestions.value.length > 0) {
      questionIndex.value = currentQuestions.value.length - 1;
      phase.value = 'question';
      startQuestionTimer();
    } else {
      phase.value = 'round_intro';
    }
  } else if (phase.value === 'answer') {
    if (answerIndex.value > 0) {
      answerIndex.value -= 1;
    } else {
      phase.value = 'round_waiting';
    }
  } else if (phase.value === 'finished') {
    if (rounds.value.length > 0) {
      roundIndex.value = rounds.value.length - 1;
      if (currentQuestions.value.length > 0) {
        answerIndex.value = currentQuestions.value.length - 1;
        phase.value = 'answer';
      } else {
        phase.value = 'round_waiting';
      }
    } else {
      phase.value = 'rules';
    }
  } else if (phase.value === 'bonus_question') {
    if (bonusIndex.value > 0) {
      bonusIndex.value -= 1;
      startQuestionTimer();
    } else {
      clearTimer();
      phase.value = 'finished';
    }
  } else if (phase.value === 'bonus_waiting') {
    if (bonusQuestions.value.length > 0) {
      bonusIndex.value = bonusQuestions.value.length - 1;
      phase.value = 'bonus_question';
      startQuestionTimer();
    } else {
      phase.value = 'finished';
    }
  } else if (phase.value === 'bonus_answer') {
    if (bonusAnswerIndex.value > 0) {
      bonusAnswerIndex.value -= 1;
    } else {
      phase.value = 'bonus_waiting';
    }
  }
}

function togglePause() {
  isPaused.value = !isPaused.value;
}

function restartQuiz() {
  clearTimer();
  stopAudio();
  roundIndex.value = 0;
  questionIndex.value = 0;
  answerIndex.value = 0;
  bonusIndex.value = 0;
  bonusAnswerIndex.value = 0;
  phase.value = 'rules';
}

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch (err) {
    console.error('Fullscreen error:', err);
  }
}

function handleFullscreenChange() {
  isFullscreen.value = Boolean(document.fullscreenElement);
}

function handleKeydown(event) {
  if (event.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;

  if (event.key === 'ArrowRight') {
    event.preventDefault();
    if (!isWaitingPhase.value) {
      nextStep();
    }
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    prevStep();
  } else if (event.key === ' ' && isQuestionPhase.value) {
    event.preventDefault();
    togglePause();
  }
}

onMounted(async () => {
  document.addEventListener('fullscreenchange', handleFullscreenChange);
  window.addEventListener('keydown', handleKeydown);

  try {
    quiz.value = await getQuiz(route.params.id);
    phase.value = 'rules';
  } catch (err) {
    console.error(err);
    loadError.value =
      err.response?.data?.error || 'Nem sikerült betölteni a kvízt.';
  } finally {
    isLoading.value = false;
  }
});

onUnmounted(() => {
  clearTimer();
  stopAudio();
  document.removeEventListener('fullscreenchange', handleFullscreenChange);
  window.removeEventListener('keydown', handleKeydown);
});
</script>

<template>
  <div class="flex min-h-screen flex-col bg-[#121518] font-sans text-stone-100 select-none">
    <!-- Hidden Managed Audio Element -->
    <audio
      ref="audioEl"
      preload="auto"
      class="hidden"
      @timeupdate="onAudioTimeUpdate"
      @loadedmetadata="onAudioLoadedMetadata"
      @ended="onAudioEnded"
      @play="isAudioPlaying = true"
      @pause="isAudioPlaying = false"
    />

    <!-- Top HUD -->
    <header class="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#121518]/90 px-6 py-3 text-sm text-stone-400">
      <div class="flex items-center gap-4">
        <router-link
          to="/"
          class="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-semibold text-stone-200 transition hover:bg-white/10 hover:text-white"
        >
          ← Kilépés
        </router-link>
        <span v-if="quiz" class="hidden font-display font-semibold text-stone-300 sm:inline">
          {{ quiz.title }}
        </span>
      </div>

      <div class="flex items-center gap-3">
        <span
          v-if="isBonusMode"
          class="rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/15 px-3 py-1 text-xs font-bold text-[#F59E0B]"
        >
          ★ Bónusz (Döntetlenhez)
        </span>
        <span
          v-else-if="quiz && rounds.length > 0 && phase !== 'rules' && phase !== 'finished'"
          class="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-stone-300"
        >
          {{ roundIndex + 1 }} / {{ rounds.length }}. kör
        </span>

        <button
          type="button"
          @click="toggleFullscreen"
          class="cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-semibold text-stone-200 transition hover:bg-white/10 hover:text-white"
        >
          {{ isFullscreen ? '⛶ Normál nézet' : '⛶ Teljes képernyő' }}
        </button>
      </div>
    </header>

    <!-- Loading / Error -->
    <main v-if="isLoading" class="flex flex-1 items-center justify-center p-8 text-2xl text-stone-400">
      Kvíz betöltése...
    </main>

    <main v-else-if="loadError" class="flex flex-1 flex-col items-center justify-center p-8 text-center">
      <p class="text-2xl font-bold text-rose-300">{{ loadError }}</p>
      <router-link
        to="/"
        class="mt-6 rounded-xl border border-white/15 bg-white/10 px-6 py-3 text-base font-semibold text-white hover:bg-white/15"
      >
        Vissza a főoldalra
      </router-link>
    </main>

    <!-- Projector Stage -->
    <main
      v-else-if="quiz"
      class="flex flex-1 flex-col justify-between px-6 sm:px-12 lg:px-20"
      :class="phase === 'rules' ? 'py-4 overflow-hidden' : 'py-6'"
    >
      <!-- 1. RULES / TITLE SCREEN (Designed to fit 100vh in Fullscreen without scrolling) -->
      <section
        v-if="phase === 'rules'"
        class="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center text-center"
      >
        <span class="rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/15 px-4 py-1 text-xs font-bold uppercase tracking-widest text-[#F59E0B] sm:text-sm">
          Kvíz — Szabályok
        </span>

        <h1 class="mt-4 font-display text-3xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
          {{ quiz.title }}
        </h1>

        <div class="mt-5 w-full max-w-4xl rounded-3xl border border-white/15 bg-[#181C20] p-5 shadow-2xl sm:p-8">
          <p class="max-h-[40vh] overflow-y-auto whitespace-pre-line text-lg leading-relaxed text-stone-200 sm:text-2xl sm:leading-relaxed">
            {{
              quiz.rules_text?.trim() ||
              'Írjátok fel a válaszokat a papírotokra!\nMinden kérdésnél fut a visszaszámláló.\nA kör végén együtt ellenőrizzük a helyes válaszokat.'
            }}
          </p>
        </div>

        <p class="mt-4 text-sm font-medium text-stone-400 sm:text-base">
          {{ rounds.length }} kör · Összesen {{ totalQuestionsCount }} kérdés
          <span v-if="bonusQuestions.length > 0">
            · {{ bonusQuestions.length }} bónusz kérdés
          </span>
        </p>

        <div
          v-if="rounds.length === 0"
          class="mt-5 rounded-2xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-6 py-3.5 text-base text-amber-200"
        >
          Ehhez a kvízhez még nem tartozik egyetlen kör sem. Adj hozzá köröket a szerkesztőben!
        </div>

        <button
          v-else
          type="button"
          @click="startQuiz"
          class="mt-6 cursor-pointer rounded-2xl bg-[#F59E0B] px-9 py-4 font-display text-xl font-bold text-[#121518] shadow-xl shadow-[#F59E0B]/20 transition hover:scale-[1.02] hover:bg-amber-400 sm:text-2xl"
        >
          Játék indítása →
        </button>
      </section>

      <!-- 2. ROUND INTRO -->
      <section
        v-else-if="phase === 'round_intro' && currentRound"
        class="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center text-center"
      >
        <span class="rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/15 px-5 py-2 text-lg font-bold uppercase tracking-widest text-[#F59E0B]">
          {{ roundIndex + 1 }}. kör / {{ rounds.length }}
        </span>

        <h1 class="mt-8 font-display text-5xl font-bold tracking-tight text-white sm:text-7xl lg:text-8xl">
          {{ currentRound.title }}
        </h1>

        <p class="mt-6 text-2xl font-medium text-stone-300 sm:text-3xl">
          {{ currentQuestions.length }} kérdés következik
        </p>

        <button
          type="button"
          @click="startCurrentRoundQuestions"
          class="mt-12 cursor-pointer rounded-2xl bg-[#F59E0B] px-10 py-5 font-display text-2xl font-bold text-[#121518] shadow-xl shadow-[#F59E0B]/20 transition hover:scale-[1.02] hover:bg-amber-400"
        >
          Kérdések indítása →
        </button>
      </section>

      <!-- 3. QUESTION SCREEN (NORMAL & BONUS) -->
      <section
        v-else-if="isQuestionPhase && activeQuestionItem"
        class="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center"
      >
        <!-- Top Row: Round / Bonus Badge + Timer & Progress Bar -->
        <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div class="flex flex-wrap items-center gap-3">
            <span
              v-if="phase === 'bonus_question'"
              class="rounded-xl bg-[#F59E0B] px-4 py-2 font-display text-lg font-bold uppercase tracking-wider text-[#121518] shadow-lg shadow-[#F59E0B]/20"
            >
              ★ BÓNUSZ KÉRDÉS (Döntetlenhez)
            </span>
            <span
              v-else-if="currentRound"
              class="rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/15 px-4 py-2 font-display text-lg font-bold text-[#F59E0B]"
            >
              {{ currentRound.title }}
            </span>

            <span class="rounded-xl border border-white/15 bg-[#181C20] px-4 py-2 text-lg font-bold text-stone-200">
              {{ phase === 'bonus_question' ? 'Bónusz' : 'Kérdés' }}
              {{ activeQuestionPosition.index + 1 }} / {{ activeQuestionPosition.total }}
            </span>

            <span
              v-if="activeQuestionItem.type === 'true_false'"
              class="rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/20 px-4 py-2 text-base font-extrabold uppercase tracking-wider text-[#F59E0B]"
            >
              IGAZ vagy HAMIS?
            </span>
          </div>

          <!-- Big Timer + Progress Bar Side-by-Side -->
          <div class="flex flex-1 items-center gap-4 lg:max-w-md">
            <div class="h-5 flex-1 overflow-hidden rounded-full border border-white/15 bg-[#181C20] p-0.5">
              <div
                class="h-full rounded-full transition-all duration-500"
                :class="[
                  timeLeft <= 5
                    ? 'bg-rose-500'
                    : timeLeft <= 10
                      ? 'bg-[#F59E0B]'
                      : 'bg-[#F59E0B]'
                ]"
                :style="{ width: `${progressPercent}%` }"
              />
            </div>

            <div class="flex items-center gap-2.5">
              <span
                v-if="isPaused"
                class="rounded-lg bg-[#F59E0B]/20 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#F59E0B]"
              >
                Szünet
              </span>
              <div
                class="min-w-[120px] rounded-2xl border px-4 py-2 text-center font-mono text-3xl font-black tabular-nums sm:text-4xl"
                :class="[
                  timeLeft <= 5
                    ? 'animate-pulse border-rose-500/60 bg-rose-500/15 text-rose-400'
                    : 'border-[#F59E0B]/50 bg-[#181C20] text-[#F59E0B]'
                ]"
              >
                {{ timeLeft }} mp
              </div>
            </div>
          </div>
        </div>

        <!-- Question Card -->
        <div
          class="my-6 flex flex-col items-center justify-center rounded-3xl border bg-[#181C20] p-7 text-center shadow-2xl sm:p-10"
          :class="phase === 'bonus_question' ? 'border-[#F59E0B]/40' : 'border-white/15'"
        >
          <p
            class="whitespace-pre-line font-display font-bold leading-snug text-white lg:leading-tight"
            :class="activeMediaType === 'image' ? 'text-2xl sm:text-4xl' : 'text-3xl sm:text-5xl'"
          >
            {{ activeQuestionItem.promptText || '(Üres kérdés)' }}
          </p>

          <!-- Question Image Media -->
          <div v-if="activeMediaType === 'image'" class="mt-6 w-full">
            <img
              :src="activeMediaUrl"
              alt="Kérdéshez tartozó kép"
              class="mx-auto max-h-[45vh] w-auto max-w-full rounded-2xl border border-white/15 object-contain shadow-2xl"
            />
          </div>

          <!-- Question Audio Media -->
          <div
            v-else-if="activeMediaType === 'audio'"
            class="mt-6 w-full max-w-2xl rounded-2xl border border-[#F59E0B]/40 bg-[#121518] p-5 shadow-xl"
          >
            <div class="flex flex-wrap items-center justify-between gap-4">
              <div class="flex items-center gap-4">
                <div class="flex h-12 items-end gap-1.5 rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/15 px-3.5 py-2.5">
                  <span
                    class="w-1.5 rounded-full bg-[#F59E0B] transition-all"
                    :class="isAudioPlaying ? 'h-7 animate-pulse' : 'h-2.5'"
                  />
                  <span
                    class="w-1.5 rounded-full bg-amber-300 transition-all"
                    :class="isAudioPlaying ? 'h-4 animate-bounce' : 'h-4'"
                  />
                  <span
                    class="w-1.5 rounded-full bg-[#F59E0B] transition-all"
                    :class="isAudioPlaying ? 'h-8 animate-pulse' : 'h-3'"
                  />
                  <span
                    class="w-1.5 rounded-full bg-amber-300 transition-all"
                    :class="isAudioPlaying ? 'h-5 animate-bounce' : 'h-5'"
                  />
                  <span
                    class="w-1.5 rounded-full bg-[#F59E0B] transition-all"
                    :class="isAudioPlaying ? 'h-6 animate-pulse' : 'h-2'"
                  />
                </div>

                <div class="text-left">
                  <p class="text-base font-bold text-white sm:text-lg">
                    {{
                      isAudioPlaying
                        ? 'Hang lejátszása...'
                        : audioBlocked
                          ? 'Kattints a lejátszáshoz'
                          : 'Hang megállítva'
                    }}
                  </p>
                  <p class="font-mono text-sm text-stone-400">
                    {{ formatSeconds(audioCurrentTime) }} / {{ formatSeconds(audioDuration) }}
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-2.5">
                <button
                  type="button"
                  @click="toggleAudioPlay"
                  class="cursor-pointer rounded-xl bg-[#F59E0B] px-4 py-2.5 text-sm font-bold text-[#121518] transition hover:bg-amber-400"
                >
                  {{ isAudioPlaying ? '⏸ Szünet' : '▶ Lejátszás' }}
                </button>
                <button
                  type="button"
                  @click="replayAudio"
                  class="cursor-pointer rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-bold text-stone-200 transition hover:bg-white/10"
                >
                  ↺ Újrajátszás
                </button>
              </div>
            </div>

            <div class="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                class="h-full rounded-full bg-[#F59E0B] transition-all duration-200"
                :style="{ width: `${audioProgressPercent}%` }"
              />
            </div>
          </div>

          <!-- Multiple Choice Options (A, B, C, D) -->
          <div
            v-if="activeQuestionItem.type === 'multiple_choice'"
            class="mt-8 grid w-full grid-cols-1 gap-4 text-left sm:grid-cols-2"
          >
            <div
              v-for="(letter, oIdx) in OPTION_LETTERS"
              :key="letter"
              class="flex items-center gap-4 rounded-2xl border border-white/15 bg-[#121518] px-6 py-4"
            >
              <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/15 font-display text-2xl font-bold text-[#F59E0B]">
                {{ letter }}
              </span>
              <span class="text-xl font-bold text-stone-100 sm:text-2xl">
                {{ activeQuestionItem.options?.[oIdx] || '—' }}
              </span>
            </div>
          </div>

          <!-- True / False Prompt Pill Options -->
          <div
            v-else-if="activeQuestionItem.type === 'true_false'"
            class="mt-8 grid w-full max-w-xl grid-cols-2 gap-4"
          >
            <div class="rounded-2xl border border-white/15 bg-[#121518] px-6 py-5 font-display text-2xl font-bold tracking-wide text-stone-100 sm:text-3xl">
              IGAZ
            </div>
            <div class="rounded-2xl border border-white/15 bg-[#121518] px-6 py-5 font-display text-2xl font-bold tracking-wide text-stone-100 sm:text-3xl">
              HAMIS
            </div>
          </div>

          <!-- Order Question Items (Shuffled Deterministically, NO blue badge/header text, NO numbering) -->
          <div
            v-else-if="activeQuestionItem.type === 'order'"
            class="mt-8 w-full max-w-3xl space-y-3 text-left"
          >
            <div
              v-for="(item, idx) in shuffledOrderItems"
              :key="`${idx}-${item}`"
              class="flex items-center gap-4 rounded-2xl border border-white/15 bg-[#121518] px-6 py-3.5"
            >
              <span class="h-3.5 w-3.5 shrink-0 rounded-full bg-[#F59E0B]" />
              <span class="text-xl font-bold text-stone-100 sm:text-3xl">
                {{ item }}
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- 4. WAITING SCREEN (NORMAL ROUND & BONUS) -->
      <section
        v-else-if="isWaitingPhase"
        class="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center text-center"
      >
        <span class="rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/15 px-5 py-2 text-lg font-bold uppercase tracking-widest text-[#F59E0B]">
          {{ phase === 'bonus_waiting' ? '★ Bónusz kérdések' : currentRound?.title }}
        </span>

        <h1 class="mt-8 font-display text-4xl font-bold tracking-tight text-white sm:text-6xl lg:text-7xl">
          {{
            phase === 'bonus_waiting'
              ? 'A bónusz kérdések véget értek!'
              : 'A kör kérdései véget értek!'
          }}
        </h1>

        <p class="mt-6 max-w-2xl text-xl text-stone-300 sm:text-3xl">
          Tegyétek le a tollakat, és készítsétek elő a válaszlapokat az ellenőrzéshez!
        </p>

        <button
          type="button"
          @click="showWaitingAnswers"
          class="mt-12 cursor-pointer rounded-2xl bg-[#10B981] px-10 py-5 font-display text-2xl font-bold text-[#121518] shadow-xl shadow-[#10B981]/20 transition hover:scale-[1.02] hover:bg-emerald-400"
        >
          Helyes válaszok mutatása →
        </button>
      </section>

      <!-- 5. ANSWERS REVEAL SCREEN (NORMAL & BONUS) -->
      <section
        v-else-if="isAnswerPhase && activeAnswerItem"
        class="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center"
      >
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-3">
            <span class="rounded-xl border border-[#10B981]/40 bg-[#10B981]/15 px-4 py-2 font-display text-lg font-bold text-[#10B981]">
              {{
                phase === 'bonus_answer'
                  ? 'Bónusz válaszok'
                  : `Helyes válaszok · ${currentRound?.title}`
              }}
            </span>
          </div>
          <span class="rounded-xl border border-white/15 bg-[#181C20] px-4 py-2 text-lg font-bold text-stone-200">
            {{ activeAnswerPosition.index + 1 }} / {{ activeAnswerPosition.total }}
          </span>
        </div>

        <div class="mt-6 rounded-3xl border border-white/15 bg-[#181C20] p-7 text-center shadow-2xl sm:p-10">
          <!-- Question Prompt Always Visible Above Answer -->
          <p class="whitespace-pre-line text-xl font-medium text-stone-300 sm:text-3xl">
            {{ activeAnswerItem.promptText || '(Üres kérdés)' }}
          </p>

          <div class="my-6 h-px w-full bg-white/10" />

          <!-- Answer: Multiple Choice -->
          <template v-if="activeAnswerItem.type === 'multiple_choice'">
            <p class="mb-4 text-sm font-bold uppercase tracking-widest text-[#10B981]">
              Helyes opció
            </p>
            <div class="grid grid-cols-1 gap-4 text-left sm:grid-cols-2">
              <div
                v-for="(letter, oIdx) in OPTION_LETTERS"
                :key="letter"
                class="flex items-center justify-between gap-4 rounded-2xl border px-6 py-4 transition"
                :class="
                  oIdx === activeAnswerItem.correctOptionIndex
                    ? 'border-[#10B981] bg-[#10B981]/20 shadow-lg shadow-[#10B981]/15'
                    : 'border-white/10 bg-[#121518]/60 opacity-40'
                "
              >
                <div class="flex items-center gap-4">
                  <span
                    class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-display text-2xl font-bold"
                    :class="
                      oIdx === activeAnswerItem.correctOptionIndex
                        ? 'bg-[#10B981] text-[#121518]'
                        : 'bg-white/10 text-stone-400'
                    "
                  >
                    {{ letter }}
                  </span>
                  <span
                    class="text-xl font-bold sm:text-2xl"
                    :class="
                      oIdx === activeAnswerItem.correctOptionIndex
                        ? 'text-white'
                        : 'text-stone-400'
                    "
                  >
                    {{ activeAnswerItem.options?.[oIdx] || '—' }}
                  </span>
                </div>
                <span
                  v-if="oIdx === activeAnswerItem.correctOptionIndex"
                  class="shrink-0 rounded-full bg-[#10B981]/25 px-3 py-1 text-sm font-extrabold text-[#10B981]"
                >
                  ✓ Helyes
                </span>
              </div>
            </div>
          </template>

          <!-- Answer: True / False -->
          <template v-else-if="activeAnswerItem.type === 'true_false'">
            <p class="text-sm font-bold uppercase tracking-widest text-[#10B981]">
              Helyes válasz
            </p>
            <div class="mx-auto mt-4 inline-flex items-center gap-3 rounded-2xl border-2 border-[#10B981] bg-[#10B981]/20 px-10 py-5 font-display text-4xl font-bold tracking-wider text-[#10B981] sm:text-6xl">
              {{ activeAnswerItem.correctBoolean ? '✓ IGAZ' : '✓ HAMIS' }}
            </div>
          </template>

          <!-- Answer: Order (Numbered 1..3/4 in Correct Order) -->
          <template v-else-if="activeAnswerItem.type === 'order'">
            <p class="mb-4 text-sm font-bold uppercase tracking-widest text-[#10B981]">
              Helyes sorrend
            </p>
            <div class="mx-auto max-w-3xl space-y-3 text-left">
              <div
                v-for="(item, idx) in correctOrderItems"
                :key="`${idx}-${item}`"
                class="flex items-center gap-4 rounded-2xl border border-[#10B981]/40 bg-[#10B981]/10 px-6 py-3.5"
              >
                <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#10B981] font-display text-xl font-bold text-[#121518]">
                  {{ idx + 1 }}.
                </span>
                <span class="text-xl font-extrabold text-white sm:text-3xl">
                  {{ item }}
                </span>
              </div>
            </div>
          </template>

          <!-- Answer: Text (Default) -->
          <template v-else>
            <p class="text-sm font-bold uppercase tracking-widest text-[#10B981]">
              Helyes válasz
            </p>
            <p class="mt-3 whitespace-pre-line font-display text-3xl font-bold text-[#10B981] sm:text-5xl lg:text-6xl">
              {{ activeAnswerItem.correctText || '(Nincs megadva válasz)' }}
            </p>
          </template>

          <!-- Answer Image Media -->
          <div v-if="activeMediaType === 'image'" class="mt-6 w-full">
            <img
              :src="activeMediaUrl"
              alt="Megoldáshoz tartozó kép"
              class="mx-auto max-h-[45vh] w-auto max-w-full rounded-2xl border border-[#10B981]/40 object-contain shadow-2xl"
            />
          </div>

          <!-- Answer Audio Media -->
          <div
            v-else-if="activeMediaType === 'audio'"
            class="mx-auto mt-6 w-full max-w-2xl rounded-2xl border border-[#10B981]/40 bg-[#121518] p-5 shadow-xl"
          >
            <div class="flex flex-wrap items-center justify-between gap-4">
              <div class="flex items-center gap-4">
                <div class="flex h-12 items-end gap-1.5 rounded-xl border border-[#10B981]/30 bg-[#10B981]/15 px-3.5 py-2.5">
                  <span
                    class="w-1.5 rounded-full bg-[#10B981] transition-all"
                    :class="isAudioPlaying ? 'h-7 animate-pulse' : 'h-2.5'"
                  />
                  <span
                    class="w-1.5 rounded-full bg-emerald-300 transition-all"
                    :class="isAudioPlaying ? 'h-4 animate-bounce' : 'h-4'"
                  />
                  <span
                    class="w-1.5 rounded-full bg-[#10B981] transition-all"
                    :class="isAudioPlaying ? 'h-8 animate-pulse' : 'h-3'"
                  />
                  <span
                    class="w-1.5 rounded-full bg-emerald-300 transition-all"
                    :class="isAudioPlaying ? 'h-5 animate-bounce' : 'h-5'"
                  />
                  <span
                    class="w-1.5 rounded-full bg-[#10B981] transition-all"
                    :class="isAudioPlaying ? 'h-6 animate-pulse' : 'h-2'"
                  />
                </div>

                <div class="text-left">
                  <p class="text-base font-bold text-white sm:text-lg">
                    {{
                      isAudioPlaying
                        ? 'Megoldás hangja szól...'
                        : audioBlocked
                          ? 'Kattints a lejátszáshoz'
                          : 'Hang megállítva'
                    }}
                  </p>
                  <p class="font-mono text-sm text-stone-400">
                    {{ formatSeconds(audioCurrentTime) }} / {{ formatSeconds(audioDuration) }}
                  </p>
                </div>
              </div>

              <div class="flex items-center gap-2.5">
                <button
                  type="button"
                  @click="toggleAudioPlay"
                  class="cursor-pointer rounded-xl bg-[#10B981] px-4 py-2.5 text-sm font-bold text-[#121518] transition hover:bg-emerald-400"
                >
                  {{ isAudioPlaying ? '⏸ Szünet' : '▶ Lejátszás' }}
                </button>
                <button
                  type="button"
                  @click="replayAudio"
                  class="cursor-pointer rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-bold text-stone-200 transition hover:bg-white/10"
                >
                  ↺ Újrajátszás
                </button>
              </div>
            </div>

            <div class="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                class="h-full rounded-full bg-[#10B981] transition-all duration-200"
                :style="{ width: `${audioProgressPercent}%` }"
              />
            </div>
          </div>
        </div>
      </section>

      <!-- 6. FINISHED SCREEN (With optional Tie-breaker Bonus Questions button) -->
      <section
        v-else-if="phase === 'finished'"
        class="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center text-center"
      >
        <span class="rounded-full border border-[#10B981]/40 bg-[#10B981]/15 px-5 py-2 text-base font-bold uppercase tracking-widest text-[#10B981]">
          Kvíz vége
        </span>
        <h1 class="mt-6 font-display text-4xl font-bold text-white sm:text-6xl lg:text-7xl">
          Vége a játéknak! Köszönjük a részvételt!
        </h1>
        <p class="mt-4 text-2xl text-stone-400">
          {{ quiz.title }}
        </p>

        <div class="mt-10 flex flex-wrap items-center justify-center gap-4">
          <button
            type="button"
            @click="restartQuiz"
            class="cursor-pointer rounded-2xl bg-[#F59E0B] px-8 py-4 font-display text-xl font-bold text-[#121518] transition hover:bg-amber-400"
          >
            Újrajátszás
          </button>
          <router-link
            to="/"
            class="rounded-2xl border border-white/15 bg-[#181C20] px-8 py-4 font-display text-xl font-bold text-white transition hover:bg-white/10"
          >
            Vissza a főoldalra
          </router-link>
        </div>

        <!-- Discreet Tie-breaker Bonus Questions Launch Button -->
        <div v-if="bonusQuestions.length > 0" class="mt-8">
          <button
            type="button"
            @click="startBonusQuestions"
            class="cursor-pointer rounded-xl border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-6 py-3 text-base font-bold text-[#F59E0B] transition hover:bg-[#F59E0B]/20"
          >
            ★ Bónusz kérdések indítása (Döntetlen esetén) · {{ bonusQuestions.length }} db
          </button>
        </div>
      </section>

      <!-- Bottom Presenter Controls -->
      <footer
        v-if="phase !== 'rules'"
        class="mx-auto mt-6 flex w-full max-w-6xl shrink-0 flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5"
      >
        <button
          type="button"
          @click="prevStep"
          class="cursor-pointer rounded-xl border border-white/15 bg-[#181C20] px-6 py-3 text-base font-bold text-stone-200 transition hover:bg-white/10"
        >
          ← Előző
        </button>

        <span class="hidden text-xs text-stone-500 md:inline">
          Billentyűk: ← Előző · → Következő · Szóköz Szünet/Folytatás
        </span>

        <div class="flex items-center gap-3">
          <button
            v-if="isQuestionPhase"
            type="button"
            @click="togglePause"
            class="cursor-pointer rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/15 px-6 py-3 text-base font-bold text-[#F59E0B] transition hover:bg-[#F59E0B]/25"
          >
            {{ isPaused ? '▶ Folytatás' : '⏸ Szünet' }}
          </button>

          <button
            v-if="phase === 'round_intro' || isQuestionPhase || isAnswerPhase"
            type="button"
            @click="nextStep"
            class="cursor-pointer rounded-xl bg-stone-100 px-6 py-3 text-base font-bold text-[#121518] transition hover:bg-white"
          >
            <template v-if="phase === 'answer' && answerIndex === currentQuestions.length - 1">
              {{ roundIndex < rounds.length - 1 ? 'Következő kör →' : 'Kvíz befejezése →' }}
            </template>
            <template v-else-if="phase === 'bonus_answer' && bonusAnswerIndex === bonusQuestions.length - 1">
              Vissza a záróképernyőre →
            </template>
            <template v-else>
              Következő →
            </template>
          </button>
        </div>
      </footer>
    </main>
  </div>
</template>
