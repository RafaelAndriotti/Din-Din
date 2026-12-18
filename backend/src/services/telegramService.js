// Regras de negócio do Bot Telegram integradas diretamente aos Models MVC do Din-Din.
// Política fail-closed: sem TELEGRAM_ALLOWED_CHAT_ID, apenas /start informa o chat_id.

import UsuarioModel from '../models/usuarioModel.js';
import DespesaModel from '../models/despesaModel.js';
import { dataHojeBrasilia, extrairLancamentoDinDin } from './iaService.js';
import { COMANDOS_BOT, criarClienteTelegram, sanitizarTokenTelegram } from './telegramClient.js';

const CABECALHO_CSV = ['Data', 'Tipo', 'Descricao', 'Valor', 'Categoria', 'Forma de Pagamento', 'Parcelas', 'Status'];
const REGEX_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const REGEX_FORMULA = /^[=+\-@\t\r]/;
const LIMITE_UPDATES_DEDUP = 500;

function formatarBRL(valor) {
    const num = Number(valor || 0);
    const abs = Math.abs(num).toFixed(2).replace('.', ',');
    return num < 0 ? `-R$ ${abs}` : `R$ ${abs}`;
}

function rotuloTipo(tipo) {
    return tipo === 'ENTRADA' ? 'Entrada' : 'Saída';
}

function rotuloMetodo(metodo, tipo) {
    if (tipo === 'ENTRADA') return 'Entrada';
    if (metodo === 'CREDITO') return 'Crédito';
    if (metodo === 'DEBITO') return 'Débito';
    if (metodo === 'PIX') return 'PIX';
    return metodo || 'PIX';
}

function rotuloStatus(status, tipo) {
    if (tipo === 'ENTRADA') return status === 'PAGO' ? 'Recebido' : 'A receber';
    return status === 'PAGO' ? 'Pago' : 'Pendente';
}

function escaparCsv(valor, { protegerFormula = true } = {}) {
    let texto = String(valor ?? '');
    if (protegerFormula && (REGEX_FORMULA.test(texto) || REGEX_FORMULA.test(texto.trimStart()))) {
        texto = `'${texto}`;
    }
    if (texto.includes(';') || texto.includes('"') || texto.includes('\n') || texto.includes('\r')) {
        return `"${texto.replace(/"/g, '""')}"`;
    }
    return texto;
}

/**
 * Gera CSV (UTF-8 com BOM, delimitador ';', vírgula decimal) compatível com o importador
 * do próprio Din-Din e protegido contra CSV Formula Injection.
 */
export function gerarConteudoCsvDinDin(lancamentos = []) {
    const linhas = [
        CABECALHO_CSV.join(';'),
        ...lancamentos.map((item) => [
            escaparCsv(item.dataRegistro ?? (item.mes ? `${item.mes}-01` : '')),
            escaparCsv(rotuloTipo(item.tipo)),
            escaparCsv(item.descricao ?? ''),
            escaparCsv(Number(item.valor || 0).toFixed(2).replace('.', ','), { protegerFormula: false }),
            escaparCsv(item.categoria ?? 'Outros'),
            escaparCsv(rotuloMetodo(item.metodoPagamento, item.tipo)),
            escaparCsv(String(item.parcelas ?? 1), { protegerFormula: false }),
            escaparCsv(rotuloStatus(item.status, item.tipo))
        ].join(';'))
    ];
    return '\uFEFF' + linhas.join('\n');
}

function normalizarComando(texto) {
    const partes = texto.trim().split(/\s+/);
    const comando = partes[0].toLowerCase().replace(/@[a-z0-9_]+$/i, '');
    const args = partes.slice(1);
    return { comando, args };
}

function textoAjuda(chatId) {
    return [
        'Bot Din-Din conectado!',
        `Seu chat_id: ${chatId}`,
        '',
        'Envie gastos ou receitas em linguagem natural, por exemplo:',
        '- "gastei 48,50 no mercado no pix"',
        '- "comprei fone de 180 no crédito em 3x"',
        '- "recebi 3500 de salário ontem"',
        '',
        'Comandos:',
        '/resumo — resumo do mês atual',
        '/resumo YYYY-MM — resumo de um mês',
        '/resumo geral — resumo acumulado',
        '/ultimos [N] — últimos lançamentos (padrão 5)',
        '/desfazer — remove o último lançamento',
        '/excluir <id> — remove lançamento pelo ID',
        '/exportar [YYYY-MM] — envia CSV da planilha'
    ].join('\n');
}

export function criarProcessadorTelegram({
    cliente,
    usuarioModel = UsuarioModel,
    despesaModel = DespesaModel,
    extrairFn = extrairLancamentoDinDin,
    allowedChatIds = [],
    userEmail,
    aiConfig = {},
    agoraFn = () => new Date()
}) {
    const permitidos = new Set(allowedChatIds.map((id) => String(id).trim()).filter(Boolean));
    const updatesProcessados = new Set();

    function registrarUpdateVisto(updateId) {
        if (updateId === undefined || updateId === null) return false;
        if (updatesProcessados.has(updateId)) return true;
        updatesProcessados.add(updateId);
        if (updatesProcessados.size > LIMITE_UPDATES_DEDUP) {
            const primeiro = updatesProcessados.values().next().value;
            updatesProcessados.delete(primeiro);
        }
        return false;
    }

    async function resolverUsuario(chatId) {
        if (!userEmail) {
            await cliente.sendMessage(
                chatId,
                'Falta configurar TELEGRAM_USER_EMAIL no servidor (e-mail da sua conta no Din-Din).'
            );
            return null;
        }
        const usuario = await usuarioModel.buscarPorEmail(userEmail);
        if (!usuario) {
            await cliente.sendMessage(
                chatId,
                'Usuário configurado em TELEGRAM_USER_EMAIL não foi encontrado no Din-Din.'
            );
            return null;
        }
        return usuario;
    }

    async function responderResumo(chatId, usuario, args) {
        const parametro = args[0] ? args[0].toLowerCase() : '';
        let mes = null;
        let rotuloPeriodo = 'Geral';

        if (!parametro) {
            mes = dataHojeBrasilia(agoraFn()).slice(0, 7);
            rotuloPeriodo = mes;
        } else if (parametro === 'geral') {
            mes = null;
            rotuloPeriodo = 'Geral';
        } else if (REGEX_MES.test(parametro)) {
            mes = parametro;
            rotuloPeriodo = parametro;
        } else {
            await cliente.sendMessage(chatId, 'Mês inválido. Use /resumo, /resumo geral ou /resumo YYYY-MM.');
            return;
        }

        const r = await despesaModel.resumoPorUsuario(usuario.id, { mes });
        const linhas = [
            `Resumo Din-Din (${rotuloPeriodo}) — ${r.quantidade} lançamento(s)`,
            `Entradas: ${formatarBRL(r.totalEntradas)}`,
            `Saídas:   ${formatarBRL(r.totalSaidas)}`,
            `Saldo:    ${formatarBRL(r.saldo)}`
        ];

        const catsSaida = Object.entries(r.porCategoria || {});
        if (catsSaida.length > 0) {
            linhas.push('', 'Saídas por categoria:');
            for (const [cat, val] of catsSaida) {
                linhas.push(`- ${cat}: ${formatarBRL(val)}`);
            }
        }

        const catsEntrada = Object.entries(r.porCategoriaEntrada || {});
        if (catsEntrada.length > 0) {
            linhas.push('', 'Entradas por categoria:');
            for (const [cat, val] of catsEntrada) {
                linhas.push(`- ${cat}: ${formatarBRL(val)}`);
            }
        }

        await cliente.sendMessage(chatId, linhas.join('\n'));
    }

    async function responderUltimos(chatId, usuario, args) {
        let limite = 5;
        if (args[0] !== undefined) {
            const parsed = Number.parseInt(args[0], 10);
            if (!Number.isFinite(parsed) || parsed < 1) {
                await cliente.sendMessage(chatId, 'Informe um número positivo. Ex.: /ultimos 10');
                return;
            }
            limite = Math.min(20, parsed);
        }

        const lista = await despesaModel.listarUltimas(usuario.id, limite);
        if (lista.length === 0) {
            await cliente.sendMessage(chatId, 'Nenhum lançamento encontrado na sua conta do Din-Din.');
            return;
        }

        const linhas = [`Últimos ${lista.length} lançamento(s):`, ''];
        for (const item of lista) {
            const parcelaInfo = item.parcelaAtual ? ` (${item.parcelaAtual}/${item.parcelas})` : '';
            const sinal = item.tipo === 'ENTRADA' ? '+' : '-';
            linhas.push(
                `#${item.id} | ${item.dataRegistro ?? item.mes} | ${sinal}${formatarBRL(item.valor)} | ${item.descricao}${parcelaInfo} (${rotuloStatus(item.status, item.tipo)})`
            );
        }
        await cliente.sendMessage(chatId, linhas.join('\n'));
    }

    async function responderDesfazer(chatId, usuario) {
        const removido = await despesaModel.deletarUltima(usuario.id);
        if (!removido) {
            await cliente.sendMessage(chatId, 'Não há lançamentos para desfazer.');
            return;
        }
        const avisoParcelas = removido.compraId ? ` (e demais parcelas da compra)` : '';
        await cliente.sendMessage(
            chatId,
            `Removido do Din-Din: #${removido.id} — ${removido.descricao} (${formatarBRL(removido.valor)})${avisoParcelas}.`
        );
    }

    async function responderExcluir(chatId, usuario, args) {
        const bruto = args[0];
        if (!bruto || !/^\d+$/.test(bruto)) {
            await cliente.sendMessage(chatId, 'Use /excluir <id> com o número mostrado em /ultimos.');
            return;
        }
        const id = Number(bruto);
        const existente = await despesaModel.buscarPorId(id, usuario.id);
        if (!existente) {
            await cliente.sendMessage(chatId, `Lançamento #${id} não encontrado na sua conta.`);
            return;
        }
        await despesaModel.deletar(id, usuario.id);
        const avisoParcelas = existente.compraId ? ' (todas as parcelas removidas)' : '';
        await cliente.sendMessage(
            chatId,
            `Excluído do Din-Din: #${existente.id} — ${existente.descricao} (${formatarBRL(existente.valor)})${avisoParcelas}.`
        );
    }

    async function responderExportar(chatId, usuario, args) {
        const parametro = args[0] ? args[0].toLowerCase() : '';
        let mes = null;
        if (parametro && parametro !== 'geral') {
            if (!REGEX_MES.test(parametro)) {
                await cliente.sendMessage(chatId, 'Mês inválido. Use /exportar ou /exportar YYYY-MM.');
                return;
            }
            mes = parametro;
        }

        const lista = await despesaModel.listarPorUsuario(usuario.id, { pagina: 1, limite: 500, mes });
        if (lista.length === 0) {
            await cliente.sendMessage(chatId, 'Nenhum lançamento encontrado para exportar.');
            return;
        }

        const conteudo = gerarConteudoCsvDinDin(lista);
        const nomeArquivo = mes ? `din-din-${mes}.csv` : 'din-din-export.csv';
        await cliente.sendDocument(chatId, {
            filename: nomeArquivo,
            content: conteudo,
            caption: `Planilha Din-Din (${lista.length} lançamento(s))`
        });
    }

    async function processarUpdate(update) {
        if (!update || typeof update !== 'object') return;
        if (registrarUpdateVisto(update.update_id)) return;

        const msg = update.message;
        if (!msg?.chat?.id) return;

        const chatId = String(msg.chat.id);
        const textoBruto = typeof msg.text === 'string' ? msg.text.trim() : '';

        // Política fail-closed quando TELEGRAM_ALLOWED_CHAT_ID ainda não está definido.
        if (permitidos.size === 0) {
            if (textoBruto) {
                const { comando } = normalizarComando(textoBruto);
                if (comando === '/start') {
                    await cliente.sendMessage(
                        chatId,
                        `Olá! Seu chat_id é ${chatId}.\nConfigure TELEGRAM_ALLOWED_CHAT_ID=${chatId} no Render/servidor para liberar o uso.`
                    );
                    return;
                }
            }
            await cliente.sendMessage(
                chatId,
                `Bot em modo de configuração (bloqueado).\nConfigure TELEGRAM_ALLOWED_CHAT_ID=${chatId} no servidor para liberar registros no Din-Din.`
            );
            return;
        }

        if (!permitidos.has(chatId)) {
            console.warn(`Chat não autorizado ignorado: ${chatId}`);
            return;
        }

        if (!textoBruto) {
            await cliente.sendMessage(chatId, 'Por enquanto aceito apenas mensagens de texto (ex.: "gastei 30 no almoço no pix").');
            return;
        }

        const { comando, args } = normalizarComando(textoBruto);

        if (comando === '/start' || comando === '/ajuda' || comando === '/help') {
            await cliente.sendMessage(chatId, textoAjuda(chatId));
            return;
        }

        const usuario = await resolverUsuario(chatId);
        if (!usuario) return;

        if (comando === '/resumo') {
            await responderResumo(chatId, usuario, args);
            return;
        }
        if (comando === '/ultimos') {
            await responderUltimos(chatId, usuario, args);
            return;
        }
        if (comando === '/desfazer') {
            await responderDesfazer(chatId, usuario);
            return;
        }
        if (comando === '/excluir') {
            await responderExcluir(chatId, usuario, args);
            return;
        }
        if (comando === '/exportar') {
            await responderExportar(chatId, usuario, args);
            return;
        }

        try {
            await cliente.sendChatAction(chatId, 'typing');
        } catch {
            // Não impede o lançamento se o indicador de digitação falhar.
        }

        try {
            const payload = await extrairFn(textoBruto, { ...aiConfig, agora: agoraFn() });
            const criado = await despesaModel.criar(usuario.id, payload);
            const parcelasInfo = payload.parcelas > 1 ? ` (${payload.parcelas}x)` : '';
            const linhas = [
                `Salvo no Din-Din! (#${criado.id})`,
                `${rotuloTipo(criado.tipo)}: ${criado.descricao} — ${formatarBRL(payload.valor)}${parcelasInfo}`,
                `Categoria: ${criado.categoria}`,
                `Pagamento: ${rotuloMetodo(criado.metodoPagamento, criado.tipo)} (${rotuloStatus(criado.status, criado.tipo)})`,
                `Data: ${criado.dataRegistro ?? criado.mes}`,
                '',
                'Errou algo? Envie /desfazer'
            ];
            await cliente.sendMessage(chatId, linhas.join('\n'));
        } catch (err) {
            await cliente.sendMessage(chatId, `Não consegui registrar: ${err.message}`);
        }
    }

    return { processarUpdate };
}

/**
 * Registra automaticamente o webhook no Telegram quando a API sobe em produção (ex.: Render)
 * com TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET e URL pública configurados.
 */
export async function configurarWebhookTelegramNoBoot(cfg, { criarCliente = criarClienteTelegram } = {}) {
    if (!cfg?.TELEGRAM_BOT_TOKEN) return { configurado: false, motivo: 'sem_token' };
    if (!cfg.TELEGRAM_WEBHOOK_SECRET) {
        console.warn('[Telegram] TELEGRAM_WEBHOOK_SECRET ausente — webhook não registrado automaticamente.');
        return { configurado: false, motivo: 'sem_secret' };
    }

    const baseUrl = (cfg.TELEGRAM_WEBHOOK_URL || cfg.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
    if (!baseUrl) {
        console.warn('[Telegram] RENDER_EXTERNAL_URL/TELEGRAM_WEBHOOK_URL ausente — configure o webhook manualmente se quiser usar o bot.');
        return { configurado: false, motivo: 'sem_url' };
    }

    const webhookUrl = `${baseUrl}/telegram/webhook`;
    try {
        const cliente = criarCliente(cfg.TELEGRAM_BOT_TOKEN);
        await cliente.setWebhook({
            url: webhookUrl,
            secretToken: cfg.TELEGRAM_WEBHOOK_SECRET
        });
        await cliente.setMyCommands(COMANDOS_BOT);
        console.log(`[Telegram] Webhook registrado com sucesso em ${webhookUrl}`);
        return { configurado: true, url: webhookUrl };
    } catch (err) {
        console.error('[Telegram] Falha ao registrar webhook:', sanitizarTokenTelegram(err?.message, cfg.TELEGRAM_BOT_TOKEN));
        return { configurado: false, motivo: 'erro' };
    }
}
