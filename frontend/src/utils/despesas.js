// Listas fixas e regras de apresentação ligadas aos lançamentos.

export const ROTULOS_METODO = {
  PIX: 'PIX',
  DEBITO: 'Débito',
  CREDITO: 'Crédito'
};
export const METODOS_PAGAMENTO = Object.keys(ROTULOS_METODO);

export const ROTULOS_STATUS = { PAGO: 'Pago', PENDENTE: 'Pendente' };
export const ROTULOS_STATUS_ENTRADA = { PAGO: 'Recebido', PENDENTE: 'A receber' };

export const isEntrada = (item) => item?.tipo === 'ENTRADA';

export function rotuloStatus(item) {
  const rotulos = isEntrada(item) ? ROTULOS_STATUS_ENTRADA : ROTULOS_STATUS;
  return rotulos[normalizarStatus(item?.status)];
}

export function rotuloMarcar(item) {
  return isEntrada(item) ? 'Marcar como recebido' : 'Marcar como pago';
}

export function rotuloDesmarcar(item) {
  return isEntrada(item) ? 'Voltar para a receber' : 'Voltar para pendente';
}

// Rótulo enxuto para a coluna Parcela da planilha ("1x", "3/10", "3x").
export function rotuloParcelaCurto(item) {
  if (isEntrada(item)) return '—';
  if (item?.parcelaAtual) return `${item.parcelaAtual}/${item.parcelas}`;
  const n = Number(item?.parcelas) || 1;
  return n > 1 ? `${n}x` : '1x';
}

// Linha de apoio usada em detalhes e cards mobile.
export function rotuloPagamento(item) {
  if (isEntrada(item)) return 'Entrada';
  if (item.parcelaAtual) return `${rotuloMetodo(item.metodoPagamento)} · ${item.parcelaAtual}/${item.parcelas}`;
  return null;
}

// Limites do contrato da API, espelhados nos formulários.
export const LIMITES = { descricao: 100, categoria: 50, valorMaximo: 10000, parcelasMax: 48 };

export const CATEGORIAS_ENTRADA = ['Salário', 'Freelance', 'Rendimentos', 'Reembolso', 'Presente', 'Vendas'];

export const CATEGORIAS_PADRAO = [
  'Alimentação',
  'Moradia',
  'Transporte',
  'Saúde',
  'Lazer',
  'Educação',
  'Tecnologia',
  'Compras'
];

const CORES_PADRAO = {
  'alimentação': '#EA580C',
  'moradia': '#2563EB',
  'transporte': '#7C3AED',
  'saúde': '#DB2777',
  'lazer': '#D97706',
  'educação': '#0D9488',
  'tecnologia': '#475569',
  'compras': '#CA8A04',
  'salário': '#059669',
  'freelance': '#0891B2',
  'rendimentos': '#16A34A',
  'reembolso': '#4F46E5',
  'presente': '#DB2777',
  'vendas': '#D97706'
};

export const COR_NEUTRA = '#64748B';

export function corDaCategoria(nome, categoriasApi = []) {
  if (!nome) return COR_NEUTRA;
  const chave = nome.toLowerCase();
  const daApi = categoriasApi.find((c) => c.nome?.toLowerCase() === chave);
  return corSegura(daApi?.cor) || CORES_PADRAO[chave] || COR_NEUTRA;
}

// A cor vem da API e vai direto para style inline: aceita exclusivamente hexadecimal.
function corSegura(cor) {
  return typeof cor === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(cor) ? cor : null;
}

function semAcento(texto) {
  return String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function normalizarMetodo(metodo) {
  const m = semAcento(metodo);
  if (m === 'pix') return 'PIX';
  if (m.includes('credito')) return 'CREDITO';
  if (m.includes('debito')) return 'DEBITO';
  return null;
}

export function rotuloMetodo(metodo) {
  return ROTULOS_METODO[normalizarMetodo(metodo)] || metodo || 'Não informado';
}

export function normalizarStatus(status) {
  return String(status ?? '').toUpperCase() === 'PAGO' ? 'PAGO' : 'PENDENTE';
}

export function isCartaoCredito(metodo) {
  return normalizarMetodo(metodo) === 'CREDITO';
}

export function statusPadrao(metodo) {
  return isCartaoCredito(metodo) ? 'PENDENTE' : 'PAGO';
}

export function toPayload(despesa) {
  const entrada = isEntrada(despesa);
  const dataRegistro = typeof despesa.dataRegistro === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(despesa.dataRegistro)
    ? despesa.dataRegistro
    : undefined;
  const mesDerivado = despesa.mes || (dataRegistro ? dataRegistro.slice(0, 7) : undefined);

  return {
    descricao: String(despesa.descricao ?? '').trim(),
    valor: Math.round(Number(despesa.valor) * 100) / 100,
    categoria: String(despesa.categoria ?? '').trim(),
    metodoPagamento: entrada
      ? 'PIX'
      : normalizarMetodo(despesa.metodoPagamento) ?? String(despesa.metodoPagamento ?? ''),
    parcelas: Math.max(1, Math.trunc(Number(despesa.parcelas)) || 1),
    status: normalizarStatus(despesa.status),
    tipo: entrada ? 'ENTRADA' : 'SAIDA',
    ...(mesDerivado ? { mes: mesDerivado } : {}),
    ...(dataRegistro ? { dataRegistro } : {})
  };
}
