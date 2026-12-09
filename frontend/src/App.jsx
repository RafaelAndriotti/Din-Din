import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, TriangleAlert } from 'lucide-react';
import Header from './components/Header';
import FaltaPagar, { FaltaPagarSkeleton } from './components/FaltaPagar';
import ExpenseFilters from './components/ExpenseFilters';
import ExpenseList, { LoadError } from './components/ExpenseList';
import ExpenseModal from './components/ExpenseModal';
import ExpenseDetailsModal from './components/ExpenseDetailsModal';
import ImportModal from './components/ImportModal';
import Login from './components/Login';
import Toast from './components/Toast';
import useDelayedFlag from './hooks/useDelayedFlag';
import {
  getDespesas, getCategorias, createDespesa, updateDespesa, deleteDespesa, importarDespesasEmLote,
  temSessao, sair, quandoPerderSessao
} from './services/api';
import { isPago } from './utils/format';
import { isEntrada, rotuloMetodo, rotuloStatus } from './utils/despesas';
import { mesAtual, rotuloMes } from './utils/meses';
import './App.css';

const TOAST_DURACAO = 5000;
const CARIMBO_DURACAO = 700;

function mensagemDeErro(err) {
  if (err?.kind === 'network') return 'Sem conexão com o servidor.';
  if (err?.kind === 'not_found') return 'Esse lançamento não existe mais.';
  if (err?.kind === 'validation') return 'Os dados não são aceitos pelo servidor.';
  if (err?.kind === 'rate_limit') return 'Muitas requisições seguidas. Aguarde um instante.';
  return 'O servidor encontrou um erro.';
}

export default function App() {
  const [logado, setLogado] = useState(temSessao);
  const [demoSemLogin, setDemoSemLogin] = useState(false);
  const [aviso, setAviso] = useState(null);

  useEffect(() => quandoPerderSessao(() => {
    setAviso('Sua sessão expirou. Entre de novo.');
    setDemoSemLogin(false);
    setLogado(false);
  }), []);

  function handleSair() {
    sair();
    setAviso(null);
    setDemoSemLogin(false);
    setLogado(false);
  }

  function handleEntrar() {
    setAviso(null);
    setDemoSemLogin(false);
    setLogado(true);
  }

  return logado || demoSemLogin ? (
    <Painel onSair={handleSair} />
  ) : (
    <Login
      aviso={aviso}
      onEntrar={handleEntrar}
      onEntrarDemo={import.meta.env.DEV ? () => setDemoSemLogin(true) : undefined}
    />
  );
}

function compararLinhas(a, b, sortKey, sortDir) {
  const fator = sortDir === 'asc' ? 1 : -1;
  let cmp = 0;

  switch (sortKey) {
    case 'dataRegistro':
      cmp = (a.dataRegistro || '').localeCompare(b.dataRegistro || '');
      break;
    case 'descricao':
      cmp = (a.descricao || '').localeCompare(b.descricao || '', 'pt-BR');
      break;
    case 'tipo':
      cmp = (a.tipo || 'SAIDA').localeCompare(b.tipo || 'SAIDA', 'pt-BR');
      break;
    case 'categoria':
      cmp = (a.categoria || '').localeCompare(b.categoria || '', 'pt-BR');
      break;
    case 'metodo': {
      const ma = isEntrada(a) ? '' : rotuloMetodo(a.metodoPagamento);
      const mb = isEntrada(b) ? '' : rotuloMetodo(b.metodoPagamento);
      cmp = ma.localeCompare(mb, 'pt-BR');
      break;
    }
    case 'parcelas':
      cmp = (Number(a.parcelas) || 1) - (Number(b.parcelas) || 1);
      break;
    case 'status':
      cmp = rotuloStatus(a).localeCompare(rotuloStatus(b), 'pt-BR');
      break;
    case 'valor':
      cmp = (Number(a.valor) || 0) - (Number(b.valor) || 0);
      break;
    case 'id':
    default:
      cmp = (a.id || 0) - (b.id || 0);
      break;
  }

  if (cmp === 0) cmp = (b.id || 0) - (a.id || 0);
  return cmp * fator;
}

function Painel({ onSair }) {
  const [mes, setMes] = useState(mesAtual);
  const mesRef = useRef(mes);
  const [mesCarregado, setMesCarregado] = useState(null);
  const mesCarregadoRef = useRef(null);

  const [despesas, setDespesas] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [status, setStatus] = useState('loading');
  const [loading, setLoading] = useState(true);

  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);
  const [carimbadaId, setCarimbadaId] = useState(null);
  const carimboTimer = useRef(null);

  const [togglingIds, setTogglingIds] = useState(() => new Set());
  const togglingIdsRef = useRef(new Set());

  // Rastreia todas as exclusões aguardando expiração do "Desfazer" ou ainda em voo na rede.
  const pendingDeletesRef = useRef(new Map());
  // Em modo demonstração (API offline), guarda em memória lançamentos importados/criados por mês.
  const demoExtrasPorMesRef = useRef(new Map());
  const demoSeqRef = useRef(10_000);

  const toastRef = useRef(null);
  const toastSeq = useRef(0);
  const loadDataRef = useRef(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortKey, setSortKey] = useState('id');
  const [sortDir, setSortDir] = useState('desc');

  useEffect(() => () => clearTimeout(carimboTimer.current), []);

  const closeToast = useCallback((id, motivo) => {
    const atual = toastRef.current;
    if (!atual || atual.id !== id) return;
    toastRef.current = null;
    setToast(null);
    if (motivo === 'action') atual.onAction?.();
    else atual.onExpire?.();
  }, []);

  const showToast = useCallback((opcoes) => {
    const anterior = toastRef.current;
    toastSeq.current += 1;
    const novo = { id: toastSeq.current, variant: 'success', duration: TOAST_DURACAO, ...opcoes };
    toastRef.current = novo;
    setToast(novo);
    anterior?.onExpire?.();
  }, []);

  const estaPendenteDeExclusao = useCallback((item) => {
    for (const pendente of pendingDeletesRef.current.values()) {
      if (item.id === pendente.id) return true;
      if (pendente.compraId && item.compraId === pendente.compraId) return true;
    }
    return false;
  }, []);

  const aplicarDespesas = useCallback((pedido, resultado) => {
    if (resultado.data) {
      const base = resultado.data;
      const extrasDemo = resultado.isFallback ? (demoExtrasPorMesRef.current.get(pedido) || []) : [];
      const combinadas = [...extrasDemo, ...base];
      setDespesas(combinadas.filter((d) => !estaPendenteDeExclusao(d)));
      setMesCarregado(pedido);
      mesCarregadoRef.current = pedido;
      setStatus(resultado.isFallback ? 'demo' : 'ready');
    } else if (mesCarregadoRef.current === pedido) {
      // Falha ao recarregar o mês já aberto: preserva as linhas atuais e alerta no toast.
      showToast({
        variant: 'error',
        message: `Não foi possível atualizar a planilha. ${mensagemDeErro(resultado.error)}`,
        actionLabel: 'Tentar de novo',
        onAction: () => loadDataRef.current?.()
      });
    } else {
      // Falha ao abrir um mês novo: limpa linhas do mês anterior para nunca exibir mês errado.
      setDespesas([]);
      setMesCarregado(null);
      mesCarregadoRef.current = null;
      setStatus('error');
    }
    setLoading(false);
  }, [estaPendenteDeExclusao, showToast]);

  // Categorias pertencem à conta (não mudam a cada troca de mês): busca ao abrir e no Recarregar.
  useEffect(() => {
    let ativo = true;
    getCategorias().then((cats) => {
      if (ativo) setCategorias(cats);
    });
    return () => {
      ativo = false;
    };
  }, []);

  // Carrega os lançamentos sempre que o mês selecionado muda.
  useEffect(() => {
    let ativo = true;
    getDespesas(mes).then((resultado) => {
      if (ativo) aplicarDespesas(mes, resultado);
    });
    return () => {
      ativo = false;
    };
  }, [mes, aplicarDespesas]);

  const loadData = useCallback(() => {
    const pedido = mesRef.current;
    setLoading(true);
    return Promise.all([getDespesas(pedido), getCategorias()]).then(([resultado, cats]) => {
      setCategorias(cats);
      if (pedido === mesRef.current) aplicarDespesas(pedido, resultado);
    });
  }, [aplicarDespesas]);

  useEffect(() => {
    loadDataRef.current = loadData;
  }, [loadData]);

  function irParaMes(novo) {
    if (novo === mes) return;
    mesRef.current = novo;
    setLoading(true);
    setMes(novo);
  }

  // Envia imediatamente todas as exclusões ainda aguardando o timer "Desfazer"
  // (usado ao fechar a aba e ANTES de limpar o token no logout).
  const efetivarExclusoesPendentes = useCallback(() => {
    for (const [id, registro] of pendingDeletesRef.current.entries()) {
      if (!registro.enviado) {
        registro.enviado = true;
        deleteDespesa(id, { keepalive: true }).catch(() => {});
      }
      pendingDeletesRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', efetivarExclusoesPendentes);
    return () => window.removeEventListener('pagehide', efetivarExclusoesPendentes);
  }, [efetivarExclusoesPendentes]);

  function handleLogout() {
    toastRef.current = null;
    efetivarExclusoesPendentes();
    onSair();
  }

  // Atalhos de planilha: "/" foca a busca, "n" foca a linha rápida (ou abre modal no celular).
  useEffect(() => {
    function handleAtalhos(e) {
      if (modal || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) {
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        document.getElementById('busca')?.focus();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        const campoRapido = document.getElementById('quick-descricao');
        if (campoRapido && campoRapido.offsetParent !== null) {
          campoRapido.focus();
        } else {
          setModal({ type: 'form' });
        }
      }
    }
    window.addEventListener('keydown', handleAtalhos);
    return () => window.removeEventListener('keydown', handleAtalhos);
  }, [modal]);

  const aguardandoMes = loading && mesCarregado !== mes;
  const showSkeleton = useDelayedFlag(aguardandoMes, 250);

  const closeModal = useCallback(() => setModal(null), []);
  const openNew = useCallback(() => setModal({ type: 'form' }), []);
  const openImport = useCallback(() => setModal({ type: 'import' }), []);

  async function handleImport(lancamentos) {
    if (status === 'demo') {
      const criadosDemo = lancamentos.map((l) => {
        demoSeqRef.current += 1;
        return {
          ...l,
          id: demoSeqRef.current,
          mes: l.mes || mesRef.current,
          parcelaAtual: null,
          compraId: null
        };
      });

      criadosDemo.forEach((item) => {
        const listaMes = demoExtrasPorMesRef.current.get(item.mes) || [];
        demoExtrasPorMesRef.current.set(item.mes, [item, ...listaMes]);
      });

      const doMesAberto = criadosDemo.filter((d) => d.mes === mesRef.current);
      if (doMesAberto.length > 0) {
        setDespesas((prev) => [...doMesAberto, ...prev]);
      } else if (criadosDemo[0]?.mes) {
        irParaMes(criadosDemo[0].mes);
      }

      showToast({
        message: `${criadosDemo.length} lançamentos importados no modo demonstração.`
      });
      return;
    }

    const importados = await importarDespesasEmLote(lancamentos);
    const doMesAberto = importados.filter((d) => !d.mes || d.mes === mesRef.current);

    if (doMesAberto.length > 0) {
      setDespesas((prev) => [...doMesAberto, ...prev]);
      showToast({
        message: `${importados.length} ${importados.length === 1 ? 'lançamento importado' : 'lançamentos importados'} com sucesso.`
      });
    } else if (importados[0]?.mes) {
      const mesDestino = importados[0].mes;
      showToast({
        message: `${importados.length} lançamentos importados em ${rotuloMes(mesDestino)}.`,
        actionLabel: `Abrir ${rotuloMes(mesDestino)}`,
        onAction: () => irParaMes(mesDestino)
      });
    }
  }

  async function handleSave(payload, id) {
    if (id != null) {
      const atualizada = await updateDespesa(id, payload);
      setDespesas((prev) => prev.map((d) => (d.id === id ? atualizada : d)));
      showToast({ message: `Alterações em "${atualizada.descricao}" salvas.` });
    } else {
      const criada = await createDespesa(payload);
      if (!criada.mes || criada.mes === mesRef.current) {
        setDespesas((prev) => [criada, ...prev]);
      }
      showToast({
        message: Number(criada.parcelas) > 1 && criada.parcelaAtual
          ? `"${criada.descricao}" lançada em ${criada.parcelas} parcelas mensais.`
          : `"${criada.descricao}" adicionada à planilha.`
      });
    }
    if (status === 'demo') loadData();
  }

  async function handleTogglePaid(item) {
    if (togglingIdsRef.current.has(item.id)) return;

    const statusAnterior = item.status;
    const novoStatus = isPago(item) ? 'PENDENTE' : 'PAGO';

    togglingIdsRef.current.add(item.id);
    setTogglingIds(new Set(togglingIdsRef.current));

    clearTimeout(carimboTimer.current);
    setCarimbadaId(item.id);
    carimboTimer.current = setTimeout(() => setCarimbadaId(null), CARIMBO_DURACAO);
    setDespesas((prev) => prev.map((d) => (d.id === item.id ? { ...d, status: novoStatus } : d)));

    try {
      const atualizada = await updateDespesa(item.id, { ...item, status: novoStatus });
      setDespesas((prev) => prev.map((d) => (d.id === item.id ? atualizada : d)));
      const entrada = isEntrada(item);
      showToast({
        message: novoStatus === 'PAGO'
          ? `"${item.descricao}" marcada como ${entrada ? 'recebida' : 'paga'}.`
          : `"${item.descricao}" voltou para ${entrada ? 'a receber' : 'pendente'}.`
      });
    } catch (err) {
      if (err.kind === 'not_found') {
        setDespesas((prev) => prev.filter((d) => d.id !== item.id));
        showToast({ variant: 'error', message: `"${item.descricao}" não existe mais e saiu da planilha.` });
      } else {
        setDespesas((prev) => prev.map((d) => (d.id === item.id ? { ...d, status: statusAnterior } : d)));
        showToast({
          variant: 'error',
          message: `Não foi possível atualizar "${item.descricao}". ${mensagemDeErro(err)}`,
          ...(err.kind === 'validation'
            ? { actionLabel: 'Editar', onAction: () => setModal({ type: 'form', despesa: item }) }
            : { actionLabel: 'Tentar de novo', onAction: () => handleTogglePaid(item) })
        });
      }
    } finally {
      togglingIdsRef.current.delete(item.id);
      setTogglingIds(new Set(togglingIdsRef.current));
    }
  }

  function restaurarLinhas(mesOrigem, removidos) {
    if (mesOrigem && mesCarregadoRef.current !== mesOrigem) return;
    setDespesas((prev) => {
      const copia = [...prev];
      removidos
        .slice()
        .sort((a, b) => a.index - b.index)
        .forEach(({ d, index }) => {
          if (!copia.some((existente) => existente.id === d.id)) {
            copia.splice(Math.min(index, copia.length), 0, d);
          }
        });
      return copia;
    });
  }

  async function confirmarExclusao(item, mesOrigem, removidos) {
    const registro = pendingDeletesRef.current.get(item.id);
    if (!registro || registro.enviado) return;
    registro.enviado = true;

    try {
      await deleteDespesa(item.id);
      pendingDeletesRef.current.delete(item.id);
    } catch (err) {
      pendingDeletesRef.current.delete(item.id);
      if (err.kind === 'not_found') return;
      restaurarLinhas(mesOrigem, removidos);
      showToast({
        variant: 'error',
        message: `Não foi possível excluir "${item.descricao}". ${mensagemDeErro(err)}`,
        actionLabel: 'Tentar de novo',
        onAction: () => handleDelete(item)
      });
    }
  }

  function handleDelete(item) {
    const mesOrigem = item.mes || mesCarregadoRef.current;
    const ehAlvo = (d) => d.id === item.id || Boolean(item.compraId && d.compraId === item.compraId);
    const removidos = despesas
      .map((d, index) => ({ d, index }))
      .filter(({ d }) => ehAlvo(d));

    pendingDeletesRef.current.set(item.id, {
      id: item.id,
      compraId: item.compraId,
      enviado: false
    });

    setDespesas((prev) => prev.filter((d) => !ehAlvo(d)));
    setModal((m) => (m?.type === 'details' ? null : m));
    requestAnimationFrame(() => document.getElementById('lista-titulo')?.focus());

    showToast({
      message: item.compraId
        ? `"${item.descricao}" excluída com as ${item.parcelas} parcelas.`
        : `"${item.descricao}" excluída.`,
      actionLabel: 'Desfazer',
      onAction: () => {
        pendingDeletesRef.current.delete(item.id);
        restaurarLinhas(mesOrigem, removidos);
      },
      onExpire: () => confirmarExclusao(item, mesOrigem, removidos)
    });
  }

  function handleToggleSummaryStatus(alvoStatus, alvoTipo) {
    if (statusFilter === alvoStatus && typeFilter === alvoTipo) {
      setStatusFilter('all');
      setTypeFilter('all');
    } else {
      setStatusFilter(alvoStatus);
      setTypeFilter(alvoTipo);
    }
  }

  function handleToggleSummaryType(alvoTipo) {
    if (typeFilter === alvoTipo && statusFilter === 'all') {
      setTypeFilter('all');
    } else {
      setTypeFilter(alvoTipo);
      setStatusFilter('all');
    }
  }

  function handleSortColumn(key) {
    if (sortKey === key) {
      setSortDir((atual) => (atual === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'valor' || key === 'id' || key === 'dataRegistro' ? 'desc' : 'asc');
    }
  }

  function clearFilters() {
    setSearchTerm('');
    setStatusFilter('all');
    setTypeFilter('all');
    setCategoryFilter('all');
  }

  const categoriasFiltro = useMemo(() => {
    const nomes = new Set(categorias.map((c) => c.nome).filter(Boolean));
    despesas.forEach((d) => d.categoria && nomes.add(d.categoria));
    return Array.from(nomes).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [categorias, despesas]);

  const recorte = useMemo(() => {
    const termo = searchTerm.trim().toLowerCase();
    return despesas.filter((item) => {
      const bateBusca =
        !termo ||
        item.descricao?.toLowerCase().includes(termo) ||
        item.categoria?.toLowerCase().includes(termo);
      const bateTipo = typeFilter === 'all' || (isEntrada(item) ? 'ENTRADA' : 'SAIDA') === typeFilter;
      const bateCategoria = categoryFilter === 'all' || item.categoria === categoryFilter;
      return bateBusca && bateTipo && bateCategoria;
    });
  }, [despesas, searchTerm, typeFilter, categoryFilter]);

  const counts = useMemo(() => {
    const pagas = recorte.filter(isPago).length;
    return { all: recorte.length, paid: pagas, pending: recorte.length - pagas };
  }, [recorte]);

  const filteredDespesas = useMemo(() => {
    return recorte
      .filter((item) => {
        if (statusFilter === 'paid') return isPago(item);
        if (statusFilter === 'pending') return !isPago(item);
        return true;
      })
      .sort((a, b) => compararLinhas(a, b, sortKey, sortDir));
  }, [recorte, statusFilter, sortKey, sortDir]);

  const selected = modal?.type === 'details' ? despesas.find((d) => d.id === modal.id) : null;

  let conteudo;
  if (status === 'error' && mesCarregado !== mes) {
    conteudo = <LoadError onRetry={loadData} />;
  } else if (aguardandoMes) {
    conteudo = showSkeleton ? (
      <div className="sheet-stack">
        <FaltaPagarSkeleton />
        <ExpenseList loading despesas={[]} totalCount={0} categorias={categorias} />
      </div>
    ) : (
      <div className="loading-placeholder" aria-busy="true" aria-label="Carregando planilha" />
    );
  } else {
    conteudo = (
      <div className="sheet-stack">
        <FaltaPagar
          lancamentos={despesas}
          statusFilter={statusFilter}
          typeFilter={typeFilter}
          onToggleStatusFilter={handleToggleSummaryStatus}
          onToggleTypeFilter={handleToggleSummaryType}
        />

        <ExpenseList
          loading={false}
          toolbar={
            <ExpenseFilters
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              typeFilter={typeFilter}
              onTypeFilterChange={setTypeFilter}
              categoryFilter={categoryFilter}
              onCategoryFilterChange={setCategoryFilter}
              categories={categoriasFiltro}
              sortKey={sortKey}
              sortDir={sortDir}
              onMobileSortChange={(k, d) => {
                setSortKey(k);
                setSortDir(d);
              }}
              counts={counts}
              onClearAll={clearFilters}
            />
          }
          despesas={filteredDespesas}
          allDespesas={despesas}
          totalCount={despesas.length}
          categorias={categorias}
          mes={mes}
          sortKey={sortKey}
          sortDir={sortDir}
          onSortColumn={handleSortColumn}
          onQuickSave={(payload) => handleSave(payload)}
          onOpenNew={openNew}
          onClearFilters={clearFilters}
          onOpenDetails={(item) => setModal({ type: 'details', id: item.id })}
          onEdit={(item) => setModal({ type: 'form', despesa: item })}
          onDelete={handleDelete}
          onTogglePaid={handleTogglePaid}
          togglingIds={togglingIds}
          carimbadaId={carimbadaId}
        />
      </div>
    );
  }

  return (
    <div className="app-layout">
      <Header
        status={status}
        mes={mes}
        onChangeMes={irParaMes}
        onOpenModal={openNew}
        onOpenImport={openImport}
        onRefresh={loadData}
        refreshing={loading}
        onSair={handleLogout}
      />

      {status === 'demo' && (
        <div className="banner" role="status">
          <div className="banner-inner">
            <TriangleAlert size={16} className="banner-icon" aria-hidden="true" />
            <div>
              <b>Modo demonstração (API offline).</b> Os dados exibidos são de exemplo e alterações não serão gravadas.
            </div>
            <button type="button" className="btn btn-secondary btn-xs" onClick={loadData} disabled={loading}>
              Reconectar
            </button>
          </div>
        </div>
      )}

      <main className="workbook">
        {conteudo}
      </main>

      <div className="fab-bar">
        <button type="button" className="btn btn-primary" onClick={openNew}>
          <Plus size={18} aria-hidden="true" />
          Novo lançamento
        </button>
      </div>

      <Toast toast={toast} onClose={closeToast} />

      {modal?.type === 'form' && (
        <ExpenseModal
          key={modal.despesa?.id ?? 'novo'}
          despesa={modal.despesa}
          categorias={categorias}
          despesas={despesas}
          mes={mes}
          onClose={closeModal}
          onSave={handleSave}
        />
      )}

      {modal?.type === 'import' && (
        <ImportModal
          mes={mes}
          onClose={closeModal}
          onImport={handleImport}
        />
      )}

      {selected && (
        <ExpenseDetailsModal
          expense={selected}
          categorias={categorias}
          carimbada={selected.id === carimbadaId}
          toggling={togglingIds.has(selected.id)}
          onClose={closeModal}
          onEdit={(item) => setModal({ type: 'form', despesa: item })}
          onDelete={handleDelete}
          onTogglePaid={handleTogglePaid}
        />
      )}
    </div>
  );
}
