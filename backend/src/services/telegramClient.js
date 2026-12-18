// Cliente HTTP nativo para a Bot API do Telegram (zero dependências externas).
// Usa AbortController para timeouts e sanitiza o token em qualquer erro.

export const COMANDOS_BOT = [
    { command: 'start', description: 'Iniciar bot e ver seu chat_id' },
    { command: 'ajuda', description: 'Listar comandos e exemplos' },
    { command: 'resumo', description: 'Resumo do mês (ou YYYY-MM / geral)' },
    { command: 'ultimos', description: 'Listar últimos lançamentos' },
    { command: 'desfazer', description: 'Remover o último lançamento' },
    { command: 'excluir', description: 'Excluir lançamento por ID' },
    { command: 'exportar', description: 'Exportar CSV da planilha Din-Din' }
];

/**
 * Converte TELEGRAM_ALLOWED_CHAT_ID (lista separada por vírgulas) em array limpo.
 */
export function parsearChatsPermitidos(valorEnv) {
    return String(valorEnv || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
}

export function sanitizarTokenTelegram(mensagem, token) {
    let texto = String(mensagem || 'Erro na API do Telegram');
    if (token) {
        texto = texto.split(String(token)).join('[REDACTED]');
    }
    return texto.replace(/\/bot[^/\s"']+/gi, '/bot[REDACTED]');
}

export function criarClienteTelegram(token, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
    const tokenLimpo = String(token || '').trim();
    if (!tokenLimpo) {
        throw new Error('TELEGRAM_BOT_TOKEN não configurado.');
    }

    const baseUrl = `https://api.telegram.org/bot${tokenLimpo}`;

    async function chamarApi(metodo, { method = 'POST', body, isFormData = false } = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
            const headers = isFormData ? undefined : { 'Content-Type': 'application/json' };
            const payload = isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined;

            const resposta = await fetchImpl(`${baseUrl}/${metodo}`, {
                method,
                headers,
                body: payload,
                signal: controller.signal
            });

            const textoBruto = await resposta.text();
            let dados;
            try {
                dados = textoBruto ? JSON.parse(textoBruto) : null;
            } catch {
                dados = null;
            }

            if (!resposta.ok || !dados?.ok) {
                const detalhe = dados?.description || textoBruto || `HTTP ${resposta.status}`;
                throw new Error(sanitizarTokenTelegram(`Erro Telegram (${metodo}): ${detalhe}`, tokenLimpo));
            }

            return dados.result;
        } catch (err) {
            if (controller.signal.aborted) {
                throw new Error(`Tempo limite excedido (${timeoutMs}ms) ao chamar ${metodo} no Telegram.`);
            }
            throw new Error(sanitizarTokenTelegram(err?.message || `Falha ao chamar ${metodo}`, tokenLimpo));
        } finally {
            clearTimeout(timer);
        }
    }

    return {
        getMe() {
            return chamarApi('getMe', { method: 'GET' });
        },

        setMyCommands(comandos) {
            return chamarApi('setMyCommands', { body: { commands: comandos } });
        },

        setWebhook({ url, secretToken, allowedUpdates = ['message'] }) {
            return chamarApi('setWebhook', {
                body: {
                    url,
                    secret_token: secretToken,
                    allowed_updates: allowedUpdates
                }
            });
        },

        sendMessage(chatId, text) {
            return chamarApi('sendMessage', {
                body: {
                    chat_id: chatId,
                    text
                }
            });
        },

        sendChatAction(chatId, action = 'typing') {
            return chamarApi('sendChatAction', {
                body: {
                    chat_id: chatId,
                    action
                }
            });
        },

        sendDocument(chatId, { filename, content, caption }) {
            const form = new FormData();
            form.append('chat_id', String(chatId));
            form.append('document', new Blob([content], { type: 'text/csv;charset=utf-8' }), filename);
            if (caption) {
                form.append('caption', caption);
            }
            return chamarApi('sendDocument', { body: form, isFormData: true });
        }
    };
}
