const express = require('express');
const multer = require('multer');
const { requireAuth } = require('../middleware/auth');
const { validateBody, asyncRoute } = require('../middleware/validate');
const { resumeUploadLimiter, accountDeletionLimiter } = require('../middleware/rateLimiters');
const { deleteAccountSchema } = require('../validators/schemas');
const { analyzeResumeFile } = require('../services/resumeAnalyzer');
const { deleteUserAccountCascade } = require('../services/accountDeletion');

const router = express.Router();

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB max
    files: 1,
  },
  fileFilter: (req, file, cb) => {
    const extOk = /\.(pdf|docx)$/i.test(file.originalname || '');
    const mimeOk = ALLOWED_MIMES.has((file.mimetype || '').toLowerCase());
    if (!extOk || !mimeOk) {
      const err = new Error('Only PDF and DOCX resume files are allowed.');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

router.use(requireAuth);

router.post(
  '/analyze-resume',
  resumeUploadLimiter,
  (req, res, next) => {
    upload.single('resume')(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Resume file must be 5 MB or smaller.' });
        }
        return res.status(400).json({ error: 'Invalid file upload request.' });
      }
      return res.status(err.statusCode || 400).json({ error: err.message || 'Invalid resume file.' });
    });
  },
  asyncRoute(async (req, res) => {
    const extracted = await analyzeResumeFile(req.file);
    return res.json({ extracted });
  })
);

router.delete(
  '/account',
  accountDeletionLimiter,
  validateBody(deleteAccountSchema),
  asyncRoute(deleteUserAccountCascade)
);

module.exports = router;
