import { describe, it, expect, vi } from 'vitest';
import {
    configurarWebhookTelegramNoBoot,
    criarProcessadorTelegram,
    gerarConteudoCsvDinDin
} from '../src/services/telegramService.js';

function criarMockCliente() {
    return {
        mensagens: [],
        documentos: [],
        acoes: [],
        async sendMessage(chatId, text) {
            this.mensagens.push({ chatId, text });
        },
        async sendDocument(chatId, doc) {
            this.documentos.push({ chatId, ...doc });
        },
        async sendChatAction(chatId, action) {
            this.acoes.push({ chatId, action });
        }
    };
}

describe('telegramService - integração MVC com Din-Din', () => {
    it('gerarConteudoCsvDinDin gera BOM UTF-8, cabeçalho Din-Din e protege contra CSV Formula Injection', () => {
        const csv = gerarConteudoCsvDinDin([{
            dataRegistro: '2026-12-18',
            tipo: 'SAIDA',
            descricao: '=SUM(A1:A2);teste',
            valor: 48.5,
            categoria: 'Mercado',
            metodoPagamento: 'CREDITO',
            parcelas: 3,
            status: 'PENDENTE'
        }]);

        expect(csv.startsWith('\uFEFFData;Tipo;Descricao;Valor;Categoria;Forma de Pagamento;Parcelas;Status\n')).toBe(true);
        expect(csv).toContain(`2026-12-18;Saída;"'=SUM(A1:A2);teste";48,50;Mercado;Crédito;3;Pendente`);
    });

    it('política fail-closed sem allowedChatIds libera apenas /start para mostrar chat_id', async () => {
        const cliente = criarMockCliente();
        const extrairFn = vi.fn();
        const despesaModel = { criar: vi.fn() };
        const proc = criarProcessadorTelegram({
            cliente,
            despesaModel,
            extrairFn,
            allowedChatIds: [],
            userEmail: 'rafa@exemplo.com'
        });

        await proc.processarUpdate({ update_id: 1, message: { chat: { id: 555 }, text: '/start' } });
        expect(cliente.mensagens[0].text).toContain('555');
        expect(cliente.mensagens[0].text).toContain('TELEGRAM_ALLOWED_CHAT_ID=555');

        await proc.processarUpdate({ update_id: 2, message: { chat: { id: 555 }, text: 'gastei 50 no pix' } });
        expect(extrairFn).not.toHaveBeenCalled();
        expect(despesaModel.criar).not.toHaveBeenCalled();
    });

    it('ignora silenciosamente chat_id não autorizado', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const cliente = criarMockCliente();
        const usuarioModel = { buscarPorEmail: vi.fn() };
        const proc = criarProcessadorTelegram({
            cliente,
            usuarioModel,
            allowedChatIds: ['111'],
            userEmail: 'rafa@exemplo.com'
        });

        await proc.processarUpdate({ update_id: 1, message: { chat: { id: 999 }, text: 'gastei 10' } });
        expect(cliente.mensagens).toHaveLength(0);
        expect(usuarioModel.buscarPorEmail).not.toHaveBeenCalled();
        warn.mockRestore();
    });

    it('fluxo autorizado: cria lançamento, deduplica update_id, resume, lista, desfaz, exclui e exporta CSV', async () => {
        const cliente = criarMockCliente();
        const usuarioModel = {
            buscarPorEmail: vi.fn().mockResolvedValue({ id: 7, email: 'rafa@exemplo.com' })
        };
        const despesaModel = {
            criar: vi.fn().mockResolvedValue({
                id: 42,
                tipo: 'SAIDA',
                descricao: 'Almoço',
                valor: '35.00',
                categoria: 'Alimentação',
                metodoPagamento: 'PIX',
                parcelas: 1,
                status: 'PAGO',
                dataRegistro: '2026-12-18',
                mes: '2026-12'
            }),
            resumoPorUsuario: vi.fn().mockResolvedValue({
                quantidade: 1,
                totalEntradas: 0,
                totalSaidas: 35,
                saldo: -35,
                porCategoria: { Alimentação: 35 },
                porCategoriaEntrada: {}
            }),
            listarUltimas: vi.fn().mockResolvedValue([{
                id: 42,
                tipo: 'SAIDA',
                descricao: 'Almoço',
                valor: '35.00',
                status: 'PAGO',
                dataRegistro: '2026-12-18'
            }]),
            deletarUltima: vi.fn().mockResolvedValue({
                id: 42,
                descricao: 'Almoço',
                valor: '35.00'
            }),
            buscarPorId: vi.fn().mockResolvedValue({
                id: 42,
                descricao: 'Almoço',
                valor: '35.00'
            }),
            deletar: vi.fn().mockResolvedValue(true),
            listarPorUsuario: vi.fn().mockResolvedValue([{
                dataRegistro: '2026-12-18',
                tipo: 'SAIDA',
                descricao: 'Almoço',
                valor: '35.00',
                categoria: 'Alimentação',
                metodoPagamento: 'PIX',
                parcelas: 1,
                status: 'PAGO'
            }])
        };

        const proc = criarProcessadorTelegram({
            cliente,
            usuarioModel,
            despesaModel,
            allowedChatIds: ['111'],
            userEmail: 'rafa@exemplo.com',
            aiConfig: { provider: 'offline' },
            agoraFn: () => new Date('2026-12-18T15:00:00Z')
        });

        // Texto livre + deduplicação do mesmo update_id
        await proc.processarUpdate({ update_id: 10, message: { chat: { id: 111 }, text: 'gastei 35 no almoço no pix' } });
        await proc.processarUpdate({ update_id: 10, message: { chat: { id: 111 }, text: 'gastei 35 no almoço no pix' } });
        expect(despesaModel.criar).toHaveBeenCalledTimes(1);
        expect(cliente.acoes).toEqual([{ chatId: '111', action: 'typing' }]);
        expect(cliente.mensagens[0].text).toContain('Salvo no Din-Din! (#42)');

        await proc.processarUpdate({ update_id: 11, message: { chat: { id: 111 }, text: '/resumo@MeuBot' } });
        expect(despesaModel.resumoPorUsuario).toHaveBeenCalledWith(7, { mes: '2026-12' });
        expect(cliente.mensagens.at(-1).text).toContain('Saídas:   R$ 35,00');

        await proc.processarUpdate({ update_id: 12, message: { chat: { id: 111 }, text: '/ultimos 3' } });
        expect(despesaModel.listarUltimas).toHaveBeenCalledWith(7, 3);
        expect(cliente.mensagens.at(-1).text).toContain('#42');

        await proc.processarUpdate({ update_id: 13, message: { chat: { id: 111 }, text: '/exportar 2026-12' } });
        expect(cliente.documentos[0].filename).toBe('din-din-2026-12.csv');
        expect(cliente.documentos[0].content).toContain('\uFEFFData;Tipo;Descricao');

        await proc.processarUpdate({ update_id: 14, message: { chat: { id: 111 }, text: '/desfazer' } });
        expect(despesaModel.deletarUltima).toHaveBeenCalledWith(7);
        expect(cliente.mensagens.at(-1).text).toContain('Removido do Din-Din: #42');

        await proc.processarUpdate({ update_id: 15, message: { chat: { id: 111 }, text: '/excluir 42' } });
        expect(despesaModel.deletar).toHaveBeenCalledWith(42, 7);
        expect(cliente.mensagens.at(-1).text).toContain('Excluído do Din-Din: #42');
    });

    it('configurarWebhookTelegramNoBoot registra setWebhook e setMyCommands com URL pública', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const fakeCliente = {
            setWebhook: vi.fn().mockResolvedValue(true),
            setMyCommands: vi.fn().mockResolvedValue(true)
        };

        const res = await configurarWebhookTelegramNoBoot(
            {
                TELEGRAM_BOT_TOKEN: '123:abc',
                TELEGRAM_WEBHOOK_SECRET: 'segredo_webhook_123456',
                RENDER_EXTERNAL_URL: 'https://din-din.onrender.com/'
            },
            { criarCliente: () => fakeCliente }
        );

        expect(res).toEqual({ configurado: true, url: 'https://din-din.onrender.com/telegram/webhook' });
        expect(fakeCliente.setWebhook).toHaveBeenCalledWith({
            url: 'https://din-din.onrender.com/telegram/webhook',
            secretToken: 'segredo_webhook_123456'
        });
        expect(fakeCliente.setMyCommands).toHaveBeenCalledTimes(1);
        log.mockRestore();
    });
});
