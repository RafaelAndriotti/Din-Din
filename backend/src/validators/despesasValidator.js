import * as z from "zod";

// Mês do lançamento no formato AAAA-MM (ex.: 2026-11). O banco guarda como DATE no dia 1.
export const mesSchema = z.string()
                .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use o formato AAAA-MM');

function ehDataReal(iso) {
    const [ano, mes, dia] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(ano, mes - 1, dia));
    return dt.getUTCFullYear() === ano && dt.getUTCMonth() === mes - 1 && dt.getUTCDate() === dia;
}

// Data exata do registro no formato AAAA-MM-DD (ex.: 2026-12-09).
export const dataRegistroSchema = z.string()
                .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Use o formato AAAA-MM-DD')
                .refine(ehDataReal, 'Data inválida');

export const despesaBase = z.object({
    descricao: z.string()
                .trim()
                .min(1)
                .max(100),
    // Alinhado ao VARCHAR(50) de categorias.nome para aceitar qualquer categoria cadastrada.
    categoria: z.string()
                .trim()
                .min(1)
                .max(50),
    status: z.enum(['PAGO', 'PENDENTE'])
            .default('PENDENTE'),
    valor: z.number()
            .multipleOf(0.01)
            .positive()
            .max(10000),
    // Opcional: sem mês, o POST usa o mês atual e o PUT mantém o mês que o registro já tem.
    mes: mesSchema.optional(),
    // Opcional: sem dataRegistro, o banco preenche com CURRENT_DATE.
    dataRegistro: dataRegistroSchema.optional()
})

// Saída (despesa): o discriminador interno é a forma de pagamento.
export const despesaAVista = despesaBase.extend({
    tipo: z.literal('SAIDA'),
    metodoPagamento: z.enum(['PIX', 'DEBITO'])
}).transform((d) => ({ ...d, parcelas: 1 })) // Força parcelas = 1 para compras à vista

export const despesaCredito = despesaBase.extend({
    tipo: z.literal('SAIDA'),
    metodoPagamento: z.enum(['CREDITO']),
    parcelas: z.number()
               .int()
               .min(1)
               .max(48)
})

export const saidaSchema = z.discriminatedUnion('metodoPagamento', [despesaAVista, despesaCredito]);

// Entrada (salário, receita): não tem forma de pagamento nem parcelas.
// status PAGO aqui quer dizer "recebido"; PENDENTE, "a receber".
export const entradaSchema = despesaBase.extend({
    tipo: z.literal('ENTRADA')
}).transform((d) => ({ ...d, metodoPagamento: null, parcelas: 1 }))

// Sem "tipo" no body, o lançamento é uma saída: mantém o contrato de antes das entradas.
function tipoPadrao(body) {
    if (body && typeof body === 'object' && !Array.isArray(body) && body.tipo === undefined) {
        return { ...body, tipo: 'SAIDA' };
    }
    return body;
}

// Impede que uma compra parcelada válida gere parcelas de R$ 0,00 (ex.: R$ 0,01 em 2x).
export const despesaSchema = z.preprocess(
    tipoPadrao,
    z.discriminatedUnion('tipo', [entradaSchema, saidaSchema])
).refine((d) => {
    if (!(d.valor > 0 && Number.isInteger(d.parcelas) && d.parcelas >= 1 && d.parcelas <= 48)) {
        return true;
    }
    return Math.round(d.valor * 100) >= d.parcelas;
}, {
    message: 'Cada parcela precisa ter pelo menos R$ 0,01',
    path: ['parcelas']
});

// Payload para importação em lote de planilhas (.xlsx / .csv / colagem do Excel).
export const importacaoDespesasSchema = z.object({
    lancamentos: z.array(despesaSchema).min(1).max(500)
});


export default despesaSchema;
