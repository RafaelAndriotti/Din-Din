// Serviço de extração de lançamentos em linguagem natural alinhado ao contrato do Din-Din.
// Suporta Gemini API, OpenRouter e parser offline sem dependências externas.

import { despesaSchema } from '../validators/despesasValidator.js';

export const CATEGORIAS_SAIDA = [
    'Alimentação',
    'Mercado',
    'Transporte',
    'Moradia',
    'Saúde',
    'Lazer',
    'Educação',
    'Tecnologia',
    'Compras',
    'Assinaturas',
    'Outros'
];

export const CATEGORIAS_ENTRADA = [
    'Salário',
    'Freelance',
    'Rendimentos',
    'Reembolso',
    'Presente',
    'Vendas',
    'Outros'
];

const REGEX_DATA_ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * Retorna a data atual no fuso de Brasília (America/Sao_Paulo) no formato YYYY-MM-DD.
 * Importante porque servidores como Render rodam em UTC.
 */
export function dataHojeBrasilia(agora = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(agora);
}

function deslocarDiasISO(isoBase, deltaDias) {
    const [ano, mes, dia] = isoBase.split('-').map(Number);
    const dt = new Date(Date.UTC(ano, mes - 1, dia + deltaDias));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function ehDataReal(iso) {
    if (typeof iso !== 'string' || !REGEX_DATA_ISO.test(iso)) return false;
    const [ano, mes, dia] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(ano, mes - 1, dia));
    return dt.getUTCFullYear() === ano && dt.getUTCMonth() === mes - 1 && dt.getUTCDate() === dia;
}

function semAcento(texto) {
    return String(texto ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

function sanitizarErro(mensagem, segredos = []) {
    let texto = String(mensagem || 'Erro ao consultar provedor de IA');
    for (const segredo of segredos) {
        if (segredo) {
            texto = texto.split(String(segredo)).join('[REDACTED]');
        }
    }
    return texto
        .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
        .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]');
}

function limparJson(texto) {
    const semBloco = String(texto ?? '')
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
    return JSON.parse(semBloco);
}

function montarPromptSistema(hojeIso) {
    return `Você é um extrator de lançamentos financeiros pessoais em PT-BR para o sistema Din-Din.
Data de hoje (Brasília): ${hojeIso}.

Converta a frase do usuário em JSON estrito com esta estrutura:
{
  "tipo": "SAIDA | ENTRADA",
  "dataRegistro": "YYYY-MM-DD",
  "descricao": "string curta e limpa (ex: Mercado, Conta de luz, Salário)",
  "valor": 48.5,
  "categoria": "Saída: ${CATEGORIAS_SAIDA.join(', ')} | Entrada: ${CATEGORIAS_ENTRADA.join(', ')}",
  "metodoPagamento": "PIX | DEBITO | CREDITO (ou null se ENTRADA)",
  "parcelas": 1,
  "status": "PAGO | PENDENTE"
}

Regras:
- "valor" deve ser número positivo (use ponto decimal).
- Se for receita/salário/freelance/reembolso/venda/pix recebido, use "tipo": "ENTRADA", "metodoPagamento": null, "parcelas": 1 e "status": "PAGO" (ou "PENDENTE" se disser "a receber").
- Para "SAIDA": use "CREDITO" para cartão de crédito, "DEBITO" para débito/dinheiro, "PIX" para pix/boleto/outro.
- "parcelas": inteiro de 1 a 48 (apenas para "CREDITO"; caso contrário sempre 1).
- Se for "CREDITO" ou "boleto" sem dizer "paguei", status padrão é "PENDENTE". Caso contrário, "PAGO".
- Responda APENAS o JSON válido, sem texto extra.`;
}

async function chamarComTimeout(fetchImpl, url, opcoes, timeoutMs, segredos, rotulo) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const resposta = await fetchImpl(url, { ...opcoes, signal: controller.signal });
        const textoBruto = await resposta.text();
        if (!resposta.ok) {
            throw new Error(sanitizarErro(`Erro ${rotulo} (${resposta.status}): ${textoBruto}`, segredos));
        }
        return JSON.parse(textoBruto);
    } catch (err) {
        if (controller.signal.aborted) {
            throw new Error(`Tempo limite excedido (${timeoutMs}ms) ao chamar ${rotulo}.`);
        }
        throw new Error(sanitizarErro(err?.message || `Falha ao chamar ${rotulo}`, segredos));
    } finally {
        clearTimeout(timer);
    }
}

async function chamarGemini(frase, { apiKey, model, hojeIso, fetchImpl, timeoutMs }) {
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY não configurada no servidor.');
    }
    const modelo = model || 'gemini-3.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`;

    const dados = await chamarComTimeout(
        fetchImpl,
        url,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey
            },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: montarPromptSistema(hojeIso) }] },
                contents: [{ role: 'user', parts: [{ text: frase }] }],
                generationConfig: {
                    temperature: 0.1,
                    responseMimeType: 'application/json'
                }
            })
        },
        timeoutMs,
        [apiKey],
        'Gemini API'
    );

    const texto = dados?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!texto) {
        throw new Error('Resposta vazia da Gemini API.');
    }
    return limparJson(texto);
}

async function chamarOpenRouter(frase, { apiKey, model, hojeIso, fetchImpl, timeoutMs }) {
    if (!apiKey) {
        throw new Error('OPENROUTER_API_KEY não configurada no servidor.');
    }
    const modelo = model || 'google/gemini-2.5-flash';

    const dados = await chamarComTimeout(
        fetchImpl,
        'https://openrouter.ai/api/v1/chat/completions',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: modelo,
                temperature: 0.1,
                response_format: { type: 'json_object' },
                messages: [
                    { role: 'system', content: montarPromptSistema(hojeIso) },
                    { role: 'user', content: frase }
                ]
            })
        },
        timeoutMs,
        [apiKey],
        'OpenRouter'
    );

    const texto = dados?.choices?.[0]?.message?.content;
    if (!texto) {
        throw new Error('Resposta vazia do OpenRouter.');
    }
    return limparJson(texto);
}

function parseNumeroBR(bruto) {
    const limpo = String(bruto ?? '').replace(/R\$|\s/gi, '').trim();
    if (!limpo) return NaN;
    if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(limpo)) {
        return Number(limpo.replace(/\./g, '').replace(',', '.'));
    }
    if (/^\d+,\d{1,2}$/.test(limpo)) {
        return Number(limpo.replace(',', '.'));
    }
    if (/^\d{1,3}(?:\.\d{3})+$/.test(limpo)) {
        return Number(limpo.replace(/\./g, ''));
    }
    return Number(limpo);
}

function extrairDataOffline(norm, hojeIso) {
    if (/\banteontem\b/.test(norm)) return deslocarDiasISO(hojeIso, -2);
    if (/\bontem\b/.test(norm)) return deslocarDiasISO(hojeIso, -1);
    if (/\bhoje\b/.test(norm)) return hojeIso;

    const matchData = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(norm);
    if (matchData) {
        const dia = String(Number(matchData[1])).padStart(2, '0');
        const mes = String(Number(matchData[2])).padStart(2, '0');
        let ano = matchData[3] ? Number(matchData[3]) : Number(hojeIso.slice(0, 4));
        if (ano < 100) ano += 2000;
        const iso = `${ano}-${mes}-${dia}`;
        if (ehDataReal(iso)) return iso;
    }
    return hojeIso;
}

function extrairParcelasOffline(norm) {
    const m = /\b(\d{1,2})\s*x\b|\bem\s+(\d{1,2})\s+vezes\b|\b(\d{1,2})\s+parcelas?\b/.exec(norm);
    const bruto = m ? Number(m[1] || m[2] || m[3]) : 1;
    if (!Number.isFinite(bruto) || bruto < 1) return 1;
    return Math.min(48, Math.trunc(bruto));
}

function extrairValorOffline(frase) {
    // Remove datas e menções de parcelas para não confundir números com o valor monetário.
    const semRuidos = frase
        .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
        .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
        .replace(/\b\d{1,2}\s*x\b/gi, ' ')
        .replace(/\bem\s+\d{1,2}\s+vezes\b/gi, ' ')
        .replace(/\b\d{1,2}\s+parcelas?\b/gi, ' ');

    const comMoeda = /R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i.exec(semRuidos);
    if (comMoeda) return parseNumeroBR(comMoeda[1]);

    const generico = /(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/.exec(semRuidos);
    return generico ? parseNumeroBR(generico[1]) : NaN;
}

function detectarCategoriaOffline(norm, ehEntrada) {
    if (ehEntrada) {
        if (/salario|pagamento|holerite/.test(norm)) return 'Salário';
        if (/freela|freelance|servico|bico/.test(norm)) return 'Freelance';
        if (/rendimento|dividendo|juros|cdb/.test(norm)) return 'Rendimentos';
        if (/reembolso|estorno|devolucao/.test(norm)) return 'Reembolso';
        if (/presente|mesada/.test(norm)) return 'Presente';
        if (/vendi|venda/.test(norm)) return 'Vendas';
        return 'Outros';
    }
    if (/mercado|supermercado|feira|padaria|hortifruti/.test(norm)) return 'Mercado';
    if (/almoco|janta|jantar|lanche|ifood|restaurante|cafe|pizza|hamburguer|comida/.test(norm)) return 'Alimentação';
    if (/uber|99|onibus|gasolina|etanol|combustivel|estacionamento|pedagio|metro|passagem/.test(norm)) return 'Transporte';
    if (/aluguel|condominio|luz|energia|agua|internet|gas|iptu/.test(norm)) return 'Moradia';
    if (/farmacia|remedio|medico|consulta|dentista|academia|exame|plano de saude/.test(norm)) return 'Saúde';
    if (/cinema|show|viagem|bar|jogo|ingresso|passeio/.test(norm)) return 'Lazer';
    if (/curso|faculdade|livro|uninter|aula|prova|certificacao/.test(norm)) return 'Educação';
    if (/fone|notebook|teclado|mouse|pc|celular|ssd|software|cloud|dominio|servidor/.test(norm)) return 'Tecnologia';
    if (/netflix|spotify|prime|youtube|assinatura|mensalidade/.test(norm)) return 'Assinaturas';
    if (/roupa|tenis|camisa|comprei|shopping|loja/.test(norm)) return 'Compras';
    return 'Outros';
}

function extrairOffline(frase, hojeIso) {
    const norm = semAcento(frase);
    const ehEntrada = /\b(recebi|salario|freela|freelance|rendimento|reembolso|vendi|venda|pix recebido|entrou)\b/.test(norm);
    const tipo = ehEntrada ? 'ENTRADA' : 'SAIDA';
    const valor = extrairValorOffline(frase);
    const dataRegistro = extrairDataOffline(norm, hojeIso);
    const parcelasBrutas = ehEntrada ? 1 : extrairParcelasOffline(norm);

    let metodoPagamento = null;
    if (!ehEntrada) {
        if (/\b(credito|cartao)\b/.test(norm)) metodoPagamento = 'CREDITO';
        else if (/\b(debito|dinheiro|especie)\b/.test(norm)) metodoPagamento = 'DEBITO';
        else metodoPagamento = 'PIX';
    }

    const mencionaBoleto = /\bboleto\b/.test(norm);
    const dissePaguei = /\b(paguei|quitado|pago)\b/.test(norm);
    let status = 'PAGO';
    if (ehEntrada) {
        status = /\ba receber\b/.test(norm) ? 'PENDENTE' : 'PAGO';
    } else if ((metodoPagamento === 'CREDITO' || mencionaBoleto) && !dissePaguei) {
        status = 'PENDENTE';
    }

    return {
        tipo,
        dataRegistro,
        descricao: frase.trim().slice(0, 100),
        valor,
        categoria: detectarCategoriaOffline(norm, ehEntrada),
        metodoPagamento,
        parcelas: metodoPagamento === 'CREDITO' ? parcelasBrutas : 1,
        status
    };
}

function normalizarMetodoPagamento(bruto, tipo) {
    if (tipo === 'ENTRADA') return null;
    const norm = semAcento(bruto);
    if (norm.includes('credito') || norm.includes('cartao')) return 'CREDITO';
    if (norm.includes('debito') || norm.includes('dinheiro') || norm.includes('especie')) return 'DEBITO';
    return 'PIX';
}

function normalizarParaContratoDinDin(bruto, frase, hojeIso) {
    const tipoBruto = semAcento(bruto?.tipo);
    const tipo = tipoBruto.includes('entrada') || tipoBruto.includes('receita') ? 'ENTRADA' : 'SAIDA';

    const valorNum = typeof bruto?.valor === 'number' ? bruto.valor : parseNumeroBR(bruto?.valor);
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
        throw new Error(`Não consegui identificar um valor válido na frase: "${frase}"`);
    }
    const valor = Math.round(valorNum * 100) / 100;

    const metodoPagamento = normalizarMetodoPagamento(bruto?.metodoPagamento ?? bruto?.forma_pagamento, tipo);
    const parcelasBruto = Number.parseInt(bruto?.parcelas, 10);
    const parcelas = metodoPagamento === 'CREDITO' && Number.isFinite(parcelasBruto)
        ? Math.min(48, Math.max(1, parcelasBruto))
        : 1;

    const statusNorm = semAcento(bruto?.status);
    let status = 'PAGO';
    if (statusNorm.includes('pendente') || statusNorm.includes('aberto') || statusNorm.includes('receber')) {
        status = 'PENDENTE';
    }

    const dataBruta = String(bruto?.dataRegistro ?? bruto?.data_registro ?? '').trim();
    const dataRegistro = ehDataReal(dataBruta) ? dataBruta : hojeIso;
    const mes = dataRegistro.slice(0, 7);

    const descricao = String(bruto?.descricao || frase).trim().slice(0, 100) || 'Lançamento';
    const categoria = String(bruto?.categoria || 'Outros').trim().slice(0, 50) || 'Outros';

    const candidato = {
        tipo,
        descricao,
        valor,
        categoria,
        ...(metodoPagamento ? { metodoPagamento } : {}),
        parcelas,
        status,
        dataRegistro,
        mes
    };

    const validado = despesaSchema.safeParse(candidato);
    if (!validado.success) {
        const motivo = validado.error.issues[0]?.message || 'dados fora do formato permitido pelo Din-Din';
        throw new Error(`Lançamento inválido para o Din-Din: ${motivo}.`);
    }

    return validado.data;
}

/**
 * Extrai e valida um lançamento financeiro pronto para DespesaModel.criar().
 */
export async function extrairLancamentoDinDin(
    frase,
    { provider = 'gemini', apiKey, model, fetchImpl = fetch, timeoutMs = 20000, agora = new Date() } = {}
) {
    const texto = String(frase ?? '').trim();
    if (!texto) {
        throw new Error('Envie uma frase com o gasto ou receita para registrar.');
    }

    const hojeIso = dataHojeBrasilia(agora);
    const provedor = String(provider || 'gemini').toLowerCase();

    let bruto;
    if (provedor === 'offline') {
        bruto = extrairOffline(texto, hojeIso);
    } else if (provedor === 'openrouter') {
        bruto = await chamarOpenRouter(texto, { apiKey, model, hojeIso, fetchImpl, timeoutMs });
    } else {
        bruto = await chamarGemini(texto, { apiKey, model, hojeIso, fetchImpl, timeoutMs });
    }

    return normalizarParaContratoDinDin(bruto, texto, hojeIso);
}
