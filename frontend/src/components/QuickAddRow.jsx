import React, { useMemo, useRef, useState } from 'react';
import { CircleAlert, CornerDownLeft } from 'lucide-react';
import { formatDecimal, parseValor } from '../utils/format';
import {
  CATEGORIAS_ENTRADA,
  CATEGORIAS_PADRAO,
  LIMITES,
  METODOS_PAGAMENTO,
  ROTULOS_METODO,
  ROTULOS_STATUS,
  ROTULOS_STATUS_ENTRADA,
  isCartaoCredito,
  isEntrada,
  normalizarMetodo,
  statusPadrao
} from '../utils/despesas';
import { dataPadraoDoMes, ehDataISOValida } from '../utils/meses';

const OUTRA = '__outra__';
const ULTIMO_METODO_KEY = 'dindin:ultimoMetodo';
const OPCOES_PARCELAS = Array.from({ length: LIMITES.parcelasMax }, (_, i) => i + 1);

function lerUltimoMetodo() {
  try {
    return normalizarMetodo(localStorage.getItem(ULTIMO_METODO_KEY)) || 'PIX';
  } catch {
    return 'PIX';
  }
}

function salvarUltimoMetodo(metodo) {
  try {
    localStorage.setItem(ULTIMO_METODO_KEY, metodo);
  } catch {
    // Modo privado / bloqueado: segue apenas em memória.
  }
}

function listarCategoriasSugeridas(tipo, categoriasApi, lancamentos) {
  const entrada = tipo === 'ENTRADA';
  const base = entrada
    ? CATEGORIAS_ENTRADA
    : categoriasApi.length > 0
      ? categoriasApi.map((c) => c.nome)
      : CATEGORIAS_PADRAO;

  const vistos = new Set();
  const lista = [];
  [...base, ...lancamentos.filter((d) => isEntrada(d) === entrada).map((d) => d.categoria)].forEach((nome) => {
    if (!nome) return;
    const chave = nome.toLowerCase();
    if (vistos.has(chave)) return;
    vistos.add(chave);
    lista.push(nome);
  });
  return lista.length > 0 ? lista : ['Geral'];
}

// Primeira linha da planilha para lançamento rápido por teclado (Tab + Enter).
export default function QuickAddRow({ categorias, despesas, mes, onSave }) {
  const descricaoRef = useRef(null);
  const outraRef = useRef(null);
  const submittingRef = useRef(false);

  const sugestoesSaida = useMemo(
    () => listarCategoriasSugeridas('SAIDA', categorias, despesas),
    [categorias, despesas]
  );
  const sugestoesEntrada = useMemo(
    () => listarCategoriasSugeridas('ENTRADA', categorias, despesas),
    [categorias, despesas]
  );

  const [mesBase, setMesBase] = useState(mes);
  const [dataRegistro, setDataRegistro] = useState(() => dataPadraoDoMes(mes));
  const [tipo, setTipo] = useState('SAIDA');
  const [descricao, setDescricao] = useState('');
  const [categoria, setCategoria] = useState(() => sugestoesSaida[0] || 'Alimentação');
  const [outraCategoria, setOutraCategoria] = useState('');
  const [metodo, setMetodo] = useState(lerUltimoMetodo);
  const [parcelas, setParcelas] = useState(1);
  const [status, setStatus] = useState(() => statusPadrao(lerUltimoMetodo()));
  const [statusTocado, setStatusTocado] = useState(false);
  const [valor, setValor] = useState('');
  const [erro, setErro] = useState('');
  const [campoErro, setCampoErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  // Sincroniza a data sugerida ao trocar o mês aberto na barra superior.
  if (mes !== mesBase) {
    setMesBase(mes);
    setDataRegistro(dataPadraoDoMes(mes));
  }

  const entrada = tipo === 'ENTRADA';
  const opcoesCategoria = entrada ? sugestoesEntrada : sugestoesSaida;
  const categoriaValida =
    categoria === OUTRA || opcoesCategoria.includes(categoria) ? categoria : opcoesCategoria[0];
  const credito = !entrada && isCartaoCredito(metodo);

  function limparErro() {
    if (erro) setErro('');
    if (campoErro) setCampoErro('');
  }

  function handleTipoChange(novoTipo) {
    const novasOpcoes = novoTipo === 'ENTRADA' ? sugestoesEntrada : sugestoesSaida;
    setTipo(novoTipo);
    setCategoria(novasOpcoes[0] || OUTRA);
    setOutraCategoria('');
    if (!statusTocado) {
      setStatus(novoTipo === 'ENTRADA' ? 'PAGO' : statusPadrao(metodo));
    }
    limparErro();
  }

  function handleCategoriaChange(valorCat) {
    setCategoria(valorCat);
    limparErro();
    if (valorCat === OUTRA) {
      requestAnimationFrame(() => outraRef.current?.focus());
    }
  }

  function handleMetodoChange(novoMetodo) {
    setMetodo(novoMetodo);
    if (!isCartaoCredito(novoMetodo)) setParcelas(1);
    if (!statusTocado) setStatus(statusPadrao(novoMetodo));
    limparErro();
  }

  function alternarStatus() {
    setStatus((atual) => (atual === 'PAGO' ? 'PENDENTE' : 'PAGO'));
    setStatusTocado(true);
  }

  async function submeter() {
    if (submittingRef.current) return;

    if (!ehDataISOValida(dataRegistro)) {
      setCampoErro('dataRegistro');
      setErro('Informe uma data válida para o registro.');
      return;
    }

    const descTrim = descricao.trim();
    if (!descTrim) {
      setCampoErro('descricao');
      setErro(entrada ? 'Informe a descrição da entrada.' : 'Informe a descrição da despesa.');
      descricaoRef.current?.focus();
      return;
    }

    const catFinal = (categoriaValida === OUTRA ? outraCategoria : categoriaValida).trim();
    if (!catFinal) {
      setCampoErro('categoria');
      setErro('Informe o nome da categoria.');
      outraRef.current?.focus();
      return;
    }
    if (catFinal.length > LIMITES.categoria) {
      setCampoErro('categoria');
      setErro(`A categoria pode ter até ${LIMITES.categoria} caracteres.`);
      return;
    }

    const valorNum = parseValor(valor);
    if (Number.isNaN(valorNum) || valorNum <= 0) {
      setCampoErro('valor');
      setErro('Informe um valor válido maior que zero (ex.: 45,90).');
      return;
    }
    if (valorNum > LIMITES.valorMaximo) {
      setCampoErro('valor');
      setErro('O valor máximo por lançamento é R$ 10.000,00.');
      return;
    }

    const numParcelas = credito ? parcelas : 1;
    if (credito && Math.round(valorNum * 100) < numParcelas) {
      setCampoErro('parcelas');
      setErro('Cada parcela precisa ter pelo menos R$ 0,01.');
      return;
    }

    limparErro();
    submittingRef.current = true;
    setSalvando(true);

    try {
      await onSave({
        tipo,
        dataRegistro,
        mes: dataRegistro.slice(0, 7),
        descricao: descTrim,
        valor: valorNum,
        categoria: catFinal,
        metodoPagamento: entrada ? 'PIX' : metodo,
        parcelas: numParcelas,
        status
      });

      if (!entrada) salvarUltimoMetodo(metodo);
      setDescricao('');
      setValor('');
      setParcelas(1);
      if (categoriaValida === OUTRA) {
        setCategoria(catFinal);
        setOutraCategoria('');
      }
      requestAnimationFrame(() => descricaoRef.current?.focus());
    } catch (err) {
      if (err?.kind === 'validation' && Array.isArray(err.issues) && err.issues.length > 0) {
        const c = err.issues[0]?.path?.[0] || '';
        setCampoErro(String(c));
        setErro('Dados recusados pelo servidor. Confira os campos da linha.');
      } else if (err?.kind === 'network') {
        setErro('Sem conexão com o servidor. O lançamento não foi salvo.');
      } else {
        setErro('Não foi possível salvar este lançamento agora.');
      }
    } finally {
      submittingRef.current = false;
      setSalvando(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      submeter();
    }
  }

  const rotuloStatusAtual = (entrada ? ROTULOS_STATUS_ENTRADA : ROTULOS_STATUS)[status];

  return (
    <>
      <tr className="quick-add-row">
        <td className="col-idx money" aria-hidden="true">+</td>

        <td className="col-data">
          <label htmlFor="quick-data" className="sr-only">Data do registro</label>
          <input
            id="quick-data"
            type="date"
            className={`cell-input cell-date money ${campoErro === 'dataRegistro' ? 'invalid' : ''}`}
            value={dataRegistro}
            disabled={salvando}
            onChange={(e) => {
              setDataRegistro(e.target.value);
              limparErro();
            }}
            onKeyDown={handleKeyDown}
          />
        </td>

        <td className="col-desc">
          <label htmlFor="quick-descricao" className="sr-only">Descrição do novo lançamento</label>
          <input
            id="quick-descricao"
            ref={descricaoRef}
            type="text"
            className={`cell-input ${campoErro === 'descricao' ? 'invalid' : ''}`}
            placeholder="Novo lançamento rápido (descrição)…"
            maxLength={LIMITES.descricao}
            value={descricao}
            disabled={salvando}
            onChange={(e) => {
              setDescricao(e.target.value);
              limparErro();
            }}
            onKeyDown={handleKeyDown}
          />
        </td>

        <td className="col-tipo">
          <label htmlFor="quick-tipo" className="sr-only">Tipo</label>
          <select
            id="quick-tipo"
            className="cell-select"
            value={tipo}
            disabled={salvando}
            onChange={(e) => handleTipoChange(e.target.value)}
          >
            <option value="SAIDA">− Saída</option>
            <option value="ENTRADA">+ Entrada</option>
          </select>
        </td>

        <td className="col-cat">
          {categoriaValida === OUTRA ? (
            <input
              ref={outraRef}
              type="text"
              aria-label="Nova categoria"
              className={`cell-input ${campoErro === 'categoria' ? 'invalid' : ''}`}
              placeholder="Categoria… (Esc volta)"
              maxLength={LIMITES.categoria}
              value={outraCategoria}
              disabled={salvando}
              onChange={(e) => {
                setOutraCategoria(e.target.value);
                limparErro();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setCategoria(opcoesCategoria[0]);
                  setOutraCategoria('');
                  limparErro();
                } else {
                  handleKeyDown(e);
                }
              }}
            />
          ) : (
            <>
              <label htmlFor="quick-categoria" className="sr-only">Categoria</label>
              <select
                id="quick-categoria"
                className={`cell-select ${campoErro === 'categoria' ? 'invalid' : ''}`}
                value={categoriaValida}
                disabled={salvando}
                onChange={(e) => handleCategoriaChange(e.target.value)}
              >
                {opcoesCategoria.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
                <option value={OUTRA}>+ Outra…</option>
              </select>
            </>
          )}
        </td>

        <td className="col-metodo">
          {entrada ? (
            <span className="cell-dash" aria-label="Sem forma de pagamento">—</span>
          ) : (
            <>
              <label htmlFor="quick-metodo" className="sr-only">Forma de pagamento</label>
              <select
                id="quick-metodo"
                className="cell-select"
                value={metodo}
                disabled={salvando}
                onChange={(e) => handleMetodoChange(e.target.value)}
              >
                {METODOS_PAGAMENTO.map((m) => (
                  <option key={m} value={m}>{ROTULOS_METODO[m]}</option>
                ))}
              </select>
            </>
          )}
        </td>

        <td className="col-parcela">
          {credito ? (
            <>
              <label htmlFor="quick-parcelas" className="sr-only">Parcelas</label>
              <select
                id="quick-parcelas"
                className={`cell-select money ${campoErro === 'parcelas' ? 'invalid' : ''}`}
                value={parcelas}
                disabled={salvando}
                onChange={(e) => {
                  setParcelas(Number(e.target.value));
                  limparErro();
                }}
              >
                {OPCOES_PARCELAS.map((n) => (
                  <option key={n} value={n}>{n}x</option>
                ))}
              </select>
            </>
          ) : (
            <span className="cell-dash money">{entrada ? '—' : '1x'}</span>
          )}
        </td>

        <td className="col-status">
          <button
            type="button"
            className={`stamp stamp-btn ${status === 'PAGO' ? 'stamp-pago' : 'stamp-pend'}`}
            onClick={alternarStatus}
            disabled={salvando}
            aria-label={`Status do novo lançamento: ${rotuloStatusAtual}. Clique para alternar`}
          >
            {rotuloStatusAtual}
          </button>
        </td>

        <td className="col-valor num">
          <label htmlFor="quick-valor" className="sr-only">Valor em reais</label>
          <input
            id="quick-valor"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            className={`cell-input num money ${campoErro === 'valor' ? 'invalid' : ''}`}
            value={valor}
            disabled={salvando}
            onChange={(e) => {
              setValor(e.target.value);
              limparErro();
            }}
            onBlur={() => {
              const n = parseValor(valor);
              if (!Number.isNaN(n) && n > 0) setValor(formatDecimal(n));
            }}
            onKeyDown={handleKeyDown}
          />
        </td>

        <td className="col-actions">
          <button
            type="button"
            className="btn btn-primary btn-xs quick-submit"
            onClick={submeter}
            disabled={salvando}
            title="Salvar na planilha (Enter)"
          >
            <CornerDownLeft size={13} aria-hidden="true" />
            {salvando ? '…' : 'Lançar'}
          </button>
        </td>
      </tr>

      {erro && (
        <tr className="quick-error-row">
          <td colSpan={10}>
            <div className="quick-error" role="alert">
              <CircleAlert size={14} aria-hidden="true" />
              <span>{erro}</span>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
