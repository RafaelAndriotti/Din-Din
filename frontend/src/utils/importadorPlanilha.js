// Importador nativo de planilhas (.xlsx do Excel, .csv, .tsv e colagem Ctrl+C / Ctrl+V do Excel).
// Zero dependências externas: descompacta o ZIP do .xlsx via DecompressionStream('deflate-raw')
// e interpreta OpenXML (workbook, sharedStrings, styles e worksheets) respeitando coordenadas A1..Z999.

import { LIMITES, normalizarMetodo, statusPadrao } from './despesas.js';
import { parseValor } from './format.js';
import { dataPadraoDoMes, ehDataISOValida, mesAtual } from './meses.js';

const ASSINATURA_EOCD = 0x06054b50;
const ASSINATURA_CD = 0x02014b50;
const ASSINATURA_LOCAL = 0x04034b50;

// IDs nativos de formato de data no OpenXML (ECMA-376, seção 18.8.30).
const NUM_FMT_DATA_NATIVOS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22,
  27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  45, 46, 47, 50, 57
]);

function semAcento(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function decodificarEntidadesXml(texto) {
  if (!texto || !texto.includes('&')) return texto;
  return texto
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function lerAtributoXml(tag, nome) {
  const regex = new RegExp(`(?:^|\\s)${nome}\\s*=\\s*["']([^"']*)["']`);
  const m = regex.exec(tag);
  return m ? decodificarEntidadesXml(m[1]) : null;
}

// Converte letras da coluna do Excel ("A" -> 0, "Z" -> 25, "AA" -> 26).
export function colunaExcelParaIndice(referenciaCelula) {
  const m = /^([A-Za-z]+)/.exec(String(referenciaCelula ?? ''));
  if (!m) return -1;
  const letras = m[1].toUpperCase();
  let indice = 0;
  for (let i = 0; i < letras.length; i += 1) {
    indice = indice * 26 + (letras.charCodeAt(i) - 64);
  }
  return indice - 1;
}

// Converte número serial de data do Excel (sistema 1900) para 'AAAA-MM-DD'.
export function serialExcelParaDataISO(serial) {
  const dias = Math.floor(Number(serial));
  if (!Number.isFinite(dias) || dias < 1 || dias > 2958465) return null;
  // Ajuste do bug histórico de 1900 do Lotus 1-2-3 / Excel (dia 60 = 29/02/1900 inexistente).
  const deslocamento = dias > 59 ? dias - 1 : dias;
  const baseUTC = Date.UTC(1899, 11, 31);
  const dt = new Date(baseUTC + deslocamento * 86_400_000);
  const ano = dt.getUTCFullYear();
  if (ano < 1990 || ano > 2100) return null;
  const mes = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dia = String(dt.getUTCDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

async function descompactarDeflateRaw(bytesComprimidos) {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytesComprimidos);
  writer.close();
  const buffer = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buffer);
}

async function extrairTextosZip(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.byteLength < 22) {
    throw new Error('Arquivo inválido ou vazio.');
  }

  let posEocd = -1;
  const limiteBusca = Math.max(0, bytes.byteLength - 65557);
  for (let i = bytes.byteLength - 22; i >= limiteBusca; i -= 1) {
    if (view.getUint32(i, true) === ASSINATURA_EOCD) {
      posEocd = i;
      break;
    }
  }

  if (posEocd < 0) {
    throw new Error('O arquivo selecionado não é um .xlsx válido (formato Excel antigo .xls? Salve como .xlsx ou CSV).');
  }

  const totalEntradas = view.getUint16(posEocd + 10, true);
  let cursor = view.getUint32(posEocd + 16, true);
  const decoder = new TextDecoder('utf-8');
  const arquivos = new Map();

  for (let e = 0; e < totalEntradas && cursor + 46 <= bytes.byteLength; e += 1) {
    if (view.getUint32(cursor, true) !== ASSINATURA_CD) break;

    const metodo = view.getUint16(cursor + 10, true);
    const tamComprimido = view.getUint32(cursor + 20, true);
    const tamNome = view.getUint16(cursor + 28, true);
    const tamExtra = view.getUint16(cursor + 30, true);
    const tamComentario = view.getUint16(cursor + 32, true);
    const offsetLocal = view.getUint32(cursor + 42, true);

    const nome = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + tamNome));
    cursor += 46 + tamNome + tamExtra + tamComentario;

    if (!nome.endsWith('.xml') && !nome.endsWith('.rels')) continue;
    if (offsetLocal + 30 > bytes.byteLength || view.getUint32(offsetLocal, true) !== ASSINATURA_LOCAL) continue;

    const tamNomeLocal = view.getUint16(offsetLocal + 26, true);
    const tamExtraLocal = view.getUint16(offsetLocal + 28, true);
    const inicioDados = offsetLocal + 30 + tamNomeLocal + tamExtraLocal;
    const fatia = bytes.subarray(inicioDados, inicioDados + tamComprimido);

    if (metodo === 0) {
      arquivos.set(nome, decoder.decode(fatia));
    } else if (metodo === 8) {
      const descomprimido = await descompactarDeflateRaw(fatia);
      arquivos.set(nome, decoder.decode(descomprimido));
    }
  }

  return arquivos;
}

function extrairSharedStrings(xml) {
  if (!xml) return [];
  const lista = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRegex.exec(xml)) !== null) {
    // Remove blocos fonéticos <rPh>...</rPh> antes de concatenar os nós <t>.
    const limpo = m[1].replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g, '');
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let texto = '';
    let tm;
    while ((tm = tRegex.exec(limpo)) !== null) {
      texto += decodificarEntidadesXml(tm[1]);
    }
    lista.push(texto);
  }
  return lista;
}

function ehFormatoDataExcel(codigo) {
  if (!codigo) return false;
  const limpo = codigo
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[[^\]]*\]/g, '')
    .toLowerCase();
  // Contém tokens de dia/mês/ano e não contém tokens numéricos puros (# ou 0.00).
  return /[dmya]/.test(limpo) && !/[#0]\.[0#]/.test(limpo);
}

function extrairEstilosData(xml) {
  const estilosData = new Set();
  if (!xml) return estilosData;

  const formatosCustom = new Map();
  const fmtRegex = /<numFmt\b([^>]*)\/?>/g;
  let fm;
  while ((fm = fmtRegex.exec(xml)) !== null) {
    const id = Number(lerAtributoXml(fm[1], 'numFmtId'));
    const code = lerAtributoXml(fm[1], 'formatCode');
    if (Number.isFinite(id) && code) formatosCustom.set(id, code);
  }

  const cellXfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (!cellXfsMatch) return estilosData;

  const xfRegex = /<xf\b([^>]*)(?:\/>|>[\s\S]*?<\/xf>)/g;
  let indice = 0;
  let xm;
  while ((xm = xfRegex.exec(cellXfsMatch[1])) !== null) {
    const numFmtId = Number(lerAtributoXml(xm[1], 'numFmtId'));
    if (
      NUM_FMT_DATA_NATIVOS.has(numFmtId) ||
      ehFormatoDataExcel(formatosCustom.get(numFmtId))
    ) {
      estilosData.add(indice);
    }
    indice += 1;
  }

  return estilosData;
}

function resolverCaminhoRel(alvo) {
  if (!alvo) return '';
  const limpo = alvo.replace(/^\/+/, '');
  return limpo.startsWith('xl/') ? limpo : `xl/${limpo}`;
}

function extrairAbasWorkbook(workbookXml, relsXml, todosArquivos) {
  const mapaRels = new Map();
  if (relsXml) {
    const relRegex = /<Relationship\b([^>]*)\/?>/g;
    let rm;
    while ((rm = relRegex.exec(relsXml)) !== null) {
      const id = lerAtributoXml(rm[1], 'Id');
      const target = lerAtributoXml(rm[1], 'Target');
      if (id && target) mapaRels.set(id, resolverCaminhoRel(target));
    }
  }

  const abas = [];
  if (workbookXml) {
    const sheetRegex = /<sheet\b([^>]*)\/?>/g;
    let sm;
    while ((sm = sheetRegex.exec(workbookXml)) !== null) {
      const nome = lerAtributoXml(sm[1], 'name') || `Planilha ${abas.length + 1}`;
      const rId = lerAtributoXml(sm[1], 'r:id') || lerAtributoXml(sm[1], 'id');
      const caminho = (rId && mapaRels.get(rId)) || `xl/worksheets/sheet${abas.length + 1}.xml`;
      if (todosArquivos.has(caminho)) {
        abas.push({ nome, caminho });
      }
    }
  }

  if (abas.length === 0) {
    for (const nomeArq of todosArquivos.keys()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(nomeArq)) {
        abas.push({ nome: `Planilha ${abas.length + 1}`, caminho: nomeArq });
      }
    }
  }

  return abas;
}

function extrairLinhasWorksheet(xml, sharedStrings, estilosData) {
  const linhas = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;

  while ((rm = rowRegex.exec(xml)) !== null) {
    const linha = [];
    const cellRegex = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let colFallback = 0;
    let cm;

    while ((cm = cellRegex.exec(rm[1])) !== null) {
      const attrs = cm[1] || '';
      const interior = cm[2] || '';
      const ref = lerAtributoXml(attrs, 'r');
      const colIdx = ref ? colunaExcelParaIndice(ref) : colFallback;
      const colAlvo = colIdx >= 0 ? colIdx : colFallback;
      colFallback = colAlvo + 1;

      const tipo = lerAtributoXml(attrs, 't') || '';
      const estilo = Number(lerAtributoXml(attrs, 's'));
      let valorTexto = '';

      if (tipo === 'inlineStr') {
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRegex.exec(interior)) !== null) {
          valorTexto += decodificarEntidadesXml(tm[1]);
        }
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(interior);
        const bruto = vMatch ? decodificarEntidadesXml(vMatch[1]).trim() : '';
        if (tipo === 's') {
          const idx = Number(bruto);
          valorTexto = sharedStrings[idx] ?? '';
        } else if (tipo === 'b') {
          valorTexto = bruto === '1' ? 'SIM' : 'NAO';
        } else if (tipo === 'e') {
          valorTexto = '';
        } else if (bruto !== '' && !tipo && estilosData.has(estilo)) {
          valorTexto = serialExcelParaDataISO(Number(bruto)) ?? bruto;
        } else {
          valorTexto = bruto;
        }
      }

      while (linha.length <= colAlvo) linha.push('');
      linha[colAlvo] = String(valorTexto).trim();
    }

    if (linha.some((celula) => celula !== '')) {
      linhas.push(linha);
    }
  }

  return normalizarLarguraMatriz(linhas);
}

function normalizarLarguraMatriz(linhas) {
  if (linhas.length === 0) return [];
  const largura = linhas.reduce((max, l) => Math.max(max, l.length), 0);
  return linhas.map((l) => {
    if (l.length === largura) return l;
    const copia = [...l];
    while (copia.length < largura) copia.push('');
    return copia;
  });
}

// Lê um arquivo .xlsx (ArrayBuffer) e devolve { abas: [{ nome, linhas }] }.
export async function lerArquivoXlsx(arrayBuffer) {
  const arquivos = await extrairTextosZip(arrayBuffer);
  const sharedStrings = extrairSharedStrings(arquivos.get('xl/sharedStrings.xml'));
  const estilosData = extrairEstilosData(arquivos.get('xl/styles.xml'));
  const metasAbas = extrairAbasWorkbook(
    arquivos.get('xl/workbook.xml'),
    arquivos.get('xl/_rels/workbook.xml.rels'),
    arquivos
  );

  if (metasAbas.length === 0) {
    throw new Error('Nenhuma planilha de dados foi encontrada dentro deste arquivo .xlsx.');
  }

  const abas = metasAbas
    .map(({ nome, caminho }) => ({
      nome,
      linhas: extrairLinhasWorksheet(arquivos.get(caminho) || '', sharedStrings, estilosData)
    }))
    .filter((a) => a.linhas.length > 0);

  if (abas.length === 0) {
    throw new Error('As abas deste arquivo .xlsx estão vazias.');
  }

  return { abas };
}

function escolherDelimitador(texto) {
  const primeiraLinha = texto.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const contagens = [
    ['\t', (primeiraLinha.match(/\t/g) || []).length],
    [';', (primeiraLinha.match(/;/g) || []).length],
    [',', (primeiraLinha.match(/,/g) || []).length]
  ];
  contagens.sort((a, b) => b[1] - a[1]);
  return contagens[0][1] > 0 ? contagens[0][0] : ';';
}

// Lê CSV (; ou ,) ou TSV (colado diretamente do Excel via Ctrl+C / Ctrl+V).
export function lerTextoTabular(textoBruto) {
  const texto = String(textoBruto ?? '').replace(/^\uFEFF/, '');
  if (!texto.trim()) return [];

  const sep = escolherDelimitador(texto);
  const linhas = [];
  let linhaAtual = [];
  let campo = '';
  let entreAspas = false;

  for (let i = 0; i < texto.length; i += 1) {
    const ch = texto[i];
    if (entreAspas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i += 1;
        } else {
          entreAspas = false;
        }
      } else {
        campo += ch;
      }
    } else if (ch === '"') {
      entreAspas = true;
    } else if (ch === sep) {
      linhaAtual.push(campo.trim());
      campo = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i += 1;
      linhaAtual.push(campo.trim());
      if (linhaAtual.some((c) => c !== '')) linhas.push(linhaAtual);
      linhaAtual = [];
      campo = '';
    } else {
      campo += ch;
    }
  }

  linhaAtual.push(campo.trim());
  if (linhaAtual.some((c) => c !== '')) linhas.push(linhaAtual);

  return normalizarLarguraMatriz(linhas);
}

// ---------- Mapeamento inteligente de colunas ----------

const SINONIMOS_COLUNAS = {
  dataRegistro: ['data', 'dt', 'dia', 'vencimento', 'data registro', 'data_registro', 'lancamento em', 'date'],
  descricao: ['descricao', 'historico', 'item', 'nome', 'despesa', 'gasto', 'lancamento', 'conta', 'detalhe', 'titulo', 'estabelecimento', 'description'],
  valor: ['valor', 'total', 'quantia', 'preco', 'r$', 'vlr', 'valor (r$)', 'valor r$', 'amount', 'value'],
  valorEntrada: ['entrada', 'entradas', 'receita', 'receitas', 'credito (r$)', 'ganho'],
  valorSaida: ['saida', 'saidas', 'debito (r$)', 'custo', 'despesas'],
  categoria: ['categoria', 'grupo', 'classificacao', 'tipo de gasto', 'area', 'setor', 'category'],
  tipo: ['tipo', 'natureza', 'movimento', 'e/s', 'entrada/saida', 'fluxo'],
  metodoPagamento: ['pagamento', 'forma de pagamento', 'metodo', 'metodo_pagamento', 'forma', 'meio', 'cartao/pix'],
  parcelas: ['parcela', 'parcelas', 'vezes', 'qtd parcelas', 'n parcelas'],
  status: ['status', 'situacao', 'pago', 'quitado', 'estado', 'pago?']
};

export function parseValorPlanilha(bruto) {
  if (typeof bruto === 'number') {
    return Number.isFinite(bruto) ? { valor: Math.abs(bruto), negativo: bruto < 0 } : null;
  }
  const txt = String(bruto ?? '').trim();
  if (!txt) return null;

  // Formato contábil do Excel: (150,00) ou -R$ 150,00
  const negativo = txt.includes('-') || /^\(.*\)$/.test(txt);
  const semSinal = txt.replace(/[()+-]/g, '').replace(/R\$|\s/gi, '');
  if (!semSinal) return null;

  // Número decimal vindo direto do XML do Excel com mais de 2 casas (ex.: "185.29999999999998")
  if (/^\d+\.\d{3,}$/.test(semSinal) && !semSinal.includes(',')) {
    const n = Math.round(Number(semSinal) * 100) / 100;
    return n > 0 ? { valor: n, negativo } : null;
  }

  const parsed = parseValor(semSinal);
  if (!Number.isNaN(parsed) && parsed > 0) {
    return { valor: Math.round(parsed * 100) / 100, negativo };
  }

  const numeroDireto = Number(semSinal.replace(',', '.'));
  if (Number.isFinite(numeroDireto) && numeroDireto > 0) {
    return { valor: Math.round(numeroDireto * 100) / 100, negativo };
  }

  return null;
}

export function parseDataPlanilha(bruto, mesFallback) {
  const txt = String(bruto ?? '').trim();
  if (!txt) return null;

  if (ehDataISOValida(txt.slice(0, 10))) {
    return txt.slice(0, 10);
  }

  // DD/MM/AAAA ou DD-MM-AAAA ou DD.MM.AA
  const br = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/.exec(txt);
  if (br) {
    const dia = String(Number(br[1])).padStart(2, '0');
    const mes = String(Number(br[2])).padStart(2, '0');
    let ano = br[3] ? Number(br[3]) : Number((mesFallback || mesAtual()).slice(0, 4));
    if (ano < 100) ano += 2000;
    const iso = `${ano}-${mes}-${dia}`;
    if (ehDataISOValida(iso)) return iso;
  }

  // AAAA/MM/DD
  const isoBarra = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(txt);
  if (isoBarra) {
    const iso = `${isoBarra[1]}-${String(Number(isoBarra[2])).padStart(2, '0')}-${String(Number(isoBarra[3])).padStart(2, '0')}`;
    if (ehDataISOValida(iso)) return iso;
  }

  // Número serial do Excel (ex.: "46365")
  if (/^\d{5}(?:\.\d+)?$/.test(txt)) {
    const serial = serialExcelParaDataISO(Number(txt));
    if (serial && ehDataISOValida(serial)) return serial;
  }

  return null;
}

const MESES_NOME = {
  jan: '01', janeiro: '01',
  fev: '02', fevereiro: '02',
  mar: '03', marco: '03',
  abr: '04', abril: '04',
  mai: '05', maio: '05',
  jun: '06', junho: '06',
  jul: '07', julho: '07',
  ago: '08', agosto: '08',
  set: '09', setembro: '09',
  out: '10', outubro: '10',
  nov: '11', novembro: '11',
  dez: '12', dezembro: '12'
};

export function inferirMesDoNomeAba(nomeAba, anoPadrao = new Date().getFullYear()) {
  const limpo = semAcento(nomeAba);
  const aaaaMm = /(\d{4})[-/_](\d{1,2})/.exec(limpo);
  if (aaaaMm) {
    const m = Number(aaaaMm[2]);
    if (m >= 1 && m <= 12) return `${aaaaMm[1]}-${String(m).padStart(2, '0')}`;
  }
  const mmAaaa = /(\d{1,2})[-/_](\d{4})/.exec(limpo);
  if (mmAaaa) {
    const m = Number(mmAaaa[1]);
    if (m >= 1 && m <= 12) return `${mmAaaa[2]}-${String(m).padStart(2, '0')}`;
  }
  for (const [chave, mesNum] of Object.entries(MESES_NOME)) {
    if (new RegExp(`\\b${chave}\\b`).test(limpo)) {
      const anoMatch = /\b(20\d{2})\b/.exec(limpo) || /\b(\d{2})\b$/.exec(limpo);
      let ano = anoMatch ? Number(anoMatch[1]) : anoPadrao;
      if (ano < 100) ano += 2000;
      return `${ano}-${mesNum}`;
    }
  }
  return null;
}

export function detectarEstruturaPlanilha(linhas) {
  if (!Array.isArray(linhas) || linhas.length === 0) {
    return { temCabecalho: true, cabecalhos: [], mapeamento: {} };
  }

  const primeira = linhas[0];
  const mapeamento = {};
  let acertosCabecalho = 0;

  primeira.forEach((celula, idx) => {
    const norm = semAcento(celula);
    if (!norm) return;

    for (const [campo, sinonimos] of Object.entries(SINONIMOS_COLUNAS)) {
      if (mapeamento[campo] !== undefined) continue;
      if (sinonimos.some((s) => norm === s || norm.startsWith(`${s} `) || norm.endsWith(` ${s}`))) {
        mapeamento[campo] = idx;
        acertosCabecalho += 1;
        break;
      }
    }
  });

  // Se a 1ª linha não bateu com nomes conhecidos mas já contém número monetário ou data, trata como dados sem cabeçalho.
  const primeiraTemNumeroOuData = primeira.some(
    (c) => parseDataPlanilha(c) !== null || (parseValorPlanilha(c) !== null && /\d/.test(c))
  );
  const temCabecalho = acertosCabecalho > 0 || !primeiraTemNumeroOuData;

  const cabecalhos = primeira.map((c, i) =>
    temCabecalho && c ? c : `Coluna ${String.fromCharCode(65 + (i % 26))}`
  );

  const linhasAmostra = (temCabecalho ? linhas.slice(1) : linhas).slice(0, 15);

  // Heurística por conteúdo para colunas não reconhecidas pelo título.
  if (linhasAmostra.length > 0) {
    const numCols = cabecalhos.length;
    const usados = new Set(Object.values(mapeamento));

    if (mapeamento.dataRegistro === undefined) {
      for (let c = 0; c < numCols; c += 1) {
        if (usados.has(c)) continue;
        const datas = linhasAmostra.filter((l) => parseDataPlanilha(l[c]) !== null).length;
        if (datas >= Math.ceil(linhasAmostra.length * 0.5)) {
          mapeamento.dataRegistro = c;
          usados.add(c);
          break;
        }
      }
    }

    if (mapeamento.valor === undefined && mapeamento.valorEntrada === undefined && mapeamento.valorSaida === undefined) {
      for (let c = 0; c < numCols; c += 1) {
        if (usados.has(c)) continue;
        const valores = linhasAmostra.filter((l) => parseValorPlanilha(l[c]) !== null).length;
        if (valores >= Math.ceil(linhasAmostra.length * 0.5)) {
          mapeamento.valor = c;
          usados.add(c);
          break;
        }
      }
    }

    if (mapeamento.descricao === undefined) {
      for (let c = 0; c < numCols; c += 1) {
        if (usados.has(c)) continue;
        const textos = linhasAmostra.filter((l) => {
          const v = String(l[c] ?? '').trim();
          return v.length >= 2 && parseDataPlanilha(v) === null && parseValorPlanilha(v) === null;
        }).length;
        if (textos > 0) {
          mapeamento.descricao = c;
          usados.add(c);
          break;
        }
      }
    }
  }

  return { temCabecalho, cabecalhos, mapeamento };
}

function interpretarTipo(texto, valorNegativo) {
  const norm = semAcento(texto);
  if (norm.includes('entrada') || norm.includes('receita') || norm === 'e' || norm === 'c' || norm === '+') {
    return 'ENTRADA';
  }
  if (norm.includes('saida') || norm.includes('despesa') || norm === 's' || norm === 'd' || norm === '-') {
    return 'SAIDA';
  }
  if (valorNegativo) return 'SAIDA';
  return 'SAIDA';
}

function interpretarStatus(texto, tipo, metodo, modoStatusPadrao) {
  const norm = semAcento(texto);
  if (['pago', 'paga', 'recebido', 'recebida', 'quitado', 'quitada', 'sim', 's', 'ok', 'x', '1', 'true'].includes(norm)) {
    return 'PAGO';
  }
  if (['pendente', 'aberto', 'em aberto', 'a pagar', 'a receber', 'nao', 'n', '0', 'false'].includes(norm)) {
    return 'PENDENTE';
  }
  if (modoStatusPadrao === 'PAGO') return 'PAGO';
  if (modoStatusPadrao === 'PENDENTE') return 'PENDENTE';
  return tipo === 'ENTRADA' ? 'PAGO' : statusPadrao(metodo);
}

function interpretarParcelas(texto, dividirParcelas) {
  const txt = String(texto ?? '').trim();
  if (!txt) return { parcelas: 1, sufixoDescricao: '' };

  // "3/10" ou "3 de 10": na planilha mensal já representa aquela parcela isolada.
  const fracao = /^(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})$/i.exec(txt);
  if (fracao) {
    return {
      parcelas: 1,
      sufixoDescricao: ` (${Number(fracao[1])}/${Number(fracao[2])})`
    };
  }

  const inteiroMatch = /^(\d{1,2})\s*x?$/i.exec(txt);
  if (inteiroMatch) {
    const n = Math.min(LIMITES.parcelasMax, Math.max(1, Number(inteiroMatch[1])));
    if (dividirParcelas && n > 1) return { parcelas: n, sufixoDescricao: '' };
  }

  return { parcelas: 1, sufixoDescricao: '' };
}

function ehLinhaDeTotalResumo(descricao) {
  const norm = semAcento(descricao);
  return ['total', 'subtotal', 'total geral', 'saldo', 'saldo final', 'soma', 'resumo'].includes(norm);
}

export function converterLinhasParaLancamentos(linhas, {
  temCabecalho = true,
  mapeamento = {},
  mesPadrao = mesAtual(),
  categoriaPadrao = 'Geral',
  modoStatusPadrao = 'AUTO',
  dividirParcelas = false
} = {}) {
  const dados = temCabecalho ? linhas.slice(1) : linhas;
  const validos = [];
  const ignorados = [];

  dados.forEach((linha, idx) => {
    const numeroLinha = temCabecalho ? idx + 2 : idx + 1;
    const ler = (campo) => {
      const col = mapeamento[campo];
      return col !== undefined && col >= 0 ? String(linha[col] ?? '').trim() : '';
    };

    const descBruta = ler('descricao');
    if (ehLinhaDeTotalResumo(descBruta)) {
      ignorados.push({ linha: numeroLinha, motivo: 'Linha de total/resumo ignorada' });
      return;
    }

    let infoValor = null;
    let tipoForcado = null;

    if (mapeamento.valorEntrada !== undefined || mapeamento.valorSaida !== undefined) {
      const vEnt = parseValorPlanilha(ler('valorEntrada'));
      const vSai = parseValorPlanilha(ler('valorSaida'));
      if (vEnt && vEnt.valor > 0) {
        infoValor = vEnt;
        tipoForcado = 'ENTRADA';
      } else if (vSai && vSai.valor > 0) {
        infoValor = vSai;
        tipoForcado = 'SAIDA';
      }
    }

    if (!infoValor && mapeamento.valor !== undefined) {
      infoValor = parseValorPlanilha(ler('valor'));
    }

    if (!descBruta && !infoValor) return; // linha vazia

    if (!descBruta) {
      ignorados.push({ linha: numeroLinha, motivo: 'Descrição vazia' });
      return;
    }

    if (!infoValor || infoValor.valor <= 0) {
      ignorados.push({ linha: numeroLinha, motivo: `Valor inválido na linha "${descBruta.slice(0, 30)}"` });
      return;
    }

    if (infoValor.valor > LIMITES.valorMaximo) {
      ignorados.push({ linha: numeroLinha, motivo: `"${descBruta.slice(0, 30)}" excede R$ 10.000,00` });
      return;
    }

    const tipo = tipoForcado ?? interpretarTipo(ler('tipo'), infoValor.negativo);
    const dataLida = parseDataPlanilha(ler('dataRegistro'), mesPadrao);
    const dataRegistro = dataLida ?? dataPadraoDoMes(mesPadrao);
    const mes = dataRegistro.slice(0, 7);

    const catBruta = ler('categoria') || (tipo === 'ENTRADA' ? 'Salário' : categoriaPadrao);
    const categoria = catBruta.slice(0, LIMITES.categoria);

    const metodoLido = normalizarMetodo(ler('metodoPagamento'));
    const { parcelas, sufixoDescricao } = interpretarParcelas(ler('parcelas'), dividirParcelas);
    const metodoPagamento = tipo === 'ENTRADA'
      ? 'PIX'
      : parcelas > 1
        ? 'CREDITO'
        : (metodoLido || 'PIX');

    const descricao = `${descBruta}${descBruta.includes('/') ? '' : sufixoDescricao}`.slice(0, LIMITES.descricao);
    const status = interpretarStatus(ler('status'), tipo, metodoPagamento, modoStatusPadrao);

    validos.push({
      tipo,
      dataRegistro,
      mes,
      descricao,
      valor: infoValor.valor,
      categoria,
      metodoPagamento,
      parcelas: tipo === 'ENTRADA' ? 1 : parcelas,
      status
    });
  });

  return { validos, ignorados };
}
