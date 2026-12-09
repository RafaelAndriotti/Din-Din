// Meses ('AAAA-MM') e datas de registro ('AAAA-MM-DD') sempre no fuso local,
// sem new Date('AAAA-MM-DD') para nunca voltar 1 dia no fuso de Brasília (UTC-3).

const nomeMes = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

export function mesAtual(agora = new Date()) {
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
}

export function hojeISO(agora = new Date()) {
  const ano = agora.getFullYear();
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const dia = String(agora.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

// Se o mês aberto é o mês atual, sugere hoje; caso contrário, o dia 01 daquele mês.
export function dataPadraoDoMes(mes, agora = new Date()) {
  if (!mes || mes === mesAtual(agora)) return hojeISO(agora);
  return `${mes}-01`;
}

export function ehDataISOValida(texto) {
  if (typeof texto !== 'string') return false;
  const match = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(texto.trim());
  if (!match) return false;
  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const dt = new Date(ano, mes - 1, dia);
  return dt.getFullYear() === ano && dt.getMonth() === mes - 1 && dt.getDate() === dia;
}

// '2026-12-09' -> '09/12/2026' (puro texto, imune a deslocamento UTC)
export function formatarDataBR(iso) {
  if (typeof iso !== 'string') return '—';
  const partes = iso.slice(0, 10).split('-');
  if (partes.length !== 3 || partes[0].length !== 4) return '—';
  return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

// somarMeses('2026-12', 1) === '2027-01'
export function somarMeses(mes, n) {
  const [ano, m] = mes.split('-').map(Number);
  return mesAtual(new Date(ano, m - 1 + n, 1));
}

// '2026-11' -> 'Novembro de 2026'
export function rotuloMes(mes) {
  const [ano, m] = mes.split('-').map(Number);
  const texto = nomeMes.format(new Date(ano, m - 1, 1));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
