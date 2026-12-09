import React, { useMemo, useRef, useState } from 'react';
import { CircleAlert, ClipboardPaste, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import useDialog from '../hooks/useDialog';
import { formatCurrency, somarMoeda } from '../utils/format';
import { isEntrada, rotuloMetodo, rotuloStatus } from '../utils/despesas';
import { formatarDataBR, rotuloMes } from '../utils/meses';
import {
  converterLinhasParaLancamentos,
  detectarEstruturaPlanilha,
  inferirMesDoNomeAba,
  lerArquivoXlsx,
  lerTextoTabular
} from '../utils/importadorPlanilha';

const TODAS_ABAS = '__todas__';
const NAO_MAPEADO = -1;

const CAMPOS_MAPEAVEIS = [
  { key: 'descricao', label: 'Descrição *' },
  { key: 'valor', label: 'Valor (coluna única)' },
  { key: 'valorEntrada', label: 'Entrada (se separada)' },
  { key: 'valorSaida', label: 'Saída (se separada)' },
  { key: 'dataRegistro', label: 'Data' },
  { key: 'categoria', label: 'Categoria' },
  { key: 'tipo', label: 'Tipo (Entrada/Saída)' },
  { key: 'metodoPagamento', label: 'Pagamento' },
  { key: 'parcelas', label: 'Parcelas' },
  { key: 'status', label: 'Status (Pago/Pendente)' }
];

function baixarModeloCsv() {
  const conteudo = [
    '\uFEFFData;Descrição;Tipo;Categoria;Pagamento;Parcelas;Status;Valor',
    '05/12/2026;Salário Mensal;Entrada;Salário;;;Recebido;5200,00',
    '08/12/2026;Supermercado;Saída;Alimentação;PIX;1;Pago;420,50',
    '12/12/2026;Seguro do Carro;Saída;Transporte;Crédito;3/10;Pendente;210,00'
  ].join('\r\n');

  const blob = new Blob([conteudo], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'modelo-importacao-dindin.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function ImportModal({ mes, onClose, onImport }) {
  const dialogRef = useRef(null);
  const inputArqRef = useRef(null);
  const submittingRef = useRef(false);
  const canCloseRef = useRef(true);

  const [fonte, setFonte] = useState('arquivo'); // 'arquivo' | 'colar'
  const [nomeArquivo, setNomeArquivo] = useState('');
  const [abasXlsx, setAbasXlsx] = useState([]); // [{ nome, linhas }]
  const [abaEscolhida, setAbaEscolhida] = useState('0');
  const [textoColado, setTextoColado] = useState('');

  const [temCabecalho, setTemCabecalho] = useState(true);
  const [mapeamento, setMapeamento] = useState({});
  const [cabecalhos, setCabecalhos] = useState([]);
  const [modoStatusPadrao, setModoStatusPadrao] = useState('AUTO');
  const [categoriaPadrao, setCategoriaPadrao] = useState('Geral');

  const [arrastando, setArrastando] = useState(false);
  const [erro, setErro] = useState('');
  const [importando, setImportando] = useState(false);

  function fecharSeguro() {
    if (submittingRef.current) return;
    onClose();
  }

  useDialog({ dialogRef, onClose: fecharSeguro, canCloseRef });

  function aplicarMatrizDetectada(linhas) {
    const det = detectarEstruturaPlanilha(linhas);
    setTemCabecalho(det.temCabecalho);
    setCabecalhos(det.cabecalhos);
    setMapeamento(det.mapeamento);
  }

  async function processarArquivo(file) {
    if (!file) return;
    setErro('');
    setNomeArquivo(file.name);

    try {
      const nomeLower = file.name.toLowerCase();
      if (nomeLower.endsWith('.xlsx')) {
        const buffer = await file.arrayBuffer();
        const { abas } = await lerArquivoXlsx(buffer);
        setAbasXlsx(abas);
        setAbaEscolhida('0');
        aplicarMatrizDetectada(abas[0].linhas);
      } else if (nomeLower.endsWith('.xls')) {
        setAbasXlsx([]);
        setErro('Arquivos .xls antigos (Excel 97-2003) precisam ser salvos como .xlsx ou você pode copiar e colar as células na aba "Colar do Excel (Ctrl+V)".');
      } else {
        const texto = await file.text();
        const linhas = lerTextoTabular(texto);
        if (linhas.length === 0) {
          setAbasXlsx([]);
          setErro('O arquivo selecionado está vazio.');
          return;
        }
        setAbasXlsx([{ nome: file.name, linhas }]);
        setAbaEscolhida('0');
        aplicarMatrizDetectada(linhas);
      }
    } catch (err) {
      setAbasXlsx([]);
      setErro(err?.message || 'Não foi possível ler o arquivo selecionado.');
    }
  }

  function handleTrocarAba(novoValor) {
    setAbaEscolhida(novoValor);
    if (novoValor !== TODAS_ABAS) {
      const aba = abasXlsx[Number(novoValor)];
      if (aba) aplicarMatrizDetectada(aba.linhas);
    }
  }

  function handleTextoColado(texto) {
    setTextoColado(texto);
    setErro('');
    const linhas = lerTextoTabular(texto);
    if (linhas.length > 0) {
      aplicarMatrizDetectada(linhas);
    } else {
      setCabecalhos([]);
      setMapeamento({});
    }
  }

  // Consolida as linhas convertidas da aba selecionada (ou de todas as abas) ou do texto colado.
  const resultadoConversao = useMemo(() => {
    const catFallback = categoriaPadrao.trim() || 'Geral';

    if (fonte === 'colar') {
      const linhas = lerTextoTabular(textoColado);
      if (linhas.length === 0) return { validos: [], ignorados: [] };
      return converterLinhasParaLancamentos(linhas, {
        temCabecalho,
        mapeamento,
        mesPadrao: mes,
        categoriaPadrao: catFallback,
        modoStatusPadrao
      });
    }

    if (abasXlsx.length === 0) return { validos: [], ignorados: [] };

    if (abaEscolhida === TODAS_ABAS) {
      const todosValidos = [];
      const todosIgnorados = [];
      abasXlsx.forEach((aba) => {
        const det = detectarEstruturaPlanilha(aba.linhas);
        const mesDaAba = inferirMesDoNomeAba(aba.nome) || mes;
        const r = converterLinhasParaLancamentos(aba.linhas, {
          temCabecalho: det.temCabecalho,
          mapeamento: det.mapeamento,
          mesPadrao: mesDaAba,
          categoriaPadrao: catFallback,
          modoStatusPadrao
        });
        todosValidos.push(...r.validos);
        todosIgnorados.push(...r.ignorados.map((ig) => ({ ...ig, aba: aba.nome })));
      });
      return { validos: todosValidos, ignorados: todosIgnorados };
    }

    const aba = abasXlsx[Number(abaEscolhida)];
    if (!aba) return { validos: [], ignorados: [] };
    const mesDaAba = inferirMesDoNomeAba(aba.nome) || mes;
    return converterLinhasParaLancamentos(aba.linhas, {
      temCabecalho,
      mapeamento,
      mesPadrao: mesDaAba,
      categoriaPadrao: catFallback,
      modoStatusPadrao
    });
  }, [fonte, textoColado, abasXlsx, abaEscolhida, temCabecalho, mapeamento, mes, categoriaPadrao, modoStatusPadrao]);

  const { validos, ignorados } = resultadoConversao;
  const temMatrizAberta = cabecalhos.length > 0 && !(fonte === 'arquivo' && abasXlsx.length === 0);

  const resumo = useMemo(() => {
    const entradas = validos.filter(isEntrada);
    const saidas = validos.filter((d) => !isEntrada(d));
    const mesesAfetados = Array.from(new Set(validos.map((d) => d.mes))).sort();
    return {
      totalEntradas: somarMoeda(entradas),
      totalSaidas: somarMoeda(saidas),
      mesesAfetados
    };
  }, [validos]);

  async function confirmarImportacao() {
    if (submittingRef.current || validos.length === 0) return;
    submittingRef.current = true;
    canCloseRef.current = false;
    setImportando(true);
    setErro('');

    try {
      await onImport(validos);
      submittingRef.current = false;
      canCloseRef.current = true;
      setImportando(false);
      onClose();
    } catch (err) {
      submittingRef.current = false;
      canCloseRef.current = true;
      setImportando(false);
      setErro(err?.message || 'Não foi possível concluir a importação.');
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && fecharSeguro()}>
      <div
        className="modal modal-lg"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-titulo"
      >
        <div className="sheet-grip" aria-hidden="true" />
        <div className="modal-head">
          <div>
            <h2 id="import-modal-titulo">Importar do Excel (.xlsx / CSV / Ctrl+V)</h2>
            <p className="hint">Envie sua planilha `.xlsx` ou simplesmente copie as células no Excel e cole aqui.</p>
          </div>
          <button type="button" className="icon-btn sm-box" aria-label="Fechar" onClick={fecharSeguro} disabled={importando}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          <div className="import-tabs">
            <div className="segmented" role="tablist" aria-label="Modo de importação">
              <button
                type="button"
                role="tab"
                aria-selected={fonte === 'arquivo'}
                aria-pressed={fonte === 'arquivo'}
                onClick={() => {
                  setFonte('arquivo');
                  setErro('');
                }}
              >
                <FileSpreadsheet size={14} aria-hidden="true" />
                Arquivo .xlsx ou .csv
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={fonte === 'colar'}
                aria-pressed={fonte === 'colar'}
                onClick={() => {
                  setFonte('colar');
                  setErro('');
                }}
              >
                <ClipboardPaste size={14} aria-hidden="true" />
                Colar do Excel (Ctrl+V)
              </button>
            </div>

            <button type="button" className="btn btn-ghost btn-xs" onClick={baixarModeloCsv}>
              <Download size={13} aria-hidden="true" />
              Baixar modelo exemplo
            </button>
          </div>

          {erro && (
            <div className="form-alert" role="alert">
              <CircleAlert size={17} aria-hidden="true" />
              <span>{erro}</span>
            </div>
          )}

          {fonte === 'arquivo' ? (
            <div
              className={`dropzone ${arrastando ? 'is-dragging' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setArrastando(true);
              }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => {
                e.preventDefault();
                setArrastando(false);
                const f = e.dataTransfer.files?.[0];
                if (f) processarArquivo(f);
              }}
            >
              <input
                ref={inputArqRef}
                type="file"
                accept=".xlsx,.csv,.tsv,.txt"
                className="sr-only"
                onChange={(e) => processarArquivo(e.target.files?.[0])}
              />
              <Upload size={22} className="dropzone-icon" aria-hidden="true" />
              <div className="dropzone-copy">
                <strong>{nomeArquivo || 'Arraste sua planilha .xlsx ou .csv aqui'}</strong>
                <span>Reconhece datas, valores em R$, categorias, formas de pagamento e abas mensais.</span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => inputArqRef.current?.click()}
              >
                Escolher arquivo
              </button>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="campo-colar-excel">Selecione as células no Excel (Ctrl+C) e cole abaixo (Ctrl+V)</label>
              <textarea
                id="campo-colar-excel"
                className="input import-textarea"
                rows={5}
                placeholder={'Data\tDescrição\tCategoria\tPagamento\tStatus\tValor\n05/12/2026\tSalário\tSalário\tPIX\tPago\t5200,00\n10/12/2026\tMercado\tAlimentação\tPIX\tPago\t430,90'}
                value={textoColado}
                onChange={(e) => handleTextoColado(e.target.value)}
              />
            </div>
          )}

          {fonte === 'arquivo' && abasXlsx.length > 1 && (
            <div className="import-sheet-bar">
              <label htmlFor="select-aba-xlsx">Aba do arquivo Excel:</label>
              <select
                id="select-aba-xlsx"
                className="select"
                value={abaEscolhida}
                onChange={(e) => handleTrocarAba(e.target.value)}
              >
                {abasXlsx.map((a, idx) => (
                  <option key={a.nome} value={String(idx)}>
                    {a.nome} ({a.linhas.length} linhas)
                  </option>
                ))}
                <option value={TODAS_ABAS}>Todas as {abasXlsx.length} abas de uma vez</option>
              </select>
            </div>
          )}

          {temMatrizAberta && abaEscolhida !== TODAS_ABAS && (
            <details className="import-map-box" open={validos.length === 0}>
              <summary>
                Ajustar mapeamento de colunas e padrões ({cabecalhos.length} colunas detectadas)
              </summary>
              <div className="import-map-body">
                <div className="import-options-row">
                  <label className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={temCabecalho}
                      onChange={(e) => setTemCabecalho(e.target.checked)}
                    />
                    <span>A 1ª linha contém os títulos das colunas</span>
                  </label>

                  <div className="import-inline-field">
                    <label htmlFor="import-status-padrao">Quando sem coluna Status:</label>
                    <select
                      id="import-status-padrao"
                      className="select"
                      value={modoStatusPadrao}
                      onChange={(e) => setModoStatusPadrao(e.target.value)}
                    >
                      <option value="AUTO">Automático (PIX/Débito = Pago, Crédito = Pendente)</option>
                      <option value="PAGO">Marcar tudo como Pago</option>
                      <option value="PENDENTE">Marcar tudo como Pendente</option>
                    </select>
                  </div>

                  <div className="import-inline-field">
                    <label htmlFor="import-cat-padrao">Categoria padrão:</label>
                    <input
                      id="import-cat-padrao"
                      className="input"
                      maxLength={50}
                      value={categoriaPadrao}
                      onChange={(e) => setCategoriaPadrao(e.target.value)}
                    />
                  </div>
                </div>

                <div className="import-map-grid">
                  {CAMPOS_MAPEAVEIS.map((c) => (
                    <div key={c.key} className="field">
                      <label htmlFor={`map-${c.key}`}>{c.label}</label>
                      <select
                        id={`map-${c.key}`}
                        className="select"
                        value={mapeamento[c.key] ?? NAO_MAPEADO}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setMapeamento((m) => ({
                            ...m,
                            [c.key]: v >= 0 ? v : undefined
                          }));
                        }}
                      >
                        <option value={NAO_MAPEADO}>— Não usar —</option>
                        {cabecalhos.map((nomeCol, idx) => (
                          <option key={idx} value={idx}>
                            {nomeCol}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            </details>
          )}

          {validos.length > 0 && (
            <div className="import-preview">
              <div className="import-preview-head money">
                <div>
                  <b>{validos.length} lançamentos prontos</b>
                  {resumo.mesesAfetados.length === 1
                    ? ` em ${rotuloMes(resumo.mesesAfetados[0])}`
                    : ` em ${resumo.mesesAfetados.length} meses`}
                  {ignorados.length > 0 && ` · ${ignorados.length} linhas de cabeçalho/total ignoradas`}
                </div>
                <div className="import-preview-totals">
                  {resumo.totalEntradas > 0 && (
                    <span className="is-entrada">Entradas: + {formatCurrency(resumo.totalEntradas)}</span>
                  )}
                  {resumo.totalSaidas > 0 && (
                    <span>Saídas: {formatCurrency(resumo.totalSaidas)}</span>
                  )}
                </div>
              </div>

              <div className="import-preview-scroll">
                <table className="expenses-table compact-preview">
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Descrição</th>
                      <th>Tipo</th>
                      <th>Categoria</th>
                      <th>Pagamento</th>
                      <th>Status</th>
                      <th className="num">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validos.slice(0, 12).map((item, idx) => (
                      <tr key={idx}>
                        <td className="money">{formatarDataBR(item.dataRegistro)}</td>
                        <td>{item.descricao}</td>
                        <td className={isEntrada(item) ? 'is-entrada' : ''}>
                          {isEntrada(item) ? '+ Entrada' : '− Saída'}
                        </td>
                        <td>{item.categoria}</td>
                        <td>{isEntrada(item) ? '—' : rotuloMetodo(item.metodoPagamento)}</td>
                        <td>{rotuloStatus(item)}</td>
                        <td className={`num money ${isEntrada(item) ? 'is-entrada' : ''}`}>
                          {isEntrada(item) ? `+ ${formatCurrency(item.valor)}` : formatCurrency(item.valor)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {validos.length > 12 && (
                <p className="hint import-more-note">
                  Mostrando as primeiras 12 linhas de {validos.length} reconhecidas.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={fecharSeguro} disabled={importando}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={importando || validos.length === 0}
            onClick={confirmarImportacao}
          >
            {importando
              ? 'Importando…'
              : validos.length > 0
                ? `Importar ${validos.length} ${validos.length === 1 ? 'lançamento' : 'lançamentos'}`
                : 'Importar lançamentos'}
          </button>
        </div>
      </div>
    </div>
  );
}
