// Controller do webhook do Telegram (C do MVC).
// Autentica chamadas do Telegram usando X-Telegram-Bot-Api-Secret-Token em tempo constante.

import { timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { criarClienteTelegram, parsearChatsPermitidos, sanitizarTokenTelegram } from '../services/telegramClient.js';
import { criarProcessadorTelegram } from '../services/telegramService.js';

export function segredoValido(recebido, esperado) {
    if (typeof recebido !== 'string' || typeof esperado !== 'string') return false;
    if (!recebido || !esperado) return false;
    const bufA = Buffer.from(recebido, 'utf8');
    const bufB = Buffer.from(esperado, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
}

function resolverChaveIa(cfg) {
    return cfg.AI_PROVIDER === 'openrouter' ? cfg.OPENROUTER_API_KEY : cfg.GEMINI_API_KEY;
}

function resolverModeloIa(cfg) {
    return cfg.AI_PROVIDER === 'openrouter' ? cfg.OPENROUTER_MODEL : cfg.GEMINI_MODEL;
}

export function criarTelegramController({
    cfg = config,
    criarCliente = criarClienteTelegram,
    criarProcessador = criarProcessadorTelegram
} = {}) {
    let processadorCache = null;

    function obterProcessador() {
        if (!processadorCache) {
            const cliente = criarCliente(cfg.TELEGRAM_BOT_TOKEN);
            processadorCache = criarProcessador({
                cliente,
                allowedChatIds: parsearChatsPermitidos(cfg.TELEGRAM_ALLOWED_CHAT_ID),
                userEmail: cfg.TELEGRAM_USER_EMAIL,
                aiConfig: {
                    provider: cfg.AI_PROVIDER,
                    apiKey: resolverChaveIa(cfg),
                    model: resolverModeloIa(cfg)
                }
            });
        }
        return processadorCache;
    }

    return {
        async receberWebhook(req, res) {
            if (!cfg.TELEGRAM_BOT_TOKEN || !cfg.TELEGRAM_WEBHOOK_SECRET) {
                return res.status(503).json({ message: 'Integração Telegram não configurada.' });
            }

            const recebido = req.get('x-telegram-bot-api-secret-token');
            if (!segredoValido(recebido, cfg.TELEGRAM_WEBHOOK_SECRET)) {
                return res.status(403).json({ message: 'Assinatura do webhook inválida.' });
            }

            try {
                const processador = obterProcessador();
                await processador.processarUpdate(req.body);
            } catch (err) {
                console.error(
                    '[Telegram] Erro ao processar update:',
                    sanitizarTokenTelegram(err?.message, cfg.TELEGRAM_BOT_TOKEN)
                );
            }

            // Sempre responde 200 após validar o segredo para evitar retries infinitos do Telegram.
            return res.status(200).json({ ok: true });
        }
    };
}

export default criarTelegramController();
