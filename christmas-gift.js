/**
 * ============================================================
 *  SURPRESA DE NATAL — RUIMNERS GAMES (Plug & Play)
 * ============================================================
 *  Para desativar rapidamente: mude ATIVO para false.
 *  Para remover completamente depois do Natal:
 *    1) Apague <script src="christmas-gift.js"></script> do index.html
 *    2) Exclua este arquivo christmas-gift.js
 *
 *  Dica para testar sem gravar check-in no Firestore:
 *    - Abra a página com ?testar_presente=1
 *    - Ou rode no console: window.RuimnersChristmasGift.open('Teste')
 */
(function () {
  const ATIVO = true;
  const GAME_URL = 'https://ruimners-games.web.app';
  const REDIRECT_DELAY_MS = 1750;

  if (!ATIVO) {
    window.RuimnersChristmasGift = { open: function () {} };
    return;
  }

  let styleInjected = false;
  let overlayEl = null;
  let audioCtx = null;
  let silentHtmlAudio = null;
  let iosChannelUnlocked = false;
  let tapCount = 0;
  let lastTapAt = 0;
  let redirectTimer = null;

  function buildSilentWavDataUri() {
    if (typeof window.btoa !== 'function') return null;
    const sampleRate = 8000;
    const numSamples = 800; // 0.1s de silêncio em PCM 8-bit
    const buf = new ArrayBuffer(44 + numSamples);
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);

    function writeStr(offset, text) {
      for (let i = 0; i < text.length; i++) {
        view.setUint8(offset + i, text.charCodeAt(i));
      }
    }

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples, true);
    bytes.fill(0x80, 44);

    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return 'data:audio/wav;base64,' + window.btoa(binary);
  }

  function enableIosPlaybackSession() {
    // 1. iOS 17+ Safari Audio Session API (toca mesmo com a chave do iPhone no silencioso!)
    try {
      if (navigator && navigator.audioSession && navigator.audioSession.type !== 'playback') {
        navigator.audioSession.type = 'playback';
      }
    } catch (_) {}

    // 2. Fallback iOS 14-16 e WKWebView (WhatsApp/Instagram): micro WAV silencioso em <audio playsinline>
    if (iosChannelUnlocked || typeof window.Audio !== 'function') return;
    try {
      if (!silentHtmlAudio) {
        const uri = buildSilentWavDataUri();
        if (!uri) return;
        const el = new window.Audio(uri);
        el.preload = 'auto';
        el.playsInline = true;
        el.setAttribute('playsinline', '');
        el.setAttribute('webkit-playsinline', '');
        silentHtmlAudio = el;
      }
      const p = silentHtmlAudio.play();
      if (p && typeof p.then === 'function') {
        p.then(function () {
          iosChannelUnlocked = true;
        }).catch(function () {});
      } else {
        iosChannelUnlocked = true;
      }
    } catch (_) {}
  }

  function ensureAudioContext() {
    if (audioCtx) return audioCtx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      audioCtx = new AudioCtx();
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function unlockAudio() {
    enableIosPlaybackSession();
    const ctx = ensureAudioContext();
    if (!ctx) return null;

    // 1 sample silencioso síncrono dentro do gesto (destrava hardware no Safari/WKWebView)
    try {
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch (_) {}

    if (ctx.state !== 'running') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function runWithAudioContext(fn) {
    const ctx = unlockAudio();
    if (!ctx) return;
    if (ctx.state === 'running') {
      fn(ctx);
      return;
    }
    ctx
      .resume()
      .then(function () {
        if (ctx.state === 'running') fn(ctx);
      })
      .catch(function () {});
  }

  // Desbloqueio antecipado no primeiro toque da página (inclusive ao clicar em CONFIRMAR PRESENÇA)
  window.addEventListener('touchstart', unlockAudio, { passive: true, capture: true });
  window.addEventListener('touchend', unlockAudio, { passive: true, capture: true });
  window.addEventListener('click', unlockAudio, { passive: true, capture: true });

  function playShakeSound(level) {
    runWithAudioContext(function (ctx) {
      const now = ctx.currentTime;
      // Notas de sininho/chocalho subindo do 1º para o 2º toque
      const notes = level === 1 ? [587.33, 783.99] : [659.25, 880, 1174.66];
      notes.forEach(function (freq, idx) {
        const start = now + idx * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.14, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.18);
      });
    });
  }

  function playOpenFanfare() {
    runWithAudioContext(function (ctx) {
      const now = ctx.currentTime;
      // Fanfarra natalina cintilante (C5 -> E5 -> G5 -> C6 -> E6)
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
      notes.forEach(function (freq, idx) {
        const start = now + idx * 0.075;
        const dur = idx === notes.length - 1 ? 0.55 : 0.22;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx >= 3 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.16, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      });
    });
  }

  function injectStyles() {
    if (styleInjected) return;
    styleInjected = true;

    const style = document.createElement('style');
    style.id = 'rcg-styles';
    style.textContent = `
      .rcg-overlay {
        position: fixed;
        inset: 0;
        z-index: 9999;
        background: radial-gradient(circle at 50% 42%, rgba(28, 12, 16, 0.94), rgba(5, 5, 8, 0.97));
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.28s ease;
        overflow: hidden;
      }

      .rcg-overlay.rcg-visible {
        opacity: 1;
        pointer-events: auto;
      }

      .rcg-card {
        position: relative;
        width: 100%;
        max-width: 390px;
        background: linear-gradient(165deg, #17171a 0%, #0e0e11 100%);
        border: 1.5px solid rgba(212, 255, 0, 0.45);
        border-radius: 22px;
        padding: 26px 22px 22px;
        text-align: center;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.7), 0 0 36px rgba(212, 255, 0, 0.12);
        transform: scale(0.9) translateY(16px);
        transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
        overflow: visible;
      }

      .rcg-overlay.rcg-visible .rcg-card {
        transform: scale(1) translateY(0);
      }

      .rcg-confirmed-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 14px;
        border-radius: 999px;
        background: rgba(212, 255, 0, 0.14);
        border: 1px solid rgba(212, 255, 0, 0.55);
        color: #D4FF00;
        font-family: 'Inter', sans-serif;
        font-size: 0.78rem;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        margin-bottom: 12px;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .rcg-title {
        font-family: 'Oswald', sans-serif;
        font-size: 1.6rem;
        line-height: 1.15;
        color: #ffffff;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        margin-bottom: 6px;
      }

      .rcg-title span {
        color: #D4FF00;
      }

      .rcg-subtitle {
        font-family: 'Inter', sans-serif;
        font-size: 0.92rem;
        color: #cbd5e1;
        line-height: 1.4;
        min-height: 2.6em;
        margin-bottom: 10px;
      }

      .rcg-stage {
        position: relative;
        width: 220px;
        height: 220px;
        margin: 4px auto 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        user-select: none;
        -webkit-tap-highlight-color: transparent;
      }

      .rcg-aura {
        position: absolute;
        width: 185px;
        height: 185px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(251, 191, 36, 0.32) 0%, rgba(220, 38, 38, 0.16) 48%, rgba(0, 0, 0, 0) 74%);
        animation: rcgPulseAura 2.2s ease-in-out infinite;
        pointer-events: none;
        transition: transform 0.35s ease, background 0.35s ease;
      }

      .rcg-stage.rcg-cracked .rcg-aura {
        transform: scale(1.22);
        background: radial-gradient(circle, rgba(212, 255, 0, 0.5) 0%, rgba(251, 191, 36, 0.28) 46%, rgba(0, 0, 0, 0) 74%);
      }

      .rcg-stage.rcg-opened .rcg-aura {
        transform: scale(1.7);
        background: radial-gradient(circle, rgba(255, 255, 255, 0.85) 0%, rgba(212, 255, 0, 0.65) 35%, rgba(251, 191, 36, 0.2) 62%, rgba(0, 0, 0, 0) 78%);
      }

      .rcg-gift-svg {
        position: relative;
        z-index: 2;
        width: 184px;
        height: 184px;
        overflow: visible;
        filter: drop-shadow(0 16px 22px rgba(0, 0, 0, 0.55));
        animation: rcgFloat 2.4s ease-in-out infinite;
        transform-origin: 50% 82%;
      }

      .rcg-stage.rcg-shake-1 .rcg-gift-svg {
        animation: rcgShake1 0.48s cubic-bezier(0.36, 0.07, 0.19, 0.97) both;
      }

      .rcg-stage.rcg-shake-2 .rcg-gift-svg {
        animation: rcgShake2 0.54s cubic-bezier(0.36, 0.07, 0.19, 0.97) both;
      }

      .rcg-stage.rcg-opened .rcg-gift-svg {
        animation: rcgPopBox 0.5s ease-out forwards;
      }

      .rcg-lid-group {
        transform-origin: 100px 88px;
        transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.45s ease;
      }

      .rcg-stage.rcg-cracked .rcg-lid-group {
        transform: translateY(-9px) rotate(-5deg);
      }

      .rcg-stage.rcg-opened .rcg-lid-group {
        transform: translate(-18px, -135px) rotate(-32deg) scale(1.08);
        opacity: 0;
        transition: transform 0.65s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.55s ease 0.15s;
      }

      .rcg-inner-beam {
        opacity: 0;
        transform-origin: 100px 92px;
        transition: opacity 0.3s ease, transform 0.45s ease;
      }

      .rcg-stage.rcg-cracked .rcg-inner-beam {
        opacity: 0.72;
      }

      .rcg-stage.rcg-opened .rcg-inner-beam {
        opacity: 1;
        transform: scale(1.45, 1.85);
      }

      .rcg-surprise-badge {
        position: absolute;
        z-index: 4;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -20%) scale(0.3);
        opacity: 0;
        pointer-events: none;
        background: linear-gradient(135deg, #D4FF00 0%, #22c55e 100%);
        color: #052e16;
        font-family: 'Oswald', sans-serif;
        font-size: 1.25rem;
        font-weight: 700;
        letter-spacing: 0.04em;
        padding: 10px 18px;
        border-radius: 14px;
        white-space: nowrap;
        box-shadow: 0 10px 30px rgba(212, 255, 0, 0.5);
        transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.12s, opacity 0.35s ease 0.12s;
      }

      .rcg-stage.rcg-opened .rcg-surprise-badge {
        opacity: 1;
        transform: translate(-50%, -85%) scale(1);
      }

      .rcg-tap-dots {
        display: flex;
        justify-content: center;
        gap: 10px;
        margin-bottom: 12px;
      }

      .rcg-dot {
        width: 11px;
        height: 11px;
        border-radius: 50%;
        background: #27272a;
        border: 1.5px solid #52525b;
        transition: transform 0.2s ease, background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
      }

      .rcg-dot.rcg-dot--done {
        background: #D4FF00;
        border-color: #D4FF00;
        box-shadow: 0 0 10px rgba(212, 255, 0, 0.75);
        transform: scale(1.18);
      }

      .rcg-hint {
        font-family: 'Inter', sans-serif;
        font-size: 0.85rem;
        font-weight: 600;
        color: #fef08a;
        margin-bottom: 14px;
        animation: rcgHintPulse 1.4s ease-in-out infinite;
      }

      .rcg-redirect-wrap {
        display: none;
        flex-direction: column;
        gap: 10px;
        margin-top: 6px;
      }

      .rcg-redirect-wrap.rcg-show {
        display: flex;
      }

      .rcg-progress-track {
        width: 100%;
        height: 7px;
        border-radius: 999px;
        background: #27272a;
        overflow: hidden;
      }

      .rcg-progress-fill {
        width: 0%;
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #D4FF00, #22c55e);
        transition: width 1.65s linear;
      }

      .rcg-go-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        width: 100%;
        padding: 13px 16px;
        border-radius: 10px;
        background: #D4FF00;
        color: #050505;
        font-family: 'Oswald', sans-serif;
        font-size: 1.05rem;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-decoration: none;
        box-shadow: 0 8px 22px rgba(212, 255, 0, 0.32);
      }

      .rcg-skip-btn {
        background: transparent;
        border: none;
        color: #71717a;
        font-family: 'Inter', sans-serif;
        font-size: 0.8rem;
        cursor: pointer;
        padding: 6px 12px;
        transition: color 0.2s;
      }

      .rcg-skip-btn:hover {
        color: #d4d4d8;
      }

      /* Botão compacto de presente na lista de atletas confirmados */
      .athlete-item.rcg-has-gift .athlete-name {
        flex: 0 1 auto;
      }

      .athlete-item.rcg-has-gift .athlete-meta-col {
        margin-left: auto;
      }

      .rcg-list-gift-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        margin-left: -4px;
        padding: 5px 9px;
        border-radius: 999px;
        background: linear-gradient(135deg, rgba(220, 38, 38, 0.24), rgba(212, 255, 0, 0.14));
        border: 1px solid rgba(212, 255, 0, 0.55);
        color: #D4FF00;
        font-family: 'Inter', sans-serif;
        font-size: 0.74rem;
        font-weight: 700;
        letter-spacing: 0.02em;
        text-decoration: none;
        white-space: nowrap;
        flex-shrink: 0;
        transition: transform 0.15s ease, background 0.2s ease, box-shadow 0.2s ease;
      }

      .rcg-list-gift-btn:hover {
        background: linear-gradient(135deg, rgba(220, 38, 38, 0.36), rgba(212, 255, 0, 0.24));
        box-shadow: 0 0 12px rgba(212, 255, 0, 0.28);
        transform: translateY(-1px);
      }

      .rcg-list-gift-btn:active {
        transform: scale(0.95);
      }

      .rcg-list-gift-icon {
        width: 15px;
        height: 15px;
        display: block;
        flex-shrink: 0;
      }

      .rcg-particle {
        position: absolute;
        z-index: 6;
        left: 50%;
        top: 50%;
        pointer-events: none;
        border-radius: 3px;
        animation: rcgParticleFly var(--dur, 0.9s) cubic-bezier(0.16, 1, 0.3, 1) forwards;
      }

      @keyframes rcgFloat {
        0%, 100% { transform: translateY(0) rotate(0deg); }
        50% { transform: translateY(-7px) rotate(1.2deg); }
      }

      @keyframes rcgPulseAura {
        0%, 100% { opacity: 0.78; transform: scale(0.95); }
        50% { opacity: 1; transform: scale(1.07); }
      }

      @keyframes rcgHintPulse {
        0%, 100% { opacity: 0.85; transform: scale(1); }
        50% { opacity: 1; transform: scale(1.03); }
      }

      @keyframes rcgShake1 {
        0% { transform: rotate(0deg) scale(1); }
        15% { transform: rotate(-10deg) scale(1.06, 0.95); }
        32% { transform: rotate(10deg) scale(0.96, 1.05); }
        50% { transform: rotate(-7deg) scale(1.04, 0.97); }
        68% { transform: rotate(6deg) scale(0.98, 1.02); }
        84% { transform: rotate(-3deg) scale(1.01); }
        100% { transform: rotate(0deg) scale(1); }
      }

      @keyframes rcgShake2 {
        0% { transform: rotate(0deg) scale(1); }
        12% { transform: rotate(-16deg) scale(1.1, 0.92); }
        25% { transform: rotate(16deg) scale(0.93, 1.1); }
        38% { transform: rotate(-14deg) scale(1.08, 0.94); }
        52% { transform: rotate(13deg) scale(0.95, 1.07); }
        66% { transform: rotate(-9deg) scale(1.04, 0.97); }
        82% { transform: rotate(6deg) scale(1.02); }
        100% { transform: rotate(0deg) scale(1.03); }
      }

      @keyframes rcgPopBox {
        0% { transform: scale(1); }
        35% { transform: scale(1.12, 0.88); }
        70% { transform: scale(0.96, 1.04); }
        100% { transform: scale(1) translateY(14px); }
      }

      @keyframes rcgParticleFly {
        0% {
          opacity: 1;
          transform: translate(-50%, -50%) translate(0px, 0px) rotate(0deg) scale(0.6);
        }
        20% {
          opacity: 1;
          transform: translate(-50%, -50%) translate(calc(var(--dx) * 0.45), calc(var(--dy) * 0.45)) rotate(calc(var(--rot) * 0.4)) scale(1.15);
        }
        100% {
          opacity: 0;
          transform: translate(-50%, -50%) translate(var(--dx), calc(var(--dy) + 90px)) rotate(var(--rot)) scale(0.7);
        }
      }
    `;
    document.head.appendChild(style);
  }

  function buildGiftSvg() {
    return `
      <svg class="rcg-gift-svg" viewBox="0 0 200 200" aria-hidden="true">
        <defs>
          <linearGradient id="rcgBoxRed" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#ef4444" />
            <stop offset="55%" stop-color="#dc2626" />
            <stop offset="100%" stop-color="#991b1b" />
          </linearGradient>
          <linearGradient id="rcgLidRed" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#f87171" />
            <stop offset="50%" stop-color="#dc2626" />
            <stop offset="100%" stop-color="#b91c1c" />
          </linearGradient>
          <linearGradient id="rcgRibbonGold" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#f59e0b" />
            <stop offset="45%" stop-color="#fef08a" />
            <stop offset="100%" stop-color="#eab308" />
          </linearGradient>
          <linearGradient id="rcgBeam" x1="50%" y1="100%" x2="50%" y2="0%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95" />
            <stop offset="45%" stop-color="#D4FF00" stop-opacity="0.72" />
            <stop offset="100%" stop-color="#fbbf24" stop-opacity="0" />
          </linearGradient>
        </defs>

        <!-- Feixe de luz saindo de dentro da caixa no 2º e 3º toque -->
        <polygon class="rcg-inner-beam" points="54,96 146,96 184,8 16,8" fill="url(#rcgBeam)" />

        <!-- Sombra no chão -->
        <ellipse cx="100" cy="180" rx="64" ry="11" fill="rgba(0,0,0,0.45)" />

        <!-- Base da caixa -->
        <g class="rcg-box-base">
          <rect x="40" y="92" width="120" height="84" rx="10" fill="url(#rcgBoxRed)" stroke="#7f1d1d" stroke-width="2.5" />
          <!-- Reflexo sutil lateral -->
          <rect x="47" y="99" width="14" height="70" rx="5" fill="rgba(255,255,255,0.12)" />
          <!-- Fita vertical dourada -->
          <rect x="88" y="92" width="24" height="84" fill="url(#rcgRibbonGold)" />
          <!-- Sombra sob a tampa -->
          <rect x="40" y="92" width="120" height="9" fill="rgba(0,0,0,0.22)" />
          <!-- Raiozinho discreto dos RUIMNERS na caixa -->
          <polygon points="88,136 102,126 98,134 114,130 98,143 102,135" fill="#D4FF00" stroke="#050505" stroke-width="1.3" stroke-linejoin="round" />
        </g>

        <!-- Tampa + Laço (animados separadamente para voar no 3º toque!) -->
        <g class="rcg-lid-group">
          <rect x="32" y="68" width="136" height="28" rx="8" fill="url(#rcgLidRed)" stroke="#7f1d1d" stroke-width="2.5" />
          <rect x="38" y="72" width="124" height="6" rx="3" fill="rgba(255,255,255,0.18)" />
          <!-- Fita vertical na tampa -->
          <rect x="88" y="68" width="24" height="28" fill="url(#rcgRibbonGold)" />

          <!-- Laço de fita dourado no topo -->
          <path d="M100,68 C82,36 46,38 56,60 C62,72 86,70 100,68 Z" fill="url(#rcgRibbonGold)" stroke="#b45309" stroke-width="2" />
          <path d="M100,68 C118,36 154,38 144,60 C138,72 114,70 100,68 Z" fill="url(#rcgRibbonGold)" stroke="#b45309" stroke-width="2" />
          <!-- Brilho interno das alças do laço -->
          <path d="M92,64 C80,48 64,48 66,58" fill="none" stroke="#fef9c3" stroke-width="2.4" stroke-linecap="round" opacity="0.7" />
          <path d="M108,64 C120,48 136,48 134,58" fill="none" stroke="#fef9c3" stroke-width="2.4" stroke-linecap="round" opacity="0.7" />
          <!-- Nó central do laço -->
          <rect x="90" y="57" width="20" height="16" rx="6" fill="#fef08a" stroke="#b45309" stroke-width="2" />
          <!-- Detalhe verde-limão RUIMNERS no nó -->
          <circle cx="100" cy="65" r="3.6" fill="#D4FF00" />
        </g>
      </svg>
    `;
  }

  function spawnParticles(stageEl, count, isExplosion) {
    const colors = ['#D4FF00', '#fbbf24', '#ef4444', '#22c55e', '#ffffff', '#fde047'];
    for (let i = 0; i < count; i++) {
      const p = document.createElement('span');
      p.className = 'rcg-particle';
      const angle = isExplosion
        ? -Math.PI * 0.9 + Math.random() * Math.PI * 0.8 + (Math.random() - 0.5) * 0.9
        : Math.random() * Math.PI * 2;
      const dist = isExplosion ? 85 + Math.random() * 145 : 48 + Math.random() * 68;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - (isExplosion ? 55 : 22);
      const rot = (Math.random() - 0.5) * 720;
      const w = isExplosion ? 6 + Math.random() * 6 : 5 + Math.random() * 4;
      const h = isExplosion ? 6 + Math.random() * 9 : w;

      p.style.width = w + 'px';
      p.style.height = h + 'px';
      p.style.background = colors[i % colors.length];
      p.style.setProperty('--dx', dx.toFixed(1) + 'px');
      p.style.setProperty('--dy', dy.toFixed(1) + 'px');
      p.style.setProperty('--rot', rot.toFixed(0) + 'deg');
      p.style.setProperty('--dur', (isExplosion ? 0.95 + Math.random() * 0.5 : 0.65) + 's');

      stageEl.appendChild(p);
      setTimeout(function () {
        if (p.parentNode) p.parentNode.removeChild(p);
      }, 1550);
    }
  }

  function ensureModal() {
    if (overlayEl) return overlayEl;
    injectStyles();

    overlayEl = document.createElement('div');
    overlayEl.id = 'rcg-modal';
    overlayEl.className = 'rcg-overlay';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-modal', 'true');
    overlayEl.innerHTML = `
      <div class="rcg-card">
        <div class="rcg-confirmed-pill" id="rcg-confirmed-pill">✓ PRESENÇA CONFIRMADA!</div>
        <h2 class="rcg-title" id="rcg-title">VOCÊ GANHOU UM <span>PRESENTE!</span></h2>
        <p class="rcg-subtitle" id="rcg-subtitle">Os RUIMNERS deixaram uma surpresa de Natal pra você!</p>

        <div class="rcg-stage" id="rcg-stage" role="button" tabindex="0" aria-label="Abrir presente de Natal">
          <div class="rcg-aura"></div>
          ${buildGiftSvg()}
          <div class="rcg-surprise-badge">🎮 RUIMNERS GAMES!</div>
        </div>

        <div class="rcg-tap-dots" id="rcg-tap-dots" aria-hidden="true">
          <span class="rcg-dot" data-step="1"></span>
          <span class="rcg-dot" data-step="2"></span>
          <span class="rcg-dot" data-step="3"></span>
        </div>

        <div class="rcg-hint" id="rcg-hint">🎁 Toque no presente para abrir! (3 toques)</div>

        <div class="rcg-redirect-wrap" id="rcg-redirect-wrap">
          <div class="rcg-progress-track">
            <div class="rcg-progress-fill" id="rcg-progress-fill"></div>
          </div>
          <a class="rcg-go-btn" id="rcg-go-btn" href="${GAME_URL}" target="_blank" rel="noopener noreferrer">ABRIR O JOGO AGORA →</a>
        </div>

        <button type="button" class="rcg-skip-btn" id="rcg-skip-btn">Agora não, voltar para a lista</button>
      </div>
    `;

    document.body.appendChild(overlayEl);

    const stageEl = overlayEl.querySelector('#rcg-stage');
    const skipBtn = overlayEl.querySelector('#rcg-skip-btn');
    const goBtn = overlayEl.querySelector('#rcg-go-btn');

    goBtn.addEventListener('click', function () {
      closeModal();
    });

    function handleGiftTap() {
      const now = Date.now();
      if (tapCount >= 3 || now - lastTapAt < 180) return;
      lastTapAt = now;
      tapCount += 1;

      const subtitleEl = overlayEl.querySelector('#rcg-subtitle');
      const titleEl = overlayEl.querySelector('#rcg-title');
      const hintEl = overlayEl.querySelector('#rcg-hint');
      const dots = overlayEl.querySelectorAll('.rcg-dot');
      const redirectWrap = overlayEl.querySelector('#rcg-redirect-wrap');
      const progressFill = overlayEl.querySelector('#rcg-progress-fill');

      dots.forEach(function (dot, idx) {
        if (idx < tapCount) dot.classList.add('rcg-dot--done');
      });

      if (tapCount === 1) {
        stageEl.classList.remove('rcg-shake-1', 'rcg-shake-2');
        void stageEl.offsetWidth;
        stageEl.classList.add('rcg-shake-1');
        playShakeSound(1);
        spawnParticles(stageEl, 10, false);
        subtitleEl.textContent = '👀 Opa, mexeu! Tem algo se agitando aí dentro...';
        hintEl.textContent = '🎁 Toque de novo! (faltam 2)';
      } else if (tapCount === 2) {
        stageEl.classList.remove('rcg-shake-1', 'rcg-shake-2');
        void stageEl.offsetWidth;
        stageEl.classList.add('rcg-shake-2', 'rcg-cracked');
        playShakeSound(2);
        spawnParticles(stageEl, 18, false);
        subtitleEl.textContent = '🔥 Quase abrindo! Olha o brilho saindo da caixa!';
        hintEl.textContent = '⚡ Só mais 1 toque pra abrir!';
      } else if (tapCount === 3) {
        stageEl.classList.remove('rcg-shake-1', 'rcg-shake-2');
        stageEl.classList.add('rcg-opened');
        playOpenFanfare();
        spawnParticles(stageEl, 48, true);

        titleEl.innerHTML = 'SURPRESA DE <span>NATAL!</span> 🎄';
        subtitleEl.textContent = 'Bora testar seu pace no jogo oficial dos RUIMNERS!';
        hintEl.textContent = '🏃‍♂️ Preparando a largada...';
        skipBtn.style.display = 'none';
        redirectWrap.classList.add('rcg-show');

        requestAnimationFrame(function () {
          progressFill.style.width = '100%';
        });

        redirectTimer = setTimeout(function () {
          const novaAba = window.open(GAME_URL, '_blank', 'noopener,noreferrer');
          if (novaAba) {
            closeModal();
          } else {
            // Navegador bloqueou pop-up automático (ex: Safari iOS): destaca o botão direto em nova aba
            hintEl.textContent = '🎁 Presente aberto! Toque no botão abaixo para jogar:';
            skipBtn.textContent = 'Voltar para a lista';
            skipBtn.style.display = 'inline-block';
          }
        }, REDIRECT_DELAY_MS);
      }
    }

    stageEl.addEventListener('click', handleGiftTap);
    stageEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleGiftTap();
      }
    });

    skipBtn.addEventListener('click', closeModal);

    return overlayEl;
  }

  function closeModal() {
    if (redirectTimer) {
      clearTimeout(redirectTimer);
      redirectTimer = null;
    }
    if (overlayEl) {
      overlayEl.classList.remove('rcg-visible');
    }
  }

  function openModal(nomeAtleta) {
    const modal = ensureModal();
    if (redirectTimer) {
      clearTimeout(redirectTimer);
      redirectTimer = null;
    }

    tapCount = 0;
    lastTapAt = 0;

    const primeiroNome = (nomeAtleta || '').trim().split(/\s+/)[0];
    const pillEl = modal.querySelector('#rcg-confirmed-pill');
    const titleEl = modal.querySelector('#rcg-title');
    const subtitleEl = modal.querySelector('#rcg-subtitle');
    const hintEl = modal.querySelector('#rcg-hint');
    const stageEl = modal.querySelector('#rcg-stage');
    const dots = modal.querySelectorAll('.rcg-dot');
    const redirectWrap = modal.querySelector('#rcg-redirect-wrap');
    const progressFill = modal.querySelector('#rcg-progress-fill');
    const skipBtn = modal.querySelector('#rcg-skip-btn');

    pillEl.textContent = primeiroNome
      ? '✓ PRESENÇA CONFIRMADA, ' + primeiroNome.toUpperCase() + '!'
      : '✓ PRESENÇA CONFIRMADA!';
    titleEl.innerHTML = 'VOCÊ GANHOU UM <span>PRESENTE!</span> 🎄';
    subtitleEl.textContent = 'Os RUIMNERS deixaram uma surpresa de Natal pra você!';
    hintEl.textContent = '🎁 Toque no presente para abrir! (3 toques)';

    stageEl.classList.remove('rcg-shake-1', 'rcg-shake-2', 'rcg-cracked', 'rcg-opened');
    dots.forEach(function (dot) {
      dot.classList.remove('rcg-dot--done');
    });
    redirectWrap.classList.remove('rcg-show');
    progressFill.style.width = '0%';
    skipBtn.textContent = 'Agora não, voltar para a lista';
    skipBtn.style.display = 'inline-block';

    requestAnimationFrame(function () {
      modal.classList.add('rcg-visible');
    });
  }

  window.RuimnersChristmasGift = {
    open: openModal,
    close: closeModal,
  };

  // Adiciona o botão compacto "🎁 Abrir" ao lado direito de cada nome na lista de confirmados
  function buildMiniGiftIconSvg() {
    return (
      '<svg class="rcg-list-gift-icon" viewBox="0 0 24 24" aria-hidden="true">' +
      '<rect x="3" y="10" width="18" height="11" rx="2" fill="#dc2626" stroke="#7f1d1d" stroke-width="1.2"/>' +
      '<rect x="2" y="7" width="20" height="4" rx="1.2" fill="#ef4444" stroke="#7f1d1d" stroke-width="1.2"/>' +
      '<rect x="10.4" y="7" width="3.2" height="14" fill="#fde047"/>' +
      '<path d="M12,7 C10,3 6,3.5 7.2,6.2 C8,7.4 10.5,7.2 12,7 Z" fill="#fde047"/>' +
      '<path d="M12,7 C14,3 18,3.5 16.8,6.2 C16,7.4 13.5,7.2 12,7 Z" fill="#fde047"/>' +
      '<circle cx="12" cy="6.6" r="1.4" fill="#D4FF00"/>' +
      '</svg>'
    );
  }

  function decorateCheckinList() {
    const lista = document.getElementById('lista-checkin');
    if (!lista) return;
    injectStyles();

    const items = lista.querySelectorAll('.athlete-item');
    items.forEach(function (item) {
      if (item.querySelector('.rcg-list-gift-btn')) return;
      const nameEl = item.querySelector('.athlete-name');
      if (!nameEl) return;

      const link = document.createElement('a');
      link.className = 'rcg-list-gift-btn';
      link.href = GAME_URL;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = 'Abrir Ruimners Games em nova aba';
      link.innerHTML = buildMiniGiftIconSvg() + '<span>Abrir</span>';

      item.classList.add('rcg-has-gift');
      nameEl.insertAdjacentElement('afterend', link);
    });
  }

  function initListObserver() {
    const lista = document.getElementById('lista-checkin');
    if (!lista) return;
    decorateCheckinList();
    if (typeof MutationObserver !== 'undefined') {
      const observer = new MutationObserver(decorateCheckinList);
      observer.observe(lista, { childList: true });
    }
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', initListObserver);
  } else {
    initListObserver();
  }

  // Atalho prático para testar o presente sem precisar fazer check-in real: ?testar_presente=1
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('testar_presente') === '1') {
      window.addEventListener('DOMContentLoaded', function () {
        openModal('Atleta');
      });
      if (document.readyState !== 'loading') {
        openModal('Atleta');
      }
    }
  } catch (_) {}
})();
