import { describe, it, expect } from 'vitest';
import { formatCurrency, formatDecimal, paraCentavos, parseValor, somarMoeda } from '../format.js';
import { normalizarMetodo, normalizarStatus, rotuloParcelaCurto, statusPadrao, toPayload } from '../despesas.js';
import { dataPadraoDoMes, ehDataISOValida, formatarDataBR, somarMeses } from '../meses.js';

describe('Utilitários financeiros da planilha (aritmética exata em centavos)', () => {
  it('elimina erro IEEE-754 e nunca produz "-R$ 0,00" quando o saldo zera', () => {
    const entradas = [{ valor: 0.3 }];
    const saidas = [{ valor: 0.1 }, { valor: 0.2 }];
    const saldoCentavos = paraCentavos(somarMoeda(entradas)) - paraCentavos(somarMoeda(saidas));
    const saldo = saldoCentavos === 0 ? 0 : saldoCentavos / 100;

    expect(Object.is(saldo, -0)).toBe(false);
    expect(saldo).toBe(0);
    expect(formatCurrency(saldo)).not.toContain('-');
    expect(formatDecimal(-0.000001)).toBe('0,00');
  });

  it.each([
    ['1.234,56', 1234.56],
    ['1234,56', 1234.56],
    ['1234.56', 1234.56],
    ['1.234', 1234],
    ['R$ 45,90', 45.9],
    ['0,01', 0.01]
  ])('parseValor("%s") retorna %s', (entrada, esperado) => {
    expect(parseValor(entrada)).toBe(esperado);
  });

  it.each(['', 'abc', '12,345', '-10', '1.2.3'])('parseValor("%s") retorna NaN', (entrada) => {
    expect(Number.isNaN(parseValor(entrada))).toBe(true);
  });
});

describe('Normalização e rótulos de células da planilha', () => {
  it('rotuloParcelaCurto exibe "—" em entradas, "3/10" em compras parceladas e "1x" à vista', () => {
    expect(rotuloParcelaCurto({ tipo: 'ENTRADA', parcelas: 1 })).toBe('—');
    expect(rotuloParcelaCurto({ tipo: 'SAIDA', parcelas: 10, parcelaAtual: 3 })).toBe('3/10');
    expect(rotuloParcelaCurto({ tipo: 'SAIDA', parcelas: 1 })).toBe('1x');
  });

  it('normaliza métodos legados e define status padrão inteligente', () => {
    expect(normalizarMetodo('Cartão de Crédito')).toBe('CREDITO');
    expect(normalizarMetodo('Cartão de Débito')).toBe('DEBITO');
    expect(normalizarMetodo('pix')).toBe('PIX');
    expect(normalizarMetodo('Boleto')).toBeNull();
    expect(statusPadrao('CREDITO')).toBe('PENDENTE');
    expect(statusPadrao('PIX')).toBe('PAGO');
    expect(normalizarStatus('pago')).toBe('PAGO');
    expect(normalizarStatus('qualquer')).toBe('PENDENTE');
  });

  it('toPayload monta corpo compatível com despesasValidator tanto para SAIDA quanto ENTRADA', () => {
    expect(toPayload({
      tipo: 'ENTRADA',
      descricao: '  Salário  ',
      valor: 5200,
      categoria: ' Salário ',
      status: 'pago',
      mes: '2026-12'
    })).toEqual({
      tipo: 'ENTRADA',
      descricao: 'Salário',
      valor: 5200,
      categoria: 'Salário',
      metodoPagamento: 'PIX',
      parcelas: 1,
      status: 'PAGO',
      mes: '2026-12'
    });
  });

  it('somarMeses lida corretamente com viradas de ano para frente e para trás', () => {
    expect(somarMeses('2026-12', 1)).toBe('2027-01');
    expect(somarMeses('2027-01', -1)).toBe('2026-12');
  });

  it('formata e valida datas de registro AAAA-MM-DD sem deslocamento UTC', () => {
    expect(formatarDataBR('2026-12-09')).toBe('09/12/2026');
    expect(formatarDataBR(null)).toBe('—');
    expect(ehDataISOValida('2026-12-09')).toBe(true);
    expect(ehDataISOValida('2026-02-29')).toBe(false);
    expect(dataPadraoDoMes('2026-11', new Date(2026, 11, 9))).toBe('2026-11-01');
    expect(dataPadraoDoMes('2026-12', new Date(2026, 11, 9))).toBe('2026-12-09');
  });
});
