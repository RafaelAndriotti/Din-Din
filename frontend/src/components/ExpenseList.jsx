import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, CloudOff, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import QuickAddRow from './QuickAddRow';
import { formatCurrency, isPago, paraCentavos, pluralize, somarMoeda } from '../utils/format';
import {
  corDaCategoria,
  isEntrada,
  rotuloDesmarcar,
  rotuloMarcar,
  rotuloMetodo,
  rotuloPagamento,
  rotuloParcelaCurto,
  rotuloStatus
} from '../utils/despesas';
import { formatarDataBR } from '../utils/meses';

const COLUNAS_ORDENAVEIS = [
  { key: 'dataRegistro', label: 'Data', className: 'col-data' },
  { key: 'descricao', label: 'Descrição', className: 'col-desc' },
  { key: 'tipo', label: 'Tipo', className: 'col-tipo' },
  { key: 'categoria', label: 'Categoria', className: 'col-cat' },
  { key: 'metodo', label: 'Pagamento', className: 'col-metodo' },
  { key: 'parcelas', label: 'Parcela', className: 'col-parcela' },
  { key: 'status', label: 'Status', className: 'col-status' },
  { key: 'valor', label: 'Valor', className: 'col-valor num' }
];

export function StatusBadge({ despesa, fresh = false, onToggle, disabled = false }) {
  const pago = isPago(despesa);
  const texto = rotuloStatus(despesa);
  const classes = `stamp ${pago ? 'stamp-pago' : 'stamp-pend'} ${fresh ? 'fresh' : ''}`;

  if (onToggle) {
    const acao = pago ? rotuloDesmarcar(despesa) : rotuloMarcar(despesa);
    return (
      <button
        type="button"
        className={`${classes} stamp-btn`}
        onClick={onToggle}
        disabled={disabled}
        aria-label={`${texto} (${despesa.descricao}). Clique para: ${acao.toLowerCase()}`}
        title={acao}
      >
        {texto}
      </button>
    );
  }

  return <span className={classes}>{texto}</span>;
}

export function Valor({ item, className = '' }) {
  const entrada = isEntrada(item);
  return (
    <span className={`${className} money ${entrada ? 'is-entrada' : ''}`}>
      {entrada && <span aria-hidden="true">+ </span>}
      {formatCurrency(item.valor)}
    </span>
  );
}

export function CategoryDot({ nome, categorias, small = false }) {
  return (
    <span
      className={`dot ${small ? 'sm' : ''}`}
      style={{ background: corDaCategoria(nome, categorias) }}
      aria-hidden="true"
    />
  );
}

function ListSkeleton() {
  return (
    <div className="skel-sheet" aria-busy="true" aria-label="Carregando planilha">
      {[68, 52, 60, 46, 58].map((w, idx) => (
        <div key={idx} className="skel-row">
          <div className="skel" style={{ height: 13, width: `${w}%` }} />
          <div className="skel" style={{ height: 13, width: 90 }} />
          <div className="skel" style={{ height: 13, width: 80 }} />
        </div>
      ))}
    </div>
  );
}

export function LoadError({ onRetry }) {
  return (
    <section className="sheet-frame">
      <div className="empty err" role="alert">
        <CloudOff size={26} aria-hidden="true" />
        <h3>Não foi possível carregar a planilha</h3>
        <p>Verifique sua conexão com o servidor e tente novamente. Nenhum dado foi perdido.</p>
        <div className="empty-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onRetry}>
            <RefreshCw size={16} aria-hidden="true" />
            Tentar de novo
          </button>
        </div>
      </div>
    </section>
  );
}

function SortIcon({ active, dir }) {
  if (!active) return <ArrowUpDown size={12} className="sort-icon idle" aria-hidden="true" />;
  return dir === 'asc'
    ? <ArrowUp size={12} className="sort-icon" aria-hidden="true" />
    : <ArrowDown size={12} className="sort-icon" aria-hidden="true" />;
}

export default function ExpenseList({
  loading,
  toolbar,
  despesas,
  allDespesas = [],
  totalCount,
  categorias,
  mes,
  sortKey = 'dataRegistro',
  sortDir = 'desc',
  onSortColumn,
  onQuickSave,
  onOpenNew,
  onClearFilters,
  onOpenDetails,
  onEdit,
  onDelete,
  onTogglePaid,
  togglingIds = new Set(),
  carimbadaId
}) {
  if (loading) {
    return (
      <section className="sheet-frame" aria-busy="true">
        <ListSkeleton />
      </section>
    );
  }

  const entradasVisiveis = despesas.filter(isEntrada);
  const saidasVisiveis = despesas.filter((d) => !isEntrada(d));
  const somaEntradas = somarMoeda(entradasVisiveis);
  const somaSaidas = somarMoeda(saidasVisiveis);
  const saldoCentavos = paraCentavos(somaEntradas) - paraCentavos(somaSaidas);
  const saldoLiquido = saldoCentavos === 0 ? 0 : saldoCentavos / 100;
  const temEntradaVisivel = entradasVisiveis.length > 0;
  const temSaidaVisivel = saidasVisiveis.length > 0;

  return (
    <section className="sheet-frame" aria-labelledby="lista-titulo">
      <h2 id="lista-titulo" className="sr-only" tabIndex={-1}>
        Planilha de lançamentos ({despesas.length})
      </h2>

      {toolbar}

      <div className="sheet-scroll">
        <table className="expenses-table">
          <caption className="sr-only">Planilha de entradas e saídas do mês</caption>
          <thead>
            <tr>
              <th scope="col" className="col-idx">#</th>
              {COLUNAS_ORDENAVEIS.map((col) => {
                const ativa = sortKey === col.key;
                const ariaSort = ativa ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
                return (
                  <th key={col.key} scope="col" className={col.className} aria-sort={ariaSort}>
                    <button
                      type="button"
                      className={`th-sort ${col.className.includes('num') ? 'is-num' : ''} ${ativa ? 'is-sorted' : ''}`}
                      onClick={() => onSortColumn(col.key)}
                    >
                      <span>{col.label}</span>
                      <SortIcon active={ativa} dir={sortDir} />
                    </button>
                  </th>
                );
              })}
              <th scope="col" className="col-actions">Ações</th>
            </tr>
          </thead>

          <tbody>
            {onQuickSave && (
              <QuickAddRow
                categorias={categorias}
                despesas={allDespesas}
                mes={mes}
                onSave={onQuickSave}
              />
            )}

            {despesas.length === 0 ? (
              <tr className="sheet-empty-row">
                <td colSpan={10}>
                  {totalCount === 0 ? (
                    <div className="sheet-empty-inline">
                      <span>Nenhum lançamento registrado neste mês. Use a primeira linha acima e pressione <b>Enter</b>, ou abra o formulário completo.</span>
                      <button type="button" className="btn btn-secondary btn-xs" onClick={onOpenNew}>
                        <Plus size={14} aria-hidden="true" />
                        Formulário completo
                      </button>
                    </div>
                  ) : (
                    <div className="sheet-empty-inline">
                      <span>Nenhuma linha corresponde aos filtros atuais.</span>
                      <button type="button" className="btn btn-secondary btn-xs" onClick={onClearFilters}>
                        Limpar filtros
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              despesas.map((item, idx) => {
                const pago = isPago(item);
                const entrada = isEntrada(item);
                const bloqueada = togglingIds.has(item.id);
                return (
                  <tr key={item.id} className={pago && !entrada ? 'is-paid' : undefined}>
                    <td className="col-idx money">{idx + 1}</td>
                    <td className="col-data money">
                      <span className="data-cell">{formatarDataBR(item.dataRegistro)}</span>
                    </td>
                    <td className="col-desc">
                      <button
                        type="button"
                        className="desc-btn"
                        onClick={() => onOpenDetails(item)}
                      >
                        {item.descricao}
                      </button>
                    </td>
                    <td className="col-tipo">
                      <span className={`tipo-tag ${entrada ? 'is-entrada' : 'is-saida'}`}>
                        {entrada ? '+ Entrada' : '− Saída'}
                      </span>
                    </td>
                    <td className="col-cat">
                      <span className="cat">
                        <CategoryDot nome={item.categoria} categorias={categorias} small />
                        <span className="cat-name">{item.categoria || 'Sem categoria'}</span>
                      </span>
                    </td>
                    <td className="col-metodo">
                      {entrada ? (
                        <span className="cell-dash">—</span>
                      ) : (
                        rotuloMetodo(item.metodoPagamento)
                      )}
                    </td>
                    <td className="col-parcela money">
                      {rotuloParcelaCurto(item)}
                    </td>
                    <td className="col-status">
                      <StatusBadge
                        despesa={item}
                        fresh={item.id === carimbadaId}
                        onToggle={() => onTogglePaid(item)}
                        disabled={bloqueada}
                      />
                    </td>
                    <td className="col-valor num">
                      <Valor item={item} className="val" />
                    </td>
                    <td className="col-actions">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-btn sm"
                          aria-label={`Editar ${item.descricao}`}
                          title="Editar"
                          onClick={() => onEdit(item)}
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="icon-btn sm danger"
                          aria-label={`Excluir ${item.descricao}`}
                          title="Excluir"
                          onClick={() => onDelete(item)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>

          {despesas.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={5} className="tfoot-count money">
                  {despesas.length === totalCount
                    ? pluralize(totalCount, 'linha registrada', 'linhas registradas')
                    : `Exibindo ${despesas.length} de ${totalCount} linhas`}
                </td>
                <td colSpan={3} className="tfoot-sub money">
                  {temEntradaVisivel && temSaidaVisivel ? (
                    <>
                      Entradas: <span className="is-entrada">+ {formatCurrency(somaEntradas)}</span>
                      {' · '}
                      Saídas: <span>{formatCurrency(somaSaidas)}</span>
                    </>
                  ) : temEntradaVisivel ? (
                    'Total de entradas exibidas'
                  ) : (
                    'Total de saídas exibidas'
                  )}
                </td>
                <td className="col-valor num tfoot-total money">
                  {temEntradaVisivel && temSaidaVisivel ? (
                    <span className={saldoCentavos < 0 ? 'is-owed' : saldoCentavos > 0 ? 'is-entrada' : ''}>
                      {saldoCentavos > 0 ? `+ ${formatCurrency(saldoLiquido)}` : formatCurrency(saldoLiquido)}
                    </span>
                  ) : temEntradaVisivel ? (
                    <span className="is-entrada">+ {formatCurrency(somaEntradas)}</span>
                  ) : (
                    <span>{formatCurrency(somaSaidas)}</span>
                  )}
                </td>
                <td className="col-actions" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Visão mobile compacta (< 760px) */}
      <div className="mobile-ledger">
        {despesas.length === 0 ? (
          <div className="empty">
            <h3>{totalCount === 0 ? 'Nenhum lançamento neste mês' : 'Nada encontrado'}</h3>
            <p>
              {totalCount === 0
                ? 'Toque em "Novo lançamento" abaixo para registrar sua primeira entrada ou saída.'
                : 'Nenhuma linha corresponde aos filtros selecionados.'}
            </p>
            <div className="empty-actions">
              {totalCount === 0 ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={onOpenNew}>
                  <Plus size={16} aria-hidden="true" />
                  Novo lançamento
                </button>
              ) : (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onClearFilters}>
                  Limpar filtros
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <ul className="cards">
              {despesas.map((item) => {
                const pago = isPago(item);
                const entrada = isEntrada(item);
                const dataCurta = item.dataRegistro ? `${formatarDataBR(item.dataRegistro)} · ` : '';
                return (
                  <li key={item.id} className={pago && !entrada ? 'is-paid' : undefined}>
                    <div className="item-row">
                      <button type="button" className="item-main" onClick={() => onOpenDetails(item)}>
                        <span className="item-title">{item.descricao}</span>
                        <span className="item-meta">
                          <CategoryDot nome={item.categoria} categorias={categorias} small />
                          <span className="item-meta-text money">
                            {dataCurta}{item.categoria || 'Sem categoria'} · {rotuloPagamento(item) ?? rotuloMetodo(item.metodoPagamento)}
                          </span>
                        </span>
                      </button>
                      <div className="item-right">
                        <Valor item={item} className="item-val" />
                        <StatusBadge
                          despesa={item}
                          fresh={item.id === carimbadaId}
                          onToggle={() => onTogglePaid(item)}
                          disabled={togglingIds.has(item.id)}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="mobile-tfoot money">
              <span>{pluralize(despesas.length, 'linha', 'linhas')}</span>
              <strong>
                {temEntradaVisivel && temSaidaVisivel
                  ? `Saldo: ${formatCurrency(saldoLiquido)}`
                  : temEntradaVisivel
                    ? `Entradas: + ${formatCurrency(somaEntradas)}`
                    : `Total: ${formatCurrency(somaSaidas)}`}
              </strong>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
