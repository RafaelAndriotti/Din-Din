import { randomUUID } from 'node:crypto';
import pool from '../db/db.js';

// Projeção padrão devolvida pela API em camelCase; "mes" sai como 'AAAA-MM' e "dataRegistro" como 'AAAA-MM-DD'.
const COLUNAS = `id, tipo, descricao, valor, categoria, metodo_pagamento AS "metodoPagamento", parcelas,
    parcela_atual AS "parcelaAtual", compra_id AS "compraId", status,
    to_char(mes, 'YYYY-MM') AS mes, to_char(data_registro, 'YYYY-MM-DD') AS "dataRegistro"`;

// Divide o total em parcelas em centavos inteiros sem perder nem criar centavos.
// Ex.: R$ 100,00 em 3x = ["33.34", "33.33", "33.33"] para gravar direto em NUMERIC(10, 2).
export function dividirEmParcelas(valor, parcelas) {
    const centavos = Math.round(valor * 100);
    const base = Math.floor(centavos / parcelas);
    const resto = centavos - base * parcelas;
    return Array.from({ length: parcelas }, (_, i) => ((base + (i < resto ? 1 : 0)) / 100).toFixed(2));
}

function avancarMesISO(mesBase, deslocamento) {
    const [ano, m] = mesBase.split('-').map(Number);
    const dt = new Date(Date.UTC(ano, m - 1 + deslocamento, 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

function hojeUTC() {
    return new Date().toISOString().slice(0, 10);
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

    static async criar(usuarioId, { tipo, descricao, valor, categoria, metodoPagamento, parcelas, status, mes, dataRegistro }) {
        const mesEfetivo = mes ?? (dataRegistro ? dataRegistro.slice(0, 7) : null);

        if (dataRegistro) {
            const { rows } = await pool.query(
                `WITH compra AS (SELECT CASE WHEN $5::int > 1 THEN gen_random_uuid() END AS id)
                INSERT INTO despesas (descricao, valor, categoria, metodo_pagamento, parcelas, parcela_atual,
                                      status, tipo, mes, compra_id, usuario_id, data_registro)
                SELECT $1, p.valor, $3, $4, $5::int,
                       CASE WHEN $5::int > 1 THEN p.n END,
                       CASE WHEN p.n = 1 THEN $6 ELSE 'PENDENTE' END,
                       $7,
                       (COALESCE(to_date($8, 'YYYY-MM'), date_trunc('month', $10::date)::date)
                           + make_interval(months => p.n::int - 1))::date,
                       compra.id, $9, $10::date
                  FROM unnest($2::numeric[]) WITH ORDINALITY AS p(valor, n), compra
                RETURNING ${COLUNAS}`,
                [descricao, dividirEmParcelas(valor, parcelas), categoria, metodoPagamento, parcelas, status, tipo, mesEfetivo, usuarioId, dataRegistro]
            );
            return rows.find((r) => r.parcelaAtual == null || r.parcelaAtual === 1) ?? rows[0];
        }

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
            [descricao, dividirEmParcelas(valor, parcelas), categoria, metodoPagamento, parcelas, status, tipo, mesEfetivo, usuarioId]
        );

        return rows.find((r) => r.parcelaAtual == null || r.parcelaAtual === 1) ?? rows[0];
    }

    static async importarEmLote(usuarioId, lancamentos) {
        const hoje = hojeUTC();
        const descricoes = [];
        const valores = [];
        const categorias = [];
        const metodos = [];
        const parcelasArr = [];
        const parcelaAtualArr = [];
        const statusArr = [];
        const tipos = [];
        const mesesArr = [];
        const datasArr = [];
        const comprasArr = [];

        for (const item of lancamentos) {
            const totalParcelas = item.parcelas ?? 1;
            const fatias = dividirEmParcelas(item.valor, totalParcelas);
            const dataBase = item.dataRegistro ?? (item.mes ? `${item.mes}-01` : hoje);
            const mesBase = item.mes ?? dataBase.slice(0, 7);
            const compraId = totalParcelas > 1 ? randomUUID() : null;

            fatias.forEach((valorParcela, idx) => {
                descricoes.push(item.descricao);
                valores.push(valorParcela);
                categorias.push(item.categoria);
                metodos.push(item.metodoPagamento);
                parcelasArr.push(totalParcelas);
                parcelaAtualArr.push(totalParcelas > 1 ? idx + 1 : null);
                statusArr.push(idx === 0 ? item.status : 'PENDENTE');
                tipos.push(item.tipo);
                mesesArr.push(avancarMesISO(mesBase, idx));
                datasArr.push(dataBase);
                comprasArr.push(compraId);
            });
        }

        const { rows } = await pool.query(
            `INSERT INTO despesas (
                descricao, valor, categoria, metodo_pagamento, parcelas, parcela_atual,
                status, tipo, mes, data_registro, compra_id, usuario_id
            )
            SELECT t.descricao, t.valor, t.categoria, t.metodo, t.parcelas, t.parcela_atual,
                   t.status, t.tipo, t.mes, t.data_registro, t.compra_id, $12
              FROM unnest(
                $1::text[],
                $2::numeric[],
                $3::text[],
                $4::text[],
                $5::int[],
                $6::int[],
                $7::text[],
                $8::text[],
                $9::date[],
                $10::date[],
                $11::uuid[]
              ) AS t(
                descricao, valor, categoria, metodo, parcelas, parcela_atual,
                status, tipo, mes, data_registro, compra_id
              )
            RETURNING ${COLUNAS}`,
            [
                descricoes, valores, categorias, metodos, parcelasArr, parcelaAtualArr,
                statusArr, tipos, mesesArr, datasArr, comprasArr, usuarioId
            ]
        );

        return rows;
    }

    static async buscarPorId(id, usuarioId) {
        const { rows } = await pool.query(
            `SELECT ${COLUNAS} FROM despesas WHERE id = $1 AND usuario_id = $2`,
            [id, usuarioId]
        );
        return rows[0] ?? null;
    }

    static async atualizar(id, usuarioId, { tipo, descricao, valor, categoria, metodoPagamento, parcelas, status, mes, dataRegistro }) {
        if (dataRegistro) {
            const { rows } = await pool.query(
                `UPDATE despesas
                    SET descricao = $1,
                    valor = $2,
                    categoria = $3,
                    metodo_pagamento = CASE WHEN compra_id IS NULL THEN $4 ELSE metodo_pagamento END,
                    parcelas = CASE WHEN compra_id IS NULL THEN LEAST($5::int, 1) ELSE parcelas END,
                    status = $6,
                    tipo = CASE WHEN compra_id IS NULL THEN $7 ELSE tipo END,
                    mes = COALESCE(to_date($8, 'YYYY-MM'), mes),
                    data_registro = $9::date
                WHERE id = $10 AND usuario_id = $11
                RETURNING ${COLUNAS}`,
                [descricao, valor, categoria, metodoPagamento, parcelas, status, tipo, mes ?? null, dataRegistro, id, usuarioId]
            );
            return rows[0] ?? null;
        }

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

    static async listarUltimas(usuarioId, limite = 5) {
        const { rows } = await pool.query(
            `SELECT ${COLUNAS} FROM despesas
            WHERE usuario_id = $1
            ORDER BY id DESC
            LIMIT $2`,
            [usuarioId, limite]
        );
        return rows;
    }

    static async resumoPorUsuario(usuarioId, { mes = null } = {}) {
        const { rows } = await pool.query(
            `SELECT tipo, COALESCE(categoria, 'Outros') AS categoria, valor
            FROM despesas
            WHERE usuario_id = $1
              AND ($2::text IS NULL OR mes = to_date($2, 'YYYY-MM'))`,
            [usuarioId, mes ?? null]
        );

        let entradasCentavos = 0;
        let saidasCentavos = 0;
        const porCategoriaCentavos = {};
        const porCategoriaEntradaCentavos = {};

        for (const row of rows) {
            const centavos = Math.round(Number(row.valor) * 100);
            const categoria = row.categoria || 'Outros';
            if (row.tipo === 'ENTRADA') {
                entradasCentavos += centavos;
                porCategoriaEntradaCentavos[categoria] = (porCategoriaEntradaCentavos[categoria] ?? 0) + centavos;
            } else {
                saidasCentavos += centavos;
                porCategoriaCentavos[categoria] = (porCategoriaCentavos[categoria] ?? 0) + centavos;
            }
        }

        const converterMapa = (mapa) => Object.fromEntries(
            Object.entries(mapa).map(([cat, c]) => [cat, Number((c / 100).toFixed(2))])
        );

        return {
            quantidade: rows.length,
            totalSaidas: Number((saidasCentavos / 100).toFixed(2)),
            totalEntradas: Number((entradasCentavos / 100).toFixed(2)),
            saldo: Number(((entradasCentavos - saidasCentavos) / 100).toFixed(2)),
            porCategoria: converterMapa(porCategoriaCentavos),
            porCategoriaEntrada: converterMapa(porCategoriaEntradaCentavos)
        };
    }

    static async deletarUltima(usuarioId) {
        const { rows } = await pool.query(
            `SELECT ${COLUNAS} FROM despesas
            WHERE usuario_id = $1
            ORDER BY id DESC
            LIMIT 1`,
            [usuarioId]
        );
        const ultimo = rows[0] ?? null;
        if (!ultimo) return null;

        await DespesaModel.deletar(ultimo.id, usuarioId);
        return ultimo;
    }

    static async deletar(id, usuarioId) {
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
