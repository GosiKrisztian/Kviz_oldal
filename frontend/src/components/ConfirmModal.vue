<script setup>
import { onMounted, onUnmounted } from 'vue';

const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  title: {
    type: String,
    default: 'Megerősítés',
  },
  message: {
    type: String,
    default: 'Biztosan végrehajtod ezt a műveletet?',
  },
  confirmLabel: {
    type: String,
    default: 'Törlés',
  },
  cancelLabel: {
    type: String,
    default: 'Mégse',
  },
  isBusy: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(['confirm', 'cancel']);

function handleKeydown(event) {
  if (props.open && !props.isBusy && event.key === 'Escape') {
    event.preventDefault();
    emit('cancel');
  }
}

function handleBackdropClick() {
  if (!props.isBusy) {
    emit('cancel');
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      @click.self="handleBackdropClick"
    >
      <div class="w-full max-w-md rounded-2xl border-2 border-stone-800/20 bg-white p-6 text-[#1C1917] shadow-2xl">
        <div class="flex items-start gap-3.5">
          <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-lg font-black text-rose-700 ring-1 ring-rose-300">
            !
          </div>
          <div class="min-w-0 flex-1">
            <h3 class="font-display text-lg font-bold text-[#1C1917]">
              {{ title }}
            </h3>
            <p class="mt-2 whitespace-pre-line text-sm leading-relaxed text-stone-600">
              {{ message }}
            </p>
          </div>
        </div>

        <div class="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            :disabled="isBusy"
            @click="emit('cancel')"
            class="cursor-pointer rounded-xl border-2 border-stone-800/15 bg-[#F7F3EB] px-4 py-2 text-sm font-semibold text-[#1C1917] transition hover:bg-stone-200/70 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {{ cancelLabel }}
          </button>
          <button
            type="button"
            :disabled="isBusy"
            @click="emit('confirm')"
            class="cursor-pointer rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {{ isBusy ? 'Törlés...' : confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
