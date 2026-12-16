const STORAGE_KEY = 'kocsmakviz_saved_quizzes';

export function getSavedQuizzes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveQuizEntry({ id, title, edit_token }) {
  if (!id || !edit_token) return;
  const list = getSavedQuizzes();
  const now = new Date().toISOString();
  const existingIndex = list.findIndex((item) => item.id === id);

  const entry = {
    id,
    title: title || 'Új kocsmakvíz',
    edit_token,
    updatedAt: now,
  };

  if (existingIndex >= 0) {
    list.splice(existingIndex, 1);
  }
  list.unshift(entry);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function removeSavedQuiz(id) {
  const list = getSavedQuizzes().filter((item) => item.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}
