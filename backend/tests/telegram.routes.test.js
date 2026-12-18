import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { criarTelegramController, segredoValido } from '../src/controllers/telegramController.js';

function montarAppWebhook(controller) {
    const app = express();
    app.use(express.json());
    app.post('/telegram/webhook', controller.receberWebhook);
    return app;
}

describe('POST /telegram/webhook (telegramController)', () => {
    it('segredoValido compara strings em tempo constante', () => {
        expect(segredoValido('abc-123', 'abc-123')).toBe(true);
        expect(segredoValido('abc-123', 'abc-124')).toBe(false);
        expect(segredoValido('abc', 'abcdef')).toBe(false);
        expect(segredoValido(undefined, 'abcdef')).toBe(false);
    });

    it('responde 503 quando Telegram ou secret não estão configurados', async () => {
        const controller = criarTelegramController({ cfg: {} });
        const app = montarAppWebhook(controller);

        const res = await request(app).post('/telegram/webhook').send({ update_id: 1 });
        expect(res.status).toBe(503);
    });

    it('responde 403 quando header X-Telegram-Bot-Api-Secret-Token está ausente ou incorreto', async () => {
        const processarUpdate = vi.fn();
        const controller = criarTelegramController({
            cfg: {
                TELEGRAM_BOT_TOKEN: '123:token',
                TELEGRAM_WEBHOOK_SECRET: 'segredo_valido_12345678'
            },
            criarCliente: () => ({}),
            criarProcessador: () => ({ processarUpdate })
        });
        const app = montarAppWebhook(controller);

        const semHeader = await request(app).post('/telegram/webhook').send({ update_id: 1 });
        expect(semHeader.status).toBe(403);

        const headerErrado = await request(app)
            .post('/telegram/webhook')
            .set('X-Telegram-Bot-Api-Secret-Token', 'errado')
            .send({ update_id: 1 });
        expect(headerErrado.status).toBe(403);
        expect(processarUpdate).not.toHaveBeenCalled();
    });

    it('responde 200 e processa update quando assinatura é válida', async () => {
        const processarUpdate = vi.fn().mockResolvedValue(undefined);
        const controller = criarTelegramController({
            cfg: {
                TELEGRAM_BOT_TOKEN: '123:token',
                TELEGRAM_WEBHOOK_SECRET: 'segredo_valido_12345678',
                TELEGRAM_ALLOWED_CHAT_ID: '111',
                TELEGRAM_USER_EMAIL: 'rafa@exemplo.com',
                AI_PROVIDER: 'offline'
            },
            criarCliente: () => ({}),
            criarProcessador: () => ({ processarUpdate })
        });
        const app = montarAppWebhook(controller);

        const payload = { update_id: 77, message: { chat: { id: 111 }, text: '/resumo' } };
        const res = await request(app)
            .post('/telegram/webhook')
            .set('X-Telegram-Bot-Api-Secret-Token', 'segredo_valido_12345678')
            .send(payload);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ ok: true });
        expect(processarUpdate).toHaveBeenCalledWith(payload);
    });
});
