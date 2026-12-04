/**
 * Training OS v2.1 — Záložka Dnes (F1–F7, Multi-Gym síla, Watt kalkulačka, přesné F4/F7 časovače, vytrvalostní logování)
 */
(function () {
  'use strict';

  const local = {
    f2Dur: 80,
    f5Dur: 50,
    f4Variant: '4A',
    f4Warmup: true,
    f4Cooldown: true,
    f4ReducedBlocks: false,
    phaseContextOpen: false,
    expandedInlineExIds: {}, // { cardKey: true }
    nextUpSlotId: '', // partner slotId pro vizuální zvýraznění "Na řadě" u supersérie
    drafts: {}, // { [cardKey]: { w, r, rir, type } } ochrana rozdělaných hodnot při re-renderu
    iv: {
      running: false,
      paused: false,
      ownerPhase: '', // 'F4' | 'F7'
      timerId: null,
      steps: [],
      stepIdx: 0,
      stepEndTime: 0,
      pausedRemMs: 0,
      lastBeepSec: -1,
      protocolLabel: '',
      finishModalOpts: null
    }
  };

  const F7_PROTOCOL = [
    { name: 'Pasivní vis na hrazdě / dekomprese', sec: 120, cue: 'Uvolni ramena a pánev, dlouhý výdech. Krátké úseky po 30 sekundách.' },
    { name: 'Protažení kyčelních flexorů (Psoas) — Levá', sec: 90, cue: 'Podsazená pánev, aktivní hýždě, bez prohýbání v bedrech.' },
    { name: 'Protažení kyčelních flexorů (Psoas) — Pravá', sec: 90, cue: 'Podsazená pánev, aktivní hýždě, plynulý nosní dech.' },
    { name: '90/90 mobilita kyčlí (přetáčení)', sec: 180, cue: 'Pomalá kontrolovaná rotace kyčlí ze strany na stranu.' },
    { name: 'Hrudní rotace Open Book — Levá', sec: 90, cue: 'Kolena pevně u země, otevírej hrudník s výdechem.' },
    { name: 'Hrudní rotace Open Book — Pravá', sec: 90, cue: 'Sleduj rukou očima, dýchej do spodních žeber.' },
    { name: 'Uvolnění hamstringů a lýtek', sec: 120, cue: 'Jemné protažení bez bolesti po excentrickém RDL.' },
    { name: '90/90 brániční dýchání na zádech', sec: 120, cue: 'Nohy na židli/lavičce, nádech 4 sekundy nosem, výdech 6 až 8 sekund.' }
  ];

  function buildF4Protocols(ftp, map, opts) {
    const o = opts || {};
    const useWarmup = !!o.warmup;
    const useCooldown = !!o.cooldown;
    const reduced = !!o.reduced;
    const w = function (base, pct) { return Math.round((base * pct) / 100); };

    function wrapSteps(coreSteps) {
      const s = [];
      if (useWarmup) {
        s.push({ kind: 'warmup', name: 'Rozjetí Z1/Z2', sec: 480, target: w(ftp, 55) + '–' + w(ftp, 62) + ' W (8 min, 90 RPM)' });
        s.push({ kind: 'warmup', name: 'Opener 1/2', sec: 20, target: w(ftp, 105) + ' W (svižná kadence)' });
        s.push({ kind: 'rest', name: 'Vytočení 1/2', sec: 40, target: w(ftp, 50) + ' W' });
        s.push({ kind: 'warmup', name: 'Opener 2/2', sec: 20, target: w(ftp, 105) + ' W' });
        s.push({ kind: 'rest', name: 'Příprava před blokem', sec: 40, target: w(ftp, 50) + ' W' });
      } else {
        s.push({ kind: 'prep', name: 'Příprava', sec: 10, target: 'Roztoč nohy (85–95 RPM)' });
      }
      coreSteps.forEach(function (st) { s.push(st); });
      if (useCooldown) {
        s.push({ kind: 'cooldown', name: 'Vyjetí (Cool-down)', sec: 300, target: w(ftp, 45) + ' W (5 min lehce)' });
      }
      return s;
    }

    const blocks4A = reduced ? 2 : 3;
    const reps4B = reduced ? 3 : 4;
    const blocks4D = reduced ? 1 : 2;

    return {
      '4A': {
        code: '4A',
        title: '30/15 (Rønnestad)',
        summary: blocks4A + '×10×(30s @ ' + w(map, 100) + ' W / 15s @ ' + w(ftp, 40) + ' W), pauza 3 min',
        targetText: 'Práce: 100 % MAP (' + w(map, 100) + ' W) | Odpočinek: 40 % FTP (' + w(ftp, 40) + ' W)',
        defaultWatts: w(map, 88),
        defaultDuration: Math.round(((blocks4A * 435) + ((blocks4A - 1) * 180)) / 60) + (useWarmup ? 10 : 0) + (useCooldown ? 5 : 0),
        buildSteps: function () {
          const core = [];
          for (let block = 1; block <= blocks4A; block++) {
            for (let rep = 1; rep <= 10; rep++) {
              core.push({ kind: 'work', name: 'Série ' + block + ' • ' + rep + '/10 PRÁCE', sec: 30, target: w(map, 100) + ' W' });
              if (rep < 10) {
                core.push({ kind: 'rest', name: 'Série ' + block + ' • ' + rep + '/10 pauza', sec: 15, target: w(ftp, 40) + ' W' });
              }
            }
            if (block < blocks4A) {
              core.push({ kind: 'blockRest', name: 'Mezisériová pauza (' + block + '/' + blocks4A + ')', sec: 180, target: 'Lehce toč ' + w(ftp, 45) + ' W' });
            }
          }
          return wrapSteps(core);
        }
      },
      '4B': {
        code: '4B',
        title: '4×4 min (Klasika VO2)',
        summary: reps4B + '×(4 min @ ' + w(ftp, 108) + '–' + w(ftp, 114) + ' W / 3 min @ ' + w(ftp, 50) + ' W)',
        targetText: 'Práce: 108–114 % FTP (' + w(ftp, 108) + '–' + w(ftp, 114) + ' W) | Pauza: 50 % FTP (' + w(ftp, 50) + ' W)',
        defaultWatts: w(ftp, 110),
        defaultDuration: (reps4B * 7 - 3) + (useWarmup ? 10 : 0) + (useCooldown ? 5 : 0),
        buildSteps: function () {
          const core = [];
          for (let i = 1; i <= reps4B; i++) {
            core.push({ kind: 'work', name: 'Interval ' + i + '/' + reps4B + ' PRÁCE', sec: 240, target: w(ftp, 108) + '–' + w(ftp, 114) + ' W' });
            if (i < reps4B) core.push({ kind: 'rest', name: 'Pauza ' + i + '/' + reps4B, sec: 180, target: w(ftp, 50) + ' W' });
          }
          return wrapSteps(core);
        }
      },
      '4C': {
        code: '4C',
        title: '4×4 Hard-Start',
        summary: reps4B + '×(45s @ ' + w(map, 100) + ' W + 3m15s @ ' + w(ftp, 105) + ' W / 3 min)',
        targetText: 'Hard-start 45s: ' + w(map, 100) + ' W → držení 3m15s: ' + w(ftp, 105) + ' W | Pauza: ' + w(ftp, 50) + ' W',
        defaultWatts: w(ftp, 108),
        defaultDuration: (reps4B * 7 - 3) + (useWarmup ? 10 : 0) + (useCooldown ? 5 : 0),
        buildSteps: function () {
          const core = [];
          for (let i = 1; i <= reps4B; i++) {
            core.push({ kind: 'work', name: 'Interval ' + i + '/' + reps4B + ' HARD START', sec: 45, target: w(map, 100) + ' W' });
            core.push({ kind: 'work', name: 'Interval ' + i + '/' + reps4B + ' DRŽENÍ', sec: 195, target: w(ftp, 105) + ' W' });
            if (i < reps4B) core.push({ kind: 'rest', name: 'Pauza ' + i + '/' + reps4B, sec: 180, target: w(ftp, 50) + ' W' });
          }
          return wrapSteps(core);
        }
      },
      '4D': {
        code: '4D',
        title: '30/30 (Billat / Airbike)',
        summary: blocks4D + '×10×(30s @ ' + w(map, 100) + ' W / 30s @ ' + w(ftp, 45) + ' W), pauza 3 min',
        targetText: 'Práce: 98–102 % MAP (' + w(map, 98) + '–' + w(map, 102) + ' W) | Odpočinek: ' + w(ftp, 45) + ' W',
        defaultWatts: w(map, 80),
        defaultDuration: (blocks4D * 10 + (blocks4D > 1 ? 3 : 0)) + (useWarmup ? 10 : 0) + (useCooldown ? 5 : 0),
        buildSteps: function () {
          const core = [];
          for (let block = 1; block <= blocks4D; block++) {
            for (let rep = 1; rep <= 10; rep++) {
              core.push({ kind: 'work', name: 'Blok ' + block + ' • ' + rep + '/10 PRÁCE', sec: 30, target: w(map, 100) + ' W' });
              if (rep < 10) core.push({ kind: 'rest', name: 'Blok ' + block + ' • ' + rep + '/10 pauza', sec: 30, target: w(ftp, 45) + ' W' });
            }
            if (block < blocks4D) {
              core.push({ kind: 'blockRest', name: 'Mezisériová pauza', sec: 180, target: 'Vytoč nohy ' + w(ftp, 45) + ' W' });
            }
          }
          return wrapSteps(core);
        }
      }
    };
  }

  /* ==================== PŘESNÝ INTERVALOVÝ / F7 ČASOVAČ (Date.now()) ==================== */

  function getIvRemainingMs() {
    if (!local.iv.running) return 0;
    if (local.iv.paused) return Math.max(0, local.iv.pausedRemMs);
    return Math.max(0, local.iv.stepEndTime - Date.now());
  }

  function formatMMSS(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  function stopIntervalTimer(silent) {
    if (local.iv.timerId) {
      clearInterval(local.iv.timerId);
      local.iv.timerId = null;
    }
    local.iv.running = false;
    local.iv.paused = false;
    local.iv.stepEndTime = 0;
    local.iv.pausedRemMs = 0;
    local.iv.ownerPhase = '';
    TOS.wakeLock.release('intervalTimer');
    TOS.restTimer.syncExternalBar();
    if (!silent) updateIntervalTimerUI();
  }

  function finishIntervalTimer() {
    const label = local.iv.protocolLabel;
    const modalOpts = local.iv.finishModalOpts;
    stopIntervalTimer(true);
    TOS.audio.chime();
    TOS.audio.speak('Protokol dokončen, výborná práce.');
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 300]);
    TOS.toast('Hotovo: ' + label);
    updateIntervalTimerUI();
    if (modalOpts) {
      openEnduranceLogModal(modalOpts);
    }
  }

  function retreatIntervalStep() {
    if (!local.iv.running) return;
    if (local.iv.stepIdx > 0) local.iv.stepIdx--;
    local.iv.lastBeepSec = -1;
    const prevStep = local.iv.steps[local.iv.stepIdx];
    const prevMs = (prevStep.sec || 1) * 1000;
    if (local.iv.paused) {
      local.iv.pausedRemMs = prevMs;
    } else {
      local.iv.stepEndTime = Date.now() + prevMs;
      announceStep(prevStep);
    }
    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();
  }

  function advanceIntervalStep() {
    if (!local.iv.running) return;
    local.iv.stepIdx++;
    local.iv.lastBeepSec = -1;
    if (local.iv.stepIdx >= local.iv.steps.length) {
      finishIntervalTimer();
      return;
    }
    const nextStep = local.iv.steps[local.iv.stepIdx];
    const nextMs = (nextStep.sec || 1) * 1000;
    if (local.iv.paused) {
      local.iv.pausedRemMs = nextMs;
    } else {
      local.iv.stepEndTime = Date.now() + nextMs;
      announceStep(nextStep);
    }
    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();
  }

  function togglePauseIntervalTimer() {
    if (!local.iv.running) return;
    if (local.iv.paused) {
      local.iv.paused = false;
      local.iv.stepEndTime = Date.now() + Math.max(1000, local.iv.pausedRemMs);
      TOS.wakeLock.acquire('intervalTimer');
    } else {
      local.iv.pausedRemMs = Math.max(0, local.iv.stepEndTime - Date.now());
      local.iv.paused = true;
      TOS.wakeLock.release('intervalTimer');
    }
    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();
  }

  function tickIntervalTimer() {
    if (!local.iv.running || local.iv.paused) return;
    let remMs = local.iv.stepEndTime - Date.now();

    // Při delším spánku telefonu plynule přeskočí případně uplynulé mezikroky
    while (remMs <= 0) {
      local.iv.stepIdx++;
      local.iv.lastBeepSec = -1;
      if (local.iv.stepIdx >= local.iv.steps.length) {
        finishIntervalTimer();
        return;
      }
      const nextStep = local.iv.steps[local.iv.stepIdx];
      local.iv.stepEndTime += (nextStep.sec || 1) * 1000;
      remMs = local.iv.stepEndTime - Date.now();
      if (remMs > 0) announceStep(nextStep);
    }

    const remSec = Math.ceil(remMs / 1000);
    if (remSec > 0 && remSec <= 3 && remSec !== local.iv.lastBeepSec) {
      local.iv.lastBeepSec = remSec;
      TOS.audio.beep(620, 90, 'sine', 0.14);
    }

    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();
  }

  function startIntervalTimer(steps, protocolLabel, ownerPhase, finishModalOpts) {
    stopIntervalTimer(true);
    if (!steps || !steps.length) return;
    TOS.audio.unlock();
    local.iv.steps = steps;
    local.iv.stepIdx = 0;
    local.iv.ownerPhase = ownerPhase || '';
    local.iv.stepEndTime = Date.now() + (steps[0].sec || 1) * 1000;
    local.iv.pausedRemMs = 0;
    local.iv.lastBeepSec = -1;
    local.iv.running = true;
    local.iv.paused = false;
    local.iv.protocolLabel = protocolLabel;
    local.iv.finishModalOpts = finishModalOpts || null;

    TOS.wakeLock.acquire('intervalTimer');
    announceStep(steps[0]);
    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();

    const box = document.getElementById('iv-timer-box');
    if (box && box.scrollIntoView) {
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    local.iv.timerId = setInterval(tickIntervalTimer, 250);
  }

  function announceStep(step) {
    if (!step) return;
    if (step.kind === 'work') {
      TOS.audio.beep(980, 220, 'triangle', 0.22);
      TOS.audio.speak('Jedeme! ' + (step.target || step.name));
    } else if (step.kind === 'rest' || step.kind === 'blockRest') {
      TOS.audio.beep(520, 200, 'sine', 0.18);
      TOS.audio.speak('Pauza.');
    } else if (step.kind === 'warmup' || step.kind === 'cooldown') {
      TOS.audio.beep(700, 160, 'sine', 0.16);
      TOS.audio.speak(step.name);
    } else if (step.kind === 'f7') {
      TOS.audio.beep(740, 180, 'sine', 0.18);
      TOS.audio.speak(step.name);
    } else {
      TOS.audio.beep(700, 140, 'sine', 0.15);
    }
  }

  function updateIntervalTimerUI() {
    const box = document.getElementById('iv-timer-box');
    if (!box) return;
    const activePhaseCode = TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx);
    if (!local.iv.running || (local.iv.ownerPhase && local.iv.ownerPhase !== activePhaseCode)) {
      if (box.innerHTML) box.innerHTML = '';
      return;
    }
    const step = local.iv.steps[local.iv.stepIdx];
    const next = local.iv.steps[local.iv.stepIdx + 1];
    const remSec = Math.ceil(getIvRemainingMs() / 1000);
    const pct = step && step.sec ? Math.min(100, Math.max(0, Math.round(((step.sec - remSec) / step.sec) * 100))) : 0;
    const badgeCls = step.kind === 'work' ? 'badge-red' : (step.kind === 'rest' || step.kind === 'blockRest' ? 'badge-green' : 'badge-blue');

    let totalRemSec = remSec;
    for (let i = local.iv.stepIdx + 1; i < local.iv.steps.length; i++) {
      totalRemSec += local.iv.steps[i].sec || 0;
    }

    // Mountovat kostru časovače jen jednou, aby 250ms tiky neztrácely dotykové události na tlačítkách
    if (!box.querySelector('#iv-card-root')) {
      box.innerHTML =
        '<div id="iv-card-root" class="card" style="border-color:var(--accent);background:var(--surface-2)">' +
          '<div class="row-between">' +
            '<span id="iv-step-badge" class="badge"></span>' +
            '<span id="iv-step-meta" class="small muted tabular"></span>' +
          '</div>' +
          '<div id="iv-proto-title" class="small muted" style="text-align:center;margin-top:4px;font-weight:600"></div>' +
          '<div id="iv-time-disp" class="timer-display"></div>' +
          '<div id="iv-cue-disp" class="small" style="text-align:center;margin-bottom:10px;font-weight:600"></div>' +
          '<div class="progress-track" style="margin-bottom:10px"><div id="iv-prog-fill" class="progress-fill"></div></div>' +
          '<div id="iv-next-disp" class="small muted" style="text-align:center;margin-bottom:10px"></div>' +
          '<div class="grid-4">' +
            '<button type="button" class="btn btn-sm" id="iv-prev">← Zpět</button>' +
            '<button type="button" class="btn btn-sm" id="iv-pause"></button>' +
            '<button type="button" class="btn btn-sm" id="iv-skip">Další →</button>' +
            '<button type="button" class="btn btn-sm btn-danger" id="iv-stop">Zastavit</button>' +
          '</div>' +
        '</div>';
      const prevBtn = box.querySelector('#iv-prev');
      const pBtn = box.querySelector('#iv-pause');
      const sBtn = box.querySelector('#iv-skip');
      const stBtn = box.querySelector('#iv-stop');
      if (prevBtn) prevBtn.onclick = retreatIntervalStep;
      if (pBtn) pBtn.onclick = togglePauseIntervalTimer;
      if (sBtn) sBtn.onclick = advanceIntervalStep;
      if (stBtn) stBtn.onclick = function () {
        if (confirm('Opravdu zastavit běžící protokol?')) stopIntervalTimer(false);
      };
    }

    const badgeEl = box.querySelector('#iv-step-badge');
    const metaEl = box.querySelector('#iv-step-meta');
    const protoTitleEl = box.querySelector('#iv-proto-title');
    const timeEl = box.querySelector('#iv-time-disp');
    const cueEl = box.querySelector('#iv-cue-disp');
    const fillEl = box.querySelector('#iv-prog-fill');
    const nextEl = box.querySelector('#iv-next-disp');
    const pauseEl = box.querySelector('#iv-pause');

    if (badgeEl) { badgeEl.className = 'badge ' + badgeCls; badgeEl.textContent = step.name || ''; }
    if (metaEl) metaEl.textContent = 'Krok ' + (local.iv.stepIdx + 1) + '/' + local.iv.steps.length + ' • Zbývá ' + formatMMSS(totalRemSec);
    if (protoTitleEl) protoTitleEl.textContent = local.iv.protocolLabel || '';
    if (timeEl) timeEl.textContent = formatMMSS(remSec);
    if (cueEl) cueEl.textContent = step.target || step.cue || '';
    if (fillEl) fillEl.style.width = pct + '%';
    if (nextEl) {
      nextEl.textContent = next ? ('Následuje: ' + next.name + ' (' + formatMMSS(next.sec) + ')') : '';
      nextEl.style.display = next ? '' : 'none';
    }
    if (pauseEl) pauseEl.textContent = local.iv.paused ? 'Pokračovat' : 'Pauza';
  }

  // Registrace do plovoucí lišty (aby byl běžící F4/F7 časovač vidět při přepnutí fáze/záložky)
  TOS.restTimer.setExternalProvider({
    isActive: function () { return local.iv.running; },
    shouldShowFloating: function () {
      if (!local.iv.running) return false;
      const onOwnerScreen = TOS.state.ui.activeTab === 'workout' &&
        TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx) === local.iv.ownerPhase;
      return !onOwnerScreen;
    },
    getFloatingInfo: function () {
      const step = local.iv.steps[local.iv.stepIdx] || { name: '' };
      return {
        label: (local.iv.paused ? 'PAUZA • ' : '') + local.iv.ownerPhase + ' • ' + step.name,
        timeText: formatMMSS(Math.ceil(getIvRemainingMs() / 1000)),
        paused: !!local.iv.paused
      };
    },
    togglePause: function () {
      togglePauseIntervalTimer();
    },
    focusTimer: function () {
      if (local.iv.ownerPhase === 'F4') TOS.state.ui.currentPhaseIdx = 3;
      else if (local.iv.ownerPhase === 'F7') TOS.state.ui.currentPhaseIdx = 6;
      TOS.switchTab('workout');
    },
    stop: function () {
      if (confirm('Opravdu zastavit běžící protokol?')) stopIntervalTimer(false);
    }
  });

  /* ==================== MODÁL PRO LOGOVÁNÍ VYTRVALOSTI A F7 ==================== */

  function openEnduranceLogModal(opts) {
    const o = opts || {};
    const editAct = o.editActivity || null;
    const parsed = editAct ? TOS.parseEnduranceMetrics(editAct) : null;

    const rawPhase = editAct
      ? (TOS.isExtraActivity(editAct) ? 'EXTRA' : String(editAct.phase || '').toUpperCase())
      : (o.phase || TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx));
    const phaseInit = ['F2', 'F4', 'F5', 'F7', 'EXTRA'].indexOf(rawPhase) !== -1 ? rawPhase : (editAct ? 'EXTRA' : 'F2');
    const resolvedInit = editAct
      ? TOS.resolveActivitySport(editAct)
      : (o.sportCode || (phaseInit === 'F7' ? 'kompenzace' : 'ride'));
    const sportInit = (resolvedInit && resolvedInit !== 'kompenzace' && resolvedInit !== 'big3') ? resolvedInit : 'ride';

    const dateVal = editAct ? editAct.date : (o.date || TOS.todayISO());
    const durInit = parsed && parsed.durationMin ? parsed.durationMin : (o.durationMin || 60);
    const wattsInit = parsed && parsed.avgWatts ? parsed.avgWatts : (o.avgWatts || '');
    const hrInit = parsed && parsed.avgHr ? parsed.avgHr : (o.avgHr || '');
    const noteInit = editAct ? (editAct.note || '') : (o.note || '');
    const detailBase = editAct ? (editAct.detail || '') : (o.detail || (phaseInit === 'F7' ? 'F7 15min dekomprese' : (phaseInit + ' ' + TOS.getSportMeta(sportInit).label)));
    const isKomp = phaseInit === 'F7';
    const wantsWattsInit = !isKomp && TOS.getSportMeta(sportInit).showWatts !== false;

    const phaseChoices = [
      { id: 'F2', lbl: 'F2 (Z2)' },
      { id: 'F4', lbl: 'F4 (VO2)' },
      { id: 'F5', lbl: 'F5 (Flush)' },
      { id: 'F7', lbl: 'F7 (Komp)' },
      { id: 'EXTRA', lbl: 'Extra (mimo plán)' }
    ];
    const sportChoices = (TOS.SPORTS || []).filter(function (sp) { return sp.id !== 'kompenzace'; });

    let html =
      '<div class="field"><label>Tréninková fáze</label>' +
        '<div class="row-wrap">' +
          phaseChoices.map(function (pc) {
            return '<button type="button" class="chip ' + (phaseInit === pc.id ? 'active' : '') + '" style="padding:5px 10px;font-size:12px" data-end-phase="' + pc.id + '">' + pc.lbl + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div id="end-sport-wrap" class="field" style="' + (isKomp ? 'display:none' : '') + '"><label>Disciplína</label>' +
        '<div class="row-wrap">' +
          sportChoices.map(function (sp) {
            return '<button type="button" class="chip ' + (sportInit === sp.id ? 'active-gold' : '') + '" style="padding:5px 10px;font-size:12px" data-end-sport="' + TOS.esc(sp.id) + '">' + TOS.esc(sp.label) + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="field"><label>Datum</label><input id="end-date" class="input tabular" type="date" value="' + TOS.esc(dateVal) + '"></div>' +
      '<div class="field"><label>Popis aktivity</label><input id="end-detail" class="input" value="' + TOS.esc(detailBase) + '"></div>' +
      '<div id="end-metrics-grid" class="' + (isKomp ? 'field' : (wantsWattsInit ? 'grid-3' : 'grid-2')) + '">' +
        '<div class="field"><label>Délka (min)</label><input id="end-dur" class="input tabular" type="number" min="1" value="' + TOS.esc(durInit) + '"></div>' +
        '<div id="end-w-wrap" class="field" style="' + (!wantsWattsInit ? 'display:none' : '') + '"><label>Prům. výkon (W)</label><input id="end-w" class="input tabular" type="number" min="0" placeholder="např. 165" value="' + TOS.esc(wattsInit) + '"></div>' +
        '<div id="end-hr-wrap" class="field" style="' + (isKomp ? 'display:none' : '') + '"><label>Prům. tep (t/m)</label><input id="end-hr" class="input tabular" type="number" min="0" placeholder="např. 128" value="' + TOS.esc(hrInit) + '"></div>' +
      '</div>' +
      '<div id="end-ef-preview" class="small muted tabular" style="margin-bottom:10px;' + (!wantsWattsInit ? 'display:none' : '') + '"></div>' +
      '<div class="field"><label>Poznámka (pocit, drift tepu, terén...)</label><input id="end-note" class="input" value="' + TOS.esc(noteInit) + '" placeholder="Volitelná poznámka..."></div>' +
      '<div class="row" style="gap:8px">' +
        '<button type="button" id="end-save" class="btn btn-green btn-block">' + (editAct ? 'Uložit úpravu' : 'Zapsat do Log_Aktivity') + '</button>' +
        (editAct ? '<button type="button" id="end-del" class="btn btn-danger">Smazat</button>' : '') +
      '</div>';

    TOS.openModal(editAct ? 'Upravit aktivitu' : ('Zapsat ' + phaseInit), html, function (bodyEl) {
      let curSport = sportInit;
      let curPhase = phaseInit;
      let detailDirty = !!editAct;
      let wattsDirty = !!(editAct && wattsInit);
      const durIn = bodyEl.querySelector('#end-dur');
      const detailIn = bodyEl.querySelector('#end-detail');
      const wIn = bodyEl.querySelector('#end-w');
      const hrIn = bodyEl.querySelector('#end-hr');
      const efEl = bodyEl.querySelector('#end-ef-preview');
      const sportWrap = bodyEl.querySelector('#end-sport-wrap');
      const metricsGrid = bodyEl.querySelector('#end-metrics-grid');
      const wWrap = bodyEl.querySelector('#end-w-wrap');
      const hrWrap = bodyEl.querySelector('#end-hr-wrap');

      if (detailIn) detailIn.addEventListener('input', function () { detailDirty = true; });
      if (wIn) wIn.addEventListener('input', function () { wattsDirty = true; });

      function defaultDetailFor(ph, sp) {
        if (ph === 'F7') return 'F7 15min dekomprese';
        const lbl = TOS.getSportMeta(sp).label;
        return ph === 'EXTRA' ? lbl : (ph + ' ' + lbl);
      }

      function syncMetricFields() {
        const kompNow = curPhase === 'F7';
        const meta = TOS.getSportMeta(curSport);
        const wantsWatts = !kompNow && meta.showWatts !== false;
        if (sportWrap) sportWrap.style.display = kompNow ? 'none' : '';
        if (wWrap) wWrap.style.display = wantsWatts ? '' : 'none';
        if (hrWrap) hrWrap.style.display = kompNow ? 'none' : '';
        if (efEl) efEl.style.display = kompNow ? 'none' : '';
        if (metricsGrid) metricsGrid.className = kompNow ? 'field' : (wantsWatts ? 'grid-3' : 'grid-2');
      }

      function updateEf() {
        if (!efEl || !hrIn) return;
        const kompNow = curPhase === 'F7';
        if (kompNow) return;
        const wantsWatts = TOS.getSportMeta(curSport).showWatts !== false;
        const w = (wantsWatts && wIn) ? TOS.toNum(wIn.value) : 0;
        const hr = TOS.toNum(hrIn.value);
        const vt1Warn = (hr > 0 && hr > TOS.state.settings.vt1 && (curPhase === 'F2' || curPhase === 'F5'))
          ? '<span style="color:var(--gold);font-weight:700">⚠ Tep nad VT1 (' + TOS.state.settings.vt1 + ' t/m)</span>'
          : '';
        if (wantsWatts && w > 0 && hr > 0) {
          const ef = TOS.round2(w / hr);
          efEl.innerHTML = 'Aerobní efektivita (EF): <strong>' + ef + ' W/t/m</strong>' + (vt1Warn ? (' • ' + vt1Warn) : '');
        } else if (vt1Warn) {
          efEl.innerHTML = vt1Warn;
        } else if (wantsWatts) {
          efEl.textContent = 'Vyplň průměrné watty a tep pro sledování aerobní efektivity (EF) v Progresu.';
        } else {
          efEl.textContent = '';
        }
      }
      syncMetricFields();
      updateEf();
      if (wIn) wIn.addEventListener('input', updateEf);
      if (hrIn) hrIn.addEventListener('input', updateEf);

      bodyEl.querySelectorAll('[data-end-phase]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          curPhase = btn.dataset.endPhase;
          bodyEl.querySelectorAll('[data-end-phase]').forEach(function (b) {
            b.className = 'chip ' + (b.dataset.endPhase === curPhase ? 'active' : '');
          });
          if (!detailDirty && detailIn) {
            detailIn.value = defaultDetailFor(curPhase, curSport);
          }
          syncMetricFields();
          updateEf();
        });
      });

      bodyEl.querySelectorAll('[data-end-sport]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          curSport = btn.dataset.endSport;
          bodyEl.querySelectorAll('[data-end-sport]').forEach(function (b) {
            b.className = 'chip ' + (b.dataset.endSport === curSport ? 'active-gold' : '');
          });
          const meta = TOS.getSportMeta(curSport);
          // Při přepnutí ze sportu s výchozími watty (kolo) na jiný sport (běh, turistika...) vyčistit předvyplněné watty
          if (wIn && !wattsDirty && meta.showWatts !== true) {
            wIn.value = '';
          }
          if (!detailDirty && detailIn) {
            detailIn.value = defaultDetailFor(curPhase, curSport);
          }
          syncMetricFields();
          updateEf();
        });
      });

      bodyEl.querySelector('#end-save').addEventListener('click', function () {
        const kompNow = curPhase === 'F7';
        const wantsWatts = !kompNow && TOS.getSportMeta(curSport).showWatts !== false;
        const saveType = kompNow ? 'kompenzace' : curSport;
        const dur = Math.max(1, Math.round(TOS.toNum(durIn.value) || 15));
        const w = (wantsWatts && wIn) ? Math.max(0, Math.round(TOS.toNum(wIn.value))) : 0;
        const hr = (!kompNow && hrIn) ? Math.max(0, Math.round(TOS.toNum(hrIn.value))) : 0;
        const note = bodyEl.querySelector('#end-note').value.trim();
        const fallbackDetail = kompNow
          ? 'F7 Kompenzace'
          : (curPhase === 'EXTRA' ? TOS.getSportMeta(curSport).label : (curPhase + ' ' + TOS.getSportMeta(curSport).label));
        const detail = bodyEl.querySelector('#end-detail').value.trim() || fallbackDetail;

        const parts = [dur + ' min'];
        if (wantsWatts && w > 0) parts.push(w + ' W');
        if (!kompNow && hr > 0) parts.push(hr + ' bpm');
        const valueStr = parts.join(' | ');
        const efVal = (wantsWatts && w > 0 && hr > 0) ? TOS.round2(w / hr) : null;
        const chosenDate = bodyEl.querySelector('#end-date').value || TOS.todayISO();

        const payload = {
          date: chosenDate,
          phase: curPhase,
          type: saveType,
          detail: detail,
          value: valueStr,
          note: note,
          durationMin: dur,
          avgHr: (!kompNow && hr > 0) ? hr : null,
          avgWatts: (wantsWatts && w > 0) ? w : null,
          ef: efVal
        };
        if (!wantsWatts) {
          payload.npWatts = null;
        }

        if (editAct) {
          TOS.updateActivity(editAct.id, payload);
          TOS.closeModal();
          TOS.toast('Aktivita upravena (' + (curPhase === 'EXTRA' ? 'Extra' : curPhase) + ')');
        } else {
          TOS.logActivity(payload);
          TOS.closeModal();
          TOS.toast('Zapsáno: ' + detail + ' (' + valueStr + ')');
        }
      });

      const delBtn = bodyEl.querySelector('#end-del');
      if (delBtn && editAct) {
        delBtn.addEventListener('click', function () {
          if (confirm('Opravdu smazat tuto aktivitu?')) {
            TOS.deleteActivity(editAct.id, editAct.date, editAct.type);
            TOS.closeModal();
            TOS.toast('Aktivita smazána');
          }
        });
      }
    });
  }

  /* ==================== CHYTRÝ PAUZOVAČ PRO SUPERSÉRIE ==================== */

  function triggerRestOrSuperset(ex, slotId, phaseCode, splitKey, savedMsg, undoRec, shouldStartRest) {
    const startRestFlag = shouldStartRest !== false;
    const undoAction = (undoRec && undoRec.id) ? {
      label: 'Zpět',
      onClick: function () {
        local.nextUpSlotId = '';
        TOS.deleteSet(undoRec.id);
        TOS.restTimer.stop();
        TOS.toast('Zápis série zrušen');
      }
    } : null;

    // Kontrola, zda zapsaná série dosáhla nového chronologického PR
    let isNewPR = false;
    if (undoRec && undoRec.id) {
      const enr = TOS.getEnrichedLogs().find(function (l) { return l.id === undoRec.id; });
      if (enr && enr.isPR) {
        isNewPR = true;
        TOS.audio.prChime();
        if (navigator.vibrate) navigator.vibrate([120, 60, 120, 60, 220]);
      }
    }
    const finalMsg = isNewPR ? ('🏆 NOVÉ PR! ' + savedMsg) : savedMsg;

    if (slotId && local.nextUpSlotId === slotId) {
      local.nextUpSlotId = '';
    }

    if (slotId && phaseCode) {
      const planSlots = TOS.getPlanSlotsForPhase(phaseCode);
      const ssMap = TOS.getSupersetMapForPhase(phaseCode, planSlots);
      const ss = ssMap[slotId];
      if (ss && ss.partnerSlotId) {
        const today = TOS.todayISO();
        const todayLogs = (TOS.state.data.strengthLogs || []).filter(function (l) {
          return l.date === today && (!splitKey || !l.split || l.split === splitKey);
        });
        const mySlot = planSlots.find(function (s) { return s.slotId === slotId; });
        const partnerSlot = planSlots.find(function (s) { return s.slotId === ss.partnerSlotId; });
        const myIds = new Set(mySlot ? TOS.getSlotVariants(mySlot).map(function (v) { return v.id; }) : []);
        if (ex && ex.id) myIds.add(ex.id);
        const partnerIds = new Set(partnerSlot ? TOS.getSlotVariants(partnerSlot).map(function (v) { return v.id; }) : []);
        const partnerActiveId = partnerSlot ? TOS.getActiveExerciseIdForSlot(partnerSlot) : '';
        if (partnerActiveId) partnerIds.add(partnerActiveId);

        const claimed = new Set();
        const mySets = todayLogs.filter(function (l) {
          const hit = l.slotId ? l.slotId === slotId : (l.exerciseId && myIds.has(l.exerciseId));
          if (hit) claimed.add(l.id);
          return hit;
        }).length;
        const partnerSets = todayLogs.filter(function (l) {
          if (claimed.has(l.id)) return false;
          return l.slotId ? l.slotId === ss.partnerSlotId : (l.exerciseId && partnerIds.has(l.exerciseId));
        }).length;

        if (partnerSets < mySets) {
          const partnerInfo = ssMap[ss.partnerSlotId];
          const partnerLbl = partnerInfo
            ? String(partnerInfo.label || '').replace(/^SS\s*•\s*/i, '')
            : (ss.role === 'A1' ? 'A2' : 'A1');
          local.nextUpSlotId = ss.partnerSlotId;
          TOS.renderActiveTab();
          TOS.toast((isNewPR ? '🏆 PR! ' : '') + 'Zapsáno ' + ss.label + ' → na řadě ' + partnerLbl + ' (pauza až po ' + partnerLbl + ')', 4500, undoAction);
          return;
        }
      }
    }

    TOS.toast(finalMsg, undoAction ? 4500 : 2800, undoAction);
    if (startRestFlag) {
      TOS.restTimer.start(TOS.getRestForExercise(ex), 'PAUZA • ' + ex.name);
    }
  }

  /* ==================== MODÁLY PRO SILOVÉ LOGOVÁNÍ ==================== */

  function openLogSetModal(exercise, opts) {
    const o = opts || {};
    const editLog = o.editLog || null;
    const setTypeInit = editLog ? editLog.setType : (o.setType || 'Top Set');
    const gym = TOS.getActiveGym();
    const gymId = editLog ? editLog.gymId : (exercise.resistanceType === 'Volna_Vaha' ? (gym ? gym.id : '') : (exercise.gymId || (gym ? gym.id : '')));
    const gymObj = TOS.getGymById(gymId);
    const gymName = gymObj ? gymObj.name : (editLog ? (editLog.gymName || '') : '');
    const machineKey = (editLog && editLog.machineKey)
      ? editLog.machineKey
      : TOS.computeMachineKey(exercise.resistanceType, gymName, exercise.name);

    const today = TOS.todayISO();
    const lastTop = TOS.getLastSetForMachine(machineKey, 'Top Set', editLog ? editLog.date : today);
    const lastBack = TOS.getLastSetForMachine(machineKey, 'Back-off Set', editLog ? editLog.date : today);
    const todayTop = !editLog ? TOS.getEnrichedLogs().filter(function (l) {
      return l.date === today && l.machineKey === machineKey && l.setType === 'Top Set';
    }).slice(-1)[0] : null;
    const bestPR = TOS.getBestPRForMachine(machineKey);
    const bw = Math.max(0, TOS.toNum(TOS.state.settings.bodyWeightKg || TOS.state.settings.bodyweight || 96));
    const isBwNamed = TOS.isWeightedBodyweightName(exercise.name, exercise.resistanceType);
    const isDumbbellOrKb = /(jednoruč|jednoruc|dumbbell|\bdb\b|kettlebell|\bkb\b|ez\s*osa|unilat)/i.test(String(exercise.name || ''));
    const showPlates = !isBwNamed && !isDumbbellOrKb && exercise.resistanceType === 'Volna_Vaha';

    // Propojení živé cílové váhy z RAMP/PAPE panelu do modálu + Série
    let liveRampWeight = null;
    if (!editLog && window.TOSWarmup) {
      const daily = window.TOSWarmup.loadDailyState();
      const cardKey = (o.slotId ? o.slotId + '__' : '') + (exercise.id || machineKey);
      if (daily.targetWeights && daily.targetWeights[cardKey] !== undefined && daily.targetWeights[cardKey] !== '') {
        liveRampWeight = Math.max(0, TOS.toNum(daily.targetWeights[cardKey]));
      }
    }

    const slotObj = o.slotId ? (TOS.state.data.planSlots || []).find(function (sl) { return sl.slotId === o.slotId; }) : null;
    const isTime = (editLog && editLog.isTime) || TOS.isTimeExercise(exercise, slotObj);
    const isoDp = isTime && !editLog ? TOS.computeDoubleProgressionTarget(slotObj, exercise, lastTop, TOS.state.ui.readiness) : null;
    const isoTargetSec = isTime ? (isoDp ? isoDp.reps : (lastTop ? lastTop.reps : 0)) : 0;

    function defaultValsForType(t) {
      if (editLog) {
        return { weight: editLog.weight, reps: editLog.reps, rir: editLog.rir !== '' ? editLog.rir : '0', note: editLog.setupNote || '' };
      }
      if (t === setTypeInit && (o.presetWeight !== undefined || o.presetReps !== undefined)) {
        return {
          weight: o.presetWeight !== undefined ? Math.max(0, TOS.toNum(o.presetWeight)) : (lastTop ? lastTop.weight : 0),
          reps: o.presetReps !== undefined ? Math.max(1, Math.round(TOS.toNum(o.presetReps))) : (lastTop ? lastTop.reps : (isTime ? 45 : 8)),
          rir: o.presetRir !== undefined ? String(o.presetRir) : '1',
          note: ''
        };
      }
      const refTop = todayTop || lastTop;
      const ref = t === 'Back-off Set' ? (lastBack || refTop) : lastTop;
      let w = ref ? ref.weight : 0;
      if (t === 'Top Set' && liveRampWeight !== null && liveRampWeight > 0) {
        w = liveRampWeight;
      }
      if (!isTime && t === 'Back-off Set' && !lastBack && refTop && refTop.weight > 0) {
        w = TOS.computeBackoffWeight(refTop.weight, isBwNamed, bw);
      }
      const r = ref ? ref.reps : (isTime ? 45 : 8);
      const rir = ref && ref.rir !== '' ? String(ref.rir) : (exercise.targetRir && exercise.targetRir.indexOf('0') !== -1 ? '0' : '1');
      return { weight: w, reps: r, rir: rir, note: '' };
    }

    const initVals = defaultValsForType(setTypeInit);
    const defaultRest = TOS.getRestForExercise(exercise);

    let html =
      '<div class="row-wrap" style="margin-bottom:10px">' +
        '<span class="badge badge-blue">' + TOS.esc(machineKey) + '</span>' +
        (isTime ? '<span class="badge badge-purple">Výdrž (s)</span>' : '') +
        (editLog ? '<span class="badge">' + TOS.formatDateCZ(editLog.date) + '</span>' : '') +
        (exercise.targetSetsReps ? '<span class="badge">' + TOS.esc(exercise.targetSetsReps) + '</span>' : '') +
        (exercise.targetRir ? '<span class="badge">' + TOS.esc(exercise.targetRir) + '</span>' : '') +
      '</div>';

    if (lastTop || lastBack || bestPR) {
      html += '<div class="setup-box" style="margin-top:0;margin-bottom:10px">';
      if (lastTop) {
        html += '<div><strong>Minulý Top Set:</strong> ' + TOS.esc(lastTop.perfText) + (!isTime && lastTop.e1rm ? ' (1RM ' + lastTop.e1rm + ' kg)' : '') + ' • ' + TOS.formatDateShortCZ(lastTop.date) + '</div>';
      }
      if (lastBack) {
        html += '<div><strong>Minulý Back-off:</strong> ' + TOS.esc(lastBack.perfText) + ' • ' + TOS.formatDateShortCZ(lastBack.date) + '</div>';
      }
      if (bestPR) {
        html += '<div style="color:var(--gold)"><strong>PR:</strong> ' + TOS.esc(bestPR.perfText) + (!isTime && bestPR.e1rm ? ' | 1RM ' + bestPR.e1rm + ' kg' : '') + '</div>';
      }
      html += '</div>';
    }

    // Rychlé 1-tap předvolby pro posilovnu
    if (!editLog && (todayTop || lastTop || lastBack)) {
      html +=
        '<div class="row-wrap" style="margin-bottom:10px">' +
          ((lastTop || lastBack) ? '<button type="button" class="chip" id="q-same">= Minule</button>' : '') +
          '<button type="button" class="chip" id="q-plus-w">+2,5 kg</button>' +
          '<button type="button" class="chip" id="q-plus-r">' + (isTime ? '+5 s' : '+1 op.') + '</button>' +
          (!isTime ? '<button type="button" class="chip" id="q-minus-15">−15 % (Back-off)</button>' : '') +
        '</div>';
    }

    html +=
      '<div class="field">' +
        '<label>Typ série</label>' +
        '<div class="grid-2">' +
          '<button type="button" class="btn btn-sm ' + (setTypeInit === 'Top Set' ? 'btn-gold' : '') + '" data-st="Top Set">Top Set</button>' +
          '<button type="button" class="btn btn-sm ' + (setTypeInit === 'Back-off Set' ? 'btn-primary' : '') + '" data-st="Back-off Set">Back-off Set</button>' +
        '</div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field">' +
          '<label>Váha (kg) <span class="muted">(0 = vlastní váha)</span></label>' +
          '<div class="stepper">' +
            '<button type="button" data-step-w="-2.5">−</button>' +
            '<input id="m-weight" class="input tabular" type="number" step="0.5" min="0" value="' + initVals.weight + '">' +
            '<button type="button" data-step-w="2.5">+</button>' +
          '</div>' +
        '</div>' +
        '<div class="field">' +
          '<label>' + (isTime ? 'Výdrž (s)' : 'Opakování') + '</label>' +
          '<div class="stepper">' +
            '<button type="button" data-step-r="' + (isTime ? '-5' : '-1') + '">−</button>' +
            '<input id="m-reps" class="input tabular" type="number" step="1" min="1" value="' + initVals.reps + '">' +
            '<button type="button" data-step-r="' + (isTime ? '5' : '1') + '">+</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      (isTime ? (
        '<div class="iso-stopwatch">' +
          '<div class="row-between" style="gap:8px">' +
            '<div><div class="small muted">Vestavěné stopky výdrže' + (isoTargetSec > 0 ? (' (cíl: <strong id="iso-sw-goal">' + isoTargetSec + ' s</strong>)') : '') + '</div><strong id="iso-sw-display" class="tabular" style="font-size:20px">00:00.0</strong></div>' +
            '<div class="row" style="gap:6px">' +
              '<button type="button" id="iso-sw-toggle" class="btn btn-sm btn-primary">▶ Start</button>' +
              '<button type="button" id="iso-sw-reset" class="btn btn-sm btn-ghost">↺ Reset</button>' +
            '</div>' +
          '</div>' +
        '</div>'
      ) : '') +
      '<div class="field">' +
        '<label>RIR (opakování v rezervě)</label>' +
        '<div class="grid-4">' +
          ['0', '1', '2', '3'].map(function (v) {
            return '<button type="button" class="btn btn-sm ' + (String(initVals.rir) === v ? 'btn-primary' : '') + '" data-rir="' + v + '">RIR ' + v + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div id="m-live-calc" class="small muted tabular" style="margin-bottom:8px"></div>' +
      (showPlates ? '<div id="m-plate-box" class="plate-box tabular"></div>' : '') +
      '<div class="field">' +
        '<label>Poznámka k dnešní sérii <span class="muted">(nepřepisuje katalog)</span></label>' +
        '<input id="m-setup" class="input" value="' + TOS.esc(editLog ? (editLog.setupNote || '') : '') + '" placeholder="Pocit, tempo, tahalo rameno...">' +
      '</div>' +
      '<details style="margin-bottom:10px">' +
        '<summary class="small muted">Trvalé nastavení stroje v katalogu' + (exercise.machineSetup ? (': ' + TOS.esc(exercise.machineSetup)) : ' (prázdné)') + '</summary>' +
        '<div class="field" style="margin-top:6px;margin-bottom:0">' +
          '<input id="m-cat-setup" class="input" value="' + TOS.esc(exercise.machineSetup || '') + '" placeholder="Sedák 4, opěrka 2, adaptér...">' +
        '</div>' +
      '</details>';

    if (!editLog) {
      html +=
        '<label class="row small" style="margin-bottom:12px;cursor:pointer">' +
          '<input id="m-start-rest" type="checkbox" checked style="width:18px;height:18px">' +
          '<span>Po uložení spustit pauzovač (' + formatMMSS(defaultRest) + ')</span>' +
        '</label>';
    }

    html +=
      '<div class="row" style="gap:8px">' +
        '<button type="button" id="m-save-set" class="btn btn-green btn-block">' + (editLog ? 'Uložit úpravu' : 'Uložit sérii') + '</button>' +
        (editLog ? '<button type="button" id="m-del-set" class="btn btn-danger">Smazat</button>' : '') +
      '</div>';

    TOS.openModal(editLog ? ('Upravit sérii — ' + exercise.name) : exercise.name, html, function (bodyEl) {
      let curType = setTypeInit;
      let curRir = String(initVals.rir);
      const wIn = bodyEl.querySelector('#m-weight');
      const rIn = bodyEl.querySelector('#m-reps');
      const calcEl = bodyEl.querySelector('#m-live-calc');
      const plateEl = bodyEl.querySelector('#m-plate-box');

      function refreshLiveCalc() {
        const w = Math.max(0, TOS.toNum(wIn.value));
        const r = Math.max(0, TOS.toNum(rIn.value));
        if (isTime) {
          calcEl.textContent = 'Výdrž: ' + Math.round(r) + ' s' + (w > 0 ? (' • Přídavná zátěž: +' + w + ' kg') : ' • Vlastní váha');
        } else if (isBwNamed && bw > 0 && w > 0) {
          const effW = TOS.round1(bw + w);
          calcEl.textContent = 'Efektivně (BW ' + bw + ' + ' + w + ' kg = ' + effW + ' kg) • 1RM: ' + TOS.calcE1RM(effW, r) + ' kg';
        } else if (w <= 0) {
          calcEl.textContent = 'Vlastní váha × ' + r + ' opakování' + (isBwNamed && bw > 0 ? (' (BW ' + bw + ' kg → 1RM ~' + TOS.calcE1RM(bw, r) + ' kg)') : '');
        } else {
          calcEl.textContent = 'Odhad 1RM: ' + TOS.calcE1RM(w, r) + ' kg  •  Tonáž série: ' + TOS.calcTonnage(w, r) + ' kg';
        }
        if (plateEl && !isTime) {
          const p = TOS.calcBarbellPlates(w, 20);
          if (w <= 20) {
            plateEl.textContent = 'Kotouče / strana (20 kg osa): pouze prázdná osa';
          } else {
            const parts = p.plates.map(function (it) { return it.count + '×' + it.weight + ' kg'; }).join(' + ');
            plateEl.innerHTML = '<strong>Kotouče / strana (20 kg osa):</strong> ' + (parts || '—') +
              (p.remainder > 0 ? (' (+ zbytek ' + p.remainder + ' kg)') : '');
          }
        } else if (plateEl && isTime) {
          plateEl.style.display = 'none';
        }
      }
      refreshLiveCalc();

      // Vestavěné 1-tap stopky (Date.now() bez driftu) + zvukové/vibrační ohlášení cíle výdrže
      let swRunning = false;
      let swStartMs = 0;
      let swAccumMs = 0;
      let swTimerId = null;
      let swGoalReached = false;
      let swLastBonusSec = 0;
      const swDisp = bodyEl.querySelector('#iso-sw-display');
      const swToggleBtn = bodyEl.querySelector('#iso-sw-toggle');
      const swResetBtn = bodyEl.querySelector('#iso-sw-reset');

      function formatSwMs(ms) {
        const totalTenths = Math.max(0, Math.floor(ms / 100));
        const tenths = totalTenths % 10;
        const totalSec = Math.floor(totalTenths / 10);
        const mins = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0') + '.' + tenths;
      }
      function stopSwInterval() {
        if (swTimerId) {
          clearInterval(swTimerId);
          swTimerId = null;
        }
        TOS.wakeLock.release('isoStopwatch');
      }
      if (isTime && swDisp && swToggleBtn && swResetBtn) {
        swToggleBtn.addEventListener('click', function () {
          if (!swRunning) {
            TOS.audio.unlock();
            swRunning = true;
            swStartMs = Date.now();
            TOS.wakeLock.acquire('isoStopwatch');
            swToggleBtn.textContent = '⏹ Stop';
            swToggleBtn.className = 'btn btn-sm btn-danger';
            swTimerId = setInterval(function () {
              const curMs = swAccumMs + (Date.now() - swStartMs);
              swDisp.textContent = formatSwMs(curMs);
              if (isoTargetSec > 0) {
                const curSec = Math.floor(curMs / 1000);
                if (!swGoalReached && curSec >= isoTargetSec) {
                  swGoalReached = true;
                  swLastBonusSec = curSec;
                  swDisp.style.color = 'var(--green)';
                  TOS.audio.chime();
                  if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
                } else if (swGoalReached && curSec >= swLastBonusSec + 5) {
                  swLastBonusSec = curSec;
                  TOS.audio.beep(880, 100, 'sine', 0.16);
                }
              }
            }, 100);
          } else {
            swRunning = false;
            swAccumMs += (Date.now() - swStartMs);
            stopSwInterval();
            swDisp.textContent = formatSwMs(swAccumMs);
            swToggleBtn.textContent = '▶ Start';
            swToggleBtn.className = 'btn btn-sm btn-primary';
            const elapsedSec = Math.max(1, Math.round(swAccumMs / 1000));
            rIn.value = elapsedSec;
            refreshLiveCalc();
          }
        });
        swResetBtn.addEventListener('click', function () {
          swRunning = false;
          swAccumMs = 0;
          swGoalReached = false;
          swLastBonusSec = 0;
          stopSwInterval();
          swDisp.textContent = '00:00.0';
          swDisp.style.color = '';
          swToggleBtn.textContent = '▶ Start';
          swToggleBtn.className = 'btn btn-sm btn-primary';
        });
      }

      wIn.addEventListener('input', refreshLiveCalc);
      rIn.addEventListener('input', refreshLiveCalc);

      function selectSetType(t) {
        curType = t;
        bodyEl.querySelectorAll('[data-st]').forEach(function (b) {
          b.className = 'btn btn-sm ' + (b.dataset.st === curType ? (curType === 'Top Set' ? 'btn-gold' : 'btn-primary') : '');
        });
      }

      const qSame = bodyEl.querySelector('#q-same');
      if (qSame) {
        qSame.addEventListener('click', function () {
          const ref = curType === 'Back-off Set' ? (lastBack || lastTop) : lastTop;
          if (!ref) return;
          wIn.value = ref.weight;
          rIn.value = ref.reps;
          refreshLiveCalc();
        });
      }
      const qPlusW = bodyEl.querySelector('#q-plus-w');
      if (qPlusW) {
        qPlusW.addEventListener('click', function () {
          wIn.value = TOS.round1(Math.max(0, TOS.toNum(wIn.value)) + 2.5);
          refreshLiveCalc();
        });
      }
      const qPlusR = bodyEl.querySelector('#q-plus-r');
      if (qPlusR) {
        qPlusR.addEventListener('click', function () {
          rIn.value = Math.max(1, Math.round(TOS.toNum(rIn.value))) + (isTime ? 5 : 1);
          refreshLiveCalc();
        });
      }
      const qMinus15 = bodyEl.querySelector('#q-minus-15');
      if (qMinus15) {
        qMinus15.addEventListener('click', function () {
          const base = todayTop || lastTop;
          selectSetType('Back-off Set');
          if (base && base.weight > 0) {
            wIn.value = TOS.computeBackoffWeight(base.weight, isBwNamed, bw);
            rIn.value = base.reps;
          }
          refreshLiveCalc();
        });
      }

      bodyEl.querySelectorAll('[data-st]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          selectSetType(btn.dataset.st);
          if (!editLog) {
            const v = defaultValsForType(curType);
            wIn.value = v.weight;
            rIn.value = v.reps;
            curRir = String(v.rir);
            bodyEl.querySelectorAll('[data-rir]').forEach(function (b) {
              b.className = 'btn btn-sm ' + (b.dataset.rir === curRir ? 'btn-primary' : '');
            });
            refreshLiveCalc();
          }
        });
      });

      bodyEl.querySelectorAll('[data-rir]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          curRir = btn.dataset.rir;
          bodyEl.querySelectorAll('[data-rir]').forEach(function (b) {
            b.className = 'btn btn-sm ' + (b.dataset.rir === curRir ? 'btn-primary' : '');
          });
        });
      });

      bodyEl.querySelectorAll('[data-step-w]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const next = Math.max(0, Math.round((TOS.toNum(wIn.value) + parseFloat(btn.dataset.stepW)) * 10) / 10);
          wIn.value = next;
          refreshLiveCalc();
        });
      });

      bodyEl.querySelectorAll('[data-step-r]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const next = Math.max(1, Math.round(TOS.toNum(rIn.value) + parseInt(btn.dataset.stepR, 10)));
          rIn.value = next;
          refreshLiveCalc();
        });
      });

      bodyEl.querySelector('#m-save-set').addEventListener('click', function () {
        // Pokud při ukládání izometrie stále běží stopky, automaticky je zastavíme a převezmeme čas
        if (isTime && swRunning) {
          swRunning = false;
          swAccumMs += (Date.now() - swStartMs);
          stopSwInterval();
          const elapsedSec = Math.max(1, Math.round(swAccumMs / 1000));
          rIn.value = elapsedSec;
        }
        const w = Math.max(0, TOS.toNum(wIn.value));
        const r = Math.max(1, Math.round(TOS.toNum(rIn.value)));
        const setupNote = bodyEl.querySelector('#m-setup').value.trim();
        const catSetupEl = bodyEl.querySelector('#m-cat-setup');
        const newCatSetup = catSetupEl ? catSetupEl.value.trim() : (exercise.machineSetup || '');
        if (exercise.id && newCatSetup !== String(exercise.machineSetup || '').trim()) {
          TOS.updateExerciseSetup(exercise.id, { machineSetup: newCatSetup });
        }

        if (editLog) {
          TOS.updateSet(editLog.id, {
            weight: w,
            reps: r,
            rir: curRir,
            setType: curType,
            slotId: editLog.slotId || o.slotId || '',
            setupNote: setupNote
          });
          TOS.closeModal();
          TOS.toast('Série upravena');
        } else {
          const splitKey = TOS.phaseIdxToSplitKey(TOS.state.ui.currentPhaseIdx) || exercise.split || 'Upper';
          const phaseCode = TOS.phaseIdxToCode(TOS.state.ui.currentPhaseIdx);
          const ck = (o.slotId ? o.slotId + '__' : '') + (exercise.id || machineKey);
          if (local.expandedInlineExIds[ck]) delete local.expandedInlineExIds[ck];
          if (local.drafts[ck]) delete local.drafts[ck];
          const savedRec = TOS.logSet({
            date: TOS.todayISO(),
            gymId: gymId,
            split: splitKey,
            muscle: exercise.muscle,
            slotId: o.slotId || '',
            exerciseId: exercise.id,
            exerciseName: exercise.name,
            metricType: isTime ? 'time' : 'reps',
            setType: curType,
            weight: w,
            reps: r,
            rir: curRir,
            setupNote: setupNote
          });
          const startRest = bodyEl.querySelector('#m-start-rest');
          TOS.closeModal();
          const savedMsg = 'Zapsáno: ' + (isTime ? (w > 0 ? ('+' + w + ' kg × ' + r + ' s') : ('Výdrž ' + r + ' s')) : (w > 0 ? (w + ' kg × ' + r) : ('BW × ' + r)));
          triggerRestOrSuperset(exercise, o.slotId || '', phaseCode, splitKey, savedMsg, savedRec, !!(startRest && startRest.checked));
        }
      });

      const delBtn = bodyEl.querySelector('#m-del-set');
      if (delBtn && editLog) {
        delBtn.addEventListener('click', function () {
          TOS.closeModal();
          TOS.deleteSet(editLog.id, { allowUndo: true });
        });
      }

      // Bezpečný úklid intervalu stopek při zavření modálu
      return function () {
        stopSwInterval();
      };
    });
  }

  function openAddExtraExerciseModal(phaseCode, splitKey) {
    const activeGymId = TOS.state.ui.activeGymId;
    const planSlots = TOS.getPlanSlotsForPhase(phaseCode);
    const activeSlotExIds = new Set();
    planSlots.forEach(function (sl) {
      const aId = TOS.getActiveExerciseIdForSlot(sl);
      if (aId) activeSlotExIds.add(aId);
    });
    const allMatchingGym = TOS.state.data.catalog.filter(function (ex) {
      if (ex.archived) return false;
      if (activeSlotExIds.has(ex.id)) return false;
      if (!activeGymId) return true;
      return ex.resistanceType === 'Volna_Vaha' || !ex.gymId || ex.gymId === activeGymId;
    }).sort(function (a, b) {
      return String(a.name).localeCompare(String(b.name), 'cs');
    });

    function addExtraPersistent(exId) {
      if (!TOS.state.ui.extraExercisesByPhase || typeof TOS.state.ui.extraExercisesByPhase !== 'object') {
        TOS.state.ui.extraExercisesByPhase = {};
      }
      if (!Array.isArray(TOS.state.ui.extraExercisesByPhase[phaseCode])) {
        TOS.state.ui.extraExercisesByPhase[phaseCode] = [];
      }
      if (TOS.state.ui.extraExercisesByPhase[phaseCode].indexOf(exId) === -1) {
        TOS.state.ui.extraExercisesByPhase[phaseCode].push(exId);
        TOS.state.ui.extraExercisesDate = TOS.todayISO();
        TOS.save();
      }
    }

    let html =
      '<div class="field"><input id="ex-search" class="input" placeholder="Hledat cvik v katalogu..."></div>' +
      '<div id="ex-pick-list" style="max-height:50vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px"></div>' +
      '<div style="border-top:1px solid var(--border);margin-top:12px;padding-top:10px">' +
        '<button type="button" id="btn-go-new-ex" class="btn btn-primary btn-block">+ Vytvořit úplně nový cvik</button>' +
      '</div>';

    TOS.openModal('Přidat cvik do dnešního tréninku', html, function (bodyEl) {
      const listEl = bodyEl.querySelector('#ex-pick-list');
      const searchEl = bodyEl.querySelector('#ex-search');

      function renderList(q) {
        const ql = (q || '').toLowerCase();
        const filtered = allMatchingGym.filter(function (ex) {
          return !ql || ex.name.toLowerCase().indexOf(ql) !== -1 || (ex.muscle || '').toLowerCase().indexOf(ql) !== -1;
        });
        listEl.innerHTML = filtered.slice(0, 40).map(function (ex) {
          return '<button type="button" class="btn btn-sm" data-add-ex="' + TOS.esc(ex.id) + '" style="justify-content:space-between;text-align:left">' +
            '<span><strong>' + TOS.esc(ex.name) + '</strong> <span class="muted">(' + TOS.esc(ex.muscle || ex.pattern) + ')</span></span>' +
            '<span class="badge">' + TOS.esc(ex.resistanceType === 'Volna_Vaha' ? 'Volná' : (ex.gymName || 'Stroj')) + '</span>' +
            '</button>';
        }).join('') || '<div class="muted small">Žádný cvik nenalezen.</div>';

        listEl.querySelectorAll('[data-add-ex]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            addExtraPersistent(btn.dataset.addEx);
            TOS.closeModal();
            TOS.renderActiveTab();
            TOS.toast('Cvik přidán do dnešní jednotky');
          });
        });
      }

      renderList('');
      searchEl.addEventListener('input', function () { renderList(searchEl.value); });

      bodyEl.querySelector('#btn-go-new-ex').addEventListener('click', function () {
        openCreateExerciseModal(splitKey, function (newEx) {
          addExtraPersistent(newEx.id);
        });
      });
    });
  }

  function openCreateExerciseModal(defaultSplitKey, onCreated, opts) {
    const o = opts || {};
    const tpl = o.templateExercise || null;
    const gyms = TOS.state.data.gyms || [];
    const activeGymId = TOS.state.ui.activeGymId || (gyms[0] ? gyms[0].id : '');
    let initGymId = activeGymId;
    if (tpl && tpl.gymId && gyms.length > 1) {
      const otherGym = gyms.find(function (g) { return g.id !== tpl.gymId; });
      if (otherGym) initGymId = otherGym.id;
    }
    const muscles = TOS.MUSCLES.slice();
    const patterns = TOS.PATTERNS.slice();
    const catalogSorted = (TOS.state.data.catalog || []).filter(function (c) { return !c.archived; }).slice().sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''), 'cs');
    });

    const initSlots = new Set(
      Array.isArray(o.defaultSlotIds) && o.defaultSlotIds.length
        ? o.defaultSlotIds
        : (tpl ? TOS.getSlotIdsForExercise(tpl.id) : [])
    );
    const initMetric = tpl ? (TOS.isTimeExercise(tpl, null) ? 'time' : 'reps') : 'reps';
    const initRes = tpl ? (tpl.resistanceType || 'Stroj/Kladka') : 'Stroj/Kladka';
    const initSplits = tpl && Array.isArray(tpl.targetSplits) && tpl.targetSplits.length
      ? tpl.targetSplits
      : (defaultSplitKey ? [defaultSplitKey] : []);

    const gymOptions = gyms.length
      ? gyms.map(function (g) { return '<option value="' + TOS.esc(g.id) + '" ' + (g.id === initGymId ? 'selected' : '') + '>' + TOS.esc(g.name) + '</option>'; }).join('')
      : '<option value="">— Zatím bez fitka —</option>';

    const slotsByPhase = { F1: [], F3: [], F6: [] };
    (TOS.state.data.planSlots || []).forEach(function (sl) {
      const ph = String(sl.phase || '').toUpperCase();
      if (slotsByPhase[ph]) slotsByPhase[ph].push(sl);
    });
    const hasAnySlots = slotsByPhase.F1.length || slotsByPhase.F3.length || slotsByPhase.F6.length;
    const slotsHtml = hasAnySlots
      ? ('<div class="field"><label>Zařadit do slotů (Plan_Sloty)</label>' +
          ['F1', 'F3', 'F6'].map(function (ph) {
            if (!slotsByPhase[ph].length) return '';
            return '<div style="margin-bottom:6px">' +
              '<div class="small muted" style="font-weight:700;margin-bottom:3px">' + ph + '</div>' +
              '<div class="row-wrap">' +
                slotsByPhase[ph].map(function (sl) {
                  const chk = initSlots.has(sl.slotId) ? 'checked' : '';
                  return '<label class="chip" style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;font-size:12px">' +
                    '<input type="checkbox" name="nx-slot" value="' + TOS.esc(sl.slotId) + '" ' + chk + '> ' + TOS.esc(sl.slotName || sl.slotId) +
                  '</label>';
                }).join('') +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>')
      : '';

    const html =
      '<div class="field"><label>Předvyplnit ze šablony existujícího cviku</label>' +
        '<select id="nx-tpl" class="select">' +
          '<option value="">— Prázdný formulář —</option>' +
          catalogSorted.map(function (c) {
            return '<option value="' + TOS.esc(c.id) + '" ' + (tpl && tpl.id === c.id ? 'selected' : '') + '>' +
              TOS.esc(c.name) + (c.gymName ? (' (' + TOS.esc(c.gymName) + ')') : '') +
            '</option>';
          }).join('') +
        '</select>' +
      '</div>' +
      '<div class="field"><label>Název cviku *</label><input id="nx-name" class="input" value="' + TOS.esc(tpl ? tpl.name : '') + '" placeholder="Např. Chest Press stroj"></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>Typ odporu</label><select id="nx-res" class="select">' +
          '<option value="Stroj/Kladka" ' + (initRes !== 'Volna_Vaha' ? 'selected' : '') + '>Stroj / Kladka</option>' +
          '<option value="Volna_Vaha" ' + (initRes === 'Volna_Vaha' ? 'selected' : '') + '>Volná váha</option>' +
        '</select></div>' +
        '<div class="field" id="nx-gym-wrap" style="' + (initRes === 'Volna_Vaha' ? 'display:none' : '') + '"><label>Posilovna</label><select id="nx-gym" class="select">' + gymOptions + '</select></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>Pohybový vzor (CNS priorita)</label><select id="nx-pattern" class="select">' +
          patterns.map(function (p) { return '<option value="' + TOS.esc(p) + '" ' + (tpl && tpl.pattern === p ? 'selected' : '') + '>' + TOS.esc(p) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label>Svalová partie</label><select id="nx-muscle" class="select">' +
          muscles.map(function (m) { return '<option value="' + TOS.esc(m) + '" ' + (tpl && tpl.muscle === m ? 'selected' : '') + '>' + TOS.esc(m) + '</option>'; }).join('') +
        '</select></div>' +
      '</div>' +
      '<div class="field"><label>Typ metriky</label>' +
        '<div class="grid-2">' +
          '<button type="button" class="btn btn-sm ' + (initMetric === 'reps' ? 'btn-primary' : '') + '" data-nx-metric="reps">Opakování</button>' +
          '<button type="button" class="btn btn-sm ' + (initMetric === 'time' ? 'btn-primary' : '') + '" data-nx-metric="time">Izometrická výdrž (s)</button>' +
        '</div>' +
      '</div>' +
      '<div class="field"><label>Určeno pro split</label>' +
        '<div class="row-wrap">' +
          ['Full Body (A)', 'Upper', 'Full Body (B)', 'Lower', 'Abs'].map(function (sp) {
            const chk = initSplits.indexOf(sp) !== -1 ? 'checked' : '';
            return '<label class="chip" style="display:inline-flex;align-items:center;gap:5px"><input type="checkbox" name="nx-sp" value="' + sp + '" ' + chk + '> ' + sp + '</label>';
          }).join('') +
        '</div>' +
      '</div>' +
      slotsHtml +
      '<div class="grid-2">' +
        '<div class="field"><label>Cílové série × op./čas</label><input id="nx-sr" class="input" value="' + TOS.esc(tpl ? (tpl.targetSetsReps || '') : '') + '" placeholder="2 × 8–10"></div>' +
        '<div class="field"><label>Cílové RIR</label><input id="nx-rir" class="input" value="' + TOS.esc(tpl ? (tpl.targetRir || '') : '') + '" placeholder="RIR 1"></div>' +
      '</div>' +
      '<div class="field"><label>Nastavení stroje</label><input id="nx-setup" class="input" placeholder="Sedák, opěrka, adaptér..."></div>' +
      '<div class="field"><label>Biomechanická poznámka</label><textarea id="nx-bio" class="textarea" placeholder="Tempo, pozice loktů...">' + TOS.esc(tpl ? (tpl.biomechanics || '') : '') + '</textarea></div>' +
      '<div class="field"><label>Bezpečnostní protokol</label><input id="nx-safe" class="input" value="' + TOS.esc(tpl ? (tpl.safetyProtocol || '') : '') + '" placeholder="Volitelná poznámka k bezpečnosti..."></div>' +
      '<button type="button" id="nx-save" class="btn btn-green btn-block">Uložit cvik do katalogu</button>';

    TOS.openModal(tpl ? 'Duplikovat cvik do Katalog_Cviku' : 'Nový cvik do Katalog_Cviku', html, function (bodyEl) {
      let curMetric = initMetric;
      const resSel = bodyEl.querySelector('#nx-res');
      const gymWrap = bodyEl.querySelector('#nx-gym-wrap');
      const patSel = bodyEl.querySelector('#nx-pattern');
      const musSel = bodyEl.querySelector('#nx-muscle');
      const rirIn = bodyEl.querySelector('#nx-rir');

      function setMetricUI(m) {
        curMetric = m === 'time' ? 'time' : 'reps';
        bodyEl.querySelectorAll('[data-nx-metric]').forEach(function (b) {
          b.className = 'btn btn-sm ' + (b.dataset.nxMetric === curMetric ? 'btn-primary' : '');
        });
      }

      bodyEl.querySelectorAll('[data-nx-metric]').forEach(function (btn) {
        btn.addEventListener('click', function () { setMetricUI(btn.dataset.nxMetric); });
      });

      resSel.addEventListener('change', function () {
        gymWrap.style.display = resSel.value === 'Volna_Vaha' ? 'none' : 'block';
      });

      patSel.addEventListener('change', function () {
        const def = TOS.PATTERN_DEFAULTS[patSel.value];
        if (!def) return;
        if (def.muscle) musSel.value = def.muscle;
        if (def.metricType) setMetricUI(def.metricType);
        if (def.targetRir && !rirIn.value.trim()) rirIn.value = def.targetRir;
      });

      const tplSel = bodyEl.querySelector('#nx-tpl');
      if (tplSel) {
        tplSel.addEventListener('change', function () {
          const picked = TOS.getCatalogById(tplSel.value);
          if (!picked) return;
          bodyEl.querySelector('#nx-name').value = picked.name || '';
          resSel.value = picked.resistanceType === 'Volna_Vaha' ? 'Volna_Vaha' : 'Stroj/Kladka';
          gymWrap.style.display = resSel.value === 'Volna_Vaha' ? 'none' : 'block';
          if (picked.resistanceType !== 'Volna_Vaha' && gyms.length > 1) {
            const gymSel = bodyEl.querySelector('#nx-gym');
            if (gymSel) {
              if (activeGymId && activeGymId !== picked.gymId) {
                gymSel.value = activeGymId;
              } else {
                const other = gyms.find(function (g) { return g.id !== picked.gymId; });
                if (other) gymSel.value = other.id;
              }
            }
          }
          if (picked.pattern) patSel.value = picked.pattern;
          if (picked.muscle) musSel.value = picked.muscle;
          setMetricUI(TOS.isTimeExercise(picked, null) ? 'time' : 'reps');
          bodyEl.querySelector('#nx-sr').value = picked.targetSetsReps || '';
          rirIn.value = picked.targetRir || '';
          bodyEl.querySelector('#nx-setup').value = '';
          bodyEl.querySelector('#nx-bio').value = picked.biomechanics || '';
          bodyEl.querySelector('#nx-safe').value = picked.safetyProtocol || '';
          const spSet = new Set(Array.isArray(picked.targetSplits) ? picked.targetSplits : (picked.split ? [picked.split] : []));
          bodyEl.querySelectorAll('input[name="nx-sp"]').forEach(function (cb) { cb.checked = spSet.has(cb.value); });
          const slSet = new Set(TOS.getSlotIdsForExercise(picked.id));
          if (Array.isArray(o.defaultSlotIds)) {
            o.defaultSlotIds.forEach(function (sid) { if (sid) slSet.add(sid); });
          }
          bodyEl.querySelectorAll('input[name="nx-slot"]').forEach(function (cb) { cb.checked = slSet.has(cb.value); });
        });
      }

      bodyEl.querySelector('#nx-save').addEventListener('click', function () {
        const name = bodyEl.querySelector('#nx-name').value.trim();
        if (!name) return TOS.toast('Zadej název cviku.');
        const splits = Array.from(bodyEl.querySelectorAll('input[name="nx-sp"]:checked')).map(function (el) { return el.value; });
        const slotIds = Array.from(bodyEl.querySelectorAll('input[name="nx-slot"]:checked')).map(function (el) { return el.value; });
        const ex = TOS.addExercise({
          name: name,
          resistanceType: resSel.value,
          gymId: resSel.value === 'Volna_Vaha' ? '' : bodyEl.querySelector('#nx-gym').value,
          muscle: musSel.value,
          pattern: patSel.value,
          metricType: curMetric,
          targetSplits: splits,
          slotIds: slotIds,
          targetSetsReps: bodyEl.querySelector('#nx-sr').value.trim(),
          targetRir: rirIn.value.trim(),
          machineSetup: bodyEl.querySelector('#nx-setup').value.trim(),
          biomechanics: bodyEl.querySelector('#nx-bio').value.trim(),
          safetyProtocol: bodyEl.querySelector('#nx-safe').value.trim()
        });
        if (typeof onCreated === 'function') onCreated(ex);
        TOS.closeModal();
        TOS.renderActiveTab();
        TOS.toast('Cvik uložen: ' + ex.name);
      });
    });
  }

  /* ==================== BOTTOM SHEET PRO PŘEPÍNÁNÍ VARIANT SLOTU ==================== */

  function formatDaysAgoCZ(days) {
    if (days === null || days === undefined) return '';
    if (days <= 0) return 'dnes';
    if (days === 1) return 'včera';
    return 'před ' + days + ' dny';
  }

  function openCatalogPickerForSlot(slot, phaseCode, splitKey) {
    const activeGymId = TOS.state.ui.activeGymId;
    const allCatalog = (TOS.state.data.catalog || []).filter(function (c) { return !c.archived; }).slice().sort(function (a, b) {
      const aIn = TOS.isExerciseAvailableInGym(a, activeGymId) ? 0 : 1;
      const bIn = TOS.isExerciseAvailableInGym(b, activeGymId) ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;
      return String(a.name).localeCompare(String(b.name), 'cs');
    });

    const html =
      '<div class="small muted" style="margin-bottom:8px">Nouzová náhrada pro slot <strong>' + TOS.esc(slot.slotName || slot.slotId) + '</strong>.</div>' +
      '<div class="field"><input id="slot-cat-search" class="input" placeholder="Hledat libovolný cvik v katalogu..."></div>' +
      '<div id="slot-cat-list" style="max-height:52vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px"></div>' +
      '<div style="border-top:1px solid var(--border);margin-top:12px;padding-top:10px">' +
        '<button type="button" id="slot-cat-new" class="btn btn-primary btn-block">+ Vytvořit nový cvik</button>' +
      '</div>';

    TOS.openModal('Vybrat jiný cvik — ' + (slot.slotName || slot.slotId), html, function (bodyEl) {
      const listEl = bodyEl.querySelector('#slot-cat-list');
      const searchEl = bodyEl.querySelector('#slot-cat-search');

      function renderList(q) {
        const ql = (q || '').toLowerCase();
        const filtered = allCatalog.filter(function (ex) {
          return !ql ||
            String(ex.name || '').toLowerCase().indexOf(ql) !== -1 ||
            String(ex.muscle || '').toLowerCase().indexOf(ql) !== -1 ||
            String(ex.gymName || '').toLowerCase().indexOf(ql) !== -1;
        });
        listEl.innerHTML = filtered.slice(0, 50).map(function (ex) {
          const inGym = TOS.isExerciseAvailableInGym(ex, activeGymId);
          return '<button type="button" class="btn btn-sm" data-pick-slot-ex="' + TOS.esc(ex.id) + '" style="justify-content:space-between;text-align:left;' + (!inGym ? 'opacity:0.75' : '') + '">' +
            '<span><strong>' + TOS.esc(ex.name) + '</strong> <span class="muted">(' + TOS.esc(ex.muscle || ex.pattern || '') + ')</span></span>' +
            '<span class="badge ' + (ex.resistanceType === 'Volna_Vaha' ? 'badge-purple' : 'badge-blue') + '">' +
              TOS.esc(ex.resistanceType === 'Volna_Vaha' ? 'Volná váha' : (ex.gymName || 'Stroj')) +
            '</span>' +
          '</button>';
        }).join('') || '<div class="muted small">Žádný cvik nenalezen.</div>';

        listEl.querySelectorAll('[data-pick-slot-ex]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            TOS.setActiveSlotChoice(slot.slotId, btn.dataset.pickSlotEx);
            TOS.closeModal();
            TOS.renderActiveTab();
            const picked = TOS.getCatalogById(btn.dataset.pickSlotEx);
            TOS.toast('Varianta změněna: ' + (picked ? picked.name : btn.dataset.pickSlotEx));
          });
        });
      }

      renderList('');
      searchEl.addEventListener('input', function () { renderList(searchEl.value); });

      bodyEl.querySelector('#slot-cat-new').addEventListener('click', function () {
        openCreateExerciseModal(splitKey, function (newEx) {
          TOS.setActiveSlotChoice(slot.slotId, newEx.id);
        }, { defaultSlotIds: [slot.slotId] });
      });
    });
  }

  function openSlotVariantSheet(slot, phaseCode, splitKey) {
    if (!slot) return;
    const activeGymId = TOS.state.ui.activeGymId;
    const activeGym = TOS.getActiveGym();
    const currentExId = TOS.getActiveExerciseIdForSlot(slot);
    const variants = TOS.getSlotVariants(slot);
    const lastUsed = TOS.getLastUsedInSlot(slot, activeGymId);

    // Pokud uživatel zvolil nouzovou náhradu mimo seznam povolených variant, zobrazit ji také nahoře
    const allChoices = variants.slice();
    if (currentExId && !allChoices.some(function (v) { return v.id === currentExId; })) {
      const curCat = TOS.getCatalogById(currentExId);
      if (curCat) allChoices.unshift(curCat);
    }

    const inGymVariants = [];
    const otherGymVariants = [];
    allChoices.forEach(function (ex) {
      if (TOS.isExerciseAvailableInGym(ex, activeGymId)) inGymVariants.push(ex);
      else otherGymVariants.push(ex);
    });

    function renderVariantCard(ex, isOtherGym) {
      const isSelected = ex.id === currentExId;
      const isLastHere = activeGymId && lastUsed.lastHereExerciseId === ex.id;
      const isLastOverall = !isLastHere && lastUsed.lastOverallExerciseId === ex.id;
      const perf = TOS.getLastPerformanceForExercise(ex.id, activeGymId);

      let perfLine = '<span class="small muted">Zatím bez záznamu</span>';
      if (perf && perf.log) {
        const l = perf.log;
        const when = formatDaysAgoCZ(perf.daysAgo);
        const otherNote = perf.fromOtherGym && l.gymName ? (' • ' + l.gymName) : '';
        perfLine = '<span class="small muted tabular">Poslední: <strong style="color:var(--text)">' +
          TOS.esc(l.perfText) + '</strong>' + (when ? (' (' + TOS.esc(when) + ')') : '') + TOS.esc(otherNote) + '</span>';
      }

      return '<button type="button" class="variant-item ' + (isSelected ? 'selected' : '') + (isOtherGym ? ' other-gym' : '') + '" data-choose-var="' + TOS.esc(ex.id) + '">' +
        '<div class="row-between" style="width:100%">' +
          '<strong style="font-size:14.5px">' + TOS.esc(ex.name) + '</strong>' +
          (isSelected ? '<span class="badge badge-blue">Vybráno</span>' : '') +
        '</div>' +
        '<div class="row-wrap">' +
          '<span class="badge ' + (ex.resistanceType === 'Volna_Vaha' ? 'badge-purple' : 'badge-blue') + '">' +
            (ex.resistanceType === 'Volna_Vaha' ? 'Volná váha' : TOS.esc(ex.gymName || 'Stroj')) +
          '</span>' +
          (isLastHere ? '<span class="badge badge-last-here">Minule zde</span>' : '') +
          (isLastOverall ? '<span class="badge badge-last-any">Minule</span>' : '') +
        '</div>' +
        '<div>' + perfLine + '</div>' +
      '</button>';
    }

    let html = '<div class="small muted" style="margin-bottom:10px">' +
      'Preskripce: <strong>' + TOS.esc((slot.targetSets || '') + (slot.targetReps ? (' × ' + slot.targetReps) : '')) + '</strong>' +
      (slot.targetRir ? (' • ' + TOS.esc(slot.targetRir)) : '') +
      (activeGym ? (' • Fitko: <strong>' + TOS.esc(activeGym.name) + '</strong>') : '') +
    '</div>';

    if (inGymVariants.length > 0) {
      html += '<div class="variant-section-title">' +
        (activeGym ? ('Dostupné v ' + TOS.esc(activeGym.name)) : 'Varianty slotu') +
      '</div>';
      html += inGymVariants.map(function (ex) { return renderVariantCard(ex, false); }).join('');
    } else if (otherGymVariants.length > 0) {
      html += '<div class="small muted" style="margin-bottom:8px">V aktuální posilovně není pro tento slot přiřazená žádná varianta.</div>';
    }

    if (otherGymVariants.length > 0) {
      html += '<div class="variant-section-title">Ostatní posilovny</div>';
      html += otherGymVariants.map(function (ex) { return renderVariantCard(ex, true); }).join('');
    }

    html +=
      '<div style="border-top:1px solid var(--border);margin-top:10px;padding-top:10px">' +
        '<button type="button" id="btn-slot-other-cat" class="btn btn-ghost btn-block">+ Jiný cvik z katalogu</button>' +
      '</div>';

    TOS.openModal('Varianta cviku — ' + (slot.slotName || slot.slotId), html, function (bodyEl) {
      bodyEl.querySelectorAll('[data-choose-var]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const exId = btn.dataset.chooseVar;
          TOS.setActiveSlotChoice(slot.slotId, exId);
          TOS.closeModal();
          TOS.renderActiveTab();
          const chosen = TOS.getCatalogById(exId);
          if (chosen) TOS.toast('Zvoleno: ' + chosen.name);
        });
      });

      const otherBtn = bodyEl.querySelector('#btn-slot-other-cat');
      if (otherBtn) {
        otherBtn.addEventListener('click', function () {
          openCatalogPickerForSlot(slot, phaseCode, splitKey);
        });
      }
    });
  }

  /* ==================== RAMP + PAPE ZAHŘÍVÁNÍ (FÁZE A & FÁZE B) ==================== */

  function renderPhaseACardHtml(phaseCode) {
    if (!window.TOSWarmup) return '';
    const items = window.TOSWarmup.getPhaseAProtocol(phaseCode);
    if (!items.length) return '';
    const daily = window.TOSWarmup.loadDailyState();
    const isComplete = window.TOSWarmup.isPhaseAComplete(phaseCode, daily);
    const reqItems = items.filter(function (it) { return !it.optional; });
    const reqDone = reqItems.filter(function (it) { return !!daily.phaseA[it.id]; }).length;
    const isOpen = daily.phaseAOpen[phaseCode] === true;

    if (isComplete && !isOpen) {
      return '<div class="card phase-a-card complete" style="padding:8px 12px">' +
        '<button type="button" class="phase-a-toggle" data-phase-a-toggle="' + TOS.esc(phaseCode) + '">' +
          '<span class="small" style="font-weight:700;color:var(--green)">✓ Rozcvička hotova (Fáze A • ' + TOS.esc(phaseCode) + ')</span>' +
          '<span class="small muted">▾</span>' +
        '</button>' +
      '</div>';
    }

    let html = '<div class="card phase-a-card' + (isComplete ? ' complete' : '') + '" style="padding:8px 12px">' +
      '<button type="button" class="phase-a-toggle" data-phase-a-toggle="' + TOS.esc(phaseCode) + '">' +
        '<div class="row-wrap" style="gap:6px">' +
          '<strong style="font-size:13.5px">Rozcvička Fáze A</strong>' +
          '<span class="badge ' + (isComplete ? 'badge-green' : 'badge-blue') + '">' + reqDone + '/' + reqItems.length + (isComplete ? ' ✓' : '') + '</span>' +
        '</div>' +
        '<span class="small muted">' + (isOpen ? '▴' : '▾') + '</span>' +
      '</button>';

    if (isOpen) {
      html += '<div style="margin-top:8px">';
      items.forEach(function (it) {
        const chk = !!daily.phaseA[it.id];
        const tLbl = it.timerSec ? window.TOSWarmup.formatRestLabel(it.timerSec) : '';
        html += '<div class="phase-a-row-wrap">' +
          '<label class="phase-a-item' + (it.optional ? ' optional' : '') + (chk ? ' checked' : '') + '" style="flex:1">' +
            '<input type="checkbox" data-phase-a-item="' + TOS.esc(it.id) + '" data-phase-a-code="' + TOS.esc(phaseCode) + '" ' + (chk ? 'checked' : '') + ' style="width:18px;height:18px;margin-top:2px;flex:0 0 auto">' +
            '<div style="flex:1">' +
              '<span class="phase-a-text small" style="color:var(--text)">' + TOS.esc(it.text) + '</span>' +
              (it.optional ? ' <span class="badge" style="font-size:10px;padding:1px 6px">Volitelné</span>' : '') +
            '</div>' +
          '</label>' +
          (it.timerSec ? '<button type="button" class="wu-rest-btn phase-a-timer-btn tabular" data-phase-a-timer="' + it.timerSec + '" data-phase-a-label="' + TOS.esc(it.text) + '" title="Spustit odpočet">⏱ ' + tLbl + '</button>' : '') +
        '</div>';
      });
      html += '</div>';
    }
    html += '</div>';
    return html;
  }

  function renderWarmupRowsHtml(cardKey, ex, category, targetWeight, isSys, daily) {
    const bw = TOS.toNum(TOS.state.settings.bodyWeightKg || TOS.state.settings.bodyweight || 96);
    const sets = window.TOSWarmup.generateWarmupSets({
      category: category,
      targetWeight: targetWeight,
      isSystemWeight: isSys,
      bodyWeightKg: bw,
      exerciseName: ex.name,
      step: 2.5,
      includePapeB: !!daily.papeBEnabled[cardKey],
      includeOptD: !!daily.optDEnabled[cardKey]
    });
    const checks = (daily.phaseBChecks && daily.phaseBChecks[cardKey]) || {};
    if (!sets.length) return '';

    return sets.map(function (st) {
      const isChk = !!checks[st.key];
      return '<div class="wu-row' + (st.isPape ? ' is-pape' : '') + (isChk ? ' checked' : '') + '">' +
        '<label class="row" style="flex:1;cursor:pointer;min-width:0">' +
          '<input type="checkbox" data-wu-chk="' + TOS.esc(st.key) + '" data-wu-card="' + TOS.esc(cardKey) + '" data-wu-total="' + sets.length + '" ' + (isChk ? 'checked' : '') + ' style="width:18px;height:18px;flex:0 0 auto">' +
          '<div class="wu-row-main" style="min-width:0">' +
            '<div class="row-wrap" style="gap:5px">' +
              '<strong class="tabular">' + TOS.esc(st.weightLabel) + '</strong>' +
              (st.pctLabel ? '<span class="small muted tabular">(' + TOS.esc(st.pctLabel) + ')</span>' : '') +
              '<span class="tabular">× ' + TOS.esc(st.reps) + '</span>' +
              (st.tag ? '<span class="badge ' + (st.isPape ? 'badge-gold' : '') + '" style="font-size:10.5px;padding:1px 6px">' + TOS.esc(st.tag) + '</span>' : '') +
            '</div>' +
          '</div>' +
        '</label>' +
        '<button type="button" class="wu-rest-btn tabular" data-wu-rest="' + st.restSec + '" data-wu-exname="' + TOS.esc(ex.name) + '" title="Spustit pauzu">⏱ ' + TOS.esc(st.restLabel) + '</button>' +
      '</div>';
    }).join('');
  }

  function renderWarmupPanelHtml(ex, slot, mKey, lastTop, exTodaySets) {
    if (!window.TOSWarmup) return '';
    const category = window.TOSWarmup.resolveWarmupCategory(slot, ex);
    const isSys = window.TOSWarmup.isSystemWeightExercise(ex);
    const daily = window.TOSWarmup.loadDailyState();
    const cardKey = (slot ? slot.slotId + '__' : '') + (ex.id || mKey);
    const bw = TOS.toNum(TOS.state.settings.bodyWeightKg || TOS.state.settings.bodyweight || 96);

    // Živá cílová váha: 1) lokální vstup dnešní pracovní váhy, 2) dnešní 1. série, 3) poslední Top Set (latestByKey)
    let targetW = 0;
    if (daily.targetWeights && daily.targetWeights[cardKey] !== undefined && daily.targetWeights[cardKey] !== '') {
      targetW = Math.max(0, TOS.toNum(daily.targetWeights[cardKey]));
    } else if (exTodaySets && exTodaySets.length > 0) {
      targetW = Math.max(0, TOS.toNum(exTodaySets[0].weight));
    } else if (lastTop) {
      targetW = Math.max(0, TOS.toNum(lastTop.weight));
    }

    // U izometrie s vlastní vahou (bez přidané zátěže) nedává procentuální váhové zahřívání smysl
    if (TOS.isTimeExercise(ex, slot) && targetW <= 0) return '';

    const optD = !!(daily.optDEnabled && daily.optDEnabled[cardKey]);
    if (category === 'D' && !optD) {
      return '<div style="margin-top:8px">' +
        '<button type="button" class="btn btn-sm btn-ghost" data-wu-opt-d="' + TOS.esc(cardKey) + '">+ Volitelná 1 zahřívací série (Kat. D)</button>' +
      '</div>';
    }

    const sets = window.TOSWarmup.generateWarmupSets({
      category: category,
      targetWeight: targetW,
      isSystemWeight: isSys,
      bodyWeightKg: bw,
      exerciseName: ex.name,
      step: 2.5,
      includePapeB: !!(daily.papeBEnabled && daily.papeBEnabled[cardKey]),
      includeOptD: optD
    });

    const checks = (daily.phaseBChecks && daily.phaseBChecks[cardKey]) || {};
    const doneCnt = sets.filter(function (s) { return !!checks[s.key]; }).length;
    const allDone = sets.length > 0 && doneCnt === sets.length;
    const isOpen = !!(daily.phaseBOpen && daily.phaseBOpen[cardKey]);

    let html = '<div class="wu-panel" data-wu-panel="' + TOS.esc(cardKey) + '" data-wu-cat="' + TOS.esc(category) + '" data-wu-sys="' + (isSys ? '1' : '0') + '" data-wu-exid="' + TOS.esc(ex.id) + '">' +
      '<button type="button" class="wu-head-btn" data-wu-toggle="' + TOS.esc(cardKey) + '">' +
        '<span class="row-wrap" style="gap:6px">' +
          '<span>Zahřívací série</span>' +
          '<span class="badge" style="font-size:10.5px;padding:1px 6px">Kat. ' + TOS.esc(category) + '</span>' +
          (isSys ? '<span class="badge badge-purple" data-wu-sw-badge="' + TOS.esc(cardKey) + '" style="font-size:10.5px;padding:1px 6px">SW ' + Math.round(bw + targetW) + ' kg</span>' : '') +
          (allDone
            ? '<span class="badge badge-green" style="font-size:10.5px;padding:1px 6px">✓</span>'
            : '<span class="small muted tabular">' + doneCnt + '/' + sets.length + '</span>') +
        '</span>' +
        '<span class="small muted">' + (isOpen ? '▴' : '▾') + '</span>' +
      '</button>';

    if (isOpen) {
      html += '<div class="wu-body">' +
        '<div class="wu-controls">' +
          '<label class="row small muted" style="gap:6px">' +
            '<span>' + (isSys ? 'Přídavná váha (kg):' : 'Pracovní váha (kg):') + '</span>' +
            '<input type="number" step="2.5" min="0" class="wu-weight-input tabular" data-wu-weight="' + TOS.esc(cardKey) + '" value="' + (targetW > 0 ? targetW : '') + '" placeholder="%">' +
          '</label>' +
          (category === 'B'
            ? '<button type="button" class="chip ' + (daily.papeBEnabled && daily.papeBEnabled[cardKey] ? 'active-gold' : '') + '" style="padding:3px 9px;font-size:11.5px" data-wu-pape-b="' + TOS.esc(cardKey) + '">' + (daily.papeBEnabled && daily.papeBEnabled[cardKey] ? '✓ ' : '+ ') + 'PAPE 90%</button>'
            : '') +
          (category === 'D'
            ? '<button type="button" class="btn btn-sm btn-ghost" style="min-height:26px;padding:2px 8px;font-size:11px" data-wu-opt-d="' + TOS.esc(cardKey) + '">Skrýt</button>'
            : '') +
        '</div>' +
        '<div data-wu-rows="' + TOS.esc(cardKey) + '">' +
          renderWarmupRowsHtml(cardKey, ex, category, targetW, isSys, daily) +
        '</div>' +
      '</div>';
    }
    html += '</div>';
    return html;
  }

  /* ==================== RENDER SILOVÝCH FÁZÍ (F1, F3, F6) ==================== */

  function renderExerciseCardHtml(ex, opts) {
    const o = opts || {};
    const slot = o.slot || null;
    const variantsCount = o.variantsCount || 0;
    const supersetInfo = o.supersetInfo || null;
    const nextSlot = o.nextSlot || null;
    const phaseCode = o.phaseCode || '';
    const today = TOS.todayISO();
    const activeGym = TOS.getActiveGym();
    const gymName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || (activeGym ? activeGym.name : ''));
    const mKey = TOS.computeMachineKey(ex.resistanceType, gymName, ex.name);
    const exTodaySets = o.todaySets || [];
    // Série patřící výhradně aktuálně zvolené variantě cviku (ochrana proti kontaminaci při přepnutí varianty)
    const exSpecificTodaySets = exTodaySets.filter(function (l) {
      return !l.exerciseId || l.exerciseId === ex.id;
    });
    const lastTop = TOS.getLastSetForMachine(mKey, 'Top Set', today);
    const lastBack = TOS.getLastSetForMachine(mKey, 'Back-off Set', today);
    const bestPR = TOS.getBestPRForMachine(mKey);
    const isTime = TOS.isTimeExercise(ex, slot);
    const cardKey = (slot ? slot.slotId + '__' : '') + (ex.id || mKey);
    const plateau = TOS.detectExercisePlateau(mKey);

    const targetSets = slot && TOS.toNum(slot.targetSets) > 0
      ? Math.max(1, Math.round(TOS.toNum(slot.targetSets)))
      : TOS.parseTargetSetsCount(ex.targetSetsReps);
    const doneSets = exTodaySets.length;
    const exDoneSets = exSpecificTodaySets.length;
    const cardStateCls = doneSets >= targetSets ? 'done' : (doneSets > 0 ? 'partial' : '');
    const ssCls = supersetInfo ? (supersetInfo.role === 'A1' ? ' superset-a1' : ' superset-a2') : '';
    const nextUpCls = (slot && local.nextUpSlotId === slot.slotId) ? ' superset-next' : '';
    const slotAttr = slot ? (' data-slot-id="' + TOS.esc(slot.slotId) + '"') : '';

    const dpTarget = exDoneSets === 0 ? TOS.computeDoubleProgressionTarget(slot, ex, lastTop, TOS.state.ui.readiness) : null;
    const showInline = !isTime && (doneSets < targetSets || !!local.expandedInlineExIds[cardKey]);

    const gymBadgeHtml =
      '<span class="badge ' + (ex.resistanceType === 'Volna_Vaha' ? 'badge-purple' : 'badge-blue') + '">' +
        (ex.resistanceType === 'Volna_Vaha' ? 'Volná váha' : TOS.esc(ex.gymName || 'Stroj')) +
      '</span>';

    let ssBtnHtml = '';
    if (slot && phaseCode) {
      if (supersetInfo && supersetInfo.role === 'A1') {
        ssBtnHtml = '<button type="button" class="ss-link-btn active" data-ss-toggle="1" data-ss-phase="' + TOS.esc(phaseCode) + '" data-ss-a="' + TOS.esc(slot.slotId) + '" data-ss-b="' + TOS.esc(supersetInfo.partnerSlotId) + '" data-ss-paired="1" title="Zrušit supersérii" aria-label="Zrušit supersérii">⛓</button>';
      } else if (!supersetInfo && nextSlot && !o.nextSlotPaired) {
        ssBtnHtml = '<button type="button" class="ss-link-btn" data-ss-toggle="1" data-ss-phase="' + TOS.esc(phaseCode) + '" data-ss-a="' + TOS.esc(slot.slotId) + '" data-ss-b="' + TOS.esc(nextSlot.slotId) + '" data-ss-paired="0" title="Spárovat jako supersérii s dalším slotem" aria-label="Spárovat jako supersérii">⛓</button>';
      }
    }

    let html = '<div class="ex-card ' + cardStateCls + ssCls + nextUpCls + '">';

    if (slot) {
      const presc = (slot.targetSets ? (slot.targetSets + ' × ') : '') + (slot.targetReps || '');
      html +=
        '<div class="slot-head">' +
          '<div class="row-wrap" style="flex:1">' +
            (supersetInfo ? '<span class="badge badge-ss">' + TOS.esc(supersetInfo.label) + '</span>' : '') +
            (nextUpCls ? '<span class="badge badge-gold">Na řadě →</span>' : '') +
            '<span class="slot-title">' + TOS.esc(slot.slotName || slot.slotId) + '</span>' +
            (presc.trim() ? '<span class="badge">' + TOS.esc(presc.trim()) + '</span>' : '') +
            (slot.targetRir ? '<span class="badge">' + TOS.esc(slot.targetRir) + '</span>' : '') +
            gymBadgeHtml +
            (doneSets > 0
              ? '<span class="badge ' + (doneSets >= targetSets ? 'badge-green' : 'badge-blue') + '">' + doneSets + '/' + targetSets + (doneSets >= targetSets ? ' ✓' : '') + '</span>'
              : '') +
          '</div>' +
          ssBtnHtml +
        '</div>';
    }

    html +=
      '<div class="row-between" style="align-items:center;gap:8px">' +
        '<div style="flex:1;min-width:0">' +
          (!slot ? (
            '<div class="row-wrap" style="margin-bottom:4px">' +
              (ex.pattern ? '<span class="badge">' + TOS.esc(ex.pattern) + '</span>' : '') +
              gymBadgeHtml +
              (ex.targetSetsReps ? '<span class="badge">' + TOS.esc(ex.targetSetsReps) + '</span>' : '') +
              (ex.targetRir ? '<span class="badge">' + TOS.esc(ex.targetRir) + '</span>' : '') +
              (doneSets > 0
                ? '<span class="badge ' + (doneSets >= targetSets ? 'badge-green' : 'badge-blue') + '">' + doneSets + '/' + targetSets + (doneSets >= targetSets ? ' ✓' : '') + '</span>'
                : '') +
            '</div>'
          ) : '') +
          '<div class="row-wrap" style="gap:6px">' +
            '<span style="font-weight:700;font-size:15.5px">' + TOS.esc(ex.name) + '</span>' +
            (plateau && plateau.isPlateau ? '<span class="badge badge-plateau" title="3 tréninky bez posunu — zvaž přepnutí varianty ⇄ nebo deload">Plateau 3×</span>' : '') +
            (slot
              ? '<button type="button" class="btn-swap-variant" data-swap-slot="' + TOS.esc(slot.slotId) + '" aria-label="Přepnout variantu cviku" title="Přepnout variantu cviku">' + (variantsCount > 1 ? ('⇄ ' + variantsCount) : '⇄') + '</button>'
              : '') +
            (o.isExtra && doneSets === 0
              ? '<button type="button" class="btn-swap-variant" data-remove-extra="' + TOS.esc(ex.id) + '" aria-label="Odebrat přidaný cvik" title="Odebrat přidaný cvik">✕</button>'
              : '') +
          '</div>' +
        '</div>' +
        (!showInline ? (
          '<div class="row" style="flex:0 0 auto">' +
            (!isTime && doneSets >= targetSets
              ? '<button type="button" class="btn btn-sm btn-ghost" data-expand-inline="' + TOS.esc(cardKey) + '">+ Série</button>'
              : (dpTarget
                ? '<button type="button" class="btn btn-sm btn-ghost" data-log-ex="' + TOS.esc(ex.id) + '"' + slotAttr + ' aria-label="Zapsat vlastní sérii" title="Zapsat vlastní sérii" style="min-width:34px;padding:4px 10px;font-size:16px;font-weight:800">+</button>'
                : '<button type="button" class="btn btn-sm btn-primary" data-log-ex="' + TOS.esc(ex.id) + '"' + slotAttr + '>+ Série</button>')) +
          '</div>'
        ) : '') +
      '</div>';

    // Inline 1řádkový rychlý zápis (pro neizometrické cviky) nebo klasický Double Progression banner (pro izometrii)
    if (showInline) {
      const hasTopToday = exSpecificTodaySets.some(function (x) { return x.setType === 'Top Set'; });
      const lastTopToday = exSpecificTodaySets.filter(function (x) { return x.setType === 'Top Set'; }).slice(-1)[0] || null;
      const lastBoToday = exSpecificTodaySets.filter(function (x) { return x.setType === 'Back-off Set'; }).slice(-1)[0] || null;
      let liveRampWeight = null;
      if (window.TOSWarmup) {
        const dailyWu = window.TOSWarmup.loadDailyState();
        if (dailyWu.targetWeights && dailyWu.targetWeights[cardKey] !== undefined && dailyWu.targetWeights[cardKey] !== '') {
          liveRampWeight = Math.max(0, TOS.toNum(dailyWu.targetWeights[cardKey]));
        }
      }
      const bw = Math.max(0, TOS.toNum(TOS.state.settings.bodyWeightKg || TOS.state.settings.bodyweight || 96));
      const isBwNamed = TOS.isWeightedBodyweightName(ex.name, ex.resistanceType);
      const isDumbbellOrKb = /(jednoruč|jednoruc|dumbbell|\bdb\b|kettlebell|\bkb\b|ez\s*osa|unilat)/i.test(String(ex.name || ''));
      const showInlinePlates = !isBwNamed && !isDumbbellOrKb && ex.resistanceType === 'Volna_Vaha';

      const baseTopW = (liveRampWeight !== null)
        ? liveRampWeight
        : (dpTarget ? dpTarget.weight : (lastTop ? lastTop.weight : 0));
      const baseTopR = dpTarget ? dpTarget.reps : (lastTop ? lastTop.reps : 8);
      const baseBoW = lastBoToday
        ? lastBoToday.weight
        : ((lastTopToday && lastTopToday.weight > 0)
          ? TOS.computeBackoffWeight(lastTopToday.weight, isBwNamed, bw)
          : (lastTopToday && lastTopToday.weight === 0 ? 0 : (lastBack ? lastBack.weight : 0)));
      const baseBoR = lastBoToday
        ? lastBoToday.reps
        : (lastTopToday
          ? (lastTopToday.weight > 0 ? Math.max(1, Math.round(TOS.toNum(lastTopToday.reps) || 8) + 2) : Math.max(1, Math.round(TOS.toNum(lastTopToday.reps) || 8)))
          : (lastBack ? lastBack.reps : 10));

      let ilType = 'Top Set';
      let ilBadgeLbl = 'Top';
      let ilBadgeCls = 'badge-gold';
      let ilW = baseTopW;
      let ilR = baseTopR;
      let ilRir = dpTarget ? String(dpTarget.rir) : (lastTop && lastTop.rir !== '' ? String(lastTop.rir) : '1');

      if (hasTopToday) {
        ilType = 'Back-off Set';
        ilBadgeLbl = 'BO';
        ilBadgeCls = 'badge-blue';
        ilW = baseBoW;
        ilR = baseBoR;
        ilRir = '1';
      }

      if (dpTarget) {
        html += '<button type="button" class="il-dp-hint small tabular" data-il-apply-dp="1" data-il-card="' + TOS.esc(cardKey) + '" data-dp-w="' + dpTarget.weight + '" data-dp-r="' + dpTarget.reps + '" data-dp-rir="' + TOS.esc(dpTarget.rir) + '" title="Klepnutím vyplníš doporučený cíl">🎯 Cíl: <strong>' + TOS.esc(dpTarget.label) + '</strong></button>';
      }

      const wValAttr = ilW > 0 ? String(ilW) : '';
      html +=
        '<div class="inline-logger" data-il-card="' + TOS.esc(cardKey) + '" data-il-ex="' + TOS.esc(ex.id) + '" data-il-slot="' + TOS.esc(slot ? slot.slotId : '') + '" data-il-type="' + TOS.esc(ilType) + '" data-top-w="' + baseTopW + '" data-top-r="' + baseTopR + '" data-bo-w="' + baseBoW + '" data-bo-r="' + baseBoR + '" data-show-plates="' + (showInlinePlates ? '1' : '0') + '">' +
          '<button type="button" class="badge ' + ilBadgeCls + ' il-type-badge" data-il-toggle-type="1" title="Přepnout Top / Back-off">' + ilBadgeLbl + '</button>' +
          '<input type="number" inputmode="decimal" step="0.5" min="0" class="il-input il-w tabular" value="' + wValAttr + '" aria-label="Váha (kg)" placeholder="BW">' +
          '<span class="il-x">×</span>' +
          '<input type="number" inputmode="numeric" step="1" min="1" class="il-input il-r tabular" value="' + ilR + '" aria-label="Opakování" placeholder="op.">' +
          '<select class="il-rir tabular" aria-label="RIR">' +
            ['0', '1', '2', '3'].map(function (v) {
              return '<option value="' + v + '"' + (String(ilRir) === v ? ' selected' : '') + '>RIR ' + v + '</option>';
            }).join('') +
          '</select>' +
          '<button type="button" class="btn btn-sm btn-green il-ok" data-il-save="1" title="Zapsat sérii" aria-label="Zapsat sérii">✓</button>' +
          '<button type="button" class="btn btn-sm btn-ghost il-more" data-il-more="1" title="Plný modál (poznámka, kotouče)" aria-label="Plný modál">⋯</button>' +
        '</div>';

      if (showInlinePlates) {
        let platesTxt = '';
        if (ilW > 20) {
          const pl = TOS.calcBarbellPlates(ilW, 20);
          platesTxt = '🏋️ Na stranu (20 kg osa): ' + (pl.plates.map(function (it) { return it.count + '×' + it.weight; }).join(' + ') || '—') +
            (pl.remainder > 0 ? (' (+' + pl.remainder + ' kg)') : '');
        }
        html += '<div class="il-plates-hint tabular" data-il-plates="' + TOS.esc(cardKey) + '"' + (platesTxt ? '' : ' style="display:none"') + '>' + TOS.esc(platesTxt) + '</div>';
      }
    } else if (dpTarget) {
      html +=
        '<div class="row" style="gap:6px;margin-top:8px">' +
          '<button type="button" class="dp-target-btn tabular" style="flex:1;margin-top:0" data-dp-ex="' + TOS.esc(ex.id) + '"' + slotAttr +
            ' data-dp-w="' + dpTarget.weight + '" data-dp-r="' + dpTarget.reps + '" data-dp-rir="' + TOS.esc(dpTarget.rir) + '">' +
            '<span>🎯 Cíl: <strong>' + TOS.esc(dpTarget.label) + '</strong></span>' +
          '</button>' +
          '<button type="button" class="btn btn-sm btn-green" style="flex:0 0 auto;min-width:38px;padding:6px 12px" data-dp-quick="' + TOS.esc(ex.id) + '"' + slotAttr +
            ' data-dp-w="' + dpTarget.weight + '" data-dp-r="' + dpTarget.reps + '" data-dp-rir="' + TOS.esc(dpTarget.rir) + '" title="1-tap zapsat cílový Top Set" aria-label="1-tap zapsat cílový Top Set">✓</button>' +
        '</div>';
    }

    if (ex.machineSetup) {
      html += '<div class="setup-box"><strong>Nastavení:</strong> ' + TOS.esc(ex.machineSetup) + '</div>';
    }

    html += '<div class="ghost-line">';
    if (lastTop) {
      html += '<span>Minule Top: <strong class="tabular">' + TOS.esc(lastTop.perfText) + '</strong> (' + TOS.formatDateShortCZ(lastTop.date) + ')</span>';
    } else {
      html += '<span>Zatím bez záznamu z minulých dnů</span>';
    }
    if (bestPR) {
      const prTxt = bestPR.isTime
        ? ((bestPR.weight > 0 ? ('+' + bestPR.weight + ' kg × ') : '') + bestPR.reps + ' s')
        : (bestPR.isBW ? (bestPR.reps + ' op.') : (bestPR.e1rm + ' kg 1RM'));
      html += '<span style="color:var(--gold)">PR: ' + prTxt + '</span>';
    }
    html += '</div>';

    if ((slot && slot.note) || ex.biomechanics || ex.safetyProtocol) {
      html +=
        '<details style="margin-top:7px"><summary>Biomechanika & protokol</summary>' +
        '<div class="small muted" style="margin-top:5px">' +
          (slot && slot.note ? '<div style="margin-bottom:4px;color:var(--text)"><strong>Poznámka slotu:</strong> ' + TOS.esc(slot.note) + '</div>' : '') +
          (ex.biomechanics ? '<div>' + TOS.esc(ex.biomechanics) + '</div>' : '') +
          (ex.safetyProtocol ? '<div style="margin-top:4px;color:var(--gold)">Bezpečnost: ' + TOS.esc(ex.safetyProtocol) + '</div>' : '') +
        '</div></details>';
    }

    // Fáze B: Dynamický kalkulátor zahřívacích sérií (lokálně, nezapisuje se do Sheetu)
    html += renderWarmupPanelHtml(ex, slot, mKey, lastTop, exSpecificTodaySets);

    // PAPE diagnostika: pokud u Kat. A/B byla 2. pracovní série silnější než 1. při stejné/vyšší váze
    if (window.TOSWarmup) {
      const wuCat = window.TOSWarmup.resolveWarmupCategory(slot, ex);
      if (window.TOSWarmup.shouldShowPapeDiagnostic(wuCat, exSpecificTodaySets)) {
        html += '<div class="pape-diag-box">⚡ 2. série byla silnější než 1. — příště zvaž těžší PAPE jedničku nebo delší pauzu (2–3 min) před Top Setem.</div>';
      }
    }

    if (exTodaySets.length > 0) {
      const cardIsTime = TOS.isTimeExercise(ex, slot) || exTodaySets.some(function (x) { return x.isTime; });
      html +=
        '<div class="sets-table">' +
          '<div class="sets-head">' +
            '<span>Typ</span><span>Kg</span><span>' + (cardIsTime ? 'Čas' : 'Opak.') + '</span><span style="text-align:right">RIR</span>' +
          '</div>';
      exTodaySets.forEach(function (s) {
        const isTop = s.setType === 'Top Set';
        const sTime = !!(s.isTime || cardIsTime);
        const setExId = s.exerciseId || ex.id;
        const diffEx = slot && s.exerciseId && s.exerciseId !== ex.id;

        const kgTxt = s.weight <= 0 ? 'BW' : ((s.usesBW || sTime) ? ('+' + s.weight) : String(s.weight));
        const wArrow = s.weightUp
          ? ('<span class="prog-arrow prog-weight" title="Minule ' + (s.prevWeight !== null ? (s.prevWeight + ' kg') : '—') + '">↑ +' + s.deltaWeight + '</span>')
          : '';
        const rArrow = s.repsUp
          ? ('<span class="prog-arrow prog-reps" title="Minule ' + (s.prevReps !== null ? (s.prevReps + (sTime ? ' s' : ' op.')) : '—') + '">↑ +' + s.deltaReps + (sTime ? ' s' : '') + '</span>')
          : '';
        const rirRaw = s.rir !== undefined && s.rir !== '' ? String(s.rir).trim() : '';
        const rirNum = rirRaw !== '' ? parseInt(rirRaw, 10) : NaN;
        const rirCls = isNaN(rirNum) ? '' : (rirNum <= 0 ? 'rir-0' : (rirNum === 1 ? 'rir-1' : (rirNum === 2 ? 'rir-2' : 'rir-3')));
        const rirHtml = rirRaw !== ''
          ? ('<span class="rir-pill ' + rirCls + '">RIR ' + TOS.esc(rirRaw) + '</span>')
          : '<span class="small muted">—</span>';

        const hasMeta = s.isPR || (!sTime && s.e1rm > 0) || diffEx || (s.setupNote && s.setupNote !== ex.machineSetup);

        html +=
          '<div class="sets-item ' + (isTop ? 'top-set' : 'backoff-set') + (s.isProgress ? ' is-progress' : '') + '">' +
            '<div class="sets-row" data-edit-set="' + TOS.esc(s.id) + '" data-edit-ex="' + TOS.esc(setExId) + '" title="Klepni pro úpravu série">' +
              '<div class="sets-cell"><span class="badge ' + (isTop ? 'badge-gold' : 'badge-blue') + '" style="font-size:10.5px;padding:2px 6px">' + (isTop ? 'Top' : 'Back-off') + '</span></div>' +
              '<div class="sets-cell tabular"><strong>' + TOS.esc(kgTxt) + '</strong>' + wArrow + '</div>' +
              '<div class="sets-cell tabular"><strong>' + s.reps + (sTime ? ' s' : '') + '</strong>' + rArrow + '</div>' +
              '<div class="sets-cell" style="justify-content:flex-end;gap:4px">' + rirHtml + '<span class="small muted" style="font-size:11px;opacity:0.65">✎</span></div>' +
            '</div>' +
            (hasMeta ? (
              '<div class="sets-meta" style="cursor:pointer" data-edit-set="' + TOS.esc(s.id) + '" data-edit-ex="' + TOS.esc(setExId) + '">' +
                '<div class="row-wrap" style="gap:5px">' +
                  (s.isPR ? '<span class="badge badge-gold">Nové PR</span>' : '') +
                  (!sTime && s.e1rm > 0 ? '<span class="small muted tabular">1RM: ' + s.e1rm + ' kg • ' + s.tonnage + ' kg</span>' : '') +
                  (diffEx ? '<span class="small muted">Cvik: ' + TOS.esc(s.exerciseName) + '</span>' : '') +
                '</div>' +
                (s.setupNote && s.setupNote !== ex.machineSetup ? '<div class="small muted" style="width:100%">📝 ' + TOS.esc(s.setupNote) + '</div>' : '') +
              '</div>'
            ) : '') +
          '</div>';
      });
      html += '</div>';
    }

    html += '</div>';
    return html;
  }

  function renderStrengthPhase(idx, phaseCode, splitKey) {
    const today = TOS.todayISO();
    const readiness = TOS.state.ui.readiness;
    const activeGym = TOS.getActiveGym();
    const enrichedLogs = TOS.getEnrichedLogs();
    const todayAllLogs = enrichedLogs.filter(function (l) { return l.date === today; });
    // Filtrovat dnešní záznamy jen pro aktuálně zobrazený split (aby se F1 nepletlo do F3/F6)
    const todayLogs = todayAllLogs.filter(function (l) { return !l.split || l.split === splitKey; });
    const otherSplitCount = todayAllLogs.length - todayLogs.length;

    const planSlots = TOS.getPlanSlotsForPhase(phaseCode);
    const useSlots = planSlots.length > 0;

    let html = '';

    // Autoregulace & bezpečnostní tipy pro VŠECHNY silové fáze
    if (readiness === 'high') {
      html += '<div class="setup-box" style="margin-bottom:10px;border-left-color:var(--red)"><strong>Autoregulace (Únava):</strong> Zvaž redukci objemu — odjeď pouze <strong>Top Sety (vynech Back-off)</strong> a drž <strong>RIR +1 až 2</strong>.' +
        (phaseCode === 'F6' ? ' U RDL uber 5–10 % nebo nahraď 45° Back Extension.' : '') + '</div>';
    } else if (readiness === 'mild') {
      html += '<div class="setup-box" style="margin-bottom:10px;border-left-color:var(--gold)"><strong>Autoregulace (Mírná únava):</strong> Hlídáš kvalitu techniky a RIR 1–2 u vícekloubových cviků.' +
        (phaseCode === 'F6' ? ' Při únavě zadního řetězce po F4/F5 uber 5 % u RDL.' : '') + '</div>';
    }

    // Průběh tréninku je sloučen přímo do horní lišty fáze (phase-header-bar)
    if (todayLogs.length === 0 && otherSplitCount > 0) {
      html += '<div class="small muted" style="margin-bottom:8px">Dnes máš zapsáno ' + otherSplitCount + ' sérií v jiném splitu (zobrazují se v příslušné fázi).</div>';
    }

    // Fáze A: Obecná příprava dne (RAMP, 6–8 min)
    html += renderPhaseACardHtml(phaseCode);

    if (useSlots) {
      // ===== REŽIM TRÉNINKOVÝCH SLOTŮ (Plan_Sloty) =====
      html += '<div class="section-label">Tréninkové sloty (' + planSlots.length + ') • Řazeno podle pořadí</div>';
      const claimedLogIds = new Set();
      const supersetMap = TOS.getSupersetMapForPhase(phaseCode, planSlots);

      planSlots.forEach(function (slot, slotIdx) {
        const activeExId = TOS.getActiveExerciseIdForSlot(slot);
        const variants = TOS.getSlotVariants(slot);
        const ex = TOS.getCatalogById(activeExId) || variants[0] || {
          id: activeExId || slot.defaultExerciseId || slot.slotId,
          name: slot.slotName || slot.slotId,
          resistanceType: 'Stroj/Kladka',
          muscle: ''
        };
        const variantIds = new Set(variants.map(function (v) { return v.id; }));
        if (ex.id) variantIds.add(ex.id);

        const slotTodaySets = todayLogs.filter(function (l) {
          if (claimedLogIds.has(l.id)) return false;
          if (l.slotId) {
            if (l.slotId === slot.slotId) {
              claimedLogIds.add(l.id);
              return true;
            }
            return false;
          }
          if (l.exerciseId && variantIds.has(l.exerciseId)) {
            claimedLogIds.add(l.id);
            return true;
          }
          return false;
        });

        const nextSlot = planSlots[slotIdx + 1] || null;
        html += renderExerciseCardHtml(ex, {
          slot: slot,
          variantsCount: variants.length,
          todaySets: slotTodaySets,
          supersetInfo: supersetMap[slot.slotId] || null,
          nextSlot: nextSlot,
          nextSlotPaired: !!(nextSlot && supersetMap[nextSlot.slotId]),
          phaseCode: phaseCode
        });
      });

      // Ad-hoc přidané cviky mimo sloty + dnešní série mimo sloty
      const extraCards = [];
      const extras = (TOS.state.ui.extraExercisesByPhase && TOS.state.ui.extraExercisesByPhase[phaseCode]) || [];
      extras.forEach(function (exId) {
        if (!extraCards.some(function (e) { return e.id === exId; })) {
          const c = TOS.getCatalogById(exId);
          if (c) extraCards.push(c);
        }
      });
      todayLogs.forEach(function (l) {
        if (claimedLogIds.has(l.id)) return;
        if (l.exerciseId && !extraCards.some(function (e) { return e.id === l.exerciseId; })) {
          const c = TOS.getCatalogById(l.exerciseId);
          if (c) extraCards.push(c);
        }
      });

      if (extraCards.length > 0) {
        html += '<div class="section-label">Další přidané cviky (' + extraCards.length + ')</div>';
        extraCards.forEach(function (ex) {
          const gymName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || (activeGym ? activeGym.name : ''));
          const mKey = TOS.computeMachineKey(ex.resistanceType, gymName, ex.name);
          const exSets = todayLogs.filter(function (l) {
            return !claimedLogIds.has(l.id) && (l.exerciseId === ex.id || l.machineKey === mKey);
          });
          html += renderExerciseCardHtml(ex, { todaySets: exSets, isExtra: true });
        });
      }
    } else {
      // ===== PŮVODNÍ FALLBACK (pokud Plan_Sloty není v API/cache) =====
      let exercises = TOS.getExercisesForSplit(splitKey);
      const extras = (TOS.state.ui.extraExercisesByPhase && TOS.state.ui.extraExercisesByPhase[phaseCode]) || [];
      extras.forEach(function (exId) {
        if (!exercises.some(function (e) { return e.id === exId; })) {
          const c = TOS.getCatalogById(exId);
          if (c) exercises.push(c);
        }
      });
      todayLogs.forEach(function (l) {
        if (l.exerciseId && !exercises.some(function (e) { return e.id === l.exerciseId; })) {
          const c = TOS.getCatalogById(l.exerciseId);
          if (c) exercises.push(c);
        }
      });

      if (exercises.length === 0) {
        html +=
          '<div class="card">' +
            '<p class="muted small" style="margin:0">V katalogu zatím nejsou cviky pro split <strong>' + TOS.esc(splitKey) + '</strong>' +
            (activeGym ? (' ve fitku <strong>' + TOS.esc(activeGym.name) + '</strong>') : '') + '. Zkus kliknout na ikonu synchronizace vpravo nahoře nebo přepni posilovnu.</p>' +
          '</div>';
      } else {
        html += '<div class="section-label">Cviky (' + exercises.length + ') • Řazeno podle priority CNS</div>';
        exercises.forEach(function (ex) {
          const gymName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || (activeGym ? activeGym.name : ''));
          const mKey = TOS.computeMachineKey(ex.resistanceType, gymName, ex.name);
          const exTodaySets = todayLogs.filter(function (l) { return l.exerciseId === ex.id || l.machineKey === mKey; });
          html += renderExerciseCardHtml(ex, { todaySets: exTodaySets });
        });
      }
    }

    html += '<button type="button" id="btn-add-extra-ex" class="btn btn-ghost btn-block" style="margin-bottom:10px">+ Přidat další cvik / alternativu do dneška</button>';

    if (todayLogs.length > 0) {
      html += '<button type="button" id="btn-finish-workout" class="btn btn-green btn-block" style="margin-bottom:12px">✓ Dokončit trénink (' + phaseCode + ')</button>';
    }

    const planList = (TOS.state.data.planStrength && TOS.state.data.planStrength[phaseCode]) || [];
    if (planList.length > 0) {
      html +=
        '<div class="card">' +
          '<details><summary>Referenční šablona z listu ' + phaseCode + ' (' + planList.length + ' vzorů)</summary>' +
          '<div style="margin-top:8px">' +
            planList.map(function (p) {
              return '<div style="padding:7px 0;border-bottom:1px solid var(--border)">' +
                '<div class="small muted">' + TOS.esc(p.pattern) + ' • ' + TOS.esc(p.sets) + '×' + TOS.esc(p.reps) + ' (' + TOS.esc(p.intensity) + ')</div>' +
                '<div style="font-weight:600">' + TOS.esc(p.name) + '</div>' +
                (p.note ? '<div class="small muted" style="margin-top:2px">' + TOS.esc(p.note) + '</div>' : '') +
              '</div>';
            }).join('') +
          '</div></details>' +
        '</div>';
    }

    return html;
  }

  /* ==================== RENDER VYTRVALOSTNÍCH A KOMPENZAČNÍCH FÁZÍ ==================== */

  function renderTodayPhaseActivities(phaseCode, typeHint) {
    const today = TOS.todayISO();
    const list = (TOS.state.data.activityLogs || []).filter(function (a) {
      if (a.date !== today) return false;
      if (String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
      if (TOS.isExtraActivity(a)) return false;
      return a.phase === phaseCode || (typeHint && String(a.type || '').toLowerCase() === typeHint.toLowerCase());
    });
    if (!list.length) return '';
    return '<div style="margin-top:10px;border-top:1px solid var(--border);padding-top:8px">' +
      '<div class="small muted" style="font-weight:700;margin-bottom:4px">Dnes zapsáno (' + list.length + ') — klikni pro úpravu:</div>' +
      list.map(function (a) {
        return '<div class="set-row" style="cursor:pointer;border-left:3px solid var(--green);flex-direction:column;align-items:stretch;gap:5px" data-edit-act="' + TOS.esc(a.id) + '">' +
          '<div class="row-between"><strong>' + TOS.esc(a.detail || a.type) + '</strong><span class="small muted">✎</span></div>' +
          '<div class="row-wrap">' + TOS.renderActivityMetricPills(a) + '</div>' +
          (a.note ? '<div class="small muted">' + TOS.esc(a.note) + '</div>' : '') +
        '</div>';
      }).join('') +
    '</div>';
  }

  function renderUnassignedActivitiesForPhase(phaseCode, targetType) {
    const today = TOS.todayISO();
    const extras = (TOS.state.data.activityLogs || []).filter(function (a) {
      if (!a.date || String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
      if (!TOS.isExtraActivity(a)) return false;
      const d = TOS.daysBetween(a.date, today);
      return d !== null && d >= 0 && d <= 2;
    }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });

    if (!extras.length) return '';
    return '<div style="margin-top:10px;border-top:1px dashed var(--border);padding-top:8px">' +
      '<div class="small muted" style="font-weight:700;margin-bottom:5px">Nezařazené aktivity z posledních 2 dnů (Extra) — 1 klikem přiřaď:</div>' +
      extras.map(function (a) {
        const when = a.date === today ? 'Dnes' : TOS.formatDateShortCZ(a.date);
        return '<div class="set-row" style="border-left:3px solid var(--border);flex-direction:column;align-items:stretch;gap:6px">' +
          '<div class="row-between" style="gap:8px">' +
            '<div><span class="small muted tabular">' + TOS.esc(when) + '</span> <strong>' + TOS.esc(a.detail || a.type || 'Aktivita') + '</strong></div>' +
            '<button type="button" class="btn btn-sm btn-primary" data-assign-extra="' + TOS.esc(a.id) + '" data-assign-phase="' + TOS.esc(phaseCode) + '" data-assign-type="' + TOS.esc(targetType) + '">Přiřadit jako ' + TOS.esc(phaseCode) + '</button>' +
          '</div>' +
          '<div class="row-wrap">' + TOS.renderActivityMetricPills(a) + '</div>' +
        '</div>';
      }).join('') +
    '</div>';
  }

  function hasTodayPhaseActivity(phaseCode, typeHint) {
    const today = TOS.todayISO();
    return (TOS.state.data.activityLogs || []).some(function (a) {
      if (a.date !== today) return false;
      if (String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
      if (TOS.isExtraActivity(a)) return false;
      return a.phase === phaseCode || (typeHint && String(a.type || '').toLowerCase() === typeHint.toLowerCase());
    });
  }

  function renderF2Phase() {
    const ftp = TOS.state.settings.ftp;
    const vt1 = TOS.state.settings.vt1;
    const rd = TOS.state.ui.readiness;
    const adj = rd === 'high' ? -10 : (rd === 'mild' ? -5 : 0);
    const w = function (pct) { return Math.round((ftp * pct) / 100) + adj; };
    const is90 = local.f2Dur === 90;
    const doneToday = hasTodayPhaseActivity('F2', 'Z2');

    return (
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:10px">' +
          '<div class="row-wrap"><h3 class="card-title">F2 — Kolo Zóna 2</h3>' + (doneToday ? '<span class="badge badge-green">Dnes splněno ✓</span>' : '') + '</div>' +
          '<div class="row">' +
            '<button type="button" class="btn btn-sm ' + (!is90 ? 'btn-primary' : '') + '" data-f2-dur="80">80 min</button>' +
            '<button type="button" class="btn btn-sm ' + (is90 ? 'btn-primary' : '') + '" data-f2-dur="90">90 min</button>' +
          '</div>' +
        '</div>' +
        '<div class="row-wrap" style="margin-bottom:10px">' +
          '<span class="badge badge-blue">FTP: ' + ftp + ' W' + (TOS.toNum(TOS.state.settings.bodyWeightKg || TOS.state.settings.bodyweight) > 0 ? (' (' + (ftp / TOS.toNum(TOS.state.settings.bodyWeightKg || TOS.state.settings.bodyweight)).toFixed(2) + ' W/kg)') : '') + '</span>' +
          '<span class="badge badge-green">Strop VT1: ≤ ' + vt1 + ' t/m</span>' +
          (adj < 0 ? '<span class="badge badge-gold">Autoregulace: ' + adj + ' W</span>' : '') +
        '</div>' +
        '<div class="set-row"><span>1. Rozjetí (3 min)</span><strong class="tabular">52 % • ' + Math.round(ftp * 0.52) + ' W</strong></div>' +
        '<div class="set-row top-set"><span>2. Blok A (' + (is90 ? 35 : 30) + ' min, 85–95 RPM)</span><strong class="tabular">63 % • ' + w(63) + ' W</strong></div>' +
        '<div class="set-row top-set"><span>3. Blok B (' + (is90 ? 30 : 25) + ' min, 85–95 RPM)</span><strong class="tabular">61 % • ' + w(61) + ' W</strong></div>' +
        '<div class="set-row backoff-set"><span>4. Blok C (20 min, 85–95 RPM)</span><strong class="tabular">59 % • ' + w(59) + ' W</strong></div>' +
        '<div class="set-row"><span>5. Vyjetí (2 min)</span><strong class="tabular">45 % • ' + Math.round(ftp * 0.45) + ' W</strong></div>' +
        '<div class="setup-box" style="margin-top:10px">' +
          '<strong>Běh alternativa:</strong> ' +
          (rd === 'full'
            ? 'Nohy čerstvé — povoleno 45–50 min v měkkém terénu, 170–180 kroků/min, tep do 142 t/m.'
            : 'Zaznamenána únava — dnes raději trenažér/kolo bez dopadů.') +
        '</div>' +
        '<button type="button" id="btn-log-endurance" class="btn ' + (doneToday ? 'btn-ghost' : 'btn-green') + ' btn-block" style="margin-top:12px">' +
          (doneToday ? '+ Zapsat další F2 aktivitu (W / HR)' : 'Zapsat splněnou F2 (délka, W, HR)') +
        '</button>' +
        renderTodayPhaseActivities('F2', 'Z2') +
        renderUnassignedActivitiesForPhase('F2', 'Z2') +
      '</div>'
    );
  }

  function renderF4Phase() {
    const ftp = TOS.state.settings.ftp;
    const map = TOS.state.settings.map;
    const rd = TOS.state.ui.readiness;
    const protos = buildF4Protocols(ftp, map, {
      warmup: local.f4Warmup,
      cooldown: local.f4Cooldown,
      reduced: local.f4ReducedBlocks
    });
    const active = protos[local.f4Variant] || protos['4A'];
    const doneToday = hasTodayPhaseActivity('F4', 'VO2max');

    let warnHtml = '';
    if (rd === 'high') {
      warnHtml =
        '<div class="setup-box" style="margin-bottom:10px;border-left-color:var(--red)">' +
          '<strong>Pozor — vysoká únava před VO2max!</strong> Intervaly na 100 % MAP při únavě CNS snižují adaptaci a prodlužují regeneraci před F6. ' +
          '<div class="row-wrap" style="margin-top:6px">' +
            '<button type="button" id="btn-f4-to-z2" class="btn btn-sm btn-gold">Přepnout na F2 (Zóna 2)</button>' +
            '<button type="button" id="btn-f4-reduce" class="btn btn-sm ' + (local.f4ReducedBlocks ? 'btn-primary' : '') + '">' + (local.f4ReducedBlocks ? 'Zkráceno (−1 blok) ✓' : 'Zkrátit o 1 blok') + '</button>' +
          '</div>' +
        '</div>';
    } else if (rd === 'mild') {
      warnHtml =
        '<div class="setup-box" style="margin-bottom:10px;border-left-color:var(--gold)">' +
          '<strong>Mírná únava (F4):</strong> Pokud po prvním bloku nedržíš cílové watty, zkrať jednotku o 1 blok nebo zvol plynulejší 4B/4D.' +
        '</div>';
    }

    return (
      warnHtml +
      '<div id="iv-timer-box"></div>' +
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:8px">' +
          '<h3 class="card-title">F4 — VO2max Intervaly</h3>' +
          (doneToday ? '<span class="badge badge-green">Dnes splněno ✓</span>' : '') +
        '</div>' +
        '<div class="scroll-strip">' +
          Object.keys(protos).map(function (k) {
            return '<button type="button" class="chip ' + (k === local.f4Variant ? 'active' : '') + '" data-f4-var="' + k + '">' + protos[k].code + ' • ' + protos[k].title + '</button>';
          }).join('') +
        '</div>' +
        '<div class="row-wrap" style="margin-bottom:8px">' +
          '<button type="button" class="chip ' + (local.f4Warmup ? 'active-gold' : '') + '" id="f4-tog-wu">' + (local.f4Warmup ? '✓ ' : '') + 'Rozjetí 10 min</button>' +
          '<button type="button" class="chip ' + (local.f4Cooldown ? 'active-gold' : '') + '" id="f4-tog-cd">' + (local.f4Cooldown ? '✓ ' : '') + 'Vyjetí 5 min</button>' +
          '<button type="button" class="chip ' + (local.f4ReducedBlocks ? 'active-gold' : '') + '" id="f4-tog-red">' + (local.f4ReducedBlocks ? '✓ ' : '') + '−1 blok</button>' +
        '</div>' +
        '<div class="setup-box" style="margin-top:4px;margin-bottom:10px">' +
          '<div class="row-between"><strong>' + TOS.esc(active.title) + '</strong><span class="small muted tabular">~' + active.defaultDuration + ' min</span></div>' +
          '<div class="tabular" style="margin-top:3px">' + TOS.esc(active.summary) + '</div>' +
          '<div class="small muted" style="margin-top:3px">' + TOS.esc(active.targetText) + '</div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<button type="button" id="btn-start-f4" class="btn btn-primary">Spustit hlasový časovač</button>' +
          '<button type="button" id="btn-log-endurance" class="btn ' + (doneToday ? 'btn-ghost' : 'btn-green') + '">' + (doneToday ? '+ Zapsat další' : 'Zapsat F4 (W/HR)') + '</button>' +
        '</div>' +
        renderTodayPhaseActivities('F4', 'VO2max') +
        renderUnassignedActivitiesForPhase('F4', 'VO2max') +
      '</div>'
    );
  }

  function renderF5Phase() {
    const ftp = TOS.state.settings.ftp;
    const vt1 = TOS.state.settings.vt1;
    const rd = TOS.state.ui.readiness;
    const is60 = local.f5Dur === 60;
    const adj = rd === 'high' ? -10 : 0;
    const w = function (pct) { return Math.round((ftp * pct) / 100) + adj; };
    const doneToday = hasTodayPhaseActivity('F5', 'Flush');
    const hrLow = Math.max(95, vt1 - 15);
    const hrHigh = Math.max(hrLow + 5, vt1 - 4);

    return (
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:10px">' +
          '<div class="row-wrap"><h3 class="card-title">F5 — Active Flush (Z1/Z2)</h3>' + (doneToday ? '<span class="badge badge-green">Dnes splněno ✓</span>' : '') + '</div>' +
          '<div class="row">' +
            '<button type="button" class="btn btn-sm ' + (!is60 ? 'btn-primary' : '') + '" data-f5-dur="50">50 min</button>' +
            '<button type="button" class="btn btn-sm ' + (is60 ? 'btn-primary' : '') + '" data-f5-dur="60">60 min</button>' +
          '</div>' +
        '</div>' +
        '<div class="row-wrap" style="margin-bottom:10px">' +
          '<span class="badge badge-green">Cílový tep: ' + hrLow + '–' + hrHigh + ' t/m (≤ ' + vt1 + ')</span>' +
          '<span class="badge">Kadence 85–95 RPM</span>' +
          (rd === 'high' ? '<span class="badge badge-gold">Únava: čistá Z1 (−10 W)</span>' : '') +
        '</div>' +
        '<div class="set-row"><span>1. Rozjetí (3 min)</span><strong class="tabular">50 % • ' + w(50) + ' W</strong></div>' +
        '<div class="set-row backoff-set"><span>2. Blok A (' + (is60 ? 30 : 25) + ' min)</span><strong class="tabular">60 % • ' + w(60) + ' W</strong></div>' +
        '<div class="set-row backoff-set"><span>3. Blok B (' + (is60 ? 25 : 20) + ' min)</span><strong class="tabular">57 % • ' + w(57) + ' W</strong></div>' +
        '<div class="set-row"><span>4. Vyjetí (2 min)</span><strong class="tabular">42 % • ' + w(42) + ' W</strong></div>' +
        '<button type="button" id="btn-log-endurance" class="btn ' + (doneToday ? 'btn-ghost' : 'btn-green') + ' btn-block" style="margin-top:12px">' +
          (doneToday ? '+ Zapsat další F5 aktivitu' : 'Zapsat splněnou F5 (délka, W, HR)') +
        '</button>' +
        renderTodayPhaseActivities('F5', 'Flush') +
        renderUnassignedActivitiesForPhase('F5', 'Flush') +
      '</div>'
    );
  }

  function renderF7Phase() {
    const doneToday = hasTodayPhaseActivity('F7', 'Kompenzace');
    return (
      '<div id="iv-timer-box"></div>' +
      '<div class="card">' +
        '<div class="row-between" style="margin-bottom:6px">' +
          '<h3 class="card-title">F7 — 15min dekompresní protokol</h3>' +
          (doneToday ? '<span class="badge badge-green">Dnes splněno ✓</span>' : '') +
        '</div>' +
        '<p class="small muted" style="margin-top:0">Kompenzace páteře a kyčlí po excentrickém RDL z F6. Spusť vedený časovač s českým hlasem.</p>' +
        '<div style="margin-bottom:12px">' +
          F7_PROTOCOL.map(function (st, i) {
            return '<div class="set-row"><span>' + (i + 1) + '. ' + TOS.esc(st.name) + '</span><span class="small muted tabular">' + formatMMSS(st.sec) + '</span></div>';
          }).join('') +
        '</div>' +
        '<div class="grid-2">' +
          '<button type="button" id="btn-start-f7" class="btn btn-primary">Spustit 15min protokol</button>' +
          '<button type="button" id="btn-log-endurance" class="btn ' + (doneToday ? 'btn-ghost' : 'btn-green') + '">' + (doneToday ? '+ Zapsat znovu' : 'Zapsat splněnou F7') + '</button>' +
        '</div>' +
        renderTodayPhaseActivities('F7', 'Kompenzace') +
        renderUnassignedActivitiesForPhase('F7', 'Kompenzace') +
      '</div>'
    );
  }

  function openWorkoutSummaryModal(opts) {
    const o = opts || {};
    const mode = o.mode === 'history' ? 'history' : 'finish';
    const targetDate = o.date || TOS.todayISO();
    const enriched = TOS.getEnrichedLogs();
    const sessionLogs = enriched.filter(function (l) {
      if (l.date !== targetDate) return false;
      if (mode === 'finish' && o.splitKey) {
        return !l.split || l.split === o.splitKey;
      }
      return true;
    });

    const uniqueDaySplits = Array.from(new Set(sessionLogs.map(function (l) { return l.split; }).filter(Boolean)));
    const firstSplit = o.splitKey || uniqueDaySplits[0] || '';
    const firstGym = (sessionLogs.find(function (l) { return !!l.gymName; }) || {}).gymName || '';
    const firstReadiness = (sessionLogs.find(function (l) { return !!l.readiness; }) || {}).readiness || '';
    const rdMap = {
      full: { lbl: 'Připravenost: Plná', cls: 'badge-green' },
      mild: { lbl: 'Připravenost: Mírná únava', cls: 'badge-gold' },
      high: { lbl: 'Připravenost: Únava', cls: 'badge-red' }
    };
    const rdMeta = rdMap[String(firstReadiness).toLowerCase()] || null;

    const sessionTon = sessionLogs.reduce(function (a, b) { return a + (b.tonnage || 0); }, 0);
    const splitTon = (mode === 'history' && uniqueDaySplits.length > 1 && firstSplit)
      ? sessionLogs.filter(function (l) { return l.split === firstSplit; }).reduce(function (a, b) { return a + (b.tonnage || 0); }, 0)
      : sessionTon;
    const sessionExCount = new Set(sessionLogs.map(function (l) { return l.exerciseId || l.machineKey; })).size;
    const sessionPRs = new Set(sessionLogs.filter(function (l) { return l.isPR; }).map(function (l) { return l.machineKey; })).size;

    // Porovnání tonáže oproti minulému tréninku stejného splitu
    const prevSplitDates = firstSplit
      ? Array.from(new Set(enriched.filter(function (l) {
          return l.date < targetDate && l.split === firstSplit;
        }).map(function (l) { return l.date; }))).sort()
      : [];
    const prevSplitDate = prevSplitDates.length ? prevSplitDates[prevSplitDates.length - 1] : '';
    let prevTon = 0;
    if (prevSplitDate) {
      prevTon = enriched.filter(function (l) { return l.date === prevSplitDate && l.split === firstSplit; })
        .reduce(function (a, b) { return a + (b.tonnage || 0); }, 0);
    }
    const diffPct = prevTon > 0 ? Math.round(((splitTon - prevTon) / prevTon) * 1000) / 10 : null;

    // Posuny v tomto tréninku (unikátní cviky s weightUp nebo repsUp)
    const shiftsByEx = {};
    sessionLogs.forEach(function (l) {
      if (!l.weightUp && !l.repsUp) return;
      const k = l.machineKey || l.exerciseName;
      const cur = shiftsByEx[k];
      if (!cur || (l.setType === 'Top Set' && cur.setType !== 'Top Set') || (l.weightUp && !cur.weightUp)) {
        shiftsByEx[k] = l;
      }
    });
    const shiftItems = Object.values(shiftsByEx);
    const shiftsHtml = shiftItems.length
      ? ('<div style="margin-bottom:14px">' +
          '<div class="small muted" style="font-weight:700;margin-bottom:6px">Posuny v tomto tréninku (' + shiftItems.length + ')</div>' +
          shiftItems.map(function (s) {
            const badges = [];
            if (s.weightUp) {
              const dStr = String(s.deltaWeight).replace('.', ',');
              const pStr = String(s.prevWeight).replace('.', ',');
              const wStr = String(s.weight).replace('.', ',');
              badges.push('<span class="prog-arrow prog-weight">↑ +' + dStr + ' kg (' + pStr + ' → ' + wStr + ' kg)</span>');
            }
            if (s.repsUp) {
              const unit = s.isTime ? ' s' : ' op.';
              badges.push('<span class="prog-arrow prog-reps">↑ +' + s.deltaReps + unit + ' (' + s.prevReps + ' → ' + s.reps + unit + ')</span>');
            }
            return '<div class="set-row" style="flex-direction:column;align-items:stretch;gap:4px">' +
              '<div class="row-between"><strong>' + TOS.esc(s.exerciseName) + '</strong><span class="small muted">' + TOS.esc(s.setType) + '</span></div>' +
              '<div class="row-wrap tabular">' + badges.join('') + '</div>' +
            '</div>';
          }).join('') +
        '</div>')
      : '<div class="setup-box" style="margin-top:0;margin-bottom:14px"><span class="small muted">' +
          (mode === 'history'
            ? 'V tomto tréninku udržena výkonnost na úrovni předchozího záznamu bez váhového či opakovacího posunu.'
            : 'Dnes udržena výkonnost na úrovni minulého tréninku bez váhového či opakovacího posunu.') +
        '</span></div>';

    // Přehled odcvičených cviků a sérií (s jednotkami kg×op. vs. s, mikro-šipkami a PR dne vs. All-time PR)
    const exGroups = [];
    const exGroupMap = {};
    sessionLogs.forEach(function (l) {
      const gk = l.exerciseId || l.machineKey || l.exerciseName;
      if (!exGroupMap[gk]) {
        exGroupMap[gk] = { name: l.exerciseName || gk, muscle: l.muscle || '', sets: [] };
        exGroups.push(exGroupMap[gk]);
      }
      exGroupMap[gk].sets.push(l);
    });

    const exercisesListHtml = exGroups.length
      ? ('<div style="margin-bottom:14px">' +
          '<div class="small muted" style="font-weight:700;margin-bottom:6px">Odcvičené cviky (' + exGroups.length + ')</div>' +
          exGroups.map(function (grp) {
            return '<div class="set-row" style="flex-direction:column;align-items:stretch;gap:4px">' +
              '<div class="row-between">' +
                '<strong>' + TOS.esc(grp.name) + '</strong>' +
                (grp.muscle ? '<span class="small muted">' + TOS.esc(grp.muscle) + '</span>' : '') +
              '</div>' +
              grp.sets.map(function (s) {
                const isTop = s.setType === 'Top Set';
                const unit = s.isTime ? ' s' : ' op.';
                const wArr = s.weightUp ? ('<span class="prog-arrow prog-weight">↑ +' + String(s.deltaWeight).replace('.', ',') + ' kg</span>') : '';
                const rArr = s.repsUp ? ('<span class="prog-arrow prog-reps">↑ +' + s.deltaReps + unit + '</span>') : '';
                let prBadge = '';
                if (mode === 'history') {
                  if (s.isPR && s.isAllTimeBest) prBadge = '<span class="badge badge-gold" title="PR dne & absolutní rekord">★ PR dne</span>';
                  else if (s.isPR) prBadge = '<span class="badge badge-gold" title="Chronologické PR dosažené v tento den">PR dne</span>';
                  else if (s.isAllTimeBest) prBadge = '<span class="badge" style="border-color:var(--gold);color:var(--gold)" title="Dosavadní absolutní rekord">★ Rekord</span>';
                } else if (s.isPR) {
                  prBadge = '<span class="badge badge-gold">PR</span>';
                }
                return '<div class="row-between small tabular" style="padding:2px 0;gap:6px">' +
                  '<div class="row-wrap" style="gap:5px">' +
                    '<span class="badge ' + (isTop ? 'badge-gold' : 'badge-blue') + '" style="font-size:10px;padding:1px 5px">' + (isTop ? 'Top' : 'Back-off') + '</span>' +
                    '<span>' + TOS.esc(s.perfText) + '</span>' +
                    wArr + rArr + prBadge +
                  '</div>' +
                  (!s.isTime && s.e1rm > 0 ? '<span class="muted">1RM ' + s.e1rm + '</span>' : '') +
                '</div>';
              }).join('') +
            '</div>';
          }).join('') +
        '</div>')
      : '<div class="setup-box" style="margin-top:0;margin-bottom:14px"><span class="small muted">Pro tento den nejsou zapsány žádné silové série.</span></div>';

    // Anatomická mapa zatížení svalů pro tento trénink
    const summaryHeat = (window.TOSBodyMap && sessionLogs.length > 0)
      ? window.TOSBodyMap.computeMuscleHeat(sessionLogs, { includeEndurance: false })
      : null;
    const summaryBodyMapHtml = summaryHeat
      ? ('<div style="margin-bottom:14px">' +
          '<div class="small muted" style="font-weight:700;margin-bottom:4px">Zatížené svaly v tomto tréninku</div>' +
          window.TOSBodyMap.renderBodyMapHtml(summaryHeat, {
            scaleMode: 'session',
            detailId: 'bm-summary-detail',
            compact: true
          }) +
        '</div>')
      : '';

    // Meta štítky v režimu history
    const metaBadgesHtml = mode === 'history'
      ? ('<div class="row-wrap" style="margin-bottom:10px">' +
          (uniqueDaySplits.length
            ? uniqueDaySplits.map(function (sp) { return '<span class="badge badge-blue">' + TOS.esc(sp) + '</span>'; }).join('')
            : (firstSplit ? '<span class="badge badge-blue">' + TOS.esc(firstSplit) + '</span>' : '')) +
          (firstGym ? '<span class="badge">' + TOS.esc(firstGym) + '</span>' : '') +
          (rdMeta ? '<span class="badge ' + rdMeta.cls + '">' + TOS.esc(rdMeta.lbl) + '</span>' : '') +
        '</div>')
      : '';

    // Spodní akce podle režimu
    let actionsHtml = '';
    let nextIdx = 0;
    let nextPhase = null;
    let prevHistDate = '';
    let nextHistDate = '';

    if (mode === 'finish') {
      const schedule = TOS.state.data.schedule || [];
      const curPhaseIdx = typeof o.phaseIdx === 'number' ? o.phaseIdx : (TOS.state.ui.currentPhaseIdx || 0);
      nextIdx = (curPhaseIdx + 1) % (schedule.length || 7);
      nextPhase = schedule[nextIdx];
      actionsHtml =
        '<button type="button" id="btn-finish-next" class="btn btn-green btn-block" style="margin-bottom:8px">Přepnout na ' + TOS.esc(nextPhase ? nextPhase.phase : ('F' + (nextIdx + 1))) + ' & synchronizovat</button>' +
        '<button type="button" id="btn-sum-close" class="btn btn-ghost btn-block">Zavřít bez přepnutí fáze</button>';
    } else {
      const allDates = Array.from(new Set(enriched.map(function (l) { return l.date; }).filter(Boolean))).sort();
      const pos = allDates.indexOf(targetDate);
      prevHistDate = pos > 0 ? allDates[pos - 1] : '';
      nextHistDate = (pos >= 0 && pos < allDates.length - 1) ? allDates[pos + 1] : '';
      actionsHtml =
        '<div class="grid-2" style="margin-bottom:8px">' +
          '<button type="button" id="btn-sum-prev" class="btn btn-sm"' + (!prevHistDate ? ' disabled' : '') + '>← Předchozí' + (prevHistDate ? (' (' + TOS.formatDateShortCZ(prevHistDate) + ')') : '') + '</button>' +
          '<button type="button" id="btn-sum-next" class="btn btn-sm"' + (!nextHistDate ? ' disabled' : '') + '>Další' + (nextHistDate ? (' (' + TOS.formatDateShortCZ(nextHistDate) + ')') : '') + ' →</button>' +
        '</div>' +
        '<button type="button" id="btn-sum-close" class="btn btn-ghost btn-block">Zavřít</button>';
    }

    const sessionDurMin = TOS.getSessionDurationMin(targetDate, mode === 'finish');

    const html =
      metaBadgesHtml +
      '<div class="grid-3" style="margin-bottom:12px">' +
        '<div class="stat-box"><div class="stat-val">' + sessionLogs.length + '</div><div class="stat-lbl">Sérií</div></div>' +
        '<div class="stat-box"><div class="stat-val">' + sessionExCount + '</div><div class="stat-lbl">Cviků</div></div>' +
        '<div class="stat-box"><div class="stat-val" style="color:var(--gold)">' + sessionPRs + '</div><div class="stat-lbl">' + (mode === 'history' ? 'PR dne' : 'Nových PR') + '</div></div>' +
      '</div>' +
      '<div class="setup-box" style="margin-top:0;margin-bottom:12px">' +
        '<div><strong>Celková tonáž:</strong> <span class="tabular">' + Math.round(sessionTon).toLocaleString('cs-CZ') + ' kg</span>' +
          (sessionDurMin > 0 ? (' • <span class="tabular" style="color:var(--accent);font-weight:700">⏱ ' + sessionDurMin + ' min</span>') : '') +
        '</div>' +
        (diffPct !== null
          ? '<div style="margin-top:3px">Oproti minulému ' + TOS.esc(firstSplit) + ' (' + TOS.formatDateShortCZ(prevSplitDate) + '): ' +
            '<strong style="color:' + (diffPct >= 0 ? 'var(--green)' : 'var(--gold)') + '">' + (diffPct >= 0 ? '+' : '') + diffPct + ' %</strong>' +
            ((mode === 'history' && uniqueDaySplits.length > 1) ? ' <span class="small muted">(jen ' + TOS.esc(firstSplit) + ')</span>' : '') +
            '</div>'
          : '<div class="small muted" style="margin-top:3px">První kompletní záznam tohoto splitu pro budoucí srovnání.</div>') +
      '</div>' +
      shiftsHtml +
      exercisesListHtml +
      summaryBodyMapHtml +
      actionsHtml;

    const modalTitle = mode === 'history'
      ? ('Souhrn tréninku — ' + TOS.formatDateCZ(targetDate))
      : ('Souhrn tréninku — ' + (o.phaseCode || firstSplit || TOS.formatDateCZ(targetDate)));

    TOS.openModal(modalTitle, html, function (bodyEl) {
      if (summaryHeat && window.TOSBodyMap) {
        window.TOSBodyMap.bindBodyMapInteractions(bodyEl, summaryHeat, 'bm-summary-detail');
      }
      if (mode === 'finish') {
        const finBtn = bodyEl.querySelector('#btn-finish-next');
        if (finBtn) {
          finBtn.addEventListener('click', function () {
            TOS.state.ui.currentPhaseIdx = nextIdx;
            TOS.save();
            TOS.closeModal();
            TOS.renderActiveTab();
            TOS.toast('Přepnuto na ' + (nextPhase ? nextPhase.phase : ('F' + (nextIdx + 1))));
            if (navigator.onLine && TOS.state.settings.apiUrl && TOS.state.settings.apiToken) {
              TOS.syncAll(true).then(function (res) {
                if (res && !res.ok && !res.offline && !res.busy) {
                  TOS.toast('Přepnuto, ale synchronizace selhala: ' + (res.error || 'zkus Sync'), 3500);
                }
              });
            }
          });
        }
        const closeFinBtn = bodyEl.querySelector('#btn-sum-close');
        if (closeFinBtn) {
          closeFinBtn.addEventListener('click', function () { TOS.closeModal(); });
        }
      } else {
        const prevBtn = bodyEl.querySelector('#btn-sum-prev');
        const nextBtn = bodyEl.querySelector('#btn-sum-next');
        const closeBtn = bodyEl.querySelector('#btn-sum-close');
        if (prevBtn && prevHistDate) {
          prevBtn.addEventListener('click', function () {
            openWorkoutSummaryModal({ date: prevHistDate, mode: 'history' });
            const sh = document.querySelector('.modal-sheet');
            if (sh) sh.scrollTop = 0;
          });
        }
        if (nextBtn && nextHistDate) {
          nextBtn.addEventListener('click', function () {
            openWorkoutSummaryModal({ date: nextHistDate, mode: 'history' });
            const sh = document.querySelector('.modal-sheet');
            if (sh) sh.scrollTop = 0;
          });
        }
        if (closeBtn) {
          closeBtn.addEventListener('click', function () { TOS.closeModal(); });
        }
      }
    });
  }

  function openFinishWorkoutModal(phaseCode, splitKey, idx) {
    openWorkoutSummaryModal({
      date: TOS.todayISO(),
      mode: 'finish',
      phaseCode: phaseCode,
      splitKey: splitKey,
      phaseIdx: idx
    });
  }

  function renderCnsReadinessCardHtml() {
    const w = TOS.state.data.latestWellness;
    const rd = TOS.state.ui.readiness || 'full';
    const isManual = !!TOS.state.ui.readinessManualOverride;
    const isCollapsed = !!TOS.state.ui.cnsCardCollapsed;
    const todayIso = TOS.todayISO();
    const hasIcuCreds = !!(TOS.state.settings.apiUrl && TOS.state.settings.apiToken);
    const wHrvDate = w ? (w.hrvDate || w.date || '') : '';
    const wHrvAge = wHrvDate ? TOS.daysBetween(wHrvDate, todayIso) : null;
    const canAutoFromW = !!(w && w.cnsStatus && (wHrvAge === null || (wHrvAge >= 0 && wHrvAge <= 2)));

    const rdButtonsHtml =
      '<div class="row-between" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">' +
        '<span class="small muted" style="font-weight:600">Připravenost' + (isManual ? ' (ruční)' : (w ? ' (auto)' : '')) + ':</span>' +
        '<div class="row" style="gap:5px">' +
          '<button type="button" class="btn btn-sm ' + (rd === 'full' ? 'btn-green' : '') + '" data-rd="full">Plná</button>' +
          '<button type="button" class="btn btn-sm ' + (rd === 'mild' ? 'btn-gold' : '') + '" data-rd="mild">Mírná</button>' +
          '<button type="button" class="btn btn-sm ' + (rd === 'high' ? 'btn-danger' : '') + '" data-rd="high">Únava</button>' +
          (isManual && canAutoFromW ? '<button type="button" class="btn btn-sm btn-ghost" id="btn-rd-auto" title="Vrátit automaticky z Intervals.icu">Auto</button>' : '') +
        '</div>' +
      '</div>';

    const rdLabel = rd === 'full' ? 'Plná' : (rd === 'mild' ? 'Mírná' : 'Únava');
    const manualMetaMap = {
      full: { status: 'green', color: 'var(--green)', badgeCls: 'badge-green', label: 'Ruční: Plná připravenost', guidance: 'Ruční přepis: Plná připravenost — standardní HIT objem i intenzita.' },
      mild: { status: 'amber', color: 'var(--gold)', badgeCls: 'badge-gold', label: 'Ruční: Mírná únava', guidance: 'Ruční přepis: Mírná únava — hlídej RIR 1–2 a kvalitu techniky.' },
      high: { status: 'red', color: 'var(--red)', badgeCls: 'badge-red', label: 'Ruční: Únava', guidance: 'Ruční přepis: Zvýšená únava — zvaž vynechat Back-off série a držet RIR 2.' }
    };
    const big3PillHtml = typeof TOS.renderBig3StatusPillHtml === 'function' ? TOS.renderBig3StatusPillHtml() : '';

    if (!w) {
      const mInfo = isManual ? manualMetaMap[rd] : null;
      const dotCol = mInfo ? mInfo.color : 'var(--text-muted)';
      const pillCls = mInfo ? (' status-pill-cns cns-' + mInfo.status) : '';
      const cnsPill =
        '<div class="status-pill' + pillCls + '" style="' + (hasIcuCreds ? 'padding:2px 6px 2px 10px;justify-content:space-between' : '') + '">' +
          '<button type="button" class="status-pill-link" id="btn-cns-toggle" aria-label="Rozbalit připravenost">' +
            '<span class="cns-dot" style="background:' + dotCol + '"></span>' +
            '<span>CNS • ' + rdLabel + (isCollapsed ? ' ▾' : ' ▴') + '</span>' +
          '</button>' +
          (hasIcuCreds ? '<button type="button" class="status-pill-sync" id="btn-cns-quick-intervals" title="Stáhnout data z Intervals.icu">↻</button>' : '') +
        '</div>';
      const stripHtml = '<div class="status-strip">' + cnsPill + big3PillHtml + '</div>';
      if (isCollapsed) return stripHtml;
      return stripHtml +
        '<div class="card cns-card" style="padding:10px 12px">' +
          '<div class="row-between" style="gap:8px">' +
            '<div class="small muted"><strong>CNS & Readiness (Intervals.icu):</strong> zatím bez dat</div>' +
            (hasIcuCreds
              ? '<button type="button" class="btn btn-sm btn-ghost" id="btn-cns-card-sync">↻ Načíst Intervals</button>'
              : '<button type="button" class="btn btn-sm btn-ghost" id="btn-cns-open-sync">Nastavit Sync</button>') +
          '</div>' +
          rdButtonsHtml +
        '</div>';
    }

    const baseMeta = TOS.getCnsMeta(w.cnsStatus);
    const meta = isManual && manualMetaMap[rd] ? manualMetaMap[rd] : baseMeta;
    const hrvVal = TOS.toNum(w.hrv);
    const deltaPct = w.hrvDeltaPct !== null && w.hrvDeltaPct !== undefined && w.hrvDeltaPct !== ''
      ? Math.round(TOS.toNum(w.hrvDeltaPct))
      : null;
    const deltaHtml = deltaPct !== null
      ? (' <span style="font-size:12px;color:' + (deltaPct >= 0 ? 'var(--green)' : (deltaPct <= -8 ? 'var(--red)' : 'var(--gold)')) + '">(' + (deltaPct >= 0 ? '+' : '') + deltaPct + ' %)</span>')
      : '';
    const rhrVal = TOS.toNum(w.rhr);
    const sleepH = TOS.toNum(w.sleepHours);
    const sleepSc = TOS.toNum(w.sleepScore);
    const tsbVal = w.tsb !== null && w.tsb !== undefined && w.tsb !== '' ? Math.round(TOS.toNum(w.tsb)) : null;
    const ctlVal = TOS.toNum(w.ctl);
    const atlVal = TOS.toNum(w.atl);
    const tsbColor = tsbVal === null ? 'var(--text)' : (tsbVal >= 0 ? 'var(--green)' : (tsbVal < -20 ? 'var(--red)' : 'var(--gold)'));

    const lastSyncMs = TOS.state.ui.lastSyncAt ? Date.parse(TOS.state.ui.lastSyncAt) : 0;
    const isStaleIntervals = !!(hasIcuCreds &&
      ((w.date && w.date < todayIso) || hrvVal <= 0 || (lastSyncMs && (Date.now() - lastSyncMs) > 6 * 3600000)));

    const cnsPillHtml =
      '<div class="status-pill status-pill-cns cns-' + meta.status + '">' +
        '<button type="button" class="status-pill-link" id="btn-cns-toggle" aria-label="Rozbalit CNS a připravenost">' +
          '<span class="cns-dot" style="background:' + meta.color + '"></span>' +
          '<span class="tabular"><strong>CNS</strong>' + (hrvVal > 0 ? (' ' + Math.round(hrvVal) + ' ms') : '') + ' • ' + rdLabel + (isCollapsed ? ' ▾' : ' ▴') + '</span>' +
        '</button>' +
        (isStaleIntervals ? '<button type="button" class="status-pill-sync" id="btn-cns-quick-intervals" title="Stáhnout dnešní data z Intervals.icu">↻</button>' : '') +
      '</div>';

    const statusStripHtml = '<div class="status-strip">' + cnsPillHtml + big3PillHtml + '</div>';
    if (isCollapsed) return statusStripHtml;

    return statusStripHtml +
      '<div class="card cns-card cns-' + meta.status + '">' +
        '<div class="row-between" style="gap:6px;margin-bottom:4px">' +
          '<button type="button" class="phase-a-toggle" id="btn-cns-toggle-card" aria-label="Sbalit CNS a připravenost" style="flex:1">' +
            '<div class="row-wrap" style="gap:6px">' +
              '<span class="cns-dot" style="background:' + meta.color + '"></span>' +
              '<strong style="font-size:14px">CNS & Readiness</strong>' +
              '<span class="badge ' + meta.badgeCls + '">' + TOS.esc(meta.label) + '</span>' +
            '</div>' +
            '<span class="small muted tabular">' + TOS.formatDateShortCZ(w.date || w.hrvDate) + ' ▴</span>' +
          '</button>' +
          (hasIcuCreds ? '<button type="button" class="status-pill-sync" id="btn-cns-card-sync" title="Obnovit z Intervals.icu">↻</button>' : '') +
        '</div>' +
        '<div class="cns-metrics">' +
          '<div class="cns-tile">' +
            '<div class="cns-sub">HRV</div>' +
            '<div class="cns-val">' + (hrvVal > 0 ? (Math.round(hrvVal) + ' ms') : '—') + deltaHtml + '</div>' +
            (TOS.toNum(w.hrv7dAvg) > 0 ? '<div class="cns-sub tabular">7d Ø ' + Math.round(TOS.toNum(w.hrv7dAvg)) + ' ms</div>' : '') +
          '</div>' +
          '<div class="cns-tile">' +
            '<div class="cns-sub">RHR</div>' +
            '<div class="cns-val">' + (rhrVal > 0 ? (Math.round(rhrVal) + ' t/m') : '—') + '</div>' +
            (TOS.toNum(w.weight) > 0 ? '<div class="cns-sub tabular">' + TOS.round1(TOS.toNum(w.weight)) + ' kg</div>' : '') +
          '</div>' +
          '<div class="cns-tile">' +
            '<div class="cns-sub">Spánek</div>' +
            '<div class="cns-val">' + (sleepH > 0 ? (TOS.round1(sleepH) + ' h') : '—') + '</div>' +
            (sleepSc > 0 ? '<div class="cns-sub tabular">Skóre ' + Math.round(sleepSc) + '</div>' : '') +
          '</div>' +
          '<div class="cns-tile">' +
            '<div class="cns-sub">Forma (TSB)</div>' +
            '<div class="cns-val" style="color:' + tsbColor + '">' + (tsbVal !== null ? ((tsbVal > 0 ? '+' : '') + tsbVal) : '—') + '</div>' +
            ((ctlVal > 0 || atlVal > 0) ? '<div class="cns-sub tabular">CTL ' + Math.round(ctlVal) + ' • ATL ' + Math.round(atlVal) + '</div>' : '') +
          '</div>' +
        '</div>' +
        '<div class="cns-guidance cns-' + meta.status + '">' + TOS.esc(meta.guidance) + '</div>' +
        rdButtonsHtml +
      '</div>';
  }

  /* ==================== HLAVNÍ RENDER ZÁLOŽKY DNES ==================== */

  function renderWorkout(container) {
    // Uložit případné rozdělané hodnoty inline loggerů před přepisem DOMu (např. po RAMP kliku nebo background auto-syncu)
    container.querySelectorAll('.inline-logger[data-il-dirty="1"]').forEach(function (row) {
      const ck = row.dataset.ilCard;
      if (!ck) return;
      const wEl = row.querySelector('.il-w');
      const rEl = row.querySelector('.il-r');
      const rirEl = row.querySelector('.il-rir');
      local.drafts[ck] = {
        w: wEl ? wEl.value : '',
        r: rEl ? rEl.value : '',
        rir: rirEl ? rirEl.value : '1',
        type: row.dataset.ilType || 'Top Set'
      };
    });

    TOS.ensureTodayReadiness();
    const schedule = TOS.state.data.schedule;
    const idx = Math.max(0, Math.min(schedule.length - 1, TOS.state.ui.currentPhaseIdx || 0));
    const phase = schedule[idx] || schedule[0];
    const phaseCode = TOS.phaseIdxToCode(idx);
    const splitKey = TOS.phaseIdxToSplitKey(idx);
    const suggestion = TOS.getSuggestedNextPhase();

    let html = '';

    // Chytrý návrh dnešní fáze (pokud uživatel kouká na jinou, než která logicky následuje po posledním tréninku)
    if (suggestion && suggestion.nextPhaseIdx !== idx && suggestion.daysAgo !== null && suggestion.daysAgo <= 7) {
      const sugPhase = schedule[suggestion.nextPhaseIdx];
      if (sugPhase) {
        const whenTxt = suggestion.daysAgo === 0 ? 'dnes' : (suggestion.daysAgo === 1 ? 'včera' : ('před ' + suggestion.daysAgo + ' dny'));
        html +=
          '<div class="suggest-banner">' +
            '<span>Naposledy: <strong>' + TOS.esc(suggestion.lastLabel) + '</strong> (' + whenTxt + ') → na řadě <strong>F' + (suggestion.nextPhaseIdx + 1) + '</strong></span>' +
            '<button type="button" class="btn btn-sm btn-primary" id="btn-accept-sug">Přepnout</button>' +
          '</div>';
      }
    }

    // 1. Pás výběru fáze F1–F7 (s fajfkou splněných fází v tomto týdnu)
    const doneThisWeek = TOS.getCompletedPhasesThisWeek();
    html += '<div class="scroll-strip">';
    schedule.forEach(function (ph, i) {
      const code = 'F' + (i + 1);
      const isDoneWk = doneThisWeek.has(code);
      html += '<button type="button" class="chip ' + (i === idx ? 'active' : '') + (isDoneWk ? ' phase-done' : '') + '" data-phase-idx="' + i + '">' +
        code + ' • ' + TOS.esc(ph.unit) + (isDoneWk ? ' ✓' : '') +
      '</button>';
    });
    html += '</div>';

    // 2. Kompaktní sloučená hlavička fáze + průběh tréninku (u silových fází F1/F3/F6)
    let phaseProgHtml = '';
    if (splitKey) {
      const today = TOS.todayISO();
      const enrichedLogs = TOS.getEnrichedLogs();
      const todayLogs = enrichedLogs.filter(function (l) { return l.date === today && (!l.split || l.split === splitKey); });
      const planSlots = TOS.getPlanSlotsForPhase(phaseCode);
      const useSlots = planSlots.length > 0;
      const todayTonnage = todayLogs.reduce(function (acc, l) { return acc + (l.tonnage || 0); }, 0);
      const todayUniquePRs = new Set(todayLogs.filter(function (l) { return l.isPR; }).map(function (l) { return l.machineKey; })).size;
      const totalPlannedEx = useSlots ? planSlots.length : TOS.getExercisesForSplit(splitKey).length;
      const totalPlannedSets = useSlots
        ? planSlots.reduce(function (acc, sl) { return acc + (TOS.parseTargetSetsCount(sl.targetSets) || 2); }, 0)
        : (totalPlannedEx * 2);
      const setsByKey = {};
      todayLogs.forEach(function (l) {
        const k = l.slotId || l.exerciseId || l.machineKey;
        setsByKey[k] = (setsByKey[k] || 0) + 1;
      });
      const doneExCount = useSlots
        ? planSlots.filter(function (sl) {
            const t = TOS.parseTargetSetsCount(sl.targetSets) || 2;
            return (setsByKey[sl.slotId] || 0) >= t;
          }).length
        : Object.keys(setsByKey).length;
      const progPct = totalPlannedSets > 0 ? Math.min(100, Math.round((todayLogs.length / totalPlannedSets) * 100)) : 0;
      const liveDurMin = todayLogs.length > 0 ? TOS.getSessionDurationMin(today, true) : 0;

      if (totalPlannedEx > 0 || todayLogs.length > 0) {
        phaseProgHtml =
          '<div class="row-between small tabular" style="margin-top:6px;margin-bottom:4px">' +
            '<span class="muted">' + doneExCount + '/' + Math.max(doneExCount, totalPlannedEx) + ' hotovo • ' + todayLogs.length + (totalPlannedSets > 0 ? ('/' + totalPlannedSets) : '') + ' sér.' + (liveDurMin > 0 ? (' • ⏱ ' + liveDurMin + ' min') : '') + '</span>' +
            '<span style="color:var(--green);font-weight:700">' + Math.round(todayTonnage).toLocaleString('cs-CZ') + ' kg' + (todayUniquePRs > 0 ? (' • ' + todayUniquePRs + ' PR') : '') + '</span>' +
          '</div>' +
          '<div class="hbar-track" style="height:4px"><div class="hbar-fill" style="width:' + progPct + '%;background:' + (progPct >= 100 ? 'var(--green)' : 'var(--accent)') + '"></div></div>';
      }
    }

    html +=
      '<div class="phase-header-bar">' +
        '<div class="row-between" style="gap:8px">' +
          '<div class="row" style="gap:6px;min-width:0">' +
            '<h2 class="card-title" style="font-size:15.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + TOS.esc(phase.focus) + '</h2>' +
            (phase.context ? '<button type="button" id="btn-phase-ctx-toggle" class="phase-info-btn" title="Kontext fáze" aria-label="Kontext fáze">ⓘ</button>' : '') +
          '</div>' +
          '<button type="button" id="btn-next-phase" class="btn btn-sm btn-ghost" style="min-height:28px;padding:3px 9px;font-size:12px">Další →</button>' +
        '</div>' +
        (phase.context && local.phaseContextOpen ? '<p class="small muted" style="margin:6px 0 0">' + TOS.esc(phase.context) + '</p>' : '') +
        phaseProgHtml +
      '</div>';

    // 2b. Sjednocená 2čipová lišta stavu (CNS + McGill Big 3) + případně rozbalená karta CNS
    html += renderCnsReadinessCardHtml();

    // 3. Obsah podle typu fáze
    if (splitKey) {
      html += renderStrengthPhase(idx, phaseCode, splitKey);
    } else if (idx === 1) {
      html += renderF2Phase();
    } else if (idx === 3) {
      html += renderF4Phase();
    } else if (idx === 4) {
      html += renderF5Phase();
    } else {
      html += renderF7Phase();
    }

    // 4. Relevantní podněty ke zlepšení pro tuto fázi
    const ideas = (TOS.state.data.ideas || []).filter(function (it) {
      return (it.targetPhase || '').indexOf(phaseCode) !== -1 || (it.targetPhase || '').indexOf('Fáze ' + (idx + 1)) !== -1;
    });
    if (ideas.length > 0) {
      html +=
        '<div class="card">' +
          '<details><summary>Podněty ke zlepšení pro ' + phaseCode + ' (' + ideas.length + ')</summary>' +
          ideas.map(function (it) {
            return '<div style="padding:8px 0;border-bottom:1px solid var(--border)">' +
              '<div class="row-wrap"><span class="badge badge-gold">' + TOS.esc(it.priority) + '</span><strong>' + TOS.esc(it.area) + '</strong></div>' +
              '<div class="small" style="margin-top:4px">' + TOS.esc(it.recommendation) + '</div>' +
              (it.trigger ? '<div class="small muted" style="margin-top:2px">Spouštěč: ' + TOS.esc(it.trigger) + '</div>' : '') +
            '</div>';
          }).join('') +
          '</details>' +
        '</div>';
    }

    container.innerHTML = html;
    updateIntervalTimerUI();
    TOS.restTimer.syncExternalBar();

    // Odscrollovat aktivní čip fáze F1-F7 do viditelného středu lišty
    const activePhaseChip = container.querySelector('.scroll-strip .chip.active[data-phase-idx]');
    if (activePhaseChip && activePhaseChip.scrollIntoView) {
      try { activePhaseChip.scrollIntoView({ behavior: 'instant', inline: 'center', block: 'nearest' }); } catch (e) {}
    }

    function updateInlinePlatesHint(row) {
      if (!row || row.dataset.showPlates !== '1') return;
      const ck = row.dataset.ilCard;
      const platesEl = ck ? container.querySelector('[data-il-plates="' + ck.replace(/"/g, '\\"') + '"]') : null;
      if (!platesEl) return;
      const wIn = row.querySelector('.il-w');
      const w = wIn ? Math.max(0, TOS.toNum(wIn.value)) : 0;
      if (w > 20) {
        const pl = TOS.calcBarbellPlates(w, 20);
        platesEl.textContent = '🏋️ Na stranu (20 kg osa): ' + (pl.plates.map(function (it) { return it.count + '×' + it.weight; }).join(' + ') || '—') +
          (pl.remainder > 0 ? (' (+' + pl.remainder + ' kg)') : '');
        platesEl.style.display = '';
      } else {
        platesEl.textContent = '';
        platesEl.style.display = 'none';
      }
    }

    // Obnovit rozdělané hodnoty inline loggerů
    Object.keys(local.drafts).forEach(function (ck) {
      const dr = local.drafts[ck];
      const row = container.querySelector('.inline-logger[data-il-card="' + ck.replace(/"/g, '\\"') + '"]');
      if (!row || !dr) return;
      row.dataset.ilDirty = '1';
      row.dataset.ilType = dr.type || 'Top Set';
      const tBtn = row.querySelector('[data-il-toggle-type]');
      if (tBtn) {
        const isBo = row.dataset.ilType === 'Back-off Set';
        tBtn.textContent = isBo ? 'BO' : 'Top';
        tBtn.className = 'badge ' + (isBo ? 'badge-blue' : 'badge-gold') + ' il-type-badge';
      }
      const wIn = row.querySelector('.il-w');
      const rIn = row.querySelector('.il-r');
      const rirSel = row.querySelector('.il-rir');
      if (wIn && dr.w !== undefined) wIn.value = dr.w;
      if (rIn && dr.r !== undefined) rIn.value = dr.r;
      if (rirSel && dr.rir !== undefined) rirSel.value = dr.rir;
      updateInlinePlatesHint(row);
    });

    // ==================== EVENT LISTENERS ====================
    const cnsSyncBtn = container.querySelector('#btn-cns-open-sync');
    if (cnsSyncBtn) {
      cnsSyncBtn.addEventListener('click', function () {
        TOS.switchTab('settings');
      });
    }

    const phaseCtxBtn = container.querySelector('#btn-phase-ctx-toggle');
    if (phaseCtxBtn) {
      phaseCtxBtn.addEventListener('click', function () {
        local.phaseContextOpen = !local.phaseContextOpen;
        renderWorkout(container);
      });
    }

    const cnsToggleBtn = container.querySelector('#btn-cns-toggle');
    const cnsToggleCardBtn = container.querySelector('#btn-cns-toggle-card');
    function onCnsToggle() {
      TOS.state.ui.cnsCardCollapsed = !TOS.state.ui.cnsCardCollapsed;
      TOS.save();
      renderWorkout(container);
    }
    if (cnsToggleBtn) cnsToggleBtn.addEventListener('click', onCnsToggle);
    if (cnsToggleCardBtn) cnsToggleCardBtn.addEventListener('click', onCnsToggle);

    const rdAutoBtn = container.querySelector('#btn-rd-auto');
    if (rdAutoBtn) {
      rdAutoBtn.addEventListener('click', function () {
        TOS.resetReadinessToAuto();
        renderWorkout(container);
        TOS.toast('Připravenost přepnuta na automatiku z Intervals.icu');
      });
    }

    container.querySelectorAll('[data-dp-ex]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ex = TOS.getCatalogById(btn.dataset.dpEx);
        if (ex) {
          openLogSetModal(ex, {
            setType: 'Top Set',
            slotId: btn.dataset.slotId || '',
            presetWeight: TOS.toNum(btn.dataset.dpW),
            presetReps: TOS.toNum(btn.dataset.dpR),
            presetRir: btn.dataset.dpRir || '1'
          });
        }
      });
    });

    const finishBtn = container.querySelector('#btn-finish-workout');
    if (finishBtn) {
      finishBtn.addEventListener('click', function () {
        openFinishWorkoutModal(phaseCode, splitKey, idx);
      });
    }

    const sugBtn = container.querySelector('#btn-accept-sug');
    if (sugBtn && suggestion) {
      sugBtn.addEventListener('click', function () {
        TOS.state.ui.currentPhaseIdx = suggestion.nextPhaseIdx;
        TOS.save();
        renderWorkout(container);
      });
    }

    container.querySelectorAll('[data-phase-idx]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        TOS.state.ui.currentPhaseIdx = parseInt(btn.dataset.phaseIdx, 10);
        TOS.save();
        renderWorkout(container);
      });
    });

    const nextBtn = container.querySelector('#btn-next-phase');
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        TOS.state.ui.currentPhaseIdx = (idx + 1) % schedule.length;
        TOS.save();
        renderWorkout(container);
        TOS.toast('Přepnuto na ' + schedule[TOS.state.ui.currentPhaseIdx].phase);
      });
    }

    container.querySelectorAll('[data-rd]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        TOS.setReadiness(btn.dataset.rd);
        renderWorkout(container);
      });
    });

    // RAMP + PAPE zahřívání — listenery (Fáze A + Fáze B, čistě lokální)
    if (window.TOSWarmup) {
      container.querySelectorAll('[data-phase-a-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const code = btn.dataset.phaseAToggle;
          const daily = window.TOSWarmup.loadDailyState();
          const curOpen = daily.phaseAOpen[code] === true;
          daily.phaseAOpen[code] = !curOpen;
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      container.querySelectorAll('[data-phase-a-timer]').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          const sec = parseInt(btn.dataset.phaseATimer, 10) || 60;
          const lbl = btn.dataset.phaseALabel || 'Rozcvička';
          TOS.restTimer.start(sec, 'ROZCVIČKA • ' + lbl);
        });
      });

      container.querySelectorAll('[data-phase-a-item]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          const id = cb.dataset.phaseAItem;
          const code = cb.dataset.phaseACode;
          const daily = window.TOSWarmup.loadDailyState();
          const wasComplete = window.TOSWarmup.isPhaseAComplete(code, daily);
          daily.phaseA[id] = cb.checked;
          const nowComplete = window.TOSWarmup.isPhaseAComplete(code, daily);
          if (!wasComplete && nowComplete) {
            daily.phaseAOpen[code] = false;
            TOS.toast('Rozcvička (Fáze A) hotova!');
          }
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      container.querySelectorAll('[data-wu-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const ck = btn.dataset.wuToggle;
          const panel = btn.closest('[data-wu-panel]');
          const isCurrentlyOpen = panel && !!panel.querySelector('.wu-body');
          const daily = window.TOSWarmup.loadDailyState();
          daily.phaseBOpen[ck] = !isCurrentlyOpen;
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      container.querySelectorAll('[data-wu-pape-b]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const ck = btn.dataset.wuPapeB;
          const daily = window.TOSWarmup.loadDailyState();
          daily.papeBEnabled[ck] = !daily.papeBEnabled[ck];
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      container.querySelectorAll('[data-wu-opt-d]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const ck = btn.dataset.wuOptD;
          const daily = window.TOSWarmup.loadDailyState();
          daily.optDEnabled[ck] = !daily.optDEnabled[ck];
          if (daily.optDEnabled[ck]) daily.phaseBOpen[ck] = true;
          window.TOSWarmup.saveDailyState(daily);
          renderWorkout(container);
        });
      });

      function bindWarmupRowListeners(scopeEl) {
        scopeEl.querySelectorAll('[data-wu-chk]').forEach(function (cb) {
          cb.addEventListener('change', function () {
            const ck = cb.dataset.wuCard;
            const sk = cb.dataset.wuChk;
            const total = parseInt(cb.dataset.wuTotal, 10) || 0;
            const daily = window.TOSWarmup.loadDailyState();
            if (!daily.phaseBChecks[ck]) daily.phaseBChecks[ck] = {};
            daily.phaseBChecks[ck][sk] = cb.checked;
            const escapedCk = ck.replace(/"/g, '\\"');
            const checkedCount = scopeEl.querySelectorAll('[data-wu-chk][data-wu-card="' + escapedCk + '"]:checked').length;
            if (cb.checked) {
              const rowEl = cb.closest('.wu-row');
              const restBtn = rowEl ? rowEl.querySelector('[data-wu-rest]') : null;
              if (total > 0 && checkedCount >= total) {
                daily.phaseBOpen[ck] = false;
                TOS.toast('Zahřívací série hotovy — jdeme na Top Set!');
                if (restBtn) {
                  const sec = parseInt(restBtn.dataset.wuRest, 10) || 90;
                  TOS.restTimer.start(sec, 'ZAHŘÁTÍ • ' + (restBtn.dataset.wuExname || 'Top Set'));
                }
              } else if (restBtn && !TOS.restTimer.endTime) {
                const sec = parseInt(restBtn.dataset.wuRest, 10) || 60;
                TOS.restTimer.start(sec, 'ZAHŘÁTÍ • ' + (restBtn.dataset.wuExname || 'Zahřátí'));
              }
            }
            window.TOSWarmup.saveDailyState(daily);
            renderWorkout(container);
          });
        });

        scopeEl.querySelectorAll('[data-wu-rest]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const sec = parseInt(btn.dataset.wuRest, 10) || 60;
            const exName = btn.dataset.wuExname || 'Zahřátí';
            TOS.restTimer.start(sec, 'ZAHŘÁTÍ • ' + exName);
          });
        });
      }

      bindWarmupRowListeners(container);

      container.querySelectorAll('[data-wu-weight]').forEach(function (inp) {
        inp.addEventListener('input', function () {
          const ck = inp.dataset.wuWeight;
          const panel = inp.closest('[data-wu-panel]');
          if (!panel) return;
          const daily = window.TOSWarmup.loadDailyState();
          const newW = inp.value === '' ? '' : Math.max(0, TOS.toNum(inp.value));
          daily.targetWeights[ck] = newW;
          window.TOSWarmup.saveDailyState(daily);

          // Živá synchronizace pracovní váhy z RAMP panelu do inline loggeru a SW štítku
          const escapedCk = ck.replace(/"/g, '\\"');
          const swBadge = panel.querySelector('[data-wu-sw-badge="' + escapedCk + '"]');
          if (swBadge) {
            const curBw = TOS.toNum(TOS.state.settings.bodyWeightKg || TOS.state.settings.bodyweight || 96);
            swBadge.textContent = 'SW ' + Math.round(curBw + (newW !== '' ? newW : 0)) + ' kg';
          }
          if (newW !== '') {
            const ilRow = container.querySelector('.inline-logger[data-il-card="' + escapedCk + '"]');
            if (ilRow) {
              ilRow.dataset.topW = String(newW);
              if (ilRow.dataset.ilType === 'Top Set') {
                const ilWIn = ilRow.querySelector('.il-w');
                if (ilWIn) ilWIn.value = newW > 0 ? String(newW) : '';
                updateInlinePlatesHint(ilRow);
              }
            }
          }

          const rowsWrap = panel.querySelector('[data-wu-rows="' + escapedCk + '"]');
          const ex = TOS.getCatalogById(panel.dataset.wuExid) || { name: '' };
          const cat = panel.dataset.wuCat || 'B';
          const isSys = panel.dataset.wuSys === '1';
          if (rowsWrap) {
            rowsWrap.innerHTML = renderWarmupRowsHtml(ck, ex, cat, TOS.toNum(inp.value), isSys, daily);
            bindWarmupRowListeners(rowsWrap);
          }
        });
      });
    }

    // Silové akce
    container.querySelectorAll('[data-swap-slot]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const slot = (TOS.state.data.planSlots || []).find(function (s) { return s.slotId === btn.dataset.swapSlot; });
        if (slot) openSlotVariantSheet(slot, phaseCode, splitKey);
      });
    });

    container.querySelectorAll('[data-log-ex]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ex = TOS.getCatalogById(btn.dataset.logEx);
        if (!ex) return;
        const today = TOS.todayISO();
        const todaySetsForEx = (TOS.state.data.strengthLogs || []).filter(function (l) {
          return l.date === today && l.exerciseId === ex.id;
        });
        const hasTop = todaySetsForEx.some(function (l) { return l.setType === 'Top Set'; });
        const hasBo = todaySetsForEx.some(function (l) { return l.setType === 'Back-off Set'; });
        const defaultSetType = (hasTop && !hasBo) ? 'Back-off Set' : 'Top Set';
        openLogSetModal(ex, { setType: defaultSetType, slotId: btn.dataset.slotId || '' });
      });
    });

    container.querySelectorAll('[data-backoff-ex]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ex = TOS.getCatalogById(btn.dataset.backoffEx);
        if (ex) openLogSetModal(ex, { setType: 'Back-off Set', slotId: btn.dataset.slotId || '' });
      });
    });

    container.querySelectorAll('[data-edit-set]').forEach(function (el) {
      el.addEventListener('click', function () {
        const log = TOS.state.data.strengthLogs.find(function (l) { return l.id === el.dataset.editSet; });
        const ex = TOS.getCatalogById(el.dataset.editEx) || (log ? { id: log.exerciseId, name: log.exerciseName, resistanceType: log.resistanceType, gymId: log.gymId, metricType: log.metricType } : null);
        if (log && ex) openLogSetModal(ex, { editLog: log, slotId: log.slotId || '' });
      });
    });

    container.querySelectorAll('[data-dp-quick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ex = TOS.getCatalogById(btn.dataset.dpQuick);
        if (!ex) return;
        const slotId = btn.dataset.slotId || '';
        const slotObj = slotId ? (TOS.state.data.planSlots || []).find(function (sl) { return sl.slotId === slotId; }) : null;
        const isTime = TOS.isTimeExercise(ex, slotObj);
        const w = Math.max(0, TOS.toNum(btn.dataset.dpW));
        const r = Math.max(1, Math.round(TOS.toNum(btn.dataset.dpR) || (isTime ? 45 : 8)));
        const rir = btn.dataset.dpRir !== undefined ? String(btn.dataset.dpRir) : '1';
        const activeGym = TOS.getActiveGym();
        const gymId = ex.resistanceType === 'Volna_Vaha'
          ? (activeGym ? activeGym.id : '')
          : (ex.gymId || (activeGym ? activeGym.id : ''));
        const splitForSet = splitKey || ex.split || 'Upper';
        const savedRec = TOS.logSet({
          date: TOS.todayISO(),
          gymId: gymId,
          split: splitForSet,
          muscle: ex.muscle,
          slotId: slotId,
          exerciseId: ex.id,
          exerciseName: ex.name,
          metricType: isTime ? 'time' : 'reps',
          setType: 'Top Set',
          weight: w,
          reps: r,
          rir: rir,
          setupNote: ''
        });
        const toastMsg = isTime
          ? ('1-tap zapsáno: ' + (w > 0 ? ('+' + w + ' kg × ' + r + ' s') : ('Výdrž ' + r + ' s')) + ' (RIR ' + rir + ')')
          : ('1-tap zapsáno: ' + (w > 0 ? (w + ' kg × ' + r) : ('BW × ' + r)) + ' (RIR ' + rir + ')');
        triggerRestOrSuperset(ex, slotId, phaseCode, splitForSet, toastMsg, savedRec, true);
      });
    });

    // Odebrání přidaného extra cviku (dokud nemá dnešní série)
    container.querySelectorAll('[data-remove-extra]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const exId = btn.dataset.removeExtra;
        if (TOS.state.ui.extraExercisesByPhase && Array.isArray(TOS.state.ui.extraExercisesByPhase[phaseCode])) {
          TOS.state.ui.extraExercisesByPhase[phaseCode] = TOS.state.ui.extraExercisesByPhase[phaseCode].filter(function (id) {
            return id !== exId;
          });
          TOS.save();
          renderWorkout(container);
          TOS.toast('Přidaný cvik odebrán');
        }
      });
    });

    // Inline rychlý zápis sérií přímo na kartě cviku
    container.querySelectorAll('.inline-logger').forEach(function (row) {
      const wIn = row.querySelector('.il-w');
      const rIn = row.querySelector('.il-r');
      const rirSel = row.querySelector('.il-rir');
      if (wIn) {
        wIn.addEventListener('focus', function () { try { wIn.select(); } catch (e) {} });
        wIn.addEventListener('input', function () {
          row.dataset.ilDirty = '1';
          updateInlinePlatesHint(row);
        });
      }
      if (rIn) {
        rIn.addEventListener('focus', function () { try { rIn.select(); } catch (e) {} });
        rIn.addEventListener('input', function () { row.dataset.ilDirty = '1'; });
      }
      if (rirSel) {
        rirSel.addEventListener('change', function () { row.dataset.ilDirty = '1'; });
      }
    });

    container.querySelectorAll('[data-il-apply-dp]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.ilCard;
        if (!ck) return;
        const row = container.querySelector('.inline-logger[data-il-card="' + ck.replace(/"/g, '\\"') + '"]');
        if (!row) return;
        const tBtn = row.querySelector('[data-il-toggle-type]');
        row.dataset.ilType = 'Top Set';
        if (tBtn) {
          tBtn.textContent = 'Top';
          tBtn.className = 'badge badge-gold il-type-badge';
        }
        const dpW = TOS.toNum(btn.dataset.dpW);
        const dpR = Math.max(1, Math.round(TOS.toNum(btn.dataset.dpR) || 8));
        const dpRir = btn.dataset.dpRir || '1';
        const wIn = row.querySelector('.il-w');
        const rIn = row.querySelector('.il-r');
        const rirSel = row.querySelector('.il-rir');
        if (wIn) wIn.value = dpW > 0 ? String(dpW) : '';
        if (rIn) rIn.value = String(dpR);
        if (rirSel) rirSel.value = String(dpRir);
        row.dataset.topW = String(dpW);
        row.dataset.topR = String(dpR);
        row.dataset.ilDirty = '1';
        updateInlinePlatesHint(row);
        TOS.toast('Vyplněn doporučený cíl');
      });
    });

    container.querySelectorAll('[data-expand-inline]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ck = btn.dataset.expandInline;
        if (ck) {
          local.expandedInlineExIds[ck] = true;
          renderWorkout(container);
        }
      });
    });

    container.querySelectorAll('[data-il-toggle-type]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const row = btn.closest('.inline-logger');
        if (!row) return;
        const wIn = row.querySelector('.il-w');
        const rIn = row.querySelector('.il-r');
        const isCurrentlyTop = row.dataset.ilType !== 'Back-off Set';
        const nextType = isCurrentlyTop ? 'Back-off Set' : 'Top Set';
        row.dataset.ilType = nextType;
        row.dataset.ilDirty = '1';
        btn.textContent = nextType === 'Back-off Set' ? 'BO' : 'Top';
        btn.className = 'badge ' + (nextType === 'Back-off Set' ? 'badge-blue' : 'badge-gold') + ' il-type-badge';

        if (nextType === 'Back-off Set') {
          const curW = wIn ? Math.max(0, TOS.toNum(wIn.value)) : 0;
          const curR = rIn ? Math.max(1, Math.round(TOS.toNum(rIn.value) || 8)) : 8;
          row.dataset.topW = String(curW);
          row.dataset.topR = String(curR);
          if (wIn) {
            if (curW > 0) {
              const ex = TOS.getCatalogById(row.dataset.ilEx);
              const bw = Math.max(0, TOS.toNum(TOS.state.settings.bodyWeightKg || TOS.state.settings.bodyweight || 96));
              const isBwNamed = ex ? TOS.isWeightedBodyweightName(ex.name, ex.resistanceType) : false;
              const boW = TOS.computeBackoffWeight(curW, isBwNamed, bw);
              wIn.value = boW > 0 ? String(boW) : '';
            } else {
              wIn.value = '';
            }
          }
          if (rIn) {
            rIn.value = String(curW > 0 ? (curR + 2) : curR);
          }
        } else {
          // Bezeztrátová obnova původních Top hodnot
          const origW = TOS.toNum(row.dataset.topW);
          const origR = Math.max(1, Math.round(TOS.toNum(row.dataset.topR) || 8));
          if (wIn) wIn.value = origW > 0 ? String(origW) : '';
          if (rIn) rIn.value = String(origR);
        }
        updateInlinePlatesHint(row);
      });
    });

    container.querySelectorAll('[data-il-save]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const row = btn.closest('.inline-logger');
        if (!row) return;
        const ex = TOS.getCatalogById(row.dataset.ilEx);
        if (!ex) return;
        const slotId = row.dataset.ilSlot || '';
        const setType = row.dataset.ilType || 'Top Set';
        const cardKey = row.dataset.ilCard || '';
        const wIn = row.querySelector('.il-w');
        const rIn = row.querySelector('.il-r');
        const rirSel = row.querySelector('.il-rir');
        const w = Math.max(0, TOS.toNum(wIn ? wIn.value : 0));
        const r = Math.max(1, Math.round(TOS.toNum(rIn ? rIn.value : 8) || 1));
        const rir = rirSel ? String(rirSel.value) : '1';
        const activeGym = TOS.getActiveGym();
        const gymId = ex.resistanceType === 'Volna_Vaha'
          ? (activeGym ? activeGym.id : '')
          : (ex.gymId || (activeGym ? activeGym.id : ''));
        const splitForSet = splitKey || ex.split || 'Upper';

        if (cardKey && local.expandedInlineExIds[cardKey]) {
          delete local.expandedInlineExIds[cardKey];
        }
        if (cardKey && local.drafts[cardKey]) {
          delete local.drafts[cardKey];
        }
        delete row.dataset.ilDirty;

        const savedRec = TOS.logSet({
          date: TOS.todayISO(),
          gymId: gymId,
          split: splitForSet,
          muscle: ex.muscle,
          slotId: slotId,
          exerciseId: ex.id,
          exerciseName: ex.name,
          metricType: 'reps',
          setType: setType,
          weight: w,
          reps: r,
          rir: rir,
          setupNote: ''
        });
        const labelShort = setType === 'Back-off Set' ? 'BO' : 'Top';
        const toastMsg = labelShort + ' zapsáno: ' + (w > 0 ? (w + ' kg × ' + r) : ('BW × ' + r)) + ' (RIR ' + rir + ')';
        triggerRestOrSuperset(ex, slotId, phaseCode, splitForSet, toastMsg, savedRec, true);
      });
    });

    container.querySelectorAll('[data-il-more]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const row = btn.closest('.inline-logger');
        if (!row) return;
        const ex = TOS.getCatalogById(row.dataset.ilEx);
        if (!ex) return;
        const wIn = row.querySelector('.il-w');
        const rIn = row.querySelector('.il-r');
        const rirSel = row.querySelector('.il-rir');
        openLogSetModal(ex, {
          setType: row.dataset.ilType || 'Top Set',
          slotId: row.dataset.ilSlot || '',
          presetWeight: wIn ? TOS.toNum(wIn.value) : undefined,
          presetReps: rIn ? TOS.toNum(rIn.value) : undefined,
          presetRir: rirSel ? String(rirSel.value) : '1'
        });
      });
    });

    // Párování / rozpárování supersérií jedním klikem
    container.querySelectorAll('[data-ss-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ph = btn.dataset.ssPhase || phaseCode;
        const aId = btn.dataset.ssA;
        const bId = btn.dataset.ssB;
        const isPaired = btn.dataset.ssPaired === '1';
        TOS.toggleSupersetPair(ph, aId, bId, isPaired);
        renderWorkout(container);
        TOS.toast(isPaired ? 'Supersérie zrušena' : 'Spárováno jako supersérie ✓');
      });
    });

    const b3ModalBtn = container.querySelector('#btn-open-big3-modal');
    if (b3ModalBtn && typeof TOS.openBig3Modal === 'function') b3ModalBtn.addEventListener('click', function () { TOS.openBig3Modal(); });
    const b3QuickDone = container.querySelector('#btn-quick-big3-done');
    if (b3QuickDone && typeof TOS.toggleBig3Today === 'function') {
      b3QuickDone.addEventListener('click', function () { TOS.toggleBig3Today(); });
    }

    container.querySelectorAll('[data-backoff-quick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const ex = TOS.getCatalogById(btn.dataset.backoffQuick);
        if (!ex) return;
        const w = Math.max(0, TOS.toNum(btn.dataset.boW));
        const r = Math.max(1, Math.round(TOS.toNum(btn.dataset.boR) || 10));
        const activeGym = TOS.getActiveGym();
        const gymId = ex.resistanceType === 'Volna_Vaha'
          ? (activeGym ? activeGym.id : '')
          : (ex.gymId || (activeGym ? activeGym.id : ''));
        const slotId = btn.dataset.slotId || '';
        const splitForSet = splitKey || ex.split || 'Upper';
        const savedRec = TOS.logSet({
          date: TOS.todayISO(),
          gymId: gymId,
          split: splitForSet,
          muscle: ex.muscle,
          slotId: slotId,
          exerciseId: ex.id,
          exerciseName: ex.name,
          metricType: 'reps',
          setType: 'Back-off Set',
          weight: w,
          reps: r,
          rir: '1',
          setupNote: ''
        });
        triggerRestOrSuperset(ex, slotId, phaseCode, splitForSet, '1-tap Back-off: ' + w + ' kg × ' + r + ' (RIR 1)', savedRec, true);
      });
    });

    const quickIcuBtn = container.querySelector('#btn-cns-quick-intervals');
    const cardIcuBtn = container.querySelector('#btn-cns-card-sync');
    function bindIcuSyncBtn(btn) {
      if (!btn) return;
      btn.addEventListener('click', async function () {
        btn.disabled = true;
        btn.textContent = '…';
        try {
          if (typeof TOS.syncIntervals === 'function') {
            await TOS.syncIntervals(14);
          } else {
            await TOS.syncAll(false);
          }
        } finally {
          if (TOS.state.ui.activeTab === 'workout') {
            renderWorkout(container);
          }
        }
      });
    }
    bindIcuSyncBtn(quickIcuBtn);
    bindIcuSyncBtn(cardIcuBtn);

    const addExtraBtn = container.querySelector('#btn-add-extra-ex');
    if (addExtraBtn) {
      addExtraBtn.addEventListener('click', function () {
        openAddExtraExerciseModal(phaseCode, splitKey);
      });
    }

    // Vytrvalostní přepínače
    container.querySelectorAll('[data-f2-dur]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.f2Dur = parseInt(btn.dataset.f2Dur, 10);
        renderWorkout(container);
      });
    });
    container.querySelectorAll('[data-f5-dur]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.f5Dur = parseInt(btn.dataset.f5Dur, 10);
        renderWorkout(container);
      });
    });
    container.querySelectorAll('[data-f4-var]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        local.f4Variant = btn.dataset.f4Var;
        renderWorkout(container);
      });
    });

    const f4Wu = container.querySelector('#f4-tog-wu');
    if (f4Wu) f4Wu.addEventListener('click', function () { local.f4Warmup = !local.f4Warmup; renderWorkout(container); });
    const f4Cd = container.querySelector('#f4-tog-cd');
    if (f4Cd) f4Cd.addEventListener('click', function () { local.f4Cooldown = !local.f4Cooldown; renderWorkout(container); });
    const f4Red = container.querySelector('#f4-tog-red');
    if (f4Red) f4Red.addEventListener('click', function () { local.f4ReducedBlocks = !local.f4ReducedBlocks; renderWorkout(container); });

    const f4ToZ2 = container.querySelector('#btn-f4-to-z2');
    if (f4ToZ2) {
      f4ToZ2.addEventListener('click', function () {
        TOS.state.ui.currentPhaseIdx = 1;
        TOS.save();
        renderWorkout(container);
        TOS.toast('Přepnuto na F2 Zóna 2');
      });
    }
    const f4ReduceWarn = container.querySelector('#btn-f4-reduce');
    if (f4ReduceWarn) {
      f4ReduceWarn.addEventListener('click', function () {
        local.f4ReducedBlocks = !local.f4ReducedBlocks;
        renderWorkout(container);
      });
    }

    const startF4 = container.querySelector('#btn-start-f4');
    if (startF4) {
      startF4.addEventListener('click', function () {
        const protos = buildF4Protocols(TOS.state.settings.ftp, TOS.state.settings.map, {
          warmup: local.f4Warmup,
          cooldown: local.f4Cooldown,
          reduced: local.f4ReducedBlocks
        });
        const p = protos[local.f4Variant];
        if (p) {
          startIntervalTimer(p.buildSteps(), 'F4 ' + p.code + ' ' + p.title, 'F4', {
            phase: 'F4',
            sportCode: 'ride',
            detail: 'F4 ' + p.code + ' ' + p.title,
            durationMin: p.defaultDuration,
            avgWatts: p.defaultWatts
          });
        }
      });
    }

    const startF7 = container.querySelector('#btn-start-f7');
    if (startF7) {
      startF7.addEventListener('click', function () {
        const steps = F7_PROTOCOL.map(function (st) {
          return { kind: 'f7', name: st.name, sec: st.sec, cue: st.cue };
        });
        startIntervalTimer(steps, 'F7 15min dekomprese', 'F7', {
          phase: 'F7',
          sportCode: 'kompenzace',
          detail: 'F7 15min dekomprese',
          durationMin: 15
        });
      });
    }

    const logEndBtn = container.querySelector('#btn-log-endurance');
    if (logEndBtn) {
      logEndBtn.addEventListener('click', function () {
        const ftp = TOS.state.settings.ftp;
        const map = TOS.state.settings.map;
        const rd = TOS.state.ui.readiness;
        if (idx === 1) {
          const adj = rd === 'high' ? -10 : (rd === 'mild' ? -5 : 0);
          openEnduranceLogModal({
            phase: 'F2',
            sportCode: 'ride',
            detail: 'F2 Zóna 2',
            durationMin: local.f2Dur,
            avgWatts: Math.round(ftp * 0.61) + adj
          });
        } else if (idx === 3) {
          const protos = buildF4Protocols(ftp, map, {
            warmup: local.f4Warmup,
            cooldown: local.f4Cooldown,
            reduced: local.f4ReducedBlocks
          });
          const p = protos[local.f4Variant] || protos['4A'];
          openEnduranceLogModal({
            phase: 'F4',
            sportCode: 'ride',
            detail: 'F4 ' + p.code + ' ' + p.title,
            durationMin: p.defaultDuration,
            avgWatts: p.defaultWatts
          });
        } else if (idx === 4) {
          const adj = rd === 'high' ? -10 : 0;
          openEnduranceLogModal({
            phase: 'F5',
            sportCode: 'ride',
            detail: 'F5 Active Flush',
            durationMin: local.f5Dur,
            avgWatts: Math.round(ftp * 0.58) + adj
          });
        } else {
          openEnduranceLogModal({
            phase: 'F7',
            sportCode: 'kompenzace',
            detail: 'F7 15min dekomprese',
            durationMin: 15
          });
        }
      });
    }

    container.querySelectorAll('[data-edit-act]').forEach(function (el) {
      el.addEventListener('click', function () {
        const act = (TOS.state.data.activityLogs || []).find(function (a) { return a.id === el.dataset.editAct; });
        if (act) openEnduranceLogModal({ editActivity: act });
      });
    });

    container.querySelectorAll('[data-assign-extra]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.dataset.assignExtra;
        const ph = btn.dataset.assignPhase;
        const act = (TOS.state.data.activityLogs || []).find(function (a) { return a.id === id; });
        const keepType = ph === 'F7' ? 'kompenzace' : TOS.resolveActivitySport(act);
        if (TOS.updateActivity(id, { phase: ph, type: keepType })) {
          TOS.toast('Aktivita přiřazena k ' + ph + ' ✓');
        }
      });
    });
  }

  TOS.registerView('workout', renderWorkout);
  TOS.openCreateExerciseModal = openCreateExerciseModal;
  TOS.openLogSetModal = openLogSetModal;
  TOS.openEnduranceLogModal = openEnduranceLogModal;
  TOS.openWorkoutSummaryModal = openWorkoutSummaryModal;
})();
