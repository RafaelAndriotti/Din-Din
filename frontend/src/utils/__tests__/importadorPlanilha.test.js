import { deflateRawSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import {
  colunaExcelParaIndice,
  converterLinhasParaLancamentos,
  detectarEstruturaPlanilha,
  inferirMesDoNomeAba,
  lerArquivoXlsx,
  lerTextoTabular,
  parseDataPlanilha,
  parseValorPlanilha,
  serialExcelParaDataISO
} from '../importadorPlanilha.js';

// Gera um buffer .xlsx (ZIP válido com deflate-raw) em memória para testar o leitor real sem mocks.
function montarZipXlsx(mapaArquivos) {
  const encoder = new TextEncoder();
  const partesLocais = [];
  const partesCentral = [];
  let offsetAtual = 0;

  for (const [nome, conteudo] of Object.entries(mapaArquivos)) {
    const nomeBytes = encoder.encode(nome);
    const dadosCrus = encoder.encode(conteudo);
    const comprimido = deflateRawSync(dadosCrus);

    const local = new Uint8Array(30 + nomeBytes.length + comprimido.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 8, true); // método 8 = deflate
    lv.setUint32(18, comprimido.length, true);
    lv.setUint32(22, dadosCrus.length, true);
    lv.setUint16(26, nomeBytes.length, true);
    local.set(nomeBytes, 30);
    local.set(comprimido, 30 + nomeBytes.length);
    partesLocais.push(local);

    const central = new Uint8Array(46 + nomeBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, comprimido.length, true);
    cv.setUint32(24, dadosCrus.length, true);
    cv.setUint16(28, nomeBytes.length, true);
    cv.setUint32(42, offsetAtual, true);
    central.set(nomeBytes, 46);
    partesCentral.push(central);

    offsetAtual += local.length;
  }

  const tamCentral = partesCentral.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, partesCentral.length, true);
  ev.setUint16(10, partesCentral.length, true);
  ev.setUint32(12, tamCentral, true);
  ev.setUint32(16, offsetAtual, true);

  const total = offsetAtual + tamCentral + 22;
  const final = new Uint8Array(total);
  let pos = 0;
  for (const p of [...partesLocais, ...partesCentral, eocd]) {
    final.set(p, pos);
    pos += p.length;
  }
  return final.buffer;
}

describe('Importador de planilhas (.xlsx nativo, CSV e Ctrl+V do Excel)', () => {
  it('converte coordenadas de colunas do Excel e datas seriais do sistema 1900', () => {
    expect(colunaExcelParaIndice('A1')).toBe(0);
    expect(colunaExcelParaIndice('F12')).toBe(5);
    expect(colunaExcelParaIndice('AA3')).toBe(26);

    // 46365 no Excel (sistema 1900) = 09/12/2026
    expect(serialExcelParaDataISO(46365)).toBe('2026-12-09');
    expect(parseDataPlanilha('09/12/2026')).toBe('2026-12-09');
    expect(parseDataPlanilha('9/11/26')).toBe('2026-11-09');
    expect(inferirMesDoNomeAba('Novembro 2026')).toBe('2026-11');
  });

  it('lê um arquivo .xlsx binário real com sharedStrings, estilos de data e células esparsas', async () => {
    const buffer = montarZipXlsx({
      'xl/workbook.xml': `<?xml version="1.0"?>
        <workbook><sheets>
          <sheet name="Dezembro 2026" sheetId="1" r:id="rId1"/>
        </sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<?xml version="1.0"?>
        <Relationships>
          <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
        </Relationships>`,
      'xl/sharedStrings.xml': `<?xml version="1.0"?>
        <sst count="7" uniqueCount="7">
          <si><t>Data</t></si>
          <si><t>Descrição</t></si>
          <si><t>Categoria</t></si>
          <si><t>Valor</t></si>
          <si><t>Supermercado &amp; Feira</t></si>
          <si><t>Alimentação</t></si>
          <si><t>Total</t></si>
        </sst>`,
      'xl/styles.xml': `<?xml version="1.0"?>
        <styleSheet>
          <cellXfs count="2">
            <xf numFmtId="0"/>
            <xf numFmtId="14"/>
          </cellXfs>
        </styleSheet>`,
      'xl/worksheets/sheet1.xml': `<?xml version="1.0"?>
        <worksheet><sheetData>
          <row r="1">
            <c r="A1" t="s"><v>0</v></c>
            <c r="B1" t="s"><v>1</v></c>
            <c r="C1" t="s"><v>2</v></c>
            <c r="D1" t="s"><v>3</v></c>
          </row>
          <row r="2">
            <c r="A2" s="1"><v>46365</v></c>
            <c r="B2" t="s"><v>4</v></c>
            <c r="C2" t="s"><v>5</v></c>
            <c r="D2"><v>450.75</v></c>
          </row>
          <row r="3">
            <c r="B3" t="inlineStr"><is><t>Internet Fibra</t></is></c>
            <c r="D3"><v>129.9</v></c>
          </row>
          <row r="4">
            <c r="B4" t="s"><v>6</v></c>
            <c r="D4"><v>580.65</v></c>
          </row>
        </sheetData></worksheet>`
    });

    const { abas } = await lerArquivoXlsx(buffer);
    expect(abas).toHaveLength(1);
    expect(abas[0].nome).toBe('Dezembro 2026');

    const det = detectarEstruturaPlanilha(abas[0].linhas);
    expect(det.temCabecalho).toBe(true);

    const { validos, ignorados } = converterLinhasParaLancamentos(abas[0].linhas, {
      temCabecalho: det.temCabecalho,
      mapeamento: det.mapeamento,
      mesPadrao: '2026-12'
    });

    // A linha "Total" é automaticamente ignorada!
    expect(ignorados).toHaveLength(1);
    expect(validos).toHaveLength(2);
    expect(validos[0]).toMatchObject({
      dataRegistro: '2026-12-09',
      mes: '2026-12',
      descricao: 'Supermercado & Feira',
      categoria: 'Alimentação',
      valor: 450.75,
      tipo: 'SAIDA'
    });
    // A linha 3 tinha células A3 e C3 omitidas no XML; colunas B3 e D3 permaneceram alinhadas!
    expect(validos[1]).toMatchObject({
      descricao: 'Internet Fibra',
      categoria: 'Geral',
      valor: 129.9
    });
  });

  it('interpreta texto colado do Excel (TSV) com colunas separadas de Entrada e Saída', () => {
    const colado = [
      'Data\tHistórico\tCategoria\tEntrada\tSaída\tPago',
      '05/11/2026\tSalário\tSalário\tR$ 5.200,00\t\tSim',
      '10/11/2026\tAluguel\tMoradia\t\tR$ 1.400,00\tNão'
    ].join('\n');

    const linhas = lerTextoTabular(colado);
    const det = detectarEstruturaPlanilha(linhas);
    const { validos } = converterLinhasParaLancamentos(linhas, {
      temCabecalho: det.temCabecalho,
      mapeamento: det.mapeamento,
      mesPadrao: '2026-11'
    });

    expect(validos).toEqual([
      {
        tipo: 'ENTRADA',
        dataRegistro: '2026-11-05',
        mes: '2026-11',
        descricao: 'Salário',
        valor: 5200,
        categoria: 'Salário',
        metodoPagamento: 'PIX',
        parcelas: 1,
        status: 'PAGO'
      },
      {
        tipo: 'SAIDA',
        dataRegistro: '2026-11-10',
        mes: '2026-11',
        descricao: 'Aluguel',
        valor: 1400,
        categoria: 'Moradia',
        metodoPagamento: 'PIX',
        parcelas: 1,
        status: 'PENDENTE'
      }
    ]);
  });

  it('interpreta formatos contábeis negativos e floats do Excel em parseValorPlanilha', () => {
    expect(parseValorPlanilha('(R$ 1.250,40)')).toEqual({ valor: 1250.4, negativo: true });
    expect(parseValorPlanilha('185.29999999999998')).toEqual({ valor: 185.3, negativo: false });
  });
});
