import React from 'react';
import { ChevronLeft, ChevronRight, FileSpreadsheet, LogOut, Moon, Plus, RefreshCw, Sun, Table2 } from 'lucide-react';
import useTema from '../hooks/useTema';
import { mesAtual, rotuloMes, somarMeses } from '../utils/meses';

const CONEXAO = {
  demo: { texto: 'Dados de exemplo', classe: 'off' }
};

// Barra superior compacta da planilha. Sem sessão (login), exibe apenas marca e seletor de tema.
export default function Header({ status, mes, onChangeMes, onOpenModal, onOpenImport, onRefresh, refreshing, onSair }) {
  const conexao = CONEXAO[status];
  const { tema, alternar } = useTema();
  const noturno = tema === 'dark';
  const logado = Boolean(onSair);
  const atual = mesAtual();
  const noMesAtual = !mes || mes === atual;

  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="brand">
          <span className="brand-logo" aria-hidden="true">
            <Table2 size={17} strokeWidth={2.1} />
          </span>
          <div className="brand-copy">
            <span className="brand-name">Din-Din</span>
            <span className="brand-sub hide-sm">Planilha financeira</span>
          </div>
        </div>

        {logado && mes && (
          <div className="mes-bar" role="group" aria-label="Navegação de mês">
            <button
              type="button"
              className="icon-btn sm-box"
              aria-label={`Mês anterior: ${rotuloMes(somarMeses(mes, -1))}`}
              onClick={() => onChangeMes(somarMeses(mes, -1))}
            >
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <h1 className="mes-titulo" aria-live="polite">{rotuloMes(mes)}</h1>
            <button
              type="button"
              className="icon-btn sm-box"
              aria-label={`Próximo mês: ${rotuloMes(somarMeses(mes, 1))}`}
              onClick={() => onChangeMes(somarMeses(mes, 1))}
            >
              <ChevronRight size={17} aria-hidden="true" />
            </button>
            {!noMesAtual && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => onChangeMes(atual)}
              >
                Hoje
              </button>
            )}
          </div>
        )}

        <div className="header-actions">
          {logado && conexao && (
            <span className={`conn ${conexao.classe} hide-md`}>
              <span className="conn-dot" aria-hidden="true" />
              {conexao.texto}
            </span>
          )}

          {logado && (
            <button
              type="button"
              className="icon-btn sm-box"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Recarregar lançamentos"
              title="Recarregar lançamentos"
            >
              <RefreshCw size={16} className={refreshing ? 'spinning' : ''} aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            className="icon-btn sm-box"
            onClick={alternar}
            aria-pressed={noturno}
            aria-label="Modo noturno"
            title={noturno ? 'Voltar ao modo claro' : 'Ativar modo noturno'}
          >
            {noturno ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </button>

          {logado && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenImport}
                title="Importar planilha do Excel (.xlsx, .csv ou Ctrl+V)"
              >
                <FileSpreadsheet size={16} aria-hidden="true" />
                <span className="hide-sm">Importar Excel</span>
              </button>

              <button
                type="button"
                className="btn btn-primary btn-sm hide-sm"
                onClick={onOpenModal}
                title="Abrir formulário completo (ou use a linha rápida na planilha)"
              >
                <Plus size={16} aria-hidden="true" />
                Novo lançamento
              </button>

              <button
                type="button"
                className="icon-btn sm-box"
                onClick={onSair}
                aria-label="Sair"
                title="Sair da conta"
              >
                <LogOut size={16} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
