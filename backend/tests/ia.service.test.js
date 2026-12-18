import { describe, it, expect } from 'vitest';
import { dataHojeBrasilia, extrairLancamentoDinDin } from '../src/services/iaService.js';

describe('iaService - extração alinhada ao contrato Din-Din', () => {
    const agoraFixo = new Date('2026-12-18T02:30:00Z'); // 23:30 de 17/12 em Brasília

    it('calcula data atual no fuso de Brasília (America/Sao_Paulo)', () => {
        expect(dataHojeBrasilia(agoraFixo)).toBe('2026-12-17');
    });

    it('modo offline extrai saída parcelada no crédito com milhar/vírgula sem confundir 3x com valor', async () => {
        const res = await extrairLancamentoDinDin('comprei monitor R$ 1.250,50 no crédito em 3x', {
            provider: 'offline',
            agora: agoraFixo
        });

        expect(res).toEqual({
            tipo: 'SAIDA',
            descricao: 'comprei monitor R$ 1.250,50 no crédito em 3x',
            valor: 1250.5,
            categoria: 'Compras',
            metodoPagamento: 'CREDITO',
            parcelas: 3,
            status: 'PENDENTE',
            dataRegistro: '2026-12-17',
            mes: '2026-12'
        });
    });

    it('modo offline extrai entrada (salário/freela) com metodoPagamento null e parcelas 1', async () => {
        const res = await extrairLancamentoDinDin('recebi 3500 de salário ontem', {
            provider: 'offline',
            agora: agoraFixo
        });

        expect(res.tipo).toBe('ENTRADA');
        expect(res.valor).toBe(3500);
        expect(res.categoria).toBe('Salário');
        expect(res.metodoPagamento).toBeNull();
        expect(res.parcelas).toBe(1);
        expect(res.status).toBe('PAGO');
        expect(res.dataRegistro).toBe('2026-12-16');
        expect(res.mes).toBe('2026-12');
    });

    it('Gemini mockado envia chave no header x-goog-api-key (nunca na URL) e aceita bloco markdown', async () => {
        const chave = 'CHAVE_SECRETA_GEMINI_123';
        let chamada;
        const fetchMock = async (url, opcoes) => {
            chamada = { url, opcoes };
            return new Response(JSON.stringify({
                candidates: [{
                    content: {
                        parts: [{
                            text: '```json\n{"tipo":"SAIDA","dataRegistro":"2026-12-18","descricao":"Almoço","valor":35.9,"categoria":"Alimentação","metodoPagamento":"PIX","parcelas":1,"status":"PAGO"}\n```'
                        }]
                    }
                }]
            }), { status: 200 });
        };

        const res = await extrairLancamentoDinDin('gastei 35,90 no almoço no pix', {
            provider: 'gemini',
            apiKey: chave,
            model: 'gemini-3.5-flash-lite',
            fetchImpl: fetchMock,
            agora: agoraFixo
        });

        expect(chamada.url).not.toContain(chave);
        expect(chamada.url).not.toContain('key=');
        expect(chamada.opcoes.headers['x-goog-api-key']).toBe(chave);
        expect(res).toMatchObject({
            tipo: 'SAIDA',
            descricao: 'Almoço',
            valor: 35.9,
            categoria: 'Alimentação',
            metodoPagamento: 'PIX',
            parcelas: 1,
            status: 'PAGO',
            dataRegistro: '2026-12-18',
            mes: '2026-12'
        });
    });

    it('sanitiza chaves de API em erros HTTP do Gemini e OpenRouter', async () => {
        const chaveGemini = 'SUPER_SECRET_GEMINI_KEY';
        await expect(extrairLancamentoDinDin('café 10', {
            provider: 'gemini',
            apiKey: chaveGemini,
            fetchImpl: async () => new Response(`bad key ${chaveGemini}`, { status: 403 })
        })).rejects.toSatisfy((err) => !err.message.includes(chaveGemini) && err.message.includes('[REDACTED]'));

        const chaveOr = 'SUPER_SECRET_OR_KEY';
        await expect(extrairLancamentoDinDin('café 10', {
            provider: 'openrouter',
            apiKey: chaveOr,
            fetchImpl: async () => new Response(`Bearer ${chaveOr}`, { status: 401 })
        })).rejects.toSatisfy((err) => !err.message.includes(chaveOr) && err.message.includes('[REDACTED]'));
    });

    it('rejeita lançamentos acima do limite do Din-Din (R$ 10.000,00)', async () => {
        await expect(extrairLancamentoDinDin('comprei carro de 50000 no pix', {
            provider: 'offline',
            agora: agoraFixo
        })).rejects.toThrow(/Lançamento inválido para o Din-Din/);
    });
});
