(function() {
  'use strict';

  // ==================== CONFIG ====================
  var CONFIG = {
    appName: 'ブレスペーサー',
    storageKey: 'mdg_breath_pacer_settings',
  };

  var DURATIONS = [3, 5, 10];

  var PATTERNS = {
    '478': {
      label: '4-7-8呼吸法',
      phases: [
        { name: 'inhale', sec: 4, label: 'すって' },
        { name: 'hold1', sec: 7, label: 'とめて' },
        { name: 'exhale', sec: 8, label: 'はいて' },
      ],
    },
    'box': {
      label: 'ボックス呼吸',
      phases: [
        { name: 'inhale', sec: 4, label: 'すって' },
        { name: 'hold1', sec: 4, label: 'とめて' },
        { name: 'exhale', sec: 4, label: 'はいて' },
        { name: 'hold2', sec: 4, label: 'とめて' },
      ],
    },
    'coherent': {
      label: 'コヒーレント呼吸',
      phases: [
        { name: 'inhale', sec: 5, label: 'すって' },
        { name: 'exhale', sec: 5, label: 'はいて' },
      ],
    },
  };

  // ==================== STATE ====================
  var state = {
    currentScreen: null,
    settings: { patternId: '478', durationMin: 5, muted: false },
  };

  // Runtime state for the session currently in progress.
  var session = {
    phases: null,
    phaseIdx: 0,
    cycleIdx: 1,
    cycleTotal: 1,
    breathCount: 0,
    phaseStartTs: 0,
    phaseDurationMs: 0,
    phaseTimeoutId: null,
    tickIntervalId: null,
  };

  var audioCtx = null;

  // ==================== DOM REFS ====================
  var screens = {};
  var els = {};

  function collectScreens() {
    document.querySelectorAll('.screen').forEach(function(s) {
      if (s.id) screens[s.id] = s;
    });
  }

  function cacheEls() {
    els.muteBtn = document.getElementById('mute-btn');

    els.cycleIndex = document.getElementById('cycle-index');
    els.cycleTotal = document.getElementById('cycle-total');
    els.breathCircle = document.getElementById('breath-circle');
    els.breathPhase = document.getElementById('breath-phase');
    els.breathCountdown = document.getElementById('breath-countdown');

    els.resultBreaths = document.getElementById('result-breaths');
    els.resultElapsed = document.getElementById('result-elapsed');
  }

  // ==================== NAVIGATION ====================
  function navigateTo(screenId) {
    Object.keys(screens).forEach(function(id) {
      screens[id].classList.toggle('hidden', id !== screenId);
    });
    state.currentScreen = screenId;
    onScreenEnter(screenId);
    focusFirst(screens[screenId]);
  }

  function onScreenEnter(screenId) {
    if (screenId === 'title') {
      stopSessionTimers();
      renderSelection();
    }
  }

  // ==================== FOCUS MANAGEMENT ====================
  function focusFirst(container) {
    if (!container) return;
    var el = container.querySelector('.focusable:not([disabled]):not(.hidden)');
    if (el) el.focus();
  }

  function moveFocus(direction) {
    var container = screens[state.currentScreen];
    if (!container) return;

    var focusables = Array.prototype.slice.call(
      container.querySelectorAll('.focusable:not([disabled]):not(.hidden)')
    );
    if (focusables.length === 0) return;

    var current = document.activeElement;
    var idx = focusables.indexOf(current);

    if (idx === -1) {
      focusFirst(container);
      return;
    }

    var nextIdx;
    if (direction === 'up' || direction === 'left') {
      nextIdx = idx > 0 ? idx - 1 : focusables.length - 1;
    } else {
      nextIdx = idx < focusables.length - 1 ? idx + 1 : 0;
    }
    focusables[nextIdx].focus();
  }

  // ==================== SETTINGS (localStorage) ====================
  function loadSettings() {
    var defaults = { patternId: '478', durationMin: 5, muted: false };
    try {
      var raw = localStorage.getItem(CONFIG.storageKey);
      if (!raw) return defaults;
      var obj = JSON.parse(raw);
      return {
        patternId: PATTERNS[obj.patternId] ? obj.patternId : defaults.patternId,
        durationMin: DURATIONS.indexOf(obj.durationMin) !== -1 ? obj.durationMin : defaults.durationMin,
        muted: !!obj.muted,
      };
    } catch (e) {
      console.error('[Storage] load error', e);
      return defaults;
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(CONFIG.storageKey, JSON.stringify(state.settings));
    } catch (e) {
      console.error('[Storage] save error', e);
    }
  }

  function selectPattern(id) {
    if (!PATTERNS[id]) return;
    state.settings.patternId = id;
    saveSettings();
    renderSelection();
  }

  function selectDuration(min) {
    if (DURATIONS.indexOf(min) === -1) return;
    state.settings.durationMin = min;
    saveSettings();
    renderSelection();
  }

  function toggleMute() {
    state.settings.muted = !state.settings.muted;
    saveSettings();
    renderSelection();
  }

  function renderSelection() {
    document.querySelectorAll('#pattern-row .option-btn').forEach(function(btn) {
      btn.classList.toggle('selected', btn.dataset.value === state.settings.patternId);
    });
    document.querySelectorAll('#duration-row .option-btn').forEach(function(btn) {
      btn.classList.toggle('selected', btn.dataset.value === String(state.settings.durationMin));
    });
    els.muteBtn.textContent = state.settings.muted ? '🔈 音: OFF' : '🔊 音: ON';
  }

  // ==================== CHIME (Web Audio API) ====================
  function getAudioCtx() {
    if (!audioCtx) {
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (e) {
        return null;
      }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function playChime(kind) {
    if (state.settings.muted) return;
    var ctx = getAudioCtx();
    if (!ctx) return;
    var freq = kind === 'inhale' ? 660 : kind === 'exhale' ? 440 : 520;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  }

  // ==================== SESSION ENGINE ====================
  function stopSessionTimers() {
    if (session.phaseTimeoutId) {
      clearTimeout(session.phaseTimeoutId);
      session.phaseTimeoutId = null;
    }
    if (session.tickIntervalId) {
      clearInterval(session.tickIntervalId);
      session.tickIntervalId = null;
    }
  }

  function startSession() {
    var pattern = PATTERNS[state.settings.patternId];
    var cycleLengthSec = pattern.phases.reduce(function(sum, p) { return sum + p.sec; }, 0);
    var durationSec = state.settings.durationMin * 60;

    session.phases = pattern.phases;
    session.cycleTotal = Math.max(1, Math.round(durationSec / cycleLengthSec));
    session.cycleIdx = 1;
    session.phaseIdx = 0;
    session.breathCount = 0;

    els.breathCircle.classList.remove('expanded', 'contracted', 'phase-hold');
    els.breathCircle.style.transitionDuration = '0s';

    navigateTo('session');
    session.tickIntervalId = setInterval(tickCountdown, 200);
    startPhase();
  }

  function startPhase() {
    var phase = session.phases[session.phaseIdx];
    var isHold = phase.name.indexOf('hold') === 0;

    renderCycleMeta();
    els.breathPhase.textContent = phase.label;
    els.breathCountdown.textContent = String(phase.sec);

    els.breathCircle.classList.toggle('phase-hold', isHold);
    els.breathCircle.style.transitionDuration = isHold ? '0s' : phase.sec + 's';
    void els.breathCircle.offsetHeight; // force reflow so the new duration applies before the class change below

    if (phase.name === 'inhale') {
      els.breathCircle.classList.add('expanded');
      els.breathCircle.classList.remove('contracted');
    } else if (phase.name === 'exhale') {
      els.breathCircle.classList.add('contracted');
      els.breathCircle.classList.remove('expanded');
    }

    playChime(isHold ? 'hold' : phase.name);

    session.phaseStartTs = performance.now();
    session.phaseDurationMs = phase.sec * 1000;
    session.phaseTimeoutId = setTimeout(advancePhase, phase.sec * 1000);
  }

  function tickCountdown() {
    if (!session.phases) return;
    var remainMs = session.phaseStartTs + session.phaseDurationMs - performance.now();
    var remainSec = Math.max(0, Math.ceil(remainMs / 1000));
    els.breathCountdown.textContent = String(remainSec);
  }

  function advancePhase() {
    session.phaseTimeoutId = null;
    session.phaseIdx += 1;
    if (session.phaseIdx >= session.phases.length) {
      session.phaseIdx = 0;
      session.breathCount += 1;
      if (session.breathCount >= session.cycleTotal) {
        finishSession();
        return;
      }
      session.cycleIdx += 1;
    }
    startPhase();
  }

  function quitSession() {
    stopSessionTimers();
    navigateTo('title');
  }

  function finishSession() {
    stopSessionTimers();
    renderResult();
    navigateTo('result');
  }

  // ==================== SESSION SCREEN RENDERING ====================
  function renderCycleMeta() {
    els.cycleIndex.textContent = String(session.cycleIdx);
    els.cycleTotal.textContent = String(session.cycleTotal);
  }

  // ==================== RESULT SCREEN RENDERING ====================
  function renderResult() {
    var cycleLengthSec = session.phases.reduce(function(sum, p) { return sum + p.sec; }, 0);
    var elapsedSec = session.breathCount * cycleLengthSec;
    els.resultBreaths.textContent = session.breathCount + '回';
    els.resultElapsed.textContent = formatDuration(elapsedSec);
  }

  function formatDuration(totalSec) {
    var m = Math.floor(totalSec / 60);
    var s = totalSec % 60;
    return m + '分' + (s > 0 ? s + '秒' : '');
  }

  // ==================== ACTION HANDLING ====================
  function handleAction(action, el) {
    switch (action) {
      case 'select-pattern': selectPattern(el.dataset.value); break;
      case 'select-duration': selectDuration(Number(el.dataset.value)); break;
      case 'toggle-mute': toggleMute(); break;
      case 'start-session': startSession(); break;
      case 'quit-session': quitSession(); break;
      case 'restart-session': startSession(); break;
      case 'back-to-title': navigateTo('title'); break;
      default:
        console.log('[Action] unhandled:', action);
    }
  }

  // PC-testing convenience only — the glasses have no back gesture, so every
  // screen also exposes an in-UI focusable "もどる/やめる" option.
  function handleEscape() {
    if (state.currentScreen === 'session') {
      quitSession();
    } else if (state.currentScreen === 'result') {
      navigateTo('title');
    }
  }

  // ==================== EVENT LISTENERS ====================
  function setupEvents() {
    document.addEventListener('click', function(e) {
      var el = e.target.closest('[data-action]');
      if (el) handleAction(el.dataset.action, el);
    });

    document.addEventListener('keydown', function(e) {
      switch (e.key) {
        case 'ArrowUp':
          moveFocus('up');
          e.preventDefault();
          break;
        case 'ArrowDown':
          moveFocus('down');
          e.preventDefault();
          break;
        case 'ArrowLeft':
          moveFocus('left');
          e.preventDefault();
          break;
        case 'ArrowRight':
          moveFocus('right');
          e.preventDefault();
          break;
        case 'Enter':
          if (document.activeElement && document.activeElement.classList.contains('focusable')) {
            document.activeElement.click();
          }
          e.preventDefault();
          break;
        case 'Escape':
          handleEscape();
          e.preventDefault();
          break;
      }
    });
  }

  // ==================== INITIALIZATION ====================
  function init() {
    collectScreens();
    cacheEls();
    setupEvents();

    state.settings = loadSettings();
    navigateTo('title');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
