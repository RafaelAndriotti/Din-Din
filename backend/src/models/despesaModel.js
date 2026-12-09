import pool from '../db/db.js';

// Projeção padrão devolvida pela API em camelCase; "mes" sai como 'AAAA-MM'.
const COLUNAS = `id, tipo, descricao, valor, categoria, metodo_pagamento AS "metodoPagamento", parcelas,
    parcela_atual AS "parcelaAtual", compra_id AS "compraId", status, to_char(mes, 'YYYY-MM') AS mes`;

// Divide o total em parcelas em centavos inteiros sem perder nem criar centavos.
// Ex.: R$ 100,00 em 3x = ["33.34", "33.33", "33.33"] para gravar direto em NUMERIC(10, 2).
export function dividirEmParcelas(valor, parcelas) {
    const centavos = Math.round(valor * 100);
    const base = Math.floor(centavos / parcelas);
    const resto = centavos - base * parcelas;
    return Array.from({ length: parcelas }, (_, i) => ((base + (i < resto ? 1 : 0)) / 100).toFixed(2));
}

// Camada Model de lançamentos/despesas (M do MVC).
// Toda query filtra obrigatoriamente por usuario_id (anti-IDOR: F02, F07-F09).
class DespesaModel {
    static async listarPorUsuario(usuarioId, { pagina, limite, mes }) {
        const { rows } = await pool.query(
            `SELECT ${COLUNAS} FROM despesas
            WHERE usuario_id = $1
              AND ($4::text IS NULL OR mes = to_date($4, 'YYYY-MM'))
            ORDER BY id
            LIMIT $2 OFFSET $3`,
            [usuarioId, limite, (pagina - 1) * limite, mes ?? null]
        );
        return rows;
    }

    static async criar(usuarioId, { tipo, descricao, valor, categoria, metodoPagamento, parcelas, status, mes }) {
        // Compra parcelada (parcelas > 1) grava uma linha por mês ligada pelo mesmo compra_id
        // em um único INSERT ... SELECT atômico. Só a 1ª parcela leva o status escolhido.
        const { rows } = await pool.query(
            `WITH compra AS (SELECT CASE WHEN $5::int > 1 THEN gen_random_uuid() END AS id)
            INSERT INTO despesas (descricao, valor, categoria, metodo_pagamento, parcelas, parcela_atual,
                                  status, tipo, mes, compra_id, usuario_id)
            SELECT $1, p.valor, $3, $4, $5::int,
                   CASE WHEN $5::int > 1 THEN p.n END,
                   CASE WHEN p.n = 1 THEN $6 ELSE 'PENDENTE' END,
                   $7,
                   (COALESCE(to_date($8, 'YYYY-MM'), date_trunc('month', current_date)::date)
                       + make_interval(months => p.n::int - 1))::date,
                   compra.id, $9
              FROM unnest($2::numeric[]) WITH ORDINALITY AS p(valor, n), compra
            RETURNING ${COLUNAS}`,
            [descricao, dividirEmParcelas(valor, parcelas), categoria, metodoPagamento, parcelas, status, tipo, mes ?? null, usuarioId]
        );

        return rows.find((r) => r.parcelaAtual == null || r.parcelaAtual === 1) ?? rows[0];
    }

    static async buscarPorId(id, usuarioId) {
        const { rows } = await pool.query(
            `SELECT ${COLUNAS} FROM despesas WHERE id = $1 AND usuario_id = $2`,
            [id, usuarioId]
        );
        return rows[0] ?? null;
    }

    static async atualizar(id, usuarioId, { tipo, descricao, valor, categoria, metodoPagamento, parcelas, status, mes }) {
        // Edita apenas a linha alvo. Lançamento avulso (compra_id IS NULL) nunca vira compra
        // parcelada sem dividir linhas (LEAST($5::int, 1) fixa parcelas = 1); numa parcela
        // existente (compra_id IS NOT NULL), tipo, método e total de parcelas são preservados.
        const { rows } = await pool.query(
            `UPDATE despesas
                SET descricao = $1,
                valor = $2,
                categoria = $3,
                metodo_pagamento = CASE WHEN compra_id IS NULL THEN $4 ELSE metodo_pagamento END,
                parcelas = CASE WHEN compra_id IS NULL THEN LEAST($5::int, 1) ELSE parcelas END,
                status = $6,
                tipo = CASE WHEN compra_id IS NULL THEN $7 ELSE tipo END,
                mes = COALESCE(to_date($8, 'YYYY-MM'), mes)
            WHERE id = $9 AND usuario_id = $10
            RETURNING ${COLUNAS}`,
            [descricao, valor, categoria, metodoPagamento, parcelas, status, tipo, mes ?? null, id, usuarioId]
        );
        return rows[0] ?? null;
    }

    static async deletar(id, usuarioId) {
        // Excluir uma parcela remove toda a compra vinculada ao mesmo compra_id do próprio dono.
        const { rowCount } = await pool.query(
            `DELETE FROM despesas
            WHERE usuario_id = $2
              AND (id = $1 OR compra_id = (SELECT compra_id FROM despesas WHERE id = $1 AND usuario_id = $2))`,
            [id, usuarioId]
        );
        return rowCount > 0;
    }
}

export default DespesaModel;
