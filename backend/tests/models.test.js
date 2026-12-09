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
