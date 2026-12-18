import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import UsuarioModel from '../src/models/usuarioModel.js';
import DespesaModel, { dividirEmParcelas } from '../src/models/despesaModel.js';
import CategoriaModel from '../src/models/categoriaModel.js';
import DespesasController from '../src/controllers/despesasController.js';
import { criarApp } from '../src/app.js';
import { emitirToken } from '../src/auth/token.js';
import pool from '../src/db/db.js';

vi.mock('../src/db/db.js', () => ({
    default: { query: vi.fn(), on: vi.fn() }
}));

const DONO = 11;

describe('dividirEmParcelas (regra financeira de centavos inteiros)', () => {
    it.each([
        [100, 1, ['100.00']],
        [100, 3, ['33.34', '33.33', '33.33']],
        [19.99, 3, ['6.67', '6.66', '6.66']],
        [1.15, 2, ['0.58', '0.57']],
        [0.48, 48, Array(48).fill('0.01')]
    ])('divide R$ %s em %sx sem perder nem inventar centavos', (valor, parcelas, esperado) => {
        const resultado = dividirEmParcelas(valor, parcelas);
        expect(resultado).toEqual(esperado);

        const somaCentavos = resultado.reduce((acc, p) => acc + Math.round(Number(p) * 100), 0);
        expect(somaCentavos).toBe(Math.round(valor * 100));
    });
});

describe('Camada Model (MVC) - UsuarioModel, DespesaModel e CategoriaModel', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('UsuarioModel.criar retorna null quando o e-mail já existe (ON CONFLICT DO NOTHING)', async () => {
        pool.query.mockResolvedValueOnce({ rows: [] });
        await expect(UsuarioModel.criar({ email: 'ana@exemplo.com', senhaHash: 'scrypt$...' })).resolves.toBeNull();
    });

    it('UsuarioModel.buscarPorEmail retorna o usuário ou null', async () => {
        pool.query.mockResolvedValueOnce({ rows: [{ id: 1, email: 'ana@exemplo.com', senha_hash: 'h' }] });
        await expect(UsuarioModel.buscarPorEmail('ana@exemplo.com')).resolves.toEqual({
            id: 1,
            email: 'ana@exemplo.com',
            senha_hash: 'h'
        });

        pool.query.mockResolvedValueOnce({ rows: [] });
        await expect(UsuarioModel.buscarPorEmail('ninguem@exemplo.com')).resolves.toBeNull();
    });

    it('DespesaModel.atualizar impede transformar lançamento avulso em parcelado sem dividir linhas', async () => {
        pool.query.mockResolvedValueOnce({ rows: [{ id: 5, parcelas: 1 }] });

        const res = await DespesaModel.atualizar(5, DONO, {
            tipo: 'SAIDA',
            descricao: 'Notebook',
            valor: 3000,
            categoria: 'Tecnologia',
            metodoPagamento: 'CREDITO',
            parcelas: 3,
            status: 'PENDENTE',
            mes: '2026-12'
        });

        expect(res).toEqual({ id: 5, parcelas: 1 });
        expect(pool.query.mock.calls[0][0]).toContain('CASE WHEN compra_id IS NULL THEN LEAST($5::int, 1) ELSE parcelas END');
        expect(pool.query.mock.calls[0][1].slice(-2)).toEqual([5, DONO]);
    });

    it('DespesaModel.buscarPorId e deletar devolvem null / false quando o registro não pertence ao dono', async () => {
        pool.query.mockResolvedValueOnce({ rows: [] });
        await expect(DespesaModel.buscarPorId(99, DONO)).resolves.toBeNull();

        pool.query.mockResolvedValueOnce({ rowCount: 0 });
        await expect(DespesaModel.deletar(99, DONO)).resolves.toBe(false);
    });

    it('DespesaModel.listarUltimas filtra por usuario_id e respeita limite', async () => {
        pool.query.mockResolvedValueOnce({ rows: [{ id: 12, descricao: 'Café' }] });
        const lista = await DespesaModel.listarUltimas(DONO, 3);

        expect(lista).toEqual([{ id: 12, descricao: 'Café' }]);
        expect(pool.query.mock.calls[0][1]).toEqual([DONO, 3]);
    });

    it('DespesaModel.resumoPorUsuario soma em centavos inteiros sem erro de ponto flutuante', async () => {
        pool.query.mockResolvedValueOnce({
            rows: [
                { tipo: 'ENTRADA', categoria: 'Salário', valor: '0.30' },
                { tipo: 'SAIDA', categoria: 'Alimentação', valor: '0.10' },
                { tipo: 'SAIDA', categoria: 'Mercado', valor: '0.20' }
            ]
        });

        const resumo = await DespesaModel.resumoPorUsuario(DONO, { mes: '2026-12' });
        expect(resumo).toEqual({
            quantidade: 3,
            totalEntradas: 0.3,
            totalSaidas: 0.3,
            saldo: 0,
            porCategoria: { Alimentação: 0.1, Mercado: 0.2 },
            porCategoriaEntrada: { Salário: 0.3 }
        });
        expect(pool.query.mock.calls[0][1]).toEqual([DONO, '2026-12']);
    });

    it('DespesaModel.deletarUltima remove o registro mais recente do dono ou retorna null', async () => {
        pool.query.mockResolvedValueOnce({ rows: [] });
        await expect(DespesaModel.deletarUltima(DONO)).resolves.toBeNull();

        pool.query
            .mockResolvedValueOnce({ rows: [{ id: 25, descricao: 'Uber', valor: '22.00' }] })
            .mockResolvedValueOnce({ rowCount: 1 });
        const removido = await DespesaModel.deletarUltima(DONO);
        expect(removido).toEqual({ id: 25, descricao: 'Uber', valor: '22.00' });
        expect(pool.query.mock.calls[2][1]).toEqual([25, DONO]);
    });

    it('CategoriaModel.atualizar e deletar devolvem null / false quando não encontra', async () => {
        pool.query.mockResolvedValueOnce({ rows: [] });
        await expect(CategoriaModel.atualizar(42, DONO, {
            nome: 'Saúde',
            ativo: true,
            descricao: '',
            cor: '#10B981',
            limiteMensal: 300,
            tipoCusto: 'FIXO',
            icone: 'tag'
        })).resolves.toBeNull();

        pool.query.mockResolvedValueOnce({ rowCount: 0 });
        await expect(CategoriaModel.deletar(42, DONO)).resolves.toBe(false);
    });
});

describe('DespesasController - Testes Unitários (C do MVC)', () => {
    let req;
    let res;

    beforeEach(() => {
        vi.clearAllMocks();
        req = {
            usuarioId: DONO,
            validacao: {
                params: { id: 10 },
                query: { pagina: 1, limite: 50, mes: '2026-12' },
                body: {
                    tipo: 'SAIDA',
                    descricao: 'Aluguel',
                    valor: 1500,
                    categoria: 'Moradia',
                    metodoPagamento: 'PIX',
                    parcelas: 1,
                    status: 'PAGO',
                    mes: '2026-12'
                }
            }
        };
        res = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis(),
            end: vi.fn().mockReturnThis()
        };
    });

    it('listarDespesasPorId responde 404 quando Model retorna null e 200 quando encontra', async () => {
        pool.query.mockResolvedValueOnce({ rows: [] });
        await DespesasController.listarDespesasPorId(req, res);
        expect(res.status).toHaveBeenCalledWith(404);

        pool.query.mockResolvedValueOnce({ rows: [{ id: 10, descricao: 'Aluguel' }] });
        await DespesasController.listarDespesasPorId(req, res);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({ id: 10, descricao: 'Aluguel' });
    });

    it('deletarDespesa responde 404 quando não existe e 204 quando exclui', async () => {
        pool.query.mockResolvedValueOnce({ rowCount: 0 });
        await DespesasController.deletarDespesa(req, res);
        expect(res.status).toHaveBeenCalledWith(404);

        pool.query.mockResolvedValueOnce({ rowCount: 1 });
        await DespesasController.deletarDespesa(req, res);
        expect(res.status).toHaveBeenCalledWith(204);
        expect(res.end).toHaveBeenCalled();
    });
});

describe('Hardening HTTP adicional (payload excessivo e Bearer case-insensitive)', () => {
    it('rejeita JSON maior que 16kb com status 413 e mensagem limpa', async () => {
        const app = criarApp();
        const auth = { Authorization: `Bearer ${emitirToken(DONO)}` };

        const response = await request(app)
            .post('/despesas')
            .set(auth)
            .send({ descricao: 'x'.repeat(20_000) });

        expect(response.status).toBe(413);
        expect(response.body).toEqual({ message: 'Requisição inválida.' });
    });

    it('aceita esquema bearer minúsculo conforme RFC 9110 e rejeita token gigante', async () => {
        const app = criarApp();
        pool.query.mockResolvedValueOnce({ rows: [] });

        const ok = await request(app)
            .get('/despesas')
            .set('Authorization', `bearer ${emitirToken(DONO)}`);
        expect(ok.status).toBe(200);

        const gigante = await request(app)
            .get('/despesas')
            .set('Authorization', `Bearer ${'a'.repeat(2000)}`);
        expect(gigante.status).toBe(401);
    });
});

describe('Data de registro (dataRegistro) e importação em lote (POST /despesas/importar)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('POST /despesas grava data_registro quando enviada e rejeita data inexistente no calendário', async () => {
        const app = criarApp();
        const auth = { Authorization: `Bearer ${emitirToken(DONO)}` };

        const invalida = await request(app).post('/despesas').set(auth).send({
            descricao: 'Café',
            categoria: 'Alimentação',
            valor: 12.5,
            metodoPagamento: 'PIX',
            status: 'PAGO',
            dataRegistro: '2026-02-29'
        });
        expect(invalida.status).toBe(400);
        expect(pool.query).not.toHaveBeenCalled();

        pool.query.mockResolvedValueOnce({ rows: [{ id: 1, dataRegistro: '2026-12-09' }] });
        const valida = await request(app).post('/despesas').set(auth).send({
            descricao: 'Café',
            categoria: 'Alimentação',
            valor: 12.5,
            metodoPagamento: 'PIX',
            status: 'PAGO',
            dataRegistro: '2026-12-09'
        });
        expect(valida.status).toBe(201);
        expect(pool.query.mock.calls[0][1].at(-1)).toBe('2026-12-09');
    });

    it('POST /despesas/importar insere múltiplos lançamentos (incluindo parcelados) em uma única query atômica', async () => {
        const app = criarApp();
        const auth = { Authorization: `Bearer ${emitirToken(DONO)}` };

        pool.query.mockResolvedValueOnce({
            rows: [
                { id: 1, descricao: 'Salário', valor: '5000.00', tipo: 'ENTRADA', dataRegistro: '2026-11-05' },
                { id: 2, descricao: 'Monitor', valor: '500.00', parcelaAtual: 1, parcelas: 2, dataRegistro: '2026-11-10' },
                { id: 3, descricao: 'Monitor', valor: '500.00', parcelaAtual: 2, parcelas: 2, dataRegistro: '2026-11-10' }
            ]
        });

        const res = await request(app).post('/despesas/importar').set(auth).send({
            lancamentos: [
                {
                    tipo: 'ENTRADA',
                    descricao: 'Salário',
                    valor: 5000,
                    categoria: 'Salário',
                    status: 'PAGO',
                    dataRegistro: '2026-11-05',
                    mes: '2026-11'
                },
                {
                    tipo: 'SAIDA',
                    descricao: 'Monitor',
                    valor: 1000,
                    categoria: 'Tecnologia',
                    metodoPagamento: 'CREDITO',
                    parcelas: 2,
                    status: 'PENDENTE',
                    dataRegistro: '2026-11-10',
                    mes: '2026-11'
                }
            ]
        });

        expect(res.status).toBe(201);
        expect(res.body.importados).toBe(3);
        expect(pool.query).toHaveBeenCalledTimes(1);
        const [, params] = pool.query.mock.calls[0];
        expect(params[0]).toEqual(['Salário', 'Monitor', 'Monitor']);
        expect(params[1]).toEqual(['5000.00', '500.00', '500.00']);
        expect(params[8]).toEqual(['2026-11-01', '2026-11-01', '2026-12-01']);
        expect(params[11]).toBe(DONO);
    });
});
