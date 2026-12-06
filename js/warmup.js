/**
 * Training OS v2.1 — Vědecký RAMP + PAPE systém zahřívání (Fáze A + Fáze B + systémová váha + PAPE diagnostika)
 * DŮLEŽITÉ: Stav zahřívání je držen výhradně lokálně v localStorage pro dnešní den a NIKDY se neposílá do Google Sheetu.
 */
(function () {
  'use strict';

  const WARMUP_STATE_KEY = 'training_os_ramp_warmup_v1';

  const PHASE_A_PROTOCOLS = {
    F1: [
      { id: 'f1_1', text: '4 min chůze do kopce / rotoped (Z1)', optional: false, timerSec: 240 },
      { id: 'f1_2', text: 'Knee-to-wall kotníky (30 s / noha)', optional: false, timerSec: 30 },
      { id: 'f1_3', text: 'Volitelně: 1× 8 Poliquin Step-Up (při ztuhlých kolenou)', optional: true },
      { id: 'f1_4', text: '90s McGill Big 3 mikro-primer (1× 10 s od každého)', optional: false, timerSec: 90 }
    ],
    F6: [
      { id: 'f6_1', text: '4 min rotoped / chůze (Z1)', optional: false, timerSec: 240 },
      { id: 'f6_2', text: '90/90 dynamické rotace kyčlí (5–6× / strana)', optional: false },
      { id: 'f6_3', text: '1× 8 Glute Bridge s 2s pauzou', optional: false },
      { id: 'f6_4', text: '90s McGill Big 3 mikro-primer (1× 10 s od každého)', optional: false, timerSec: 90 }
    ],
    F3: [
      { id: 'f3_1', text: '3 min veslo / Airbike lehce (volitelné)', optional: true, timerSec: 180 },
      { id: 'f3_2', text: '1× 12 Band Pull-Aparts + 1× 10 vnější rotace ramen', optional: false },
      { id: 'f3_3', text: '1–2× 12–15 lehký triceps na kladce (RIR 6+ pro lokty)', optional: false }
    ]
  };

  const CAT_B_PATTERNS = [
    'Vertikální tah',
    'Horizontální tlak',
    'Horizontální tah',
    'Tlakový vzor (ramena)',
    'Vertikální tlak',
    'Alternativní tlak',
    'Dřepový vzor',
    'Kyčelní ohyb'
  ];

  const CAT_C_PATTERNS = [
    'Izolace přední',
    'Izolace zadní',
    'Izolace vršek',
    'Biceps',
    'Triceps',
    'Zadní delty'
  ];

  const CAT_D_PATTERNS = [
    'Čistá flexe břicha',
    'Spodní břicho / Flexe kyčle',
    'Anti-rotace / Anti-extenze',
    'Anti-rotace',
    'Anti-úklon / Boční stabilita',
    'Izolace adduktory',
    'Izolace třísel (Addukce)',
    'Izolace hýždí',
    'Izolace bočních hýždí (Abdukce)',
    'Lýtka',
    'Přední strana holeně'
  ];

  function createEmptyDailyState() {
    return {
      date: TOS.todayISO(),
      phaseA: {},         // { itemId: true }
      phaseAOpen: {},     // { 'F1': true/false } ruční rozbalení/sbalení
      phaseBChecks: {},   // { [cardKey]: { [stepKey]: true } }
      phaseBOpen: {},     // { [cardKey]: true/false }
      papeBEnabled: {},   // { [cardKey]: true/false }
      optDEnabled: {},    // { [cardKey]: true/false }
      targetWeights: {}   // { [cardKey]: number } živý override pracovní váhy
    };
  }

  let _cachedDailyState = null;

  function loadDailyState() {
    const today = TOS.todayISO();
    if (_cachedDailyState && _cachedDailyState.date === today) {
      return _cachedDailyState;
    }
    try {
      const raw = localStorage.getItem(WARMUP_STATE_KEY);
      if (!raw) {
        _cachedDailyState = createEmptyDailyState();
        return _cachedDailyState;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.date !== today) {
        _cachedDailyState = createEmptyDailyState();
        return _cachedDailyState;
      }
      _cachedDailyState = Object.assign(createEmptyDailyState(), parsed);
      return _cachedDailyState;
    } catch (e) {
      _cachedDailyState = createEmptyDailyState();
      return _cachedDailyState;
    }
  }

  function saveDailyState(st) {
    try {
      st.date = TOS.todayISO();
      _cachedDailyState = st;
      localStorage.setItem(WARMUP_STATE_KEY, JSON.stringify(st));
    } catch (e) {}
  }

  function roundToStep(val, step) {
    const s = step > 0 ? step : 2.5;
    return Math.max(0, Math.round(val / s) * s);
  }

  function formatRestLabel(sec) {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + String(r).padStart(2, '0');
  }

  function getPhaseAProtocol(phaseCode) {
    return PHASE_A_PROTOCOLS[String(phaseCode || '').toUpperCase()] || [];
  }

  function isPhaseAComplete(phaseCode, dailyState) {
    const items = getPhaseAProtocol(phaseCode);
    if (!items.length) return false;
    const st = dailyState || loadDailyState();
    const required = items.filter(function (it) { return !it.optional; });
    return required.length > 0 && required.every(function (it) { return !!st.phaseA[it.id]; });
  }

  /**
   * Určí kategorii zahřívání A / B / C / D podle slotu a cviku.
   */
  function resolveWarmupCategory(slot, exercise) {
    if (slot && slot.warmupCategory) {
      const c = String(slot.warmupCategory).trim().toUpperCase();
      if (c === 'A' || c === 'B' || c === 'C' || c === 'D') return c;
    }
    const prio = (exercise && exercise.cnsPriority !== undefined) ? TOS.toNum(exercise.cnsPriority) : 1;
    const pat = String((exercise && exercise.pattern) || (slot && slot.pattern) || '');
    const isIsoPattern = CAT_C_PATTERNS.indexOf(pat) !== -1 || CAT_D_PATTERNS.indexOf(pat) !== -1;
    if (slot && TOS.toNum(slot.order) === 1 && prio <= 7 && !isIsoPattern) return 'A';

    const pattern = String((exercise && exercise.pattern) || (slot && slot.slotName) || '').trim();
    if (CAT_D_PATTERNS.indexOf(pattern) !== -1) return 'D';
    if (CAT_C_PATTERNS.indexOf(pattern) !== -1) return 'C';
    if (CAT_B_PATTERNS.indexOf(pattern) !== -1) return 'B';

    // Textový fallback podle názvu partie/vzoru
    const hay = (pattern + ' ' + ((exercise && exercise.muscle) || '') + ' ' + ((exercise && exercise.name) || '')).toLowerCase();
    if (/(břich|brich|lýtk|lytk|tibial|adduk|abduk|core|plank|pallof)/i.test(hay)) return 'D';
    if (/(bicep|tricep|delt|izolac|rozpaž|rozpaz|predkop|zakop|předkop|zákop)/i.test(hay)) return 'C';
    if (exercise && exercise.cnsPriority !== undefined) {
      if (exercise.cnsPriority <= 2) return 'A';
      if (exercise.cnsPriority <= 7) return 'B';
      if (exercise.cnsPriority <= 13) return 'C';
      return 'D';
    }
    return 'B';
  }

  /**
   * Určí, zda se u cviku počítá zahřívání ze systémové váhy (BW + přídavná zátěž).
   */
  function isSystemWeightExercise(exercise) {
    if (!exercise) return false;
    if (exercise.systemWeight === true) return true;
    return TOS.isWeightedBodyweightName(exercise.name, exercise.resistanceType);
  }

  /**
   * Vygeneruje zahřívací série dle kategorie (A/B/C/D), cílové váhy a případné systémové váhy.
   */
  function generateWarmupSets(opts) {
    const o = opts || {};
    const cat = String(o.category || 'B').toUpperCase();
    const targetWeight = Math.max(0, TOS.toNum(o.targetWeight));
    const isSys = !!o.isSystemWeight;
    const bw = Math.max(35, TOS.toNum(o.bodyWeightKg) || 96);
    const exName = String(o.exerciseName || '');
    const rawStep = TOS.toNum(o.step) > 0 ? TOS.toNum(o.step) : 2.5;
    const step = (targetWeight > 0 && targetWeight <= 20) ? Math.min(rawStep, 1.25) : rawStep;
    const includePapeB = !!o.includePapeB;
    const includeOptD = !!o.includeOptD;

    let template = [];
    if (cat === 'A') {
      template = [
        { pct: 45, reps: '8', restSec: 60, tag: 'Dráha', isPape: false },
        { pct: 65, reps: '5', restSec: 90, tag: 'Rychlost', isPape: false },
        { pct: 80, reps: '2–3', restSec: 120, tag: 'Napětí', isPape: false },
        { pct: 92, reps: '1', restSec: 150, tag: 'Primer / PAPE', isPape: true }
      ];
    } else if (cat === 'B') {
      template = [
        { pct: 55, reps: '6–8', restSec: 60, tag: 'Dráha', isPape: false },
        { pct: 80, reps: '2–3', restSec: 105, tag: 'Napětí', isPape: false }
      ];
      if (includePapeB) {
        template.push({ pct: 90, reps: '1', restSec: 120, tag: 'Primer / PAPE', isPape: true });
      }
    } else if (cat === 'C') {
      template = [
        { pct: 65, reps: '6–8', restSec: 75, tag: 'Prokrvení', isPape: false }
      ];
    } else if (cat === 'D') {
      if (includeOptD) {
        template = [
          { pct: 55, reps: '6–8', restSec: 45, tag: 'Aktivace', isPape: false }
        ];
      }
    }

    if (!template.length) return [];

    const result = [];
    const isPull = /(shyb|pull[\s-]?up|chin[\s-]?up|muscle[\s-]?up)/i.test(exName);

    // Deterministický protokol pro cviky se systémovou vahou (BW + přídavná zátěž):
    // max. 1 sub-BW přípravná série + technická série s vlastní vahou + volitelná PAPE jednička při +5 kg a více.
    if (isSys) {
      const sw = bw + targetWeight;
      const subW = Math.min(Math.max(rawStep, bw - rawStep), roundToStep(sw * 0.60, rawStep));
      const subText = isPull
        ? ('~' + subW + ' kg na horní kladce')
        : (targetWeight > 0 ? ('~' + subW + ' kg (kliky / asist. dipy)') : 'Lehké kliky / aktivace ramen');
      result.push({
        key: 'sys_0',
        dedupKey: 'sub_' + subW,
        weightLabel: subText,
        pctLabel: (isPull || targetWeight > 0) ? (Math.round((subW / sw) * 100) + ' % SW') : '',
        reps: '6–8',
        restSec: 60,
        restLabel: formatRestLabel(60),
        tag: 'Dráha',
        isPape: false
      });

      const bwPct = Math.round((bw / sw) * 100);
      result.push({
        key: 'sys_1',
        dedupKey: 'bw',
        weightLabel: 'Vlastní váha',
        pctLabel: bwPct + ' % SW',
        reps: targetWeight === 0 ? '1–2' : '2–3',
        restSec: targetWeight >= 5 ? 90 : 105,
        restLabel: formatRestLabel(targetWeight >= 5 ? 90 : 105),
        tag: targetWeight === 0 ? 'Technika' : 'Napětí',
        isPape: false
      });

      if (targetWeight >= 5 && (cat === 'A' || (cat === 'B' && includePapeB))) {
        const diff = Math.max(step, roundToStep(targetWeight / 2, step));
        const effPct = Math.round(((bw + diff) / sw) * 100);
        const papeRest = cat === 'A' ? 150 : 120;
        result.push({
          key: 'sys_2',
          dedupKey: 'add_' + diff,
          weightLabel: '+' + diff + ' kg',
          pctLabel: effPct + ' % SW',
          reps: '1',
          restSec: papeRest,
          restLabel: formatRestLabel(papeRest),
          tag: 'Primer / PAPE',
          isPape: true
        });
      }
      return result;
    }

    template.forEach(function (t, idx) {
      let item;
      if (targetWeight > 0) {
        let calcW = Math.max(step, roundToStep(targetWeight * (t.pct / 100), step));
        if (targetWeight > step && calcW >= targetWeight) {
          calcW = Math.max(step, roundToStep(targetWeight - step, step));
        }
        item = {
          key: 'w_' + idx,
          dedupKey: 'w_' + calcW,
          weightLabel: calcW + ' kg',
          pctLabel: t.pct + ' %',
          reps: t.reps,
          restSec: t.restSec,
          restLabel: formatRestLabel(t.restSec),
          tag: t.tag,
          isPape: !!t.isPape
        };
      } else {
        item = {
          key: 'w_' + idx,
          dedupKey: 'pct_' + t.pct,
          weightLabel: t.pct + ' %',
          pctLabel: '',
          reps: t.reps,
          restSec: t.restSec,
          restLabel: formatRestLabel(t.restSec),
          tag: t.tag,
          isPape: !!t.isPape
        };
      }

      // Sloučit po sobě jdoucí kroky se stejnou vypočítanou váhou
      const prev = result.length ? result[result.length - 1] : null;
      if (prev && prev.dedupKey === item.dedupKey) {
        if (item.isPape) {
          result[result.length - 1] = item;
        }
      } else {
        result.push(item);
      }
    });

    return result;
  }

  /**
   * PAPE diagnostika: u Kat. A/B zkontroluje, zda 2. dnešní pracovní série se stejnou/vyšší váhou
   * měla vyšší e1RM než 1. pracovní série.
   */
  function shouldShowPapeDiagnostic(category, todaySets) {
    const cat = String(category || '').toUpperCase();
    if (cat !== 'A' && cat !== 'B') return false;
    if (!Array.isArray(todaySets) || todaySets.length < 2) return false;
    const s1 = todaySets[0];
    const s2 = todaySets[1];
    if (!s1 || !s2) return false;
    if (s1.exerciseId && s2.exerciseId && s1.exerciseId !== s2.exerciseId) return false;
    if (s1.setType && s1.setType !== 'Top Set') return false;
    const hasRir1 = s1.rir !== '' && s1.rir !== null && s1.rir !== undefined && !isNaN(parseFloat(String(s1.rir).replace(',', '.')));
    const hasRir2 = s2.rir !== '' && s2.rir !== null && s2.rir !== undefined && !isNaN(parseFloat(String(s2.rir).replace(',', '.')));
    if (hasRir1 && hasRir2 && TOS.toNum(s2.rir) < TOS.toNum(s1.rir)) return false;
    const w1 = s1.effectiveWeight || s1.weight || 0;
    const w2 = s2.effectiveWeight || s2.weight || 0;
    const e1 = s1.e1rm || 0;
    const e2 = s2.e1rm || 0;
    return w2 >= w1 && e2 > e1 && e1 > 0;
  }

  const TOSWarmup = {
    PHASE_A_PROTOCOLS: PHASE_A_PROTOCOLS,
    loadDailyState: loadDailyState,
    saveDailyState: saveDailyState,
    getPhaseAProtocol: getPhaseAProtocol,
    isPhaseAComplete: isPhaseAComplete,
    resolveWarmupCategory: resolveWarmupCategory,
    isSystemWeightExercise: isSystemWeightExercise,
    generateWarmupSets: generateWarmupSets,
    shouldShowPapeDiagnostic: shouldShowPapeDiagnostic,
    formatRestLabel: formatRestLabel
  };

  window.TOSWarmup = TOSWarmup;
  if (window.TOS) {
    window.TOS.warmup = TOSWarmup;
  }
})();
