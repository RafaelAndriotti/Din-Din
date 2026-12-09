import React from 'react';
import { formatCurrency, isPago, paraCentavos, pluralize, somarMoeda } from '../utils/format';
import { isEntrada } from '../utils/despesas';

export function FaltaPagarSkeleton() {
  return (
    <section className="summary-strip" aria-busy="true" aria-label="Carregando resumo do mês">
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="summary-cell">
          <div className="skel" style={{ width: 84, height: 12 }} />
          <div className="skel" style={{ width: 128, height: 22, marginTop: 8 }} />
          <div className="skel" style={{ width: 96, height: 11, marginTop: 6 }} />
        </div>
      ))}
    </section>
  );
}

// Faixa superior estilo células-resumo de planilha: sempre considera o mês inteiro
// (independente de busca textual), usando centavos inteiros para evitar "-R$ 0,00".
// Clicar em Falta pagar, Entradas, Saídas ou Já pago filtra (ou limpa o filtro) direto na grade.
export default function FaltaPagar({
  lancamentos,
  statusFilter,
  typeFilter,
  onToggleStatusFilter,
  onToggleTypeFilter
}) {
  const entradas = lancamentos.filter(isEntrada);
  const saidas = lancamentos.filter((d) => !isEntrada(d));
  const pendentes = saidas.filter((d) => !isPago(d));
  const pagas = saidas.filter(isPago);

  const totalEntradas = somarMoeda(entradas);
  const totalSaidas = somarMoeda(saidas);
  const totalPendente = somarMoeda(pendentes);
  const totalPago = somarMoeda(pagas);

  const saldoCentavos = paraCentavos(totalEntradas) - paraCentavos(totalSaidas);
  const saldo = saldoCentavos === 0 ? 0 : saldoCentavos / 100;

  return (
    <section className="summary-strip" aria-label="Resumo financeiro do mês">
      <button
        type="button"
        className={`summary-cell summary-cell-btn is-owed-cell ${statusFilter === 'pending' && typeFilter === 'SAIDA' ? 'is-active' : ''}`}
        onClick={() => onToggleStatusFilter('pending', 'SAIDA')}
        aria-pressed={statusFilter === 'pending' && typeFilter === 'SAIDA'}
      >
        <span className="cell-label">Falta pagar</span>
        <span className={`cell-value money ${pendentes.length > 0 ? 'is-owed' : ''}`}>
          {formatCurrency(totalPendente)}
        </span>
        <span className="cell-meta">
          {pendentes.length > 0
            ? pluralize(pendentes.length, 'saída pendente', 'saídas pendentes')
            : 'Tudo em dia'}
        </span>
      </button>

      <button
        type="button"
        className={`summary-cell summary-cell-btn ${typeFilter === 'ENTRADA' && statusFilter === 'all' ? 'is-active' : ''}`}
        onClick={() => onToggleTypeFilter('ENTRADA')}
        aria-pressed={typeFilter === 'ENTRADA' && statusFilter === 'all'}
      >
        <span className="cell-label">Entradas</span>
        <span className="cell-value money is-positive">
          {totalEntradas > 0 ? `+ ${formatCurrency(totalEntradas)}` : formatCurrency(0)}
        </span>
        <span className="cell-meta">
          {pluralize(entradas.length, 'lançamento', 'lançamentos')}
        </span>
      </button>

      <button
        type="button"
        className={`summary-cell summary-cell-btn ${typeFilter === 'SAIDA' && statusFilter === 'all' ? 'is-active' : ''}`}
        onClick={() => onToggleTypeFilter('SAIDA')}
        aria-pressed={typeFilter === 'SAIDA' && statusFilter === 'all'}
      >
        <span className="cell-label">Saídas</span>
        <span className="cell-value money">{formatCurrency(totalSaidas)}</span>
        <span className="cell-meta">
          {pluralize(saidas.length, 'despesa', 'despesas')}
        </span>
      </button>

      <button
        type="button"
        className={`summary-cell summary-cell-btn ${statusFilter === 'paid' && typeFilter === 'SAIDA' ? 'is-active' : ''}`}
        onClick={() => onToggleStatusFilter('paid', 'SAIDA')}
        aria-pressed={statusFilter === 'paid' && typeFilter === 'SAIDA'}
      >
        <span className="cell-label">Já pago</span>
        <span className="cell-value money is-muted">{formatCurrency(totalPago)}</span>
        <span className="cell-meta">
          {pluralize(pagas.length, 'quitada', 'quitadas')}
        </span>
      </button>

      <div className="summary-cell summary-balance">
        <span className="cell-label">Saldo do mês</span>
        <span
          className={`cell-value money ${
            saldoCentavos < 0 ? 'is-owed' : saldoCentavos > 0 ? 'is-positive' : ''
          }`}
        >
          {saldoCentavos > 0 ? `+ ${formatCurrency(saldo)}` : formatCurrency(saldo)}
        </span>
        <span className="cell-meta">Entradas − Saídas</span>
      </div>
    </section>
  );
}
