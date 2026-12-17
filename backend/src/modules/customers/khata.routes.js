import { Router } from 'express';
import { getOutstandingKhata } from './customers.controller.js';

const router = Router();

router.get('/outstanding', getOutstandingKhata);

export default router;
