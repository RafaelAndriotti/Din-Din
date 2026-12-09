import CategoriaModel from '../models/categoriaModel.js';

// Camada Controller de categorias (C do MVC): lê entradas validadas, aciona CategoriaModel
// e devolve status HTTP semânticos. Erros inesperados sobem ao middleware/erros.js (Express 5).
class CategoriasController {
    static async listarCategorias(req, res) {
        const categorias = await CategoriaModel.listarPorUsuario(req.usuarioId, req.validacao.query);
        return res.status(200).json(categorias);
    }

    static async buscarCategoriaPorId(req, res) {
        const categoria = await CategoriaModel.buscarPorId(req.validacao.params.id, req.usuarioId);

        if (!categoria) {
            return res.status(404).json({ message: 'Registro nao encontrado' });
        }

        return res.status(200).json(categoria);
    }

    static async criarCategoria(req, res) {
        const criada = await CategoriaModel.criar(req.usuarioId, req.validacao.body);
        return res.status(201).json(criada);
    }

    static async atualizarCategoria(req, res) {
        const atualizada = await CategoriaModel.atualizar(
            req.validacao.params.id,
            req.usuarioId,
            req.validacao.body
        );

        if (!atualizada) {
            return res.status(404).json({ message: 'Registro nao encontrado' });
        }

        return res.status(200).json(atualizada);
    }

    static async deletarCategoria(req, res) {
        const deletou = await CategoriaModel.deletar(req.validacao.params.id, req.usuarioId);

        if (!deletou) {
            return res.status(404).json({ message: 'Registro nao encontrado.' });
        }

        return res.status(204).end();
    }
}

export default CategoriasController;
