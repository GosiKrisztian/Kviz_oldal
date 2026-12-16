<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { createQuiz, deleteQuiz } from '../api';
import { getSavedQuizzes, saveQuizEntry, removeSavedQuiz } from '../storage';
import ConfirmModal from '../components/ConfirmModal.vue';

const router = useRouter();

const savedQuizzes = ref([]);
const isCreating = ref(false);
const errorMessage = ref('');
const quizPendingDelete = ref(null);
const isDeleting = ref(false);

function loadSavedQuizzes() {
  savedQuizzes.value = getSavedQuizzes();
}

onMounted(() => {
  loadSavedQuizzes();
});

async function handleCreateQuiz() {
  if (isCreating.value) return;
  isCreating.value = true;
  errorMessage.value = '';

  try {
    const created = await createQuiz({ title: 'Új kocsmakvíz' });
    saveQuizEntry({
      id: created.id,
      title: created.title,
      edit_token: created.edit_token,
    });
    router.push(`/edit/${created.id}/${created.edit_token}`);
  } catch (err) {
    console.error(err);
    errorMessage.value =
      err.response?.data?.error ||
      'Nem sikerült létrehozni a kvízt. Ellenőrizd, hogy fut-e a backend szerver.';
  } finally {
    isCreating.value = false;
  }
}

function requestDeleteQuiz(quiz) {
  quizPendingDelete.value = quiz;
}

function cancelDeleteQuiz() {
  if (!isDeleting.value) {
    quizPendingDelete.value = null;
  }
}

async function confirmDeleteQuiz() {
  const target = quizPendingDelete.value;
  if (!target || isDeleting.value) return;

  isDeleting.value = true;
  errorMessage.value = '';

  try {
    if (target.edit_token) {
      await deleteQuiz(target.id, target.edit_token);
    }
    removeSavedQuiz(target.id);
    loadSavedQuizzes();
    quizPendingDelete.value = null;
  } catch (err) {
    if (err.response?.status === 404) {
      removeSavedQuiz(target.id);
      loadSavedQuizzes();
      quizPendingDelete.value = null;
    } else {
      console.error(err);
      errorMessage.value =
        err.response?.data?.error || 'Nem sikerült törölni a kvízt.';
      quizPendingDelete.value = null;
    }
  } finally {
    isDeleting.value = false;
  }
}

function formatDate(isoString) {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleString('hu-HU', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
</script>

<template>
  <div class="min-h-screen bg-[#F7F3EB] text-[#1C1917]">
    <div class="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <!-- Pub & Quiz Card Hero -->
      <header class="rounded-2xl border-2 border-stone-800/15 bg-white p-8 shadow-sm">
        <div class="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span class="inline-flex items-center rounded-full border border-amber-600/30 bg-amber-100/80 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-800">
              Kvízpakli · Papír &amp; Kivetítő
            </span>
            <h1 class="mt-3 font-display text-3xl font-bold tracking-tight text-[#1C1917] sm:text-4xl">
              Kvíz Készítő
            </h1>
            <p class="mt-2 max-w-xl text-sm leading-relaxed text-stone-600 sm:text-base">
              Állíts össze köröket és időzített kvízkártyákat, majd vetítsd ki a csapatoknak. A játékosok papírra írják a válaszokat — nincs szükség belépésre.
            </p>
          </div>

          <button
            type="button"
            :disabled="isCreating"
            @click="handleCreateQuiz"
            class="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#D97706] px-6 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span v-if="isCreating">Létrehozás...</span>
            <span v-else>+ Új kvíz létrehozása</span>
          </button>
        </div>

        <div
          v-if="errorMessage"
          class="mt-5 rounded-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
        >
          {{ errorMessage }}
        </div>
      </header>

      <!-- Saved Quizzes -->
      <section class="mt-10">
        <div class="flex items-center justify-between">
          <h2 class="font-display text-xl font-bold text-[#1C1917]">
            Korábbi kvízeim
          </h2>
          <span class="rounded-full border border-stone-800/15 bg-white px-3 py-1 text-xs font-bold text-stone-600">
            {{ savedQuizzes.length }} db
          </span>
        </div>

        <div
          v-if="savedQuizzes.length === 0"
          class="mt-4 rounded-2xl border-2 border-dashed border-stone-800/20 bg-white/70 p-10 text-center"
        >
          <p class="text-base font-semibold text-stone-700">
            Még nincs elmentett kvízed ebben a böngészőben.
          </p>
          <p class="mt-1 text-sm text-stone-500">
            Kattints az „Új kvíz létrehozása” gombra az első kvíz elkészítéséhez!
          </p>
        </div>

        <ul v-else class="mt-4 space-y-3">
          <li
            v-for="quiz in savedQuizzes"
            :key="quiz.id"
            class="flex flex-col gap-4 rounded-2xl border-2 border-stone-800/15 bg-white p-5 shadow-xs transition hover:border-stone-800/30 sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="min-w-0">
              <h3 class="truncate font-display text-lg font-bold text-[#1C1917]">
                {{ quiz.title || 'Névtelen kvíz' }}
              </h3>
              <p class="mt-1 text-xs text-stone-500">
                <span v-if="quiz.updatedAt">Mentve: {{ formatDate(quiz.updatedAt) }} · </span>
                <span class="font-mono text-stone-400">ID: {{ quiz.id.slice(0, 8) }}...</span>
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2.5">
              <router-link
                :to="`/edit/${quiz.id}/${quiz.edit_token}`"
                class="inline-flex items-center justify-center rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB] px-4 py-2 text-sm font-bold text-[#1C1917] transition hover:bg-stone-200/70"
              >
                Szerkesztés
              </router-link>

              <router-link
                :to="`/play/${quiz.id}`"
                class="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700"
              >
                Játék indítása
              </router-link>

              <button
                type="button"
                title="Kvíz végleges törlése"
                @click="requestDeleteQuiz(quiz)"
                class="inline-flex cursor-pointer items-center justify-center rounded-xl border-2 border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
              >
                Kvíz törlése
              </button>
            </div>
          </li>
        </ul>
      </section>
    </div>

    <ConfirmModal
      :open="Boolean(quizPendingDelete)"
      title="Kvíz végleges törlése"
      :message="`Biztosan törölni szeretnéd a(z) „${quizPendingDelete?.title || 'Névtelen kvíz'}” kvízt?\nA teljes kvíz, valamint minden benne lévő kör és kérdés végleg törlődik.`"
      confirm-label="Kvíz végleges törlése"
      :is-busy="isDeleting"
      @confirm="confirmDeleteQuiz"
      @cancel="cancelDeleteQuiz"
    />
  </div>
</template>
