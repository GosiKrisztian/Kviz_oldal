require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

const uploadsDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use('/uploads', express.static(uploadsDir));

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.mp3',
  '.wav',
  '.ogg',
]);

const ALLOWED_MIMETYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/ogg',
  'application/ogg',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (ALLOWED_EXTENSIONS.has(ext) && ALLOWED_MIMETYPES.has(mime)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          'Csak kép (jpg, png, webp, gif) vagy hangfájl (mp3, wav, ogg) tölthető fel.'
        )
      );
    }
  },
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

function packRoundsForDb(rounds, bonusQuestions) {
  const cleanRounds = Array.isArray(rounds)
    ? rounds.filter((r) => !r?.__isBonusBucket)
    : [];
  const cleanBonus = Array.isArray(bonusQuestions) ? bonusQuestions : [];
  if (cleanBonus.length > 0) {
    return [...cleanRounds, { __isBonusBucket: true, questions: cleanBonus }];
  }
  return cleanRounds;
}

function unpackQuizRow(row) {
  const rawRounds = Array.isArray(row?.rounds) ? row.rounds : [];
  const bonusBucket = rawRounds.find((r) => r && r.__isBonusBucket === true);
  const rounds = rawRounds.filter((r) => !r || r.__isBonusBucket !== true);
  const bonusQuestions = Array.isArray(bonusBucket?.questions)
    ? bonusBucket.questions
    : [];
  return {
    ...row,
    rounds,
    bonusQuestions,
  };
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch (err) {
    console.error('Health check failed:', err);
    res.status(500).json({ status: 'error', error: 'Adatbázis kapcsolat sikertelen.' });
  }
});

// POST /api/upload - Upload a single image or audio file (max 20 MB)
const uploadSingle = upload.single('file');

app.post('/api/upload', (req, res) => {
  uploadSingle(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res
          .status(400)
          .json({ error: 'A fájl mérete legfeljebb 20 MB lehet.' });
      }
      return res
        .status(400)
        .json({ error: err.message || 'Sikertelen fájlfeltöltés.' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Nem érkezett feltöltendő fájl.' });
    }

    const url = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;
    res.status(201).json({ url });
  });
});

// POST /api/quizzes - Create a new default quiz and return id + edit_token
app.post('/api/quizzes', async (req, res) => {
  try {
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const title = rawTitle || 'Új kocsmakvíz';
    const rulesText = typeof req.body?.rules_text === 'string' ? req.body.rules_text : '';
    const rounds = Array.isArray(req.body?.rounds) ? req.body.rounds : [];
    const bonusQuestions = Array.isArray(req.body?.bonusQuestions)
      ? req.body.bonusQuestions
      : [];
    const packedRounds = packRoundsForDb(rounds, bonusQuestions);

    const result = await pool.query(
      `INSERT INTO quizzes (title, rules_text, rounds)
       VALUES ($1, $2, $3::jsonb)
       RETURNING id, edit_token, title, rules_text, rounds, created_at, updated_at`,
      [title, rulesText, JSON.stringify(packedRounds)]
    );

    res.status(201).json(unpackQuizRow(result.rows[0]));
  } catch (err) {
    console.error('Error creating quiz:', err);
    res.status(500).json({ error: 'Nem sikerült létrehozni a kvízt.' });
  }
});

// GET /api/quizzes/:id - Return quiz data WITHOUT edit_token
app.get('/api/quizzes/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Érvénytelen kvíz azonosító.' });
  }

  try {
    const result = await pool.query(
      `SELECT id, title, rules_text, rounds, created_at, updated_at
       FROM quizzes
       WHERE id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'A kvíz nem található.' });
    }

    res.json(unpackQuizRow(result.rows[0]));
  } catch (err) {
    console.error('Error fetching quiz:', err);
    res.status(500).json({ error: 'Nem sikerült lekérdezni a kvízt.' });
  }
});

// Helper to extract editToken from body or headers
function extractEditToken(req) {
  const headerToken = req.get('x-edit-token') || req.get('editToken');
  const authHeader = req.get('authorization');
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : null;
  return req.body?.editToken || req.body?.edit_token || headerToken || bearerToken;
}

// PUT /api/quizzes/:id - Update quiz only if editToken matches edit_token
app.put('/api/quizzes/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Érvénytelen kvíz azonosító.' });
  }

  const editToken = extractEditToken(req);

  if (!editToken || !isValidUuid(editToken)) {
    return res.status(401).json({ error: 'Hiányzó vagy érvénytelen szerkesztői token.' });
  }

  const { title, rules_text: rulesText, rounds, bonusQuestions } = req.body || {};

  if (typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'A kvíz címe kötelező.' });
  }

  if (rulesText !== undefined && rulesText !== null && typeof rulesText !== 'string') {
    return res.status(400).json({ error: 'A szabályok szövege érvénytelen formátumú.' });
  }

  if (!Array.isArray(rounds)) {
    return res.status(400).json({ error: 'A körök (rounds) listájának tömbnek kell lennie.' });
  }

  if (bonusQuestions !== undefined && !Array.isArray(bonusQuestions)) {
    return res.status(400).json({ error: 'A bónusz kérdések listájának tömbnek kell lennie.' });
  }

  try {
    const existing = await pool.query(
      'SELECT edit_token FROM quizzes WHERE id = $1',
      [id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'A kvíz nem található.' });
    }

    if (existing.rows[0].edit_token !== editToken) {
      return res.status(403).json({ error: 'Nincs jogosultság a kvíz szerkesztéséhez.' });
    }

    const packedRounds = packRoundsForDb(rounds, bonusQuestions);

    const updated = await pool.query(
      `UPDATE quizzes
       SET title = $1,
           rules_text = $2,
           rounds = $3::jsonb,
           updated_at = NOW()
       WHERE id = $4 AND edit_token = $5
       RETURNING id, title, rules_text, rounds, created_at, updated_at`,
      [title.trim(), rulesText ?? '', JSON.stringify(packedRounds), id, editToken]
    );

    res.json(unpackQuizRow(updated.rows[0]));
  } catch (err) {
    console.error('Error updating quiz:', err);
    res.status(500).json({ error: 'Nem sikerült menteni a kvízt.' });
  }
});

// DELETE /api/quizzes/:id - Delete quiz only if editToken matches edit_token
app.delete('/api/quizzes/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Érvénytelen kvíz azonosító.' });
  }

  const editToken = extractEditToken(req);
  if (!editToken || !isValidUuid(editToken)) {
    return res.status(401).json({ error: 'Hiányzó vagy érvénytelen szerkesztői token.' });
  }

  try {
    const existing = await pool.query(
      'SELECT edit_token FROM quizzes WHERE id = $1',
      [id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'A kvíz nem található.' });
    }

    if (existing.rows[0].edit_token !== editToken) {
      return res.status(403).json({ error: 'Nincs jogosultság a kvíz törléséhez.' });
    }

    await pool.query('DELETE FROM quizzes WHERE id = $1 AND edit_token = $2', [
      id,
      editToken,
    ]);

    res.json({ deleted: true, id });
  } catch (err) {
    console.error('Error deleting quiz:', err);
    res.status(500).json({ error: 'Nem sikerült törölni a kvízt.' });
  }
});

app.listen(PORT, () => {
  console.log(`Kocsmakvíz backend fut: http://localhost:${PORT}`);
});
