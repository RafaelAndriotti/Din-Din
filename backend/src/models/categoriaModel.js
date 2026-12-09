import pool from '../db/db.js';

// Projeção padrão devolvida pela API em camelCase.
const COLUNAS = `id, nome, descricao, cor, icone, limite_mensal AS "limiteMensal", tipo_custo AS "tipoCusto", ativo`;

// Camada Model de categorias (M do MVC).
// Toda query filtra obrigatoriamente por usuario_id (anti-IDOR: F03, F06, F10-F12).
class CategoriaModel {
    static async listarPorUsuario(usuarioId, { pagina, limite }) {
        const { rows } = await pool.query(
            `SELECT ${COLUNAS} FROM categorias
            WHERE usuario_id = $1
            ORDER BY id
            LIMIT $2 OFFSET $3`,
            [usuarioId, limite, (pagina - 1) * limite]
        );
        return rows;
    }

    static async buscarPorId(id, usuarioId) {
        const { rows } = await pool.query(
            `SELECT ${COLUNAS} FROM categorias WHERE id = $1 AND usuario_id = $2`,
            [id, usuarioId]
        );
        return rows[0] ?? null;
    }

    static async criar(usuarioId, { nome, ativo, descricao, cor, limiteMensal, tipoCusto, icone }) {
        const { rows } = await pool.query(
            `INSERT INTO categorias (nome, ativo, descricao, cor, limite_mensal, tipo_custo, icone, usuario_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUNAS}`,
            [nome, ativo, descricao, cor, limiteMensal, tipoCusto, icone, usuarioId]
        );
        return rows[0];
    }

    static async atualizar(id, usuarioId, { nome, ativo, descricao, cor, limiteMensal, tipoCusto, icone }) {
        const { rows } = await pool.query(
            `UPDATE categorias
            SET nome = $1, ativo = $2, descricao = $3, cor = $4, limite_mensal = $5, tipo_custo = $6, icone = $7
            WHERE id = $8 AND usuario_id = $9
            RETURNING ${COLUNAS}`,
            [nome, ativo, descricao, cor, limiteMensal, tipoCusto, icone, id, usuarioId]
        );
        return rows[0] ?? null;
    }

    static async deletar(id, usuarioId) {
        const { rowCount } = await pool.query(
            'DELETE FROM categorias WHERE id = $1 AND usuario_id = $2',
            [id, usuarioId]
        );
        return rowCount > 0;
    }
}

export default CategoriaModel;
