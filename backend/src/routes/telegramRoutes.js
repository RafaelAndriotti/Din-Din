import express from 'express';
import telegramController from '../controllers/telegramController.js';

const router = express.Router();

router.post('/webhook', telegramController.receberWebhook);

export default router;
