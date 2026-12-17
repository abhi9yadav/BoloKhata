import { Router } from 'express';
import multer from 'multer';
import { env } from '../../config/env.js';
import { validateRequest } from '../../middleware/validate.js';
import { postExecutePreview, postParse, postTranscribe } from './ai.controller.js';
import { executePreviewBodySchema, parseTranscriptBodySchema } from './ai.schema.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_AUDIO_FILE_BYTES,
    files: 1,
  },
});

const router = Router();

router.post('/transcribe', upload.single('audio'), postTranscribe);
router.post('/parse', validateRequest({ body: parseTranscriptBodySchema }), postParse);
router.post(
  '/execute-preview',
  validateRequest({ body: executePreviewBodySchema }),
  postExecutePreview,
);

export default router;
