import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '',
  headers: {
    'Content-Type': 'application/json',
  },
});

export async function createQuiz(payload = {}) {
  const { data } = await api.post('/api/quizzes', payload);
  return data;
}

export async function getQuiz(id) {
  const { data } = await api.get(`/api/quizzes/${id}`);
  return data;
}

export async function updateQuiz(id, { editToken, title, rules_text, rounds, bonusQuestions = [] }) {
  const { data } = await api.put(
    `/api/quizzes/${id}`,
    {
      editToken,
      title,
      rules_text,
      rounds,
      bonusQuestions,
    },
    {
      headers: {
        'x-edit-token': editToken,
      },
    }
  );
  return data;
}

export async function deleteQuiz(id, editToken) {
  const { data } = await api.delete(`/api/quizzes/${id}`, {
    headers: {
      'x-edit-token': editToken,
    },
    data: { editToken },
  });
  return data;
}

export async function uploadMedia(file) {
  const formData = new FormData();
  formData.append('file', file);
  const baseUrl = import.meta.env.VITE_API_URL || '';
  const { data } = await axios.post(`${baseUrl}/api/upload`, formData);
  return data;
}
