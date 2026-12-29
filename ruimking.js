/**
 * Módulo "RUIMKING DO MÊS" — Ranking mensal de km por atleta com envio de print + OCR no navegador.
 * - OCR gratuito carregado sob demanda (Tesseract.js v5 via CDN) somente quando o atleta envia um print.
 * - Pré-processamento de contraste (inverte modo escuro de Strava/Garmin para melhorar leitura).
 * - Anti-duplicidade via hash do arquivo do print + normalização de nome do atleta.
 */

const STORAGE_ULTIMO_NOME = 'ruimking_ultimo_nome';
const STORAGE_CODIGO_PREFIXO = 'ruimking_codigo_';
const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TESSERACT_CDN_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

export function gerarCodigoMensal(tamanho = 6, rng = Math.random) {
    let out = '';
    for (let i = 0; i < tamanho; i++) {
        out += ALFABETO_CODIGO[Math.floor(rng() * ALFABETO_CODIGO.length)];
    }
    return out;
}

export function normalizarCodigoMensal(raw) {
    return String(raw || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 12);
}

const NOMES_MESES = [
    'JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO',
    'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'
];

export const KM_MINIMO_ATIVIDADE = 0.3;
export const KM_MAXIMO_ATIVIDADE = 500;
export const QTD_MINIMA_ATIVIDADES = 1;
export const QTD_MAXIMA_ATIVIDADES = 60;

export function obterChaveMesAtual(data = new Date()) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    return `${ano}-${mes}`;
}

export function formatarNomeMes(chaveMes) {
    const [ano, mesStr] = String(chaveMes || '').split('-');
    const idx = Number(mesStr) - 1;
    if (!ano || Number.isNaN(idx) || idx < 0 || idx > 11) return String(chaveMes || '');
    return `${NOMES_MESES[idx]} ${ano}`;
}

export function normalizarNomeAtleta(raw) {
    const limpo = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!limpo) return '';
    return limpo
        .split(' ')
        .map((palavra) => {
            if (!palavra) return '';
            const lower = palavra.toLowerCase();
            if (['da', 'de', 'do', 'das', 'dos', 'e'].includes(lower)) return lower;
            return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join(' ')
        .replace(/^./, (c) => c.toUpperCase());
}

export function gerarSlugAtleta(nome) {
    return String(nome || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
}

export function arredondarKm(valor) {
    return Math.round(Number(valor) * 100) / 100;
}

export function formatarKm(km, casas = 1) {
    const num = Number(km) || 0;
    return `${num.toFixed(casas).replace('.', ',')} km`;
}

export function formatarQtdCorridas(qtd) {
    const n = Math.max(0, Math.round(Number(qtd) || 0));
    return n === 1 ? '1 corrida' : `${n} corridas`;
}

export function gerarTextoCompartilhamentoRuimking(atletas, chaveMes) {
    const ordenados = ordenarRanking(atletas);
    const nomeMes = formatarNomeMes(chaveMes);
    const medalhas = ['🥇', '🥈', '🥉'];
    const linhas = ordenados.map((a, idx) => {
        const prefixo = idx < 3 ? medalhas[idx] : `${idx + 1}º`;
        const qtd = Math.max(1, Number(a.qtdCorridas) || 0);
        return `${prefixo} ${a.nome} — ${formatarKm(a.totalKm, 1)} (${formatarQtdCorridas(qtd)})`;
    });

    return [
        `🏆 *RUIMKING DE ${nomeMes} — RUÍMNERS*`,
        '',
        ...linhas,
        '',
        '⚡ +VONTADE — DESCULPA'
    ].join('\n');
}

export function parsearKmTextoUsuario(raw) {
    const texto = String(raw || '').replace(/km/gi, '').trim().replace(',', '.');
    if (!/^\d+(?:\.\d{1,2})?$/.test(texto)) return null;
    const val = Number.parseFloat(texto);
    if (!Number.isFinite(val)) return null;
    return arredondarKm(val);
}

export function parsearQtdAtividadesUsuario(raw) {
    const texto = String(raw || '').trim();
    if (!/^\d{1,2}$/.test(texto)) return null;
    const val = Number.parseInt(texto, 10);
    if (!Number.isFinite(val) || val < QTD_MINIMA_ATIVIDADES || val > QTD_MAXIMA_ATIVIDADES) {
        return null;
    }
    return val;
}

/**
 * Detecta se o print é um resumo com múltiplas atividades (ex.: resumo mensal do Strava
 * "Total de dias de atividade: 8", "Total de atividades: 7", "10 corridas", etc.).
 * Quando não identifica resumo, retorna padrão `{ qtd: 1, detectadoResumo: false, ehResumoSemNumero: false }`.
 */
export function parseActivityCountFromOcrText(rawText) {
    const texto = String(rawText || '').replace(/\r/g, '\n');
    if (!texto.trim()) {
        return { qtd: 1, detectadoResumo: false, ehResumoSemNumero: false, trecho: null };
    }

    const linhas = texto
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

    const limparRuido = (str) =>
        String(str || '')
            .replace(/[+-]?\s*\d{1,3}(?:[.,]\d+)?\s*%/g, ' ')
            .replace(/[▲▼△▽]\s*[+-]?\s*\d{1,3}\b/g, ' ')
            .replace(/\bvs\.?\s*m[eê]s(?:\s+passado)?\b/gi, ' ')
            .replace(/\bvs\.?\s*last\s+month\b/gi, ' ')
            .replace(/\bpassado\b/gi, ' ')
            .replace(/\b20[2-3]\d\b/g, ' ')
            .replace(/\d{1,2}[:'"]\d{2}(?::\d{2})?/g, ' ')
            .replace(/\d{1,3}(?:[.,]\d{1,2})?\s*(?:k[mn]|m|h|min|kcal|bpm)\b/gi, ' ');

    const validarQtd = (str) => {
        const val = Number.parseInt(String(str), 10);
        if (!Number.isFinite(val) || val < QTD_MINIMA_ATIVIDADES || val > QTD_MAXIMA_ATIVIDADES) {
            return null;
        }
        return val;
    };

    const regexRotuloResumo =
        /\b(?:total\s+de\s+dias(?:\s+de\s+at[il1]v\w*)?|dias\s+de\s+at[il1]v\w*|dias\s+at[il1]vos|total\s+de\s+at[il1]v\w*|n[°º]?\s*de\s+at[il1]v\w*|total\s+active\s+days|active\s+days|total\s+activities|total\s+de\s+corridas|at[il1]vidades|activities|corridas|runs)\b/i;

    const regexProximoBloco =
        /\b(?:dist[aâä]ncia|total\s+distance|distance|tempo\s+total|moving\s+time|eleva[çc][aã]o|elevation|calorias|ritmo|pace)\b/i;

    // 1. Rótulo explícito de resumo: prioriza janela de até 4 linhas abaixo (padrão Strava/Garmin),
    // parando ao encontrar o próximo bloco (ex.: "Distância total").
    for (let i = 0; i < linhas.length; i++) {
        const linha = linhas[i];
        if (!regexRotuloResumo.test(linha)) continue;

        for (let j = i + 1; j <= Math.min(linhas.length - 1, i + 4); j++) {
            const linhaAlvo = linhas[j];
            if (regexProximoBloco.test(linhaAlvo)) break;

            const limpa = limparRuido(linhaAlvo);
            const mInicio = limpa.match(/^\s*[^0-9A-Za-z]{0,4}(\d{1,2})\b/);
            if (mInicio) {
                const qtd = validarQtd(mInicio[1]);
                if (qtd !== null) {
                    return { qtd, detectadoResumo: true, ehResumoSemNumero: false, trecho: `${linha}: ${mInicio[1]}` };
                }
            }
            const mQualquer = limpa.match(/\b(\d{1,2})\b/);
            if (mQualquer) {
                const qtd = validarQtd(mQualquer[1]);
                if (qtd !== null) {
                    return { qtd, detectadoResumo: true, ehResumoSemNumero: false, trecho: `${linha}: ${mQualquer[1]}` };
                }
            }
        }

        // Fallback: número na mesma linha do rótulo (ex.: "Atividades: 7"), já sem variações %/setas
        const mesmaLinhaLimpa = limparRuido(linha)
            .replace(regexRotuloResumo, ' ')
            .replace(/(?:^|\s)[AawWvV]\s*[+-]?\d{1,3}\b/g, ' ');
        const mMesma = mesmaLinhaLimpa.match(/\b(\d{1,2})\b/);
        if (mMesma) {
            const qtd = validarQtd(mMesma[1]);
            if (qtd !== null) {
                return { qtd, detectadoResumo: true, ehResumoSemNumero: false, trecho: linha };
            }
        }

        // Fallback: número isolado na linha imediatamente acima (ex.: "7\nAtividades")
        if (i > 0) {
            const antLimpa = limparRuido(linhas[i - 1]);
            const mAnt = antLimpa.match(/^\s*(\d{1,2})\s*$/);
            if (mAnt) {
                const qtd = validarQtd(mAnt[1]);
                if (qtd !== null) {
                    return { qtd, detectadoResumo: true, ehResumoSemNumero: false, trecho: `${mAnt[1]} ${linha}` };
                }
            }
        }
    }

    // 2. Padrão direto "<N> atividades" / "<N> corridas" / "<N> dias ativos"
    const textoLimpo = limparRuido(texto);
    const mDireto = textoLimpo.match(/\b(\d{1,2})\s+(?:at[il1]vidades|corridas|treinos|dias\s+at[il1]vos|activities|runs)\b/i);
    if (mDireto) {
        const qtd = validarQtd(mDireto[1]);
        if (qtd !== null) {
            return { qtd, detectadoResumo: true, ehResumoSemNumero: false, trecho: mDireto[0] };
        }
    }

    // 3. Detecta se o print claramente é um resumo mensal mesmo sem ter conseguido ler o dígito da quantidade
    const pareceResumo = /\b(?:dist[aâä]ncia\s+total|total\s+distance|tempo\s+total|principal\s+esporte|vs\.?\s*m[eê]s\s+passado|total\s+de\s+dias)\b/i.test(texto);
    return { qtd: 1, detectadoResumo: false, ehResumoSemNumero: pareceResumo, trecho: null };
}

/**
 * Extrai a distância em km a partir do texto retornado pelo OCR de um print de corrida
 * (Strava, Garmin Connect, Nike Run Club, Apple Fitness, Samsung Health, Adidas Running, etc.).
 */
export function parseDistanceKmFromOcrText(rawText) {
    const texto = String(rawText || '').replace(/\r/g, '\n');
    if (!texto.trim()) {
        return { km: null, confianca: 'nenhuma', trecho: null };
    }

    const linhas = texto
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

    const normalizarNumero = (str) => {
        const val = Number.parseFloat(String(str).replace(',', '.'));
        if (!Number.isFinite(val)) return null;
        if (val < KM_MINIMO_ATIVIDADE || val > KM_MAXIMO_ATIVIDADE) return null;
        return arredondarKm(val);
    };

    const pareceRitmoOuHorario = (linha, indiceMatch) => {
        const antes = linha.slice(Math.max(0, indiceMatch - 6), indiceMatch);
        const depois = linha.slice(indiceMatch, indiceMatch + 16);
        if (/[:'"]\s*$/.test(antes)) return true;
        if (/^\d{1,2}[.,]\d{1,2}\s*\/\s*km/i.test(depois)) return true;
        if (/\/\s*km/i.test(antes)) return true;
        return false;
    };

    // 1. Alta confiança: rótulo explícito "Distância" / "Distância total" / "Distance" na mesma linha ou até 3 linhas abaixo
    for (let i = 0; i < linhas.length; i++) {
        const linha = linhas[i];
        if (/\b(?:dist[aâä]ncia(?:\s+total)?|total\s+distance|distance|dist\.?)\b/i.test(linha)) {
            const partesJanela = [linha];
            for (let j = i + 1; j <= Math.min(linhas.length - 1, i + 3); j++) {
                if (/\b(?:tempo\s+total|eleva[çc][aã]o|elevation|calorias)\b/i.test(linhas[j])) break;
                partesJanela.push(linhas[j]);
            }
            const janela = partesJanela.join(' ');
            const semRuido = janela
                .replace(/[+-]?\s*\d{1,3}(?:[.,]\d+)?\s*%/g, ' ')
                .replace(/\d{1,2}[:'"]\d{2}\s*(?:\/\s*km|min\/km)?/gi, ' ');
            const mComKm = semRuido.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*k[mn]\b/i);
            if (mComKm) {
                const km = normalizarNumero(mComKm[1]);
                if (km !== null) {
                    return { km, confianca: 'alta', trecho: mComKm[0] };
                }
            }
            const mDecimal = semRuido.match(/(?:dist[aâä]ncia(?:\s+total)?|total\s+distance|distance|dist\.?)[^0-9]{0,20}(\d{1,3}[.,]\d{1,2})\b/i);
            if (mDecimal) {
                const km = normalizarNumero(mDecimal[1]);
                if (km !== null) {
                    return { km, confianca: 'alta', trecho: mDecimal[0] };
                }
            }
            // Caso o valor esteja na linha ANTERIOR ao rótulo "Distância" (layout comum no Strava / Nike)
            if (i > 0) {
                const linhaAcima = linhas[i - 1]
                    .replace(/[+-]?\s*\d{1,3}(?:[.,]\d+)?\s*%/g, ' ')
                    .replace(/\d{1,2}[:'"]\d{2}/g, ' ');
                const mAcima = linhaAcima.match(/\b(\d{1,3}[.,]\d{1,2})\s*(?:k[mn])?\b/i);
                if (mAcima) {
                    const km = normalizarNumero(mAcima[1]);
                    if (km !== null) {
                        return { km, confianca: 'alta', trecho: `${mAcima[0]} (${linha})` };
                    }
                }
            }
        }
    }

    // 2. Alta confiança: número seguido diretamente por "km" (excluindo "/km" de ritmo)
    const candidatosKm = [];
    for (const linha of linhas) {
        const linhaLimpa = linha
            .replace(/[+-]?\s*\d{1,3}(?:[.,]\d+)?\s*%/g, ' ')
            .replace(/\d{1,2}[:'"]\d{2}\s*(?:\/\s*km|min\/km)?/gi, ' ');
        const regex = /(\d{1,3}(?:[.,]\d{1,2})?)\s*km\b/gi;
        let match;
        while ((match = regex.exec(linhaLimpa)) !== null) {
            if (pareceRitmoOuHorario(linhaLimpa, match.index)) continue;
            const prefixo = linhaLimpa.slice(Math.max(0, match.index - 2), match.index);
            if (prefixo.includes('/')) continue;
            const km = normalizarNumero(match[1]);
            if (km !== null) {
                const temDecimal = /[.,]/.test(match[1]);
                candidatosKm.push({ km, temDecimal, trecho: match[0] });
            }
        }
    }

    if (candidatosKm.length > 0) {
        // Prioriza valores com casas decimais (ex: 10,42 km antes de "5 km" de badge/meta)
        const melhor = candidatosKm.find((c) => c.temDecimal) || candidatosKm[0];
        return { km: melhor.km, confianca: 'alta', trecho: melhor.trecho };
    }

    // 3. Confiança média: número decimal isolado típico de corrida (ex: "8,54" sem unidade legível)
    for (const linha of linhas) {
        if (/(?:ritmo|pace|caloria|kcal|bpm|ganho|eleva[çc]|altit|passo|cad[êe]ncia)/i.test(linha)) {
            continue;
        }
        const semTempo = linha.replace(/\d{1,2}[:'"]\d{2}(?::\d{2})?/g, ' ');
        const mIsolado = semTempo.match(/^\s*(\d{1,2}[.,]\d{1,2})\s*$/);
        if (mIsolado) {
            const km = normalizarNumero(mIsolado[1]);
            if (km !== null && km <= 60) {
                return { km, confianca: 'media', trecho: mIsolado[1] };
            }
        }
    }

    return { km: null, confianca: 'nenhuma', trecho: null };
}

/**
 * Ordena atletas do mês por maior totalKm (desempate por nome) e calcula a variação
 * de posição (positiva = subiu, negativa = caiu) ao somar uma nova corrida.
 */
export function ordenarRanking(atletas) {
    return [...atletas].sort((a, b) => {
        const diff = (Number(b.totalKm) || 0) - (Number(a.totalKm) || 0);
        if (Math.abs(diff) > 0.001) return diff;
        return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
    });
}

export function calcularRankingComNovaAtividade(
    atletasAtuais,
    atletaIdAlvo,
    nomeAlvo,
    kmAdicionar,
    qtdAdicionar = 1
) {
    const antes = ordenarRanking(atletasAtuais);
    const posAntes = new Map();
    antes.forEach((a, idx) => posAntes.set(a.id, idx + 1));

    const qtdSegura = Math.max(1, Math.round(Number(qtdAdicionar) || 1));
    const existente = atletasAtuais.find((a) => a.id === atletaIdAlvo);
    const novoTotalKm = arredondarKm((Number(existente?.totalKm) || 0) + kmAdicionar);
    const novaQtd = (Number(existente?.qtdCorridas) || 0) + qtdSegura;

    const listaDepois = existente
        ? atletasAtuais.map((a) =>
              a.id === atletaIdAlvo
                  ? { ...a, nome: nomeAlvo, totalKm: novoTotalKm, qtdCorridas: novaQtd }
                  : { ...a }
          )
        : [
              ...atletasAtuais.map((a) => ({ ...a })),
              {
                  id: atletaIdAlvo,
                  nome: nomeAlvo,
                  totalKm: novoTotalKm,
                  qtdCorridas: novaQtd,
                  variacao: 0
              }
          ];

    const depois = ordenarRanking(listaDepois);
    const variacoesPorId = new Map();

    depois.forEach((a, idx) => {
        const novaPos = idx + 1;
        const antigaPos = posAntes.get(a.id);
        if (antigaPos === undefined) {
            variacoesPorId.set(a.id, 0);
        } else {
            const delta = antigaPos - novaPos; // ex: era 4º, foi para 2º -> +2
            variacoesPorId.set(a.id, delta !== 0 ? delta : (Number(a.variacao) || 0));
        }
    });

    return {
        novoTotalKm,
        novaQtd,
        ehNovoAtleta: !existente,
        variacoesPorId,
        atletasQueMudaramPosicao: depois.filter((a) => {
            const antigaPos = posAntes.get(a.id);
            return antigaPos !== undefined && antigaPos !== depois.indexOf(a) + 1;
        })
    };
}

// ==========================================
//  UTILITÁRIOS DE IMAGEM, HASH E OCR
// ==========================================

async function calcularHashArquivo(file) {
    const buffer = await file.arrayBuffer();
    if (globalThis.crypto?.subtle?.digest) {
        try {
            const digest = await crypto.subtle.digest('SHA-256', buffer);
            const hex = Array.from(new Uint8Array(digest))
                .map((b) => b.toString(16).padStart(2, '0'))
                .join('');
            return `h_${hex.slice(0, 32)}`;
        } catch {
            // fallback abaixo
        }
    }
    // Fallback determinístico caso rodado sem contexto seguro (ex.: file://)
    const bytes = new Uint8Array(buffer);
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    const step = Math.max(1, Math.floor(bytes.length / 4096));
    for (let i = 0; i < bytes.length; i += step) {
        h1 = Math.imul(h1 ^ bytes[i], 0x01000193);
        h2 = Math.imul(h2 ^ bytes[bytes.length - 1 - i], 0x85ebca6b);
    }
    return `f_${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}_${bytes.length}`;
}

function carregarImagemDoArquivo(file) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Não foi possível ler a imagem selecionada.'));
        };
        img.src = url;
    });
}

function prepararImagensDoPrint(img) {
    // 1. Miniatura leve (~25-45 KB) para auditoria no Painel Admin
    const MAX_THUMB = 420;
    let tw = img.width;
    let th = img.height;
    if (tw > MAX_THUMB || th > MAX_THUMB) {
        if (tw > th) {
            th = Math.round(th * (MAX_THUMB / tw));
            tw = MAX_THUMB;
        } else {
            tw = Math.round(tw * (MAX_THUMB / th));
            th = MAX_THUMB;
        }
    }
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = tw;
    thumbCanvas.height = th;
    thumbCanvas.getContext('2d').drawImage(img, 0, 0, tw, th);
    const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.55);

    // 2. Versão otimizada para OCR (escala + detecção de modo escuro + alto contraste)
    const MAX_OCR = 1400;
    let ow = img.width;
    let oh = img.height;
    if (ow > MAX_OCR || oh > MAX_OCR) {
        if (ow > oh) {
            oh = Math.round(oh * (MAX_OCR / ow));
            ow = MAX_OCR;
        } else {
            ow = Math.round(ow * (MAX_OCR / oh));
            oh = MAX_OCR;
        }
    }
    const ocrCanvas = document.createElement('canvas');
    ocrCanvas.width = ow;
    ocrCanvas.height = oh;
    const ctx = ocrCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, ow, oh);

    const imgData = ctx.getImageData(0, 0, ow, oh);
    const data = imgData.data;

    let somaLum = 0;
    let amostras = 0;
    for (let i = 0; i < data.length; i += 16) {
        somaLum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        amostras++;
    }
    const ehModoEscuro = amostras > 0 && somaLum / amostras < 128;

    for (let i = 0; i < data.length; i += 4) {
        let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (ehModoEscuro) lum = 255 - lum;
        // Contraste suave mantendo nitidez dos dígitos
        lum = Math.max(0, Math.min(255, (lum - 128) * 1.35 + 128));
        data[i] = lum;
        data[i + 1] = lum;
        data[i + 2] = lum;
    }
    ctx.putImageData(imgData, 0, 0);

    return { thumbDataUrl, ocrCanvas };
}

let tesseractPromise = null;
function carregarTesseractSobDemanda() {
    if (globalThis.Tesseract) return Promise.resolve(globalThis.Tesseract);
    if (tesseractPromise) return tesseractPromise;

    tesseractPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = TESSERACT_CDN_URL;
        script.async = true;
        script.onload = () => {
            if (globalThis.Tesseract) resolve(globalThis.Tesseract);
            else reject(new Error('Tesseract não inicializou corretamente.'));
        };
        script.onerror = () => {
            tesseractPromise = null;
            reject(new Error('Não foi possível carregar o leitor de print (verifique sua conexão).'));
        };
        document.head.appendChild(script);
    });
    return tesseractPromise;
}

async function lerKmDoPrint(ocrCanvas, onProgresso) {
    const Tesseract = await carregarTesseractSobDemanda();
    const resultado = await Tesseract.recognize(ocrCanvas, 'por', {
        logger: (m) => {
            if (m && typeof m.progress === 'number' && typeof onProgresso === 'function') {
                onProgresso(Math.round(m.progress * 100), m.status || '');
            }
        }
    });
    const texto = resultado?.data?.text || '';
    console.debug('[Ruimking OCR]', texto);
    const dist = parseDistanceKmFromOcrText(texto);
    const ativ = parseActivityCountFromOcrText(texto);
    return {
        texto,
        ...dist,
        qtdAtividades: ativ.qtd,
        detectadoResumo: ativ.detectadoResumo,
        ehResumoSemNumero: ativ.ehResumoSemNumero
    };
}

// ==========================================
//  INICIALIZAÇÃO DA INTERFACE (index.html)
// ==========================================

export function initRuimking({ db, firestoreApi, analytics, logEvent }) {
    const {
        collection,
        doc,
        getDoc,
        onSnapshot,
        setDoc
    } = firestoreApi;

    const cardRuimkingEl = document.getElementById('cardRuimking');
    const listaEl = document.getElementById('ruimking-lista');
    const mesBadgeEl = document.getElementById('ruimking-mes-label');
    const btnVerMais = document.getElementById('btn-ruimking-ver-mais');
    const btnAbrirModal = document.getElementById('btn-abrir-ruimking-modal');
    const btnShareRanking = document.getElementById('btn-ruimking-share');
    const sharePopoverEl = document.getElementById('ruimking-share-popover');
    const btnShareImg = document.getElementById('btn-ruimking-share-img');
    const btnShareTxt = document.getElementById('btn-ruimking-share-txt');
    const shareToastEl = document.getElementById('ruimking-share-toast');

    const modalEl = document.getElementById('ruimking-modal');
    const btnFecharModal = document.getElementById('btn-fechar-ruimking-modal');
    const inputNome = document.getElementById('ruimking-nome-input');
    const inputCodigo = document.getElementById('ruimking-codigo-input');
    const datalistNomes = document.getElementById('ruimking-atletas-sugestoes');
    const dropzoneEl = document.getElementById('ruimking-dropzone');
    const inputFile = document.getElementById('ruimking-file-input');
    const dropzoneInstrucao = document.getElementById('ruimking-dropzone-instrucao');
    const previewWrap = document.getElementById('ruimking-preview-wrap');
    const previewImg = document.getElementById('ruimking-preview-img');
    const btnTrocarPrint = document.getElementById('btn-ruimking-trocar-print');
    const ocrStatusEl = document.getElementById('ruimking-ocr-status');
    const kmGroupEl = document.getElementById('ruimking-km-group');
    const inputKm = document.getElementById('ruimking-km-input');
    const kmBadgeEl = document.getElementById('ruimking-km-badge');
    const qtdGroupEl = document.getElementById('ruimking-qtd-group');
    const inputQtd = document.getElementById('ruimking-qtd-input');
    const qtdBadgeEl = document.getElementById('ruimking-qtd-badge');
    const feedbackEl = document.getElementById('ruimking-feedback');
    const btnEnviar = document.getElementById('btn-ruimking-enviar');

    if (!listaEl || !modalEl) return;

    const mesAtual = obterChaveMesAtual();
    if (mesBadgeEl) {
        mesBadgeEl.textContent = formatarNomeMes(mesAtual);
    }

    let atletasMes = [];
    let expandido = false;

    // Estado do envio atual no modal
    let arquivoAtual = null;
    let hashAtual = null;
    let thumbAtual = null;
    let kmDetectadoOcr = null;
    let qtdDetectadaOcr = 1;
    let lendoOcr = false;
    let enviando = false;

    function escaparHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function renderizarRanking() {
        const ordenados = ordenarRanking(atletasMes);

        // Atualiza sugestões de autocomplete para ajudar o atleta a manter o mesmo nome
        if (datalistNomes) {
            datalistNomes.innerHTML = ordenados
                .map((a) => `<option value="${escaparHtml(a.nome)}"></option>`)
                .join('');
        }

        if (ordenados.length === 0) {
            listaEl.innerHTML = `
                <div class="ruimking-empty">
                    <i class="fa-solid fa-person-running"></i>
                    <p>Nenhuma corrida registrada em <strong>${formatarNomeMes(mesAtual)}</strong> ainda. Seja o primeiro a subir seu print!</p>
                </div>
            `;
            btnVerMais.classList.add('hidden');
            return;
        }

        const visiveis = expandido ? ordenados : ordenados.slice(0, 5);
        listaEl.innerHTML = '';

        visiveis.forEach((atleta, idx) => {
            const pos = idx + 1;
            let posClasse = 'ruimking-pos--other';
            if (pos === 1) posClasse = 'ruimking-pos--1';
            else if (pos === 2) posClasse = 'ruimking-pos--2';
            else if (pos === 3) posClasse = 'ruimking-pos--3';

            const variacao = Number(atleta.variacao) || 0;
            let deltaHtml = '<span class="ruimking-delta ruimking-delta--flat">—</span>';
            if (variacao > 0) {
                deltaHtml = `<span class="ruimking-delta ruimking-delta--up"><i class="fa-solid fa-caret-up"></i> +${variacao}</span>`;
            } else if (variacao < 0) {
                deltaHtml = `<span class="ruimking-delta ruimking-delta--down"><i class="fa-solid fa-caret-down"></i> ${variacao}</span>`;
            }

            const coroaHtml = pos === 1
                ? '<i class="fa-solid fa-crown ruimking-crown" title="Líder do mês"></i>'
                : '';

            const qtdCorridas = Math.max(1, Number(atleta.qtdCorridas) || 0);
            const row = document.createElement('div');
            row.className = `ruimking-row${pos === 1 ? ' ruimking-row--leader' : ''}`;
            row.innerHTML = `
                <div class="ruimking-pos ${posClasse}">${pos}º</div>
                <div class="ruimking-athlete">
                    ${coroaHtml}
                    <span class="ruimking-athlete-name">${escaparHtml(atleta.nome)}</span>
                </div>
                <div class="ruimking-divider"></div>
                <div class="ruimking-metrics">
                    <div class="ruimking-km">
                        <i class="fa-solid fa-person-running"></i>
                        <span>${formatarKm(atleta.totalKm, 1)}</span>
                    </div>
                    <span class="ruimking-runs">${formatarQtdCorridas(qtdCorridas)}</span>
                </div>
                <div class="ruimking-delta-col">${deltaHtml}</div>
            `;
            listaEl.appendChild(row);
        });

        if (ordenados.length > 5) {
            btnVerMais.classList.remove('hidden');
            btnVerMais.innerHTML = expandido
                ? 'VER MENOS <i class="fa-solid fa-chevron-up"></i>'
                : `VER MAIS (${ordenados.length - 5}) <i class="fa-solid fa-chevron-down"></i>`;
        } else {
            btnVerMais.classList.add('hidden');
        }
    }

    // Assina o ranking do mês em tempo real
    const atletasRef = collection(db, 'ranking_meses', mesAtual, 'atletas');
    onSnapshot(
        atletasRef,
        (snapshot) => {
            atletasMes = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
            renderizarRanking();
        },
        (err) => {
            console.warn('Não foi possível ler o Ruimking do mês:', err);
            listaEl.innerHTML = `
                <div class="ruimking-empty">
                    <p>Ruimking temporariamente indisponível. Verifique as permissões do Firestore.</p>
                </div>
            `;
        }
    );

    btnVerMais.addEventListener('click', () => {
        expandido = !expandido;
        renderizarRanking();
    });

    if (btnShareRanking && cardRuimkingEl) {
        let compartilhando = false;
        let toastTimer = null;

        function mostrarToastShare(msg) {
            if (!shareToastEl) return;
            shareToastEl.textContent = msg;
            shareToastEl.classList.remove('hidden');
            if (toastTimer) clearTimeout(toastTimer);
            toastTimer = setTimeout(() => shareToastEl.classList.add('hidden'), 2800);
        }

        function fecharPopoverShare() {
            if (!sharePopoverEl) return;
            sharePopoverEl.classList.add('hidden');
            btnShareRanking.setAttribute('aria-expanded', 'false');
        }

        async function compartilharComoImagem() {
            if (compartilhando) return;
            if (typeof globalThis.html2canvas !== 'function') {
                alert('Erro: biblioteca de captura de imagem ainda não carregou.');
                return;
            }

            compartilhando = true;
            btnShareRanking.style.transform = 'scale(0.85)';
            const estavaExpandido = expandido;

            try {
                // Expande toda a lista e oculta os botões durante a foto para gerar uma arte limpa
                if (!estavaExpandido) {
                    expandido = true;
                    renderizarRanking();
                }
                cardRuimkingEl.classList.add('ruimking-card--capturing');
                await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

                const canvas = await globalThis.html2canvas(cardRuimkingEl, {
                    backgroundColor: '#111111',
                    useCORS: true,
                    scale: 2
                });

                const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
                if (!blob) throw new Error('Falha ao gerar imagem do ranking.');

                const nomeArquivo = `ruimking-${mesAtual}.png`;
                const arquivo = new File([blob], nomeArquivo, { type: 'image/png' });
                const nomeMes = formatarNomeMes(mesAtual);

                if (analytics && typeof logEvent === 'function') {
                    logEvent(analytics, 'ruimking_share', { formato: 'imagem' });
                }

                if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
                    await navigator.share({
                        files: [arquivo],
                        title: `Ruimking do Mês — ${nomeMes}`,
                        text: `Confira o Ruimking de ${nomeMes} dos Ruímners! 🏆🏃‍♂️💨`
                    });
                } else {
                    const link = document.createElement('a');
                    link.download = nomeArquivo;
                    link.href = canvas.toDataURL('image/png');
                    link.click();
                    mostrarToastShare('✔ Imagem do Ruimking baixada! Agora é só enviar no grupo.');
                }
            } catch (erro) {
                if (erro?.name !== 'AbortError') {
                    console.error('Erro ao compartilhar imagem do Ruimking:', erro);
                    alert('Não foi possível gerar a imagem do ranking.');
                }
            } finally {
                cardRuimkingEl.classList.remove('ruimking-card--capturing');
                if (!estavaExpandido) {
                    expandido = false;
                    renderizarRanking();
                }
                btnShareRanking.style.transform = 'scale(1)';
                compartilhando = false;
            }
        }

        async function compartilharComoTexto() {
            const texto = gerarTextoCompartilhamentoRuimking(atletasMes, mesAtual);
            const nomeMes = formatarNomeMes(mesAtual);

            if (analytics && typeof logEvent === 'function') {
                logEvent(analytics, 'ruimking_share', { formato: 'texto' });
            }

            if (typeof navigator.share === 'function') {
                try {
                    await navigator.share({
                        title: `Ruimking do Mês — ${nomeMes}`,
                        text: texto
                    });
                    return;
                } catch (erro) {
                    if (erro?.name === 'AbortError') return;
                }
            }

            try {
                await navigator.clipboard.writeText(texto);
                mostrarToastShare('✔ Texto do Ruimking copiado! Agora é só colar no WhatsApp.');
            } catch {
                alert(texto);
            }
        }

        btnShareRanking.addEventListener('click', (e) => {
            e.stopPropagation();
            if (atletasMes.length === 0) {
                alert('Ainda não há corridas registradas neste mês para compartilhar!');
                return;
            }
            if (!sharePopoverEl) {
                void compartilharComoImagem();
                return;
            }
            const estaAberto = !sharePopoverEl.classList.contains('hidden');
            if (estaAberto) {
                fecharPopoverShare();
            } else {
                sharePopoverEl.classList.remove('hidden');
                btnShareRanking.setAttribute('aria-expanded', 'true');
            }
        });

        if (btnShareImg) {
            btnShareImg.addEventListener('click', (e) => {
                e.stopPropagation();
                fecharPopoverShare();
                void compartilharComoImagem();
            });
        }

        if (btnShareTxt) {
            btnShareTxt.addEventListener('click', (e) => {
                e.stopPropagation();
                fecharPopoverShare();
                void compartilharComoTexto();
            });
        }

        document.addEventListener('click', (e) => {
            if (sharePopoverEl && !sharePopoverEl.classList.contains('hidden')) {
                if (!sharePopoverEl.contains(e.target) && e.target !== btnShareRanking) {
                    fecharPopoverShare();
                }
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') fecharPopoverShare();
        });
    }

    function mostrarFeedback(texto, tipo = 'erro') {
        feedbackEl.textContent = texto;
        feedbackEl.className = `ruimking-feedback ruimking-feedback--${tipo}`;
        feedbackEl.classList.remove('hidden');
    }

    function limparFeedback() {
        feedbackEl.textContent = '';
        feedbackEl.classList.add('hidden');
    }

    function atualizarBotaoEnviar() {
        const temNome = normalizarNomeAtleta(inputNome.value).length >= 2;
        const temCodigo = !inputCodigo || normalizarCodigoMensal(inputCodigo.value).length >= 4;
        const km = parsearKmTextoUsuario(inputKm.value);
        const kmValido = km !== null && km >= KM_MINIMO_ATIVIDADE && km <= KM_MAXIMO_ATIVIDADE;
        const qtd = inputQtd ? parsearQtdAtividadesUsuario(inputQtd.value) : 1;
        const qtdValida = qtd !== null;
        btnEnviar.disabled = enviando || lendoOcr || !arquivoAtual || !temNome || !temCodigo || !kmValido || !qtdValida;
    }

    function resetarPrint() {
        arquivoAtual = null;
        hashAtual = null;
        thumbAtual = null;
        kmDetectadoOcr = null;
        qtdDetectadaOcr = 1;
        lendoOcr = false;
        inputFile.value = '';
        previewImg.removeAttribute('src');
        previewWrap.classList.add('hidden');
        dropzoneInstrucao.classList.remove('hidden');
        ocrStatusEl.classList.add('hidden');
        kmGroupEl.classList.add('hidden');
        inputKm.value = '';
        kmBadgeEl.textContent = '';
        if (qtdGroupEl) qtdGroupEl.classList.add('hidden');
        if (inputQtd) inputQtd.value = '1';
        if (qtdBadgeEl) qtdBadgeEl.textContent = '';
        limparFeedback();
        atualizarBotaoEnviar();
    }

    function abrirModal() {
        resetarPrint();
        try {
            const ultimo = localStorage.getItem(STORAGE_ULTIMO_NOME) || '';
            if (ultimo && !inputNome.value) inputNome.value = ultimo;
            if (inputCodigo) {
                const codigoSalvoMes = localStorage.getItem(`${STORAGE_CODIGO_PREFIXO}${mesAtual}`) || '';
                inputCodigo.value = codigoSalvoMes;
            }
        } catch {
            // ignora
        }
        modalEl.classList.remove('hidden');
        atualizarBotaoEnviar();
    }

    function fecharModal() {
        if (enviando) return;
        modalEl.classList.add('hidden');
    }

    btnAbrirModal.addEventListener('click', abrirModal);
    btnFecharModal.addEventListener('click', fecharModal);
    modalEl.addEventListener('click', (e) => {
        if (e.target === modalEl) fecharModal();
    });

    dropzoneEl.addEventListener('click', () => {
        if (!lendoOcr && !enviando) inputFile.click();
    });
    btnTrocarPrint.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!lendoOcr && !enviando) inputFile.click();
    });

    ['dragover', 'dragenter'].forEach((ev) => {
        dropzoneEl.addEventListener(ev, (e) => {
            e.preventDefault();
            dropzoneEl.classList.add('dragover');
        });
    });
    ['dragleave', 'dragend'].forEach((ev) => {
        dropzoneEl.addEventListener(ev, () => dropzoneEl.classList.remove('dragover'));
    });
    dropzoneEl.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzoneEl.classList.remove('dragover');
        const file = e.dataTransfer?.files?.[0];
        if (file) void processarPrintSelecionado(file);
    });

    inputFile.addEventListener('change', () => {
        const file = inputFile.files?.[0];
        if (file) void processarPrintSelecionado(file);
    });

    inputNome.addEventListener('input', () => {
        limparFeedback();
        atualizarBotaoEnviar();
    });

    if (inputCodigo) {
        inputCodigo.addEventListener('input', () => {
            const pos = inputCodigo.selectionStart;
            const limpo = normalizarCodigoMensal(inputCodigo.value);
            if (inputCodigo.value !== limpo) {
                inputCodigo.value = limpo;
                if (typeof pos === 'number') inputCodigo.setSelectionRange(pos, pos);
            }
            limparFeedback();
            atualizarBotaoEnviar();
        });
    }

    inputKm.addEventListener('input', () => {
        limparFeedback();
        const val = parsearKmTextoUsuario(inputKm.value);
        if (kmDetectadoOcr !== null && val !== null && Math.abs(val - kmDetectadoOcr) > 0.01) {
            kmBadgeEl.textContent = '✏️ Ajustado manualmente';
            kmBadgeEl.className = 'ruimking-km-badge ruimking-km-badge--manual';
        }
        atualizarBotaoEnviar();
    });

    if (inputQtd) {
        inputQtd.addEventListener('input', () => {
            limparFeedback();
            const val = parsearQtdAtividadesUsuario(inputQtd.value);
            if (qtdBadgeEl && val !== null && val !== qtdDetectadaOcr) {
                qtdBadgeEl.textContent = '✏️ Ajustado manualmente';
                qtdBadgeEl.className = 'ruimking-km-badge ruimking-km-badge--manual';
            }
            atualizarBotaoEnviar();
        });
    }

    async function processarPrintSelecionado(file) {
        if (!file.type.startsWith('image/')) {
            mostrarFeedback('Selecione uma imagem válida (PNG, JPG ou print da tela).', 'erro');
            return;
        }

        limparFeedback();
        arquivoAtual = file;
        hashAtual = null;
        thumbAtual = null;
        kmDetectadoOcr = null;
        qtdDetectadaOcr = 1;
        lendoOcr = true;
        atualizarBotaoEnviar();

        dropzoneInstrucao.classList.add('hidden');
        previewWrap.classList.remove('hidden');
        ocrStatusEl.classList.remove('hidden');
        ocrStatusEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Preparando print e iniciando leitura...';
        kmGroupEl.classList.add('hidden');
        if (qtdGroupEl) qtdGroupEl.classList.add('hidden');

        try {
            const [img, hash] = await Promise.all([
                carregarImagemDoArquivo(file),
                calcularHashArquivo(file)
            ]);
            hashAtual = hash;

            const { thumbDataUrl, ocrCanvas } = prepararImagensDoPrint(img);
            thumbAtual = thumbDataUrl;
            previewImg.src = thumbDataUrl;

            const leitura = await lerKmDoPrint(ocrCanvas, (pct) => {
                ocrStatusEl.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Lendo dados no print... ${pct}%`;
            });

            kmGroupEl.classList.remove('hidden');
            if (qtdGroupEl) qtdGroupEl.classList.remove('hidden');

            qtdDetectadaOcr = leitura.qtdAtividades || 1;
            if (inputQtd) inputQtd.value = String(qtdDetectadaOcr);
            if (qtdBadgeEl) {
                if (leitura.detectadoResumo) {
                    qtdBadgeEl.textContent = '✅ Resumo detectado';
                    qtdBadgeEl.className = 'ruimking-km-badge ruimking-km-badge--ok';
                } else if (leitura.ehResumoSemNumero) {
                    qtdBadgeEl.textContent = '⚠️ Resumo — confira a qtd';
                    qtdBadgeEl.className = 'ruimking-km-badge ruimking-km-badge--manual';
                } else {
                    qtdBadgeEl.textContent = 'Padrão (1 corrida)';
                    qtdBadgeEl.className = 'ruimking-km-badge ruimking-km-badge--ok';
                }
            }

            if (leitura.km !== null) {
                kmDetectadoOcr = leitura.km;
                inputKm.value = leitura.km.toFixed(2).replace('.', ',');
                kmBadgeEl.textContent = '✅ Detectado automaticamente';
                kmBadgeEl.className = 'ruimking-km-badge ruimking-km-badge--ok';
                if (leitura.detectadoResumo && qtdDetectadaOcr > 1) {
                    ocrStatusEl.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> Resumo detectado: <strong>${formatarKm(leitura.km, 2)}</strong> em <strong>${formatarQtdCorridas(qtdDetectadaOcr)}</strong>. Confira abaixo e clique em ENVIAR!`;
                } else {
                    ocrStatusEl.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> Distância encontrada: <strong>${formatarKm(leitura.km, 2)}</strong>. Confira distância e quantidade de atividades abaixo!`;
                }
            } else {
                kmDetectadoOcr = null;
                inputKm.value = '';
                kmBadgeEl.textContent = '✏️ Informe manualmente';
                kmBadgeEl.className = 'ruimking-km-badge ruimking-km-badge--manual';
                ocrStatusEl.innerHTML = '<i class="fa-solid fa-circle-info"></i> Não conseguimos ler os km automaticamente neste print. Digite a distância e confirme a quantidade de atividades abaixo:';
                inputKm.focus();
            }
        } catch (err) {
            console.warn('Falha no OCR do print:', err);
            kmGroupEl.classList.remove('hidden');
            if (qtdGroupEl) qtdGroupEl.classList.remove('hidden');
            if (inputQtd) inputQtd.value = '1';
            if (qtdBadgeEl) {
                qtdBadgeEl.textContent = 'Padrão (1 corrida)';
                qtdBadgeEl.className = 'ruimking-km-badge ruimking-km-badge--manual';
            }
            kmBadgeEl.textContent = '✏️ Informe manualmente';
            kmBadgeEl.className = 'ruimking-km-badge ruimking-km-badge--manual';
            ocrStatusEl.innerHTML = '<i class="fa-solid fa-circle-info"></i> Leitura automática indisponível agora. Digite os km e a quantidade de atividades abaixo:';
            inputKm.focus();
        } finally {
            lendoOcr = false;
            atualizarBotaoEnviar();
        }
    }

    btnEnviar.addEventListener('click', async () => {
        if (enviando || lendoOcr) return;

        const nome = normalizarNomeAtleta(inputNome.value);
        if (nome.length < 2) {
            mostrarFeedback('Digite seu nome e sobrenome (mínimo 2 letras).', 'erro');
            inputNome.focus();
            return;
        }
        const codigoInformado = inputCodigo ? normalizarCodigoMensal(inputCodigo.value) : '';
        if (inputCodigo && codigoInformado.length < 4) {
            mostrarFeedback('Informe o código do mês enviado no grupo do WhatsApp.', 'erro');
            inputCodigo.focus();
            return;
        }
        if (!arquivoAtual || !hashAtual) {
            mostrarFeedback('Envie o print da sua corrida para contabilizar.', 'erro');
            return;
        }
        const km = parsearKmTextoUsuario(inputKm.value);
        if (km === null || km < KM_MINIMO_ATIVIDADE || km > KM_MAXIMO_ATIVIDADE) {
            mostrarFeedback(`Informe uma distância válida entre ${KM_MINIMO_ATIVIDADE} km e ${KM_MAXIMO_ATIVIDADE} km.`, 'erro');
            inputKm.focus();
            return;
        }
        const qtdAtividades = inputQtd ? parsearQtdAtividadesUsuario(inputQtd.value) : 1;
        if (qtdAtividades === null) {
            mostrarFeedback(`Informe uma quantidade válida entre ${QTD_MINIMA_ATIVIDADES} e ${QTD_MAXIMA_ATIVIDADES} atividades.`, 'erro');
            if (inputQtd) inputQtd.focus();
            return;
        }

        const atletaId = gerarSlugAtleta(nome);
        if (!atletaId) {
            mostrarFeedback('Nome inválido. Use letras ou números.', 'erro');
            return;
        }

        enviando = true;
        const textoOriginal = btnEnviar.textContent;
        btnEnviar.textContent = 'ENVIANDO...';
        atualizarBotaoEnviar();
        limparFeedback();

        try {
            // 1. Verifica anti-duplicidade pelo hash do print no mês atual
            const atividadeRef = doc(db, 'ranking_meses', mesAtual, 'atividades', hashAtual);
            const jaExiste = await getDoc(atividadeRef);
            if (jaExiste.exists()) {
                mostrarFeedback('Este print já foi enviado no Ruimking deste mês!', 'erro');
                enviando = false;
                btnEnviar.textContent = textoOriginal;
                atualizarBotaoEnviar();
                return;
            }

            // 2. Recalcula totais e variações de posição
            const editadoManualmente =
                kmDetectadoOcr === null ||
                Math.abs(km - kmDetectadoOcr) > 0.01 ||
                qtdAtividades !== qtdDetectadaOcr;
            const {
                novoTotalKm,
                novaQtd,
                variacoesPorId,
                atletasQueMudaramPosicao
            } = calcularRankingComNovaAtividade(atletasMes, atletaId, nome, km, qtdAtividades);

            const agoraMs = Date.now();

            // 3. Salva o registro da atividade (com miniatura leve e código validado pelo Firestore)
            await setDoc(atividadeRef, {
                atletaId,
                nome,
                km,
                qtdAtividades,
                kmDetectadoOcr: kmDetectadoOcr,
                qtdDetectadaOcr: qtdDetectadaOcr,
                editadoManualmente,
                printHash: hashAtual,
                printThumb: thumbAtual || '',
                codigoAcesso: codigoInformado,
                criadoEm: agoraMs
            });

            // 4. Atualiza (ou cria) o total mensal do atleta
            await setDoc(
                doc(db, 'ranking_meses', mesAtual, 'atletas', atletaId),
                {
                    nome,
                    totalKm: novoTotalKm,
                    qtdCorridas: novaQtd,
                    variacao: variacoesPorId.get(atletaId) || 0,
                    codigoAcesso: codigoInformado,
                    ultimaAtividadeEm: agoraMs
                },
                { merge: true }
            );

            // 5. Atualiza as setinhas (▲ / ▼) dos atletas que mudaram de posição
            const outrosUpdates = atletasQueMudaramPosicao
                .filter((a) => a.id !== atletaId)
                .map((a) =>
                    setDoc(
                        doc(db, 'ranking_meses', mesAtual, 'atletas', a.id),
                        {
                            nome: a.nome,
                            totalKm: Number(a.totalKm) || 0,
                            variacao: variacoesPorId.get(a.id) || 0,
                            codigoAcesso: codigoInformado
                        },
                        { merge: true }
                    ).catch(() => {})
                );
            if (outrosUpdates.length > 0) {
                await Promise.all(outrosUpdates);
            }

            try {
                localStorage.setItem(STORAGE_ULTIMO_NOME, nome);
                if (codigoInformado) {
                    localStorage.setItem(`${STORAGE_CODIGO_PREFIXO}${mesAtual}`, codigoInformado);
                }
            } catch {
                // ignora
            }
            if (analytics && typeof logEvent === 'function') {
                logEvent(analytics, 'ruimking_atividade', { km, qtdAtividades });
            }

            const resumoEnvio = qtdAtividades > 1
                ? `+${formatarKm(km, 2)} (${formatarQtdCorridas(qtdAtividades)})`
                : `+${formatarKm(km, 2)}`;
            mostrarFeedback(
                `✔ ${resumoEnvio} somados! Total de ${nome}: ${formatarKm(novoTotalKm, 1)} (${formatarQtdCorridas(novaQtd)})`,
                'sucesso'
            );

            setTimeout(() => {
                enviando = false;
                btnEnviar.textContent = textoOriginal;
                modalEl.classList.add('hidden');
            }, 1400);
        } catch (err) {
            console.error('Erro ao registrar atividade no Ruimking:', err);
            const ehPermissao = err?.code === 'permission-denied' || /permission/i.test(String(err?.message || ''));
            if (ehPermissao) {
                try {
                    localStorage.removeItem(`${STORAGE_CODIGO_PREFIXO}${mesAtual}`);
                } catch {
                    // ignora
                }
                mostrarFeedback(
                    'Código do mês inválido ou ainda não liberado pelo admin! Confira o código no grupo do WhatsApp.',
                    'erro'
                );
                if (inputCodigo) inputCodigo.focus();
            } else {
                mostrarFeedback(
                    'Erro ao salvar atividade. Verifique sua conexão e tente novamente.',
                    'erro'
                );
            }
            enviando = false;
            btnEnviar.textContent = textoOriginal;
            atualizarBotaoEnviar();
        }
    });
}
