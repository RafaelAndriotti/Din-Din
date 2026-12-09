import React from 'react';
import { Search, X } from 'lucide-react';

export default function ExpenseFilters({
  searchTerm,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  typeFilter,
  onTypeFilterChange,
  categoryFilter,
  onCategoryFilterChange,
  categories,
  sortKey,
  sortDir,
  onMobileSortChange,
  counts,
  onClearAll
}) {
  const statusOptions = [
    { value: 'all', label: 'Todos', count: counts.all },
    { value: 'pending', label: 'Pendentes', count: counts.pending },
    { value: 'paid', label: 'Pagos', count: counts.paid }
  ];

  const temFiltroAtivo =
    Boolean(searchTerm.trim()) ||
    statusFilter !== 'all' ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all';

  const mobileSortValue = `${sortKey}:${sortDir}`;

  return (
    <div className="sheet-toolbar" role="region" aria-label="Filtros da planilha">
      <div className="search">
        <label htmlFor="busca" className="sr-only">Filtrar lançamentos</label>
        <Search size={15} className="search-icon" aria-hidden="true" />
        <input
          id="busca"
          type="search"
          className="input"
          placeholder="Filtrar por descrição ou categoria… (/)"
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
          autoComplete="off"
        />
        {searchTerm && (
          <button
            type="button"
            className="search-clear"
            aria-label="Limpar busca"
            onClick={() => onSearchChange('')}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="filters-row">
        <div className="segmented" role="group" aria-label="Status">
          {statusOptions.map(({ value, label, count }) => (
            <button
              key={value}
              type="button"
              aria-pressed={statusFilter === value}
              onClick={() => onStatusFilterChange(value)}
            >
              {label} <span className="count">{count}</span>
            </button>
          ))}
        </div>

        <div className="select-wrap">
          <label htmlFor="filtro-tipo" className="sr-only">Tipo de lançamento</label>
          <select
            id="filtro-tipo"
            className="select"
            value={typeFilter}
            onChange={(e) => onTypeFilterChange(e.target.value)}
          >
            <option value="all">Entradas e saídas</option>
            <option value="SAIDA">Apenas saídas</option>
            <option value="ENTRADA">Apenas entradas</option>
          </select>
        </div>

        <div className="select-wrap">
          <label htmlFor="filtro-categoria" className="sr-only">Categoria</label>
          <select
            id="filtro-categoria"
            className="select"
            value={categoryFilter}
            onChange={(e) => onCategoryFilterChange(e.target.value)}
          >
            <option value="all">Todas as categorias</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>

        <div className="select-wrap show-mobile-sort">
          <label htmlFor="filtro-ordem-mobile" className="sr-only">Ordenar</label>
          <select
            id="filtro-ordem-mobile"
            className="select"
            value={mobileSortValue}
            onChange={(e) => {
              const [k, d] = e.target.value.split(':');
              onMobileSortChange(k, d);
            }}
          >
            <option value="dataRegistro:desc">Data (mais recentes)</option>
            <option value="dataRegistro:asc">Data (mais antigas)</option>
            <option value="id:desc">Ordem de cadastro</option>
            <option value="valor:desc">Maior valor</option>
            <option value="valor:asc">Menor valor</option>
            <option value="descricao:asc">Descrição (A–Z)</option>
          </select>
        </div>

        {temFiltroAtivo && (
          <button type="button" className="btn btn-secondary btn-xs" onClick={onClearAll}>
            <X size={13} aria-hidden="true" />
            Limpar
          </button>
        )}
      </div>
    </div>
  );
}
