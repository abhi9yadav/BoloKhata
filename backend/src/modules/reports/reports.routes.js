import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import {
  getEvaluation,
  getExportCsv,
  getImports,
  getSummary,
  postImportCsv,
  postImportFieldwork,
  postReplay,
} from './reports.controller.js';
import { importCsvBodySchema, reportsFilterQuerySchema } from './reports.schema.js';

const router = Router();

router.get('/summary', validateRequest({ query: reportsFilterQuerySchema }), getSummary);
router.get('/export', validateRequest({ query: reportsFilterQuerySchema }), getExportCsv);
router.get('/imports', getImports);
router.post('/import-fieldwork', postImportFieldwork);
router.post('/import-csv', validateRequest({ body: importCsvBodySchema }), postImportCsv);
router.get('/evaluation', getEvaluation);
router.post('/replay', postReplay);

export default router;
