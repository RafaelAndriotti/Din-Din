// Formatação no padrão brasileiro e aritmética monetária exata em centavos inteiros.

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentual = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });

// Normaliza -0 para 0 evitando "-R$ 0,00" em somas e saldos zerados.
export function paraCentavos(valor) {
  return Math.round((Number(valor) || 0) * 100);
}

export function somarMoeda(lista, extrair = (item) => item?.valor) {
  const totalCentavos = lista.reduce((acc, item) => acc + paraCentavos(extrair(item)), 0);
  return totalCentavos === 0 ? 0 : totalCentavos / 100;
}

export function formatCurrency(valor) {
  const centavos = paraCentavos(valor);
  return moeda.format(centavos === 0 ? 0 : centavos / 100);
}

// "1.234,56" (sem o "R$"), usado para preencher o campo de valor na edição.
export function formatDecimal(valor) {
  const centavos = paraCentavos(valor);
  return decimal.format(centavos === 0 ? 0 : centavos / 100);
}

export function formatPercent(fracao) {
  return percentual.format(fracao || 0);
}

export function isPago(despesa) {
  return String(despesa?.status).toLowerCase() === 'pago';
}

// Converte o que a pessoa digitou no campo de valor para número.
// Aceita "1.234,56", "1234,56", "1234.56" e "1.234".
// Devolve NaN quando o texto não é um valor válido com até 2 casas decimais.
export function parseValor(texto) {
  let limpo = String(texto ?? '').replace(/R\$|\s/g, '');
  if (!limpo) return NaN;

  if (limpo.includes(',')) {
    limpo = limpo.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) {
    limpo = limpo.replace(/\./g, '');
  }

  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return NaN;
  return Number(limpo);
}

// Texto de parcelamento para prévia de criação ("valor" = total da compra).
export function formatParcelas(parcelas, valor) {
  const n = Number(parcelas) || 0;
  if (n <= 1) return 'À vista';

  const centavos = paraCentavos(valor);
  if (centavos > 0 && centavos % n === 0) {
    return `${n}x de ${formatCurrency(centavos / n / 100)}`;
  }
  return `Parcelado em ${n}x`;
}

export function pluralize(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}
