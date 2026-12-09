import DespesaModel, { dividirEmParcelas } from '../models/despesaModel.js';

export { dividirEmParcelas };

// Camada Controller de despesas (C do MVC): lê entradas validadas, aciona DespesaModel
// e devolve status HTTP semânticos. Erros inesperados sobem ao middleware/erros.js (Express 5).
class DespesasController {
    static async listarDespesas(req, res) {
        const despesas = await DespesaModel.listarPorUsuario(req.usuarioId, req.validacao.query);
        return res.status(200).json(despesas);
    }

    static async criarDespesa(req, res) {
        const criada = await DespesaModel.criar(req.usuarioId, req.validacao.body);
        return res.status(201).json(criada);
    }

    static async importarDespesas(req, res) {
        const criadas = await DespesaModel.importarEmLote(req.usuarioId, req.validacao.body.lancamentos);
        return res.status(201).json({ importados: criadas.length, lancamentos: criadas });
    }

    static async listarDespesasPorId(req, res) {
        const despesa = await DespesaModel.buscarPorId(req.validacao.params.id, req.usuarioId);

        if (!despesa) {
            return res.status(404).json({ message: 'Despesa nao encontrada' });
        }

        return res.status(200).json(despesa);
    }

    static async atualizarDespesa(req, res) {
        const atualizada = await DespesaModel.atualizar(
            req.validacao.params.id,
            req.usuarioId,
            req.validacao.body
        );

        if (!atualizada) {
            return res.status(404).json({ message: 'Despesa nao encontrada' });
        }

        return res.status(200).json(atualizada);
    }

    static async deletarDespesa(req, res) {
        const deletou = await DespesaModel.deletar(req.validacao.params.id, req.usuarioId);

        if (!deletou) {
            return res.status(404).json({ message: 'Despesa nao encontrada.' });
        }

        return res.status(204).end();
    }
}

export default DespesasController;
