/**
 * Training OS v2.1 — Datové jádro, API synchronizace, multi-gym logika a sdílené utility
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'training_os_v2_state';

  const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbyyKecUhMJQJdqEDZ2nvwDCC5ddp4NGM4z1fPRA2zqRQsD14f1Qvzcb11SiR8lql132MA/exec';
  // Token nikdy neukládáme natvrdo ve veřejném kódu — uživatel ho zadá jednou v záložce Sync (uloží se jen do localStorage)
  const DEFAULT_API_TOKEN = '';

  const SYNCED_SETTING_KEYS = [
    'ftp',
    'map',
    'vt1',
    'bodyWeightKg',
    'bodyWeightManualOverride',
    'restCompound',
    'restIso',
    'sound',
    'voice',
    'trainingSplits'
  ];

  const TRAINING_SPLITS_MAX_LEN = 45000;
  const DEFAULT_SPLIT_PHASE_META = {
    F1: { id: 'split_F1', name: 'Full Body A' },
    F3: { id: 'split_F3', name: 'Upper' },
    F6: { id: 'split_F6', name: 'Full Body B' }
  };

  function uniqueNonEmptyStrings_(arr) {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const s = String(arr[i] === null || arr[i] === undefined ? '' : arr[i]).trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }

  function normalizeTrainingSplits_(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const rawSplits = (raw.splits && typeof raw.splits === 'object' && !Array.isArray(raw.splits)) ? raw.splits : {};
    const splits = {};
    Object.keys(rawSplits).forEach(function (splitKey) {
      const sp = rawSplits[splitKey];
      if (!sp || typeof sp !== 'object' || Array.isArray(sp)) return;
      const id = String(sp.id || splitKey).trim();
      if (!id) return;
      const rawItems = Array.isArray(sp.items) ? sp.items : [];
      const seenUids = new Set();
      const items = [];
      rawItems.forEach(function (it) {
        if (!it || typeof it !== 'object') return;
        const itemUid = String(it.uid || '').trim();
        if (!itemUid || seenUids.has(itemUid)) return;
        seenUids.add(itemUid);
        const exIds = uniqueNonEmptyStrings_(it.exerciseIds);
        const rngSource = it.targetSetsRaw ||
          ((it.targetSetsMin && it.targetSetsMax) ? (it.targetSetsMin + '–' + it.targetSetsMax) : it.targetSets);
        const rng = parseTargetSetsRange_(rngSource);
        const ssGroup = String(it.supersetGroup || '').trim().toUpperCase().slice(0, 4);
        const normItem = {
          uid: itemUid,
          sourceSlotId: it.sourceSlotId ? String(it.sourceSlotId).trim() : null,
          slotName: String(it.slotName || '').trim(),
          exerciseIds: exIds,
          targetSets: rng.max,
          targetReps: String(it.targetReps || '').trim(),
          targetRir: String(it.targetRir || '').trim(),
          note: String(it.note || '').trim(),
          onlyGymId: String(it.onlyGymId || '').trim()
        };
        if (rng.min !== rng.max) {
          normItem.targetSetsRaw = rng.raw;
          normItem.targetSetsMin = rng.min;
          normItem.targetSetsMax = rng.max;
        }
        if (ssGroup) normItem.supersetGroup = ssGroup;
        items.push(normItem);
      });

      const gymOverrides = {};
      if (sp.gymOverrides && typeof sp.gymOverrides === 'object' && !Array.isArray(sp.gymOverrides)) {
        Object.keys(sp.gymOverrides).forEach(function (gId) {
          const cleanGId = String(gId || '').trim();
          const ov = sp.gymOverrides[gId];
          if (!cleanGId || !ov || typeof ov !== 'object') return;
          const order = uniqueNonEmptyStrings_(ov.order);
          const hiddenUids = uniqueNonEmptyStrings_(ov.hiddenUids);
          if (order.length > 0 || hiddenUids.length > 0) {
            gymOverrides[cleanGId] = { order: order, hiddenUids: hiddenUids };
          }
        });
      }

      splits[id] = {
        id: id,
        name: String(sp.name || id).trim(),
        items: items,
        gymOverrides: gymOverrides
      };
    });

    if (Object.keys(splits).length === 0) return null;

    const phaseMap = {};
    const rawMap = (raw.phaseMap && typeof raw.phaseMap === 'object' && !Array.isArray(raw.phaseMap)) ? raw.phaseMap : {};
    Object.keys(rawMap).forEach(function (ph) {
      const cleanPh = String(ph || '').trim().toUpperCase();
      const targetSplitId = String(rawMap[ph] || '').trim();
      if (cleanPh && targetSplitId && splits[targetSplitId]) {
        phaseMap[cleanPh] = targetSplitId;
      }
    });

    return {
      version: 1,
      updatedAt: toNum(raw.updatedAt) || Date.now(),
      phaseMap: phaseMap,
      splits: splits
    };
  }

  function getOrCreateDraftSplit_(draft, phaseCode) {
    if (!draft || typeof draft !== 'object') return null;
    if (!draft.splits || typeof draft.splits !== 'object') draft.splits = {};
    if (!draft.phaseMap || typeof draft.phaseMap !== 'object') draft.phaseMap = {};
    const target = String(phaseCode || '').trim().toUpperCase();
    let splitId = draft.phaseMap[target];
    if (!splitId || !draft.splits[splitId]) {
      const meta = DEFAULT_SPLIT_PHASE_META[target] || { id: 'split_' + target, name: target };
      splitId = meta.id;
      draft.phaseMap[target] = splitId;
      if (!draft.splits[splitId]) {
        draft.splits[splitId] = {
          id: splitId,
          name: meta.name,
          items: [],
          gymOverrides: {}
        };
      }
    }
    const sp = draft.splits[splitId];
    if (!Array.isArray(sp.items)) sp.items = [];
    if (!sp.gymOverrides || typeof sp.gymOverrides !== 'object') sp.gymOverrides = {};
    return sp;
  }

  function resolveTargetSplit_(draft, phaseOrSplitId, dailyOverrideMap) {
    if (!draft || typeof draft !== 'object') return null;
    if (!draft.splits || typeof draft.splits !== 'object') draft.splits = {};
    if (phaseOrSplitId && draft.splits[phaseOrSplitId]) {
      const direct = draft.splits[phaseOrSplitId];
      if (!Array.isArray(direct.items)) direct.items = [];
      if (!direct.gymOverrides || typeof direct.gymOverrides !== 'object') direct.gymOverrides = {};
      return direct;
    }
    const ph = String(phaseOrSplitId || '').trim().toUpperCase();
    if (dailyOverrideMap && dailyOverrideMap[ph] && draft.splits[dailyOverrideMap[ph]]) {
      const ovSp = draft.splits[dailyOverrideMap[ph]];
      if (!Array.isArray(ovSp.items)) ovSp.items = [];
      if (!ovSp.gymOverrides || typeof ovSp.gymOverrides !== 'object') ovSp.gymOverrides = {};
      return ovSp;
    }
    return getOrCreateDraftSplit_(draft, ph);
  }

  function remapTrainingSplitsObject_(ts, remap) {
    if (!ts || typeof ts !== 'object' || !ts.splits || typeof ts.splits !== 'object') return;
    Object.keys(ts.splits).forEach(function (sId) {
      const sp = ts.splits[sId];
      if (!sp || typeof sp !== 'object') return;
      if (Array.isArray(sp.items)) {
        sp.items.forEach(function (it) {
          if (!it || typeof it !== 'object') return;
          if (Array.isArray(it.exerciseIds)) {
            it.exerciseIds = uniqueNonEmptyStrings_(it.exerciseIds.map(remap));
          }
          if (it.onlyGymId) {
            it.onlyGymId = remap(it.onlyGymId);
          }
        });
      }
      if (sp.gymOverrides && typeof sp.gymOverrides === 'object') {
        const nextOv = {};
        Object.keys(sp.gymOverrides).forEach(function (gId) {
          nextOv[remap(gId)] = sp.gymOverrides[gId];
        });
        sp.gymOverrides = nextOv;
      }
    });
  }

  function parseBoolSetting_(val, fallback) {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return val !== 0;
    const s = String(val === undefined || val === null ? '' : val).trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'ano' || s === 'yes' || s === 'pravda') return true;
    if (s === 'false' || s === '0' || s === 'ne' || s === 'no' || s === 'nepravda') return false;
    return fallback;
  }

  async function fetchWithTimeout_(url, options, timeoutMs) {
    const ms = timeoutMs || 20000;
    if (typeof AbortController === 'undefined') {
      return fetch(url, options);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(function () {
      try { ctrl.abort(); } catch (e) {}
    }, ms);
    try {
      const opts = Object.assign({}, options || {}, { signal: ctrl.signal });
      return await fetch(url, opts);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('Vypršel časový limit serveru (' + Math.round(ms / 1000) + ' s)');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function applySyncedSettings_(target, incoming) {
    if (!target || !incoming || typeof incoming !== 'object') return;
    if (incoming.ftp !== undefined) {
      const v = toNum(incoming.ftp);
      if (v > 0) target.ftp = Math.max(100, Math.round(v));
    }
    if (incoming.map !== undefined) {
      const v = toNum(incoming.map);
      if (v > 0) target.map = Math.max(150, Math.round(v));
    }
    if (incoming.vt1 !== undefined) {
      const v = toNum(incoming.vt1);
      if (v > 0) target.vt1 = Math.max(90, Math.round(v));
    }
    if (incoming.bodyWeightKg !== undefined) {
      const v = toNum(incoming.bodyWeightKg);
      if (v > 0) target.bodyWeightKg = Math.max(35, round1(v));
    }
    if (incoming.restCompound !== undefined) {
      const v = toNum(incoming.restCompound);
      if (v > 0) target.restCompound = Math.max(30, Math.round(v));
    }
    if (incoming.restIso !== undefined) {
      const v = toNum(incoming.restIso);
      if (v > 0) target.restIso = Math.max(20, Math.round(v));
    }
    if (incoming.bodyWeightManualOverride !== undefined) {
      target.bodyWeightManualOverride = parseBoolSetting_(incoming.bodyWeightManualOverride, !!target.bodyWeightManualOverride);
    }
    if (incoming.sound !== undefined) {
      target.sound = parseBoolSetting_(incoming.sound, !!target.sound);
    }
    if (incoming.voice !== undefined) {
      target.voice = parseBoolSetting_(incoming.voice, !!target.voice);
    }
    if (Object.prototype.hasOwnProperty.call(incoming, 'trainingSplits') && incoming.trainingSplits !== undefined) {
      target.trainingSplits = incoming.trainingSplits === null ? null : normalizeTrainingSplits_(incoming.trainingSplits);
    }
  }

  const CNS_PRIORITY_MAP = {
    'Dřepový vzor': 1,
    'Kyčelní ohyb': 2,
    'Vertikální tah': 3,
    'Horizontální tlak': 4,
    'Horizontální tah': 5,
    'Vertikální tlak': 6,
    'Tlakový vzor (ramena)': 6,
    'Alternativní tlak': 7,
    'Izolace přední': 8,
    'Izolace zadní': 9,
    'Izolace vršek': 10,
    'Biceps': 11,
    'Triceps': 12,
    'Zadní delty': 13,
    'Čistá flexe břicha': 14,
    'Spodní břicho / Flexe kyčle': 15,
    'Anti-rotace / Anti-extenze': 16,
    'Anti-rotace': 16,
    'Anti-úklon / Boční stabilita': 17,
    'Izolace adduktory': 18,
    'Izolace třísel (Addukce)': 18,
    'Izolace hýždí': 19,
    'Izolace bočních hýždí (Abdukce)': 19,
    'Lýtka': 20,
    'Přední strana holeně': 21
  };

  const MUSCLES = [
    'Prsa', 'Záda', 'Ramena', 'Biceps', 'Triceps',
    'Kvadricepsy', 'Hamstringy', 'Hýždě', 'Adduktory',
    'Spodní záda', 'Lýtka', 'Břicho'
  ];

  const PATTERNS = Object.keys(CNS_PRIORITY_MAP);

  const PATTERN_DEFAULTS = {
    'Dřepový vzor': { muscle: 'Kvadricepsy', metricType: 'reps', targetRir: 'RIR 1' },
    'Kyčelní ohyb': { muscle: 'Hamstringy', metricType: 'reps', targetRir: 'RIR 1' },
    'Vertikální tah': { muscle: 'Záda', metricType: 'reps', targetRir: 'RIR 1' },
    'Horizontální tlak': { muscle: 'Prsa', metricType: 'reps', targetRir: 'RIR 1' },
    'Horizontální tah': { muscle: 'Záda', metricType: 'reps', targetRir: 'RIR 1' },
    'Vertikální tlak': { muscle: 'Ramena', metricType: 'reps', targetRir: 'RIR 1' },
    'Tlakový vzor (ramena)': { muscle: 'Ramena', metricType: 'reps', targetRir: 'RIR 1' },
    'Alternativní tlak': { muscle: 'Prsa', metricType: 'reps', targetRir: 'RIR 1' },
    'Izolace přední': { muscle: 'Kvadricepsy', metricType: 'reps', targetRir: 'RIR 0' },
    'Izolace zadní': { muscle: 'Hamstringy', metricType: 'reps', targetRir: 'RIR 0' },
    'Izolace vršek': { muscle: 'Ramena', metricType: 'reps', targetRir: 'RIR 0' },
    'Biceps': { muscle: 'Biceps', metricType: 'reps', targetRir: 'RIR 0' },
    'Triceps': { muscle: 'Triceps', metricType: 'reps', targetRir: 'RIR 0' },
    'Zadní delty': { muscle: 'Ramena', metricType: 'reps', targetRir: 'RIR 0' },
    'Čistá flexe břicha': { muscle: 'Břicho', metricType: 'reps', targetRir: 'RIR 1' },
    'Spodní břicho / Flexe kyčle': { muscle: 'Břicho', metricType: 'reps', targetRir: 'RIR 1' },
    'Anti-rotace / Anti-extenze': { muscle: 'Břicho', metricType: 'time', targetRir: 'RIR 1' },
    'Anti-rotace': { muscle: 'Břicho', metricType: 'time', targetRir: 'RIR 1' },
    'Anti-úklon / Boční stabilita': { muscle: 'Břicho', metricType: 'time', targetRir: 'RIR 1' },
    'Izolace adduktory': { muscle: 'Adduktory', metricType: 'reps', targetRir: 'RIR 0' },
    'Izolace třísel (Addukce)': { muscle: 'Adduktory', metricType: 'reps', targetRir: 'RIR 0' },
    'Izolace hýždí': { muscle: 'Hýždě', metricType: 'reps', targetRir: 'RIR 0' },
    'Izolace bočních hýždí (Abdukce)': { muscle: 'Hýždě', metricType: 'reps', targetRir: 'RIR 0' },
    'Lýtka': { muscle: 'Lýtka', metricType: 'reps', targetRir: 'RIR 0' },
    'Přední strana holeně': { muscle: 'Lýtka', metricType: 'reps', targetRir: 'RIR 0' }
  };

  const SPORTS = [
    { id: 'ride', label: 'Kolo', showWatts: true, bodyMapCoeffs: { quads: 1.0, glutes: 0.45, calves: 0.35 } },
    { id: 'run', label: 'Běh', showWatts: 'optional', bodyMapCoeffs: { calves: 0.9, quads: 0.65, hamstrings: 0.6, glutes: 0.5, tibialis: 0.5 } },
    { id: 'airbike', label: 'Airbike / Trenažér', showWatts: true, bodyMapCoeffs: { quads: 0.9, glutes: 0.4, front_delts: 0.35, lats: 0.35 } },
    { id: 'hike', label: 'Turistika', showWatts: false, bodyMapCoeffs: { quads: 0.85, glutes: 0.65, calves: 0.6, hamstrings: 0.45 } },
    { id: 'ski', label: 'Lyže / Skialp', showWatts: false, bodyMapCoeffs: { quads: 0.9, glutes: 0.65, calves: 0.5, hamstrings: 0.45, abs: 0.25 } },
    { id: 'swim', label: 'Plavání', showWatts: false, bodyMapCoeffs: { lats: 0.75, front_delts: 0.65, triceps: 0.4 } },
    { id: 'racket', label: 'Rakety', showWatts: false, bodyMapCoeffs: { calves: 0.6, quads: 0.55, glutes: 0.4, forearms: 0.45, front_delts: 0.35 } },
    { id: 'other', label: 'Ostatní / HIIT', showWatts: 'optional', bodyMapCoeffs: { quads: 0.5, calves: 0.4, abs: 0.3 } },
    { id: 'kompenzace', label: 'Kompenzace', showWatts: false, bodyMapCoeffs: null }
  ];

  const SPORTS_BY_ID = {};
  SPORTS.forEach(function (sp) { SPORTS_BY_ID[sp.id] = sp; });

  const CANONICAL_SPORT_SET = new Set(Object.keys(SPORTS_BY_ID).concat(['big3']));

  function resolveActivitySport(act) {
    if (!act) return 'other';
    const rawType = String(act.type || '').trim().toLowerCase();
    if (CANONICAL_SPORT_SET.has(rawType)) return rawType;

    const ph = String(act.phase || '').trim().toUpperCase();
    const hay = (rawType + ' ' + String(act.detail || '')).toLowerCase();

    if (rawType.indexOf('big3') !== -1 || /mcgill|big\s*3/.test(hay)) return 'big3';
    if (ph === 'F7' || /kompenz|dekompres|streč|strec|mobil/.test(hay)) return 'kompenzace';
    if (/airbike|assault|elipti|veslo|\brow\b|rowing/.test(hay)) return 'airbike';
    if (/tenis|tennis|badminton|squash|padel|stoln|ping\s*pong|raket/.test(hay)) return 'racket';
    if (/běh|beh|\brun\b|running|trail/.test(hay)) return 'run';
    if (/skialp|lyž|lyz|běžk|bezk|\bski\b|snowboard/.test(hay)) return 'ski';
    if (/plav|swim/.test(hay)) return 'swim';
    if (/turist|výšlap|vyslap|chůz|chuz|hike|hiking|walk|trek/.test(hay)) return 'hike';
    if (/kolo|cyklist|zwift|mtb|gravel|silnič|silnic|trenaž|trenaz|\bz2\b|flush|ride|cycl/.test(hay)) return 'ride';
    return 'other';
  }

  function getSportMeta(sportCode) {
    const key = String(sportCode || '').trim().toLowerCase();
    return SPORTS_BY_ID[key] || SPORTS_BY_ID.other;
  }

  function renderActivitySportBadge(act) {
    if (!act) return '';
    const code = resolveActivitySport(act);
    if (code === 'big3' || code === 'kompenzace') return '';
    const meta = getSportMeta(code);
    return '<span class="badge">' + esc(meta.label) + '</span>';
  }

  function isTimeExercise(ex, slot) {
    if (ex && String(ex.metricType || '').toLowerCase() === 'time') return true;
    if (ex && String(ex.metricType || '').toLowerCase() === 'reps') return false;
    const presc = String((slot && slot.targetReps) || (ex && ex.targetSetsReps) || '');
    if (/\d+\s*(?:s|sek)\b/i.test(presc)) return true;
    const name = String((ex && (ex.name || ex.exerciseName)) || (slot && slot.slotName) || '');
    return /(plank|pallof|wall\s*sit|\bvis\b|dead\s*hang|\bhold\b|izometr|výdrž|vydrz)/i.test(name);
  }

  const DEFAULT_SCHEDULE = [
    { phase: 'Fáze 1', unit: 'Síla', focus: 'Full Body A', context: 'Po dni volna (F7), maximální připravenost CNS pro těžký silový stimul celého těla.' },
    { phase: 'Fáze 2', unit: 'Vytrvalost', focus: 'Delší objem – primárně Kolo (Zóna 2)', context: 'Zóna 2 pod VT1 (striktně ≤ 132 bpm). Při únavě po F1 ubrat 5–10 W.' },
    { phase: 'Fáze 3', unit: 'Síla', focus: 'Upper (Vršek)', context: 'Vršek regeneroval 48 hodin. Těžké vícekloubové cviky na RIR 1, izolace RIR 0.' },
    { phase: 'Fáze 4', unit: 'Intenzita', focus: 'VO2max Intervaly (primárně Kolo / Trenažér)', context: 'Nohy odpočívaly 72 hodin. Varianty 4A 30/15, 4B 4×4, 4C Hard-Start, 4D 30/30.' },
    { phase: 'Fáze 5', unit: 'Vytrvalost', focus: 'Kolo – Active Flush (Z1/Z2)', context: 'Aktivní regenerace po VO2max a podpora aerobního objemu.' },
    { phase: 'Fáze 6', unit: 'Síla', focus: 'Full Body B', context: 'Druhý silový stimul s důrazem na zadní řetězec. Při únavě po F4/F5 ubrat RDL.' },
    { phase: 'Fáze 7', unit: 'Kompenzace', focus: 'Volno + 18–20min celotělový kompenzační protokol', context: 'Úplné volno, regenerace CNS, kloubní hygiena a dekomprese páteře. McGill Big 3 vždy odděleně přes den (10:00–17:00) nebo PŘED kompenzací.' }
  ];

  function createDefaultState() {
    return {
      settings: {
        apiUrl: DEFAULT_API_URL,
        apiToken: DEFAULT_API_TOKEN,
        ftp: 265,
        map: 360,
        vt1: 132,
        bodyWeightKg: 96,
        bodyWeightManualOverride: false,
        sound: true,
        voice: true,
        restCompound: 150,
        restIso: 75,
        showBig3: false,
        trainingSplits: null,
        exerciseRestSec: {}, // lokální vlastní pauza per exerciseId (mimo SYNCED_SETTING_KEYS)
        exerciseWeightStep: {} // lokální vlastní krok zátěže (kg) per exerciseId (mimo SYNCED_SETTING_KEYS)
      },
      ui: {
        activeTab: 'workout',
        currentPhaseIdx: 0,
        readiness: 'full', // full | mild | high
        readinessDate: todayISO(),
        readinessManualOverride: false,
        cnsCardCollapsed: true,
        activeGymId: '',
        activeSlotChoices: {}, // { [slotId]: exerciseId } pro rozjetý trénink
        activeSlotChoicesDate: todayISO(),
        extraExercisesByPhase: {}, // { 'F1': ['EX_12'], ... } denní ad-hoc cviky
        extraExercisesDate: todayISO(),
        completedEarlyCards: {}, // { [cardKey]: number | true } denní cíleně ukončené/přeskočené cviky (timestamp nebo starší boolean)
        completedEarlyDate: todayISO(),
        finishedPhasesToday: {}, // { [phaseCode]: true } denně potvrzené dokončené fáze
        finishedPhasesDate: todayISO(),
        dailySplitOverrides: {}, // { [phaseCode]: splitId } jednorázové denní přepnutí splitu
        dailySplitOverridesDate: todayISO(),
        supersetOverrides: {}, // { 'F3:F3_03+F3_04': true | false }
        skippedPhases: {},     // { '2026-W49': ['F4'] } lokálně přeskočené fáze v aktuálním týdnu
        dismissedExtraIds: {}, // { [activityId]: true } lokálně skryté nezařazené aktivity (Extra)
        sessionTimes: {},      // { [isoDate]: { firstAt: ms, lastAt: ms } }
        pauseAutoPullUntil: 0, // ochrana proti přepsání lokálně naimportované zálohy při reloadu
        lastSyncAt: '',
        syncStatus: 'idle' // idle | syncing | online | pending | error
      },
      data: {
        schedule: DEFAULT_SCHEDULE.slice(),
        planSlots: [],
        gyms: [],
        catalog: [],
        strengthLogs: [],
        activityLogs: [],
        wellnessLogs: [],
        weightHistory: [],
        latestWellness: null,
        big3Dates: []
      },
      outbox: []
    };
  }

  function computeWellnessSummary(wellnessLogs, fallbackSummary) {
    const fb = (fallbackSummary && typeof fallbackSummary === 'object') ? fallbackSummary : null;
    if (!Array.isArray(wellnessLogs) || !wellnessLogs.length) return fb;

    const byDate = {};
    wellnessLogs.forEach(function (r) {
      if (!r || !r.date) return;
      const d = String(r.date).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      byDate[d] = Object.assign({}, r, { date: d });
    });
    const sorted = Object.values(byDate).sort(function (a, b) {
      return a.date.localeCompare(b.date);
    });
    if (!sorted.length) return fb;

    const latestDate = sorted[sorted.length - 1].date;
    function isFresh(d) {
      const age = daysBetween(d, latestDate);
      return age !== null && age >= 0 && age <= 2;
    }
    function pickLatestFresh(field, allowZeroOrNeg) {
      for (let i = sorted.length - 1; i >= 0; i--) {
        const row = sorted[i];
        if (!isFresh(row.date)) break;
        const v = toOptNum(row[field]);
        if (v !== null && (allowZeroOrNeg || v > 0)) {
          return { value: v, date: row.date, index: i };
        }
      }
      return null;
    }
    function computeBaseline(matchObj, field) {
      if (!matchObj) return { avg28: null, avg7: null };
      const prior = [];
      const upto = [];
      for (let i = 0; i <= matchObj.index; i++) {
        const v = toOptNum(sorted[i][field]);
        if (v !== null && v > 0) {
          const item = { date: sorted[i].date, val: v };
          upto.push(item);
          if (i < matchObj.index) prior.push(item);
        }
      }
      const in28 = prior.filter(function (it) {
        const d = daysBetween(it.date, matchObj.date);
        return d !== null && d >= 1 && d <= 28;
      });
      const baseRows = in28.length >= 4 ? in28 : prior.slice(-28);
      const avg28 = baseRows.length > 0
        ? round1(baseRows.reduce(function (s, it) { return s + it.val; }, 0) / baseRows.length)
        : null;
      const last7 = upto.filter(function (it) {
        const d = daysBetween(it.date, matchObj.date);
        return d !== null && d >= 0 && d <= 6;
      });
      const avg7 = last7.length > 0
        ? round1(last7.reduce(function (s, it) { return s + it.val; }, 0) / last7.length)
        : null;
      let sd28 = null;
      if (baseRows.length >= 2) {
        const meanRaw = baseRows.reduce(function (s, it) { return s + it.val; }, 0) / baseRows.length;
        const variance = baseRows.reduce(function (s, it) {
          const diff = it.val - meanRaw;
          return s + diff * diff;
        }, 0) / baseRows.length;
        sd28 = round1(Math.sqrt(variance));
      }
      return { avg28: avg28, avg7: avg7, sd28: sd28, count28: in28.length };
    }

    const hrvM = pickLatestFresh('hrv', false);
    const rhrM = pickLatestFresh('rhr', false);
    const sleepHM = pickLatestFresh('sleepHours', false);
    const sleepScM = pickLatestFresh('sleepScore', false);
    let weightM = pickLatestFresh('weight', false);
    if (!weightM || weightM.value < 35) {
      for (let i = sorted.length - 1; i >= 0; i--) {
        const wv = toOptNum(sorted[i].weight);
        if (wv !== null && wv >= 35) {
          weightM = { value: wv, date: sorted[i].date, index: i };
          break;
        }
      }
    }
    const ctlM = pickLatestFresh('ctl', true);
    const atlM = pickLatestFresh('atl', true);
    const tsbM = pickLatestFresh('tsb', true);
    const rampM = pickLatestFresh('rampRate', true);

    const hrvBase = computeBaseline(hrvM, 'hrv');
    const rhrBase = computeBaseline(rhrM, 'rhr');

    const hrv = hrvM ? round1(hrvM.value) : null;
    const hrvDate = hrvM ? hrvM.date : latestDate;
    const hrv28dAvg = hrvBase.avg28;
    const hrv7dAvg = hrvBase.avg7;
    const hrv28dSd = hrvBase.sd28;
    const hrvDeltaPct = (hrv !== null && hrv28dAvg > 0) ? round1(((hrv - hrv28dAvg) / hrv28dAvg) * 100) : null;
    const hrv7dDeltaPct = (hrv7dAvg !== null && hrv28dAvg > 0) ? round1(((hrv7dAvg - hrv28dAvg) / hrv28dAvg) * 100) : null;

    const rhr = rhrM ? round1(rhrM.value) : null;
    const rhr28dAvg = rhrBase.avg28;
    const rhrDeltaBpm = (rhr !== null && rhr28dAvg !== null) ? round1(rhr - rhr28dAvg) : null;

    const sleepHours = sleepHM ? round1(sleepHM.value) : null;
    const sleepScore = sleepScM ? Math.round(sleepScM.value) : null;
    const fbWeight = fb ? toOptNum(fb.weight) : null;
    const rawWeight = weightM ? weightM.value : fbWeight;
    const weight = (rawWeight !== null && rawWeight >= 35) ? round1(rawWeight) : null;
    const ctl = ctlM ? round1(ctlM.value) : null;
    const atl = atlM ? round1(atlM.value) : null;
    const tsb = tsbM ? round1(tsbM.value) : null;
    const rampRate = rampM ? round1(rampM.value) : null;

    const recentSleepRows = sorted.filter(function (r) {
      const gap = daysBetween(r.date, latestDate);
      const sh = toOptNum(r.sleepHours);
      return gap !== null && gap >= 0 && gap <= 3 && sh !== null && sh > 0;
    });
    let consecShortSleep = 0;
    for (let si = recentSleepRows.length - 1; si >= 0; si--) {
      const sh = toOptNum(recentSleepRows[si].sleepHours);
      if (sh === null || sh <= 0 || sh >= 6.5) break;
      if (consecShortSleep > 0) {
        const stepGap = daysBetween(recentSleepRows[si].date, recentSleepRows[si + 1].date);
        if (stepGap !== 1) break;
      }
      consecShortSleep++;
    }
    const hasSleepDebt = consecShortSleep >= 3;

    const useHrvSd = hrv !== null && hrv28dAvg !== null && hrvBase.count28 >= 14 && hrv28dSd !== null;
    const effHrvSd = useHrvSd ? Math.max(3, hrv28dSd) : null;
    const modHrv = useHrvSd ? (hrv <= hrv28dAvg - 1.0 * effHrvSd) : (hrvDeltaPct !== null && hrvDeltaPct <= -8);
    const sharpHrv = useHrvSd ? (hrv <= hrv28dAvg - 1.5 * effHrvSd) : (hrvDeltaPct !== null && hrvDeltaPct <= -14);
    const dropHrv7d = (useHrvSd && hrv7dAvg !== null) ? (hrv7dAvg <= hrv28dAvg - 0.75 * effHrvSd) : (hrv7dDeltaPct !== null && hrv7dDeltaPct <= -8);
    const mildHrv = useHrvSd ? (hrv <= hrv28dAvg - 0.5 * effHrvSd) : (hrvDeltaPct !== null && hrvDeltaPct <= -5);

    const hasFreshAny = (hrv !== null || rhr !== null || sleepHours !== null || tsb !== null);
    const modRhr = rhrDeltaBpm !== null && rhrDeltaBpm >= 4;
    const modSleep = sleepHours !== null && sleepHours > 0 && sleepHours < 6.0;
    const modTsb = tsb !== null && tsb <= -12;
    const moderateCount = (modHrv ? 1 : 0) + (modRhr ? 1 : 0) + (modSleep ? 1 : 0) + (hasSleepDebt ? 1 : 0) + (modTsb ? 1 : 0);
    const hasConfirming = (rhrDeltaBpm !== null && rhrDeltaBpm >= 3) || (sleepHours !== null && sleepHours > 0 && sleepHours < 6.5) || (tsb !== null && tsb <= -12);

    const isRed = (tsb !== null && tsb <= -20) ||
      dropHrv7d ||
      (sharpHrv && hasConfirming) ||
      moderateCount >= 2;
    const isAmber = !isRed && (
      sharpHrv ||
      moderateCount >= 1 ||
      (mildHrv && sleepHours !== null && sleepHours > 0 && sleepHours < 6.5)
    );
    const cnsStatus = isRed ? 'red' : (isAmber ? 'amber' : (hasFreshAny ? 'green' : 'neutral'));

    const cnsReasons = [];
    if (isRed || isAmber) {
      if (hrvDeltaPct !== null && (modHrv || (mildHrv && sleepHours !== null && sleepHours > 0 && sleepHours < 6.5))) {
        cnsReasons.push('HRV −' + Math.round(Math.abs(hrvDeltaPct)) + ' % vs 28d Ø');
      }
      if (dropHrv7d && hrv7dDeltaPct !== null) {
        cnsReasons.push('7d HRV −' + Math.round(Math.abs(hrv7dDeltaPct)) + ' %');
      }
      if (rhrDeltaBpm !== null && (rhrDeltaBpm >= 4 || (rhrDeltaBpm >= 3 && sharpHrv))) {
        cnsReasons.push('RHR +' + fmtCZ(rhrDeltaBpm, 1) + ' bpm');
      }
      if (hasSleepDebt) {
        cnsReasons.push('Spánkový dluh (3+ noci < 6,5 h)');
      }
      if (sleepHours !== null && sleepHours > 0 && (sleepHours < 6.0 || (sleepHours < 6.5 && mildHrv))) {
        cnsReasons.push('Spánek ' + fmtCZ(sleepHours, 1) + ' h');
      }
      if (tsb !== null && tsb <= -12) {
        cnsReasons.push('TSB −' + Math.round(Math.abs(tsb)));
      }
    }

    return {
      date: latestDate,
      hrvDate: hrvDate,
      hrv: hrv,
      hrv7dAvg: hrv7dAvg,
      hrv28dAvg: hrv28dAvg,
      hrv28dSd: hrv28dSd,
      hrvDeltaPct: hrvDeltaPct,
      hrv7dDeltaPct: hrv7dDeltaPct,
      rhr: rhr,
      rhr28dAvg: rhr28dAvg,
      rhrDeltaBpm: rhrDeltaBpm,
      sleepHours: sleepHours,
      sleepScore: sleepScore,
      sleepDebt: hasSleepDebt,
      weight: weight,
      ctl: ctl,
      atl: atl,
      tsb: tsb,
      rampRate: rampRate,
      cnsStatus: cnsStatus,
      cnsReasons: cnsReasons
    };
  }

  function normalizeState(parsed) {
    const def = createDefaultState();
    const p = parsed && typeof parsed === 'object' ? parsed : {};
    const pData = p.data && typeof p.data === 'object' ? p.data : {};
    const rawWellness = Array.isArray(pData.wellnessLogs)
      ? pData.wellnessLogs
      : (pData.logs && Array.isArray(pData.logs.wellness) ? pData.logs.wellness : []);
    const rawLatestWellness = pData.latestWellness && typeof pData.latestWellness === 'object'
      ? pData.latestWellness
      : null;
    const computedLatestWellness = computeWellnessSummary(rawWellness, rawLatestWellness);
    const normalized = {
      settings: Object.assign({}, def.settings, p.settings || {}),
      ui: Object.assign({}, def.ui, p.ui || {}, {
        activeTab: (p.ui && p.ui.activeTab === 'big3') ? 'workout' : ((p.ui && p.ui.activeTab) || def.ui.activeTab)
      }),
      data: {
        schedule: Array.isArray(pData.schedule) && pData.schedule.length ? pData.schedule : def.data.schedule,
        planSlots: Array.isArray(pData.planSlots) ? pData.planSlots : [],
        gyms: Array.isArray(pData.gyms) ? pData.gyms : [],
        catalog: Array.isArray(pData.catalog) ? pData.catalog : [],
        strengthLogs: Array.isArray(pData.strengthLogs) ? pData.strengthLogs : [],
        activityLogs: Array.isArray(pData.activityLogs) ? pData.activityLogs : [],
        wellnessLogs: rawWellness,
        weightHistory: Array.isArray(pData.weightHistory) ? pData.weightHistory : [],
        latestWellness: computedLatestWellness,
        big3Dates: Array.isArray(pData.big3Dates) ? pData.big3Dates : []
      },
      outbox: Array.isArray(p.outbox) ? p.outbox : []
    };
    if (!normalized.ui.activeSlotChoices || typeof normalized.ui.activeSlotChoices !== 'object') {
      normalized.ui.activeSlotChoices = {};
    }
    if (!normalized.ui.extraExercisesByPhase || typeof normalized.ui.extraExercisesByPhase !== 'object') {
      normalized.ui.extraExercisesByPhase = {};
    }
    if (!normalized.ui.completedEarlyCards || typeof normalized.ui.completedEarlyCards !== 'object') {
      normalized.ui.completedEarlyCards = {};
    }
    if (!normalized.ui.finishedPhasesToday || typeof normalized.ui.finishedPhasesToday !== 'object') {
      normalized.ui.finishedPhasesToday = {};
    }
    if (!normalized.ui.dailySplitOverrides || typeof normalized.ui.dailySplitOverrides !== 'object') {
      normalized.ui.dailySplitOverrides = {};
    }
    if (!normalized.settings.exerciseRestSec || typeof normalized.settings.exerciseRestSec !== 'object') {
      normalized.settings.exerciseRestSec = {};
    }
    if (!normalized.settings.exerciseWeightStep || typeof normalized.settings.exerciseWeightStep !== 'object') {
      normalized.settings.exerciseWeightStep = {};
    }
    if (normalized.settings.trainingSplits !== null && normalized.settings.trainingSplits !== undefined) {
      normalized.settings.trainingSplits = normalizeTrainingSplits_(normalized.settings.trainingSplits);
    } else {
      normalized.settings.trainingSplits = null;
    }
    if (!normalized.ui.supersetOverrides || typeof normalized.ui.supersetOverrides !== 'object') {
      normalized.ui.supersetOverrides = {};
    }
    if (!normalized.ui.skippedPhases || typeof normalized.ui.skippedPhases !== 'object') {
      normalized.ui.skippedPhases = {};
    }
    if (!normalized.ui.dismissedExtraIds || typeof normalized.ui.dismissedExtraIds !== 'object') {
      normalized.ui.dismissedExtraIds = {};
    }
    if (!normalized.ui.sessionTimes || typeof normalized.ui.sessionTimes !== 'object') {
      normalized.ui.sessionTimes = {};
    }
    normalized.ui.pauseAutoPullUntil = Math.max(0, toNum(normalized.ui.pauseAutoPullUntil));
    // Sjednocení bodyWeightKg (výchozí 96 kg; migrace starého aliasu bodyweight a auto-sync z latestWellness.weight bez ručního override)
    const pSet = p.settings || {};
    normalized.settings.showBig3 = parseBoolSetting_(pSet.showBig3, false);
    normalized.settings.bodyWeightManualOverride = parseBoolSetting_(pSet.bodyWeightManualOverride, false);
    const wellnessW = computedLatestWellness ? toNum(computedLatestWellness.weight) : 0;
    if (!normalized.settings.bodyWeightManualOverride && wellnessW >= 35) {
      normalized.settings.bodyWeightKg = round1(wellnessW);
    } else if (pSet.bodyWeightKg !== undefined && toNum(pSet.bodyWeightKg) > 0) {
      normalized.settings.bodyWeightKg = toNum(pSet.bodyWeightKg);
    } else if (pSet.bodyweight !== undefined && toNum(pSet.bodyweight) > 0) {
      normalized.settings.bodyWeightKg = toNum(pSet.bodyweight);
    } else {
      normalized.settings.bodyWeightKg = 96;
    }
    delete normalized.settings.bodyweight;
    // Bezpečná kontrola rozsahu currentPhaseIdx
    const schedLen = normalized.data.schedule.length || 7;
    if (typeof normalized.ui.currentPhaseIdx !== 'number' || normalized.ui.currentPhaseIdx < 0 || normalized.ui.currentPhaseIdx >= schedLen) {
      normalized.ui.currentPhaseIdx = 0;
    }
    // Automatický reset připravenosti (readiness) a denních voleb slotů na nový den
    const today = todayISO();
    if (normalized.ui.readinessDate !== today) {
      normalized.ui.readiness = 'full';
      normalized.ui.readinessDate = today;
      normalized.ui.readinessManualOverride = false;
    }
    const lwDate = computedLatestWellness && (computedLatestWellness.hrvDate || computedLatestWellness.date);
    const lwAge = lwDate ? daysBetween(lwDate, today) : null;
    if (!normalized.ui.readinessManualOverride && computedLatestWellness && computedLatestWellness.cnsStatus && (lwAge === null || (lwAge >= 0 && lwAge <= 2))) {
      const cns = String(computedLatestWellness.cnsStatus).toLowerCase();
      if (cns === 'green') normalized.ui.readiness = 'full';
      else if (cns === 'amber') normalized.ui.readiness = 'mild';
      else if (cns === 'red') normalized.ui.readiness = 'high';
    }
    if (normalized.ui.activeSlotChoicesDate !== today) {
      normalized.ui.activeSlotChoices = {};
      normalized.ui.activeSlotChoicesDate = today;
    }
    if (normalized.ui.extraExercisesDate !== today) {
      normalized.ui.extraExercisesByPhase = {};
      normalized.ui.extraExercisesDate = today;
    }
    if (normalized.ui.completedEarlyDate !== today) {
      normalized.ui.completedEarlyCards = {};
      normalized.ui.completedEarlyDate = today;
    }
    if (normalized.ui.finishedPhasesDate !== today) {
      normalized.ui.finishedPhasesToday = {};
      normalized.ui.finishedPhasesDate = today;
    }
    if (normalized.ui.dailySplitOverridesDate !== today) {
      normalized.ui.dailySplitOverrides = {};
      normalized.ui.dailySplitOverridesDate = today;
    }
    return normalized;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      return normalizeState(JSON.parse(raw));
    } catch (err) {
      console.warn('Chyba načtení localStorage, používám výchozí stav:', err);
      return createDefaultState();
    }
  }

  /* ==================== UTILITY ==================== */

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function dateToISO(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function todayISO() {
    return dateToISO(new Date());
  }

  function shiftDateISO(iso, deltaDays) {
    const d = parseISODate(iso || todayISO());
    if (!d) return todayISO();
    d.setDate(d.getDate() + deltaDays);
    return dateToISO(d);
  }

  function formatDateCZ(iso) {
    if (!iso) return '—';
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(iso);
    return parseInt(m[3], 10) + '. ' + parseInt(m[2], 10) + '. ' + m[1];
  }

  function formatDateShortCZ(iso) {
    if (!iso) return '—';
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(iso);
    return parseInt(m[3], 10) + '. ' + parseInt(m[2], 10) + '.';
  }

  function formatDaysAgoCZ(days) {
    if (days === null || days === undefined) return '—';
    if (days === 0) return 'dnes';
    if (days === 1) return 'včera';
    return 'před ' + days + ' dny';
  }

  function parseISODate(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), 12, 0, 0);
  }

  function daysBetween(isoFrom, isoTo) {
    const a = parseISODate(isoFrom);
    const b = parseISODate(isoTo || todayISO());
    if (!a || !b) return null;
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function getISOWeekInfo(iso) {
    const d = parseISODate(iso);
    if (!d) return { year: 0, week: 0, key: '' };
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
    const year = date.getUTCFullYear();
    return {
      year: year,
      week: week,
      key: year + ' - T' + String(week).padStart(2, '0')
    };
  }

  function formatWeekLabelCZ(weekKey, refTodayIso) {
    const k = String(weekKey || '').trim();
    if (!k) return '—';
    const ref = refTodayIso || todayISO();
    const curWk = getISOWeekInfo(ref).key;
    const prevWk = getISOWeekInfo(shiftDateISO(ref, -7)).key;
    if (k === curWk) return 'Tento týden';
    if (k === prevWk) return 'Minulý týden';
    const m = k.match(/^(\d{4})\s*-\s*T(\d{1,2})$/);
    if (!m) return k;
    const yr = parseInt(m[1], 10);
    const wk = parseInt(m[2], 10);
    const jan4 = new Date(Date.UTC(yr, 0, 4));
    const jan4Dow = jan4.getUTCDay() || 7;
    const mon = new Date(Date.UTC(yr, 0, 4 - (jan4Dow - 1) + (wk - 1) * 7));
    return 'T' + String(wk).padStart(2, '0') + ' • ' + mon.getUTCDate() + '.\u00A0' + (mon.getUTCMonth() + 1) + '.';
  }

  function uid(prefix) {
    const rnd = Math.random().toString(36).slice(2, 7);
    const ts = Date.now().toString(36).slice(-4);
    return (prefix ? prefix + '_' : '') + ts + rnd;
  }

  function toNum(v) {
    if (typeof v === 'number') return isNaN(v) ? 0 : v;
    const n = parseFloat(String(v === null || v === undefined ? '' : v).replace(',', '.'));
    return isNaN(n) ? 0 : n;
  }

  function round1(n) { return Math.round(n * 10) / 10; }
  function round2(n) { return Math.round(n * 100) / 100; }

  function fmtCZ(val, maxDec, fixed) {
    if (val === null || val === undefined || val === '') return '—';
    const n = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.'));
    if (!isFinite(n)) return '—';
    const dec = maxDec === undefined ? 2 : Math.max(0, Math.round(maxDec));
    const factor = Math.pow(10, dec);
    let clean = Math.round(n * factor) / factor;
    if (Object.is(clean, -0) || clean === 0) clean = 0;
    if (fixed) return clean.toFixed(dec).replace('.', ',');
    return String(clean).replace('.', ',');
  }

  function resolveDefaultTargetRir(rirStr) {
    const s = String(rirStr === null || rirStr === undefined ? '' : rirStr);
    const rngMatch = s.match(/\b([0-3])\s*[–\-]\s*([0-3])\b/);
    if (rngMatch) {
      const a = parseInt(rngMatch[1], 10);
      const b = parseInt(rngMatch[2], 10);
      const lo = Math.min(a, b);
      // U rozsahu RIR 0–1 nepředvyplňuj agresivně červené RIR 0, výchozí je RIR 1
      return lo === 0 ? '1' : String(lo);
    }
    const singleMatch = s.match(/\b([0-3])\b/);
    return singleMatch ? singleMatch[1] : '1';
  }

  function resolveMinAllowedRir(rirStr) {
    const s = String(rirStr === null || rirStr === undefined ? '' : rirStr);
    const rngMatch = s.match(/\b([0-3])\s*[–\-]\s*([0-3])\b/);
    if (rngMatch) {
      return Math.min(parseInt(rngMatch[1], 10), parseInt(rngMatch[2], 10));
    }
    const singleMatch = s.match(/\b([0-3])\b/);
    return singleMatch ? parseInt(singleMatch[1], 10) : 1;
  }

  function isBodyweightPlaceholderExercise(ex) {
    if (!ex || ex.resistanceType !== 'Volna_Vaha') return false;
    if (isWeightedBodyweightName(ex.name, ex.resistanceType)) return true;
    const n = String(ex.name || '').toLowerCase();
    return /(hyperextenz|back\s*ext|zkracova|crunch|plank|prkno|\bvis\b|hang|vlastn[ií]\s*v[aá]h|leg\s*raise|přednož|prednoz|nordic|copenhagen)/i.test(n);
  }

  function calcE1RM(weight, reps) {
    const w = Math.max(0, toNum(weight));
    const r = Math.max(0, toNum(reps));
    if (w <= 0 || r <= 0) return 0;
    if (r === 1) return round1(w);
    const effReps = Math.min(r, 15);
    return round1(w * (1 + effReps / 30));
  }

  function calcProgressScore(weight, reps) {
    const w = Math.max(0, toNum(weight));
    const r = Math.max(0, toNum(reps));
    if (w <= 0 || r <= 0) return 0;
    if (r === 1) return round2(w);
    const effReps = r <= 15 ? r : (15 + (r - 15) * 0.5);
    return round2(w * (1 + effReps / 30));
  }

  function hasPendingUnsentOutbox_(outbox) {
    return Array.isArray(outbox) && outbox.some(function (it) { return !!(it && !it._lastError); });
  }

  function calcTonnage(weight, reps) {
    return round2(Math.max(0, toNum(weight)) * Math.max(0, toNum(reps)));
  }

  function computeMachineKey(resistanceType, gymName, exerciseName) {
    if (resistanceType === 'Volna_Vaha' || !gymName) return String(exerciseName || '').trim();
    return String(gymName).trim() + ' - ' + String(exerciseName || '').trim();
  }

  function getCnsPriority(pattern) {
    return CNS_PRIORITY_MAP[pattern] !== undefined ? CNS_PRIORITY_MAP[pattern] : 99;
  }

  function phaseIdxToSplitKey(idx) {
    if (idx === 0) return 'Full Body (A)';
    if (idx === 2) return 'Upper';
    if (idx === 5) return 'Full Body (B)';
    return '';
  }

  function phaseIdxToCode(idx) {
    return 'F' + (idx + 1);
  }

  function isWeightedBodyweightName(name, resistanceType) {
    if (resistanceType && resistanceType !== 'Volna_Vaha') return false;
    const n = String(name || '').toLowerCase();
    if (/(kladk|asist|stroj|machine)/i.test(n)) return false;
    return /(dip|dipy|bradl|shyb|pull[\s-]?up|chin[\s-]?up|klik|muscle[\s-]?up)/i.test(n);
  }

  function isDumbbellOrKbName(name) {
    return /(jednoruč|jednoruc|dumbbell|\bdb\b|kettlebell|\bkb\b|ez\s*osa|unilat)/i.test(String(name || ''));
  }

  function centerChipHorizontally(chip) {
    const strip = chip && chip.closest ? chip.closest('.scroll-strip, .subtab-bar') : null;
    if (!strip) return;
    const chipLeft = chip.offsetLeft - (chip.offsetParent === strip ? 0 : strip.offsetLeft);
    const targetLeft = chipLeft - (strip.clientWidth - chip.offsetWidth) / 2;
    strip.scrollLeft = Math.max(0, targetLeft);
  }

  function computeBackoffWeight(weight, isSys, bw) {
    const w = Math.max(0, toNum(weight));
    const bodyW = Math.max(0, toNum(bw));
    if (isSys && bodyW > 0) {
      const sysTarget = (bodyW + w) * 0.85;
      return Math.max(0, Math.round((sysTarget - bodyW) / 2.5) * 2.5);
    }
    if (w <= 0) return 0;
    const step = w < 25 ? 1.25 : 2.5;
    return Math.max(0, Math.round((w * 0.85) / step) * step);
  }

  function parseTargetSetsRange_(targetSetsReps) {
    const raw = String(targetSetsReps === null || targetSetsReps === undefined ? '' : targetSetsReps).trim();
    if (!raw) return { min: 2, max: 2, raw: '2' };
    const mRange = raw.match(/^\s*(\d+)\s*[–\-]\s*(\d+)(?:\s*(?:[×xX*]|sér).*)?$/i);
    if (mRange) {
      const a = Math.max(1, Math.min(20, parseInt(mRange[1], 10)));
      const b = Math.max(1, Math.min(20, parseInt(mRange[2], 10)));
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      return { min: min, max: max, raw: min === max ? String(min) : (min + '–' + max) };
    }
    const n = Math.max(1, Math.min(20, parseTargetSetsCount(raw)));
    return { min: n, max: n, raw: String(n) };
  }

  function parseTargetSetsCount(targetSetsReps) {
    const raw = String(targetSetsReps || '').trim();
    if (!raw) return 2;
    const m = raw.match(/^\s*(\d+)\s*[×xX*]/);
    if (m) return Math.max(1, parseInt(m[1], 10));
    const m2 = raw.match(/(\d+)\s*sér/i);
    if (m2) return Math.max(1, parseInt(m2[1], 10));
    // Samostatné číslo nebo rozsah z Plan_Sloty (např. "3", "2–3", "1-2", "1")
    const m3 = raw.match(/^(\d+)(?:\s*[–\-]\s*\d+)?$/);
    if (m3) return Math.max(1, parseInt(m3[1], 10));
    return 2; // výchozí 2 pracovní série (Top + Back-off)
  }

  function toOptNum(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isNaN(v) ? null : v;
    const n = parseFloat(String(v).replace(',', '.'));
    return isNaN(n) ? null : n;
  }

  /**
   * Vrací vytrvalostní metriky z jednoho záznamu Log_Aktivity.
   * Prioritně čte strukturovaná číselná pole z API v2.4 (avgHr, avgWatts, npWatts, ef, decouplingPct, durationMin),
   * se zpětně kompatibilním fallbackem pro starší textové záznamy.
   */
  function parseEnduranceMetrics(act) {
    const a = act || {};
    const detail = String(a.detail || '');
    const value = String(a.value !== undefined ? a.value : '');
    const note = String(a.note || '');

    const rawDur = toOptNum(a.durationMin);
    let durationMin = rawDur !== null && rawDur > 0 ? Math.round(rawDur) : 0;
    if (!durationMin) {
      const minMatch = value.match(/(\d+(?:[.,]\d+)?)\s*min/i) || detail.match(/(\d+(?:[.,]\d+)?)\s*min/i);
      if (minMatch) durationMin = Math.round(toNum(minMatch[1]));
    }

    const rawAvgW = toOptNum(a.avgWatts);
    let avgWatts = rawAvgW !== null && rawAvgW > 0 ? Math.round(rawAvgW) : 0;
    if (!avgWatts) {
      const wMatch = value.match(/(?:^|\|\s*|avg\s*)(\d+(?:[.,]\d+)?)\s*W\b/i);
      if (wMatch && !/MAP\s*\d+\s*W/i.test(value)) {
        avgWatts = Math.round(toNum(wMatch[1]));
      } else if (/MAP/i.test(value)) {
        const explicitAvg = value.match(/(\d+(?:[.,]\d+)?)\s*W\s*(?:\||$|avg)/i);
        if (explicitAvg && value.indexOf('|') !== -1) avgWatts = Math.round(toNum(explicitAvg[1]));
      }
    }

    const rawNpW = toOptNum(a.npWatts);
    const npWatts = rawNpW !== null && rawNpW > 0 ? Math.round(rawNpW) : 0;

    const rawHr = toOptNum(a.avgHr);
    let avgHr = rawHr !== null && rawHr > 0 ? Math.round(rawHr) : 0;
    if (!avgHr) {
      const hrMatch = value.match(/(\d+(?:[.,]\d+)?)\s*(?:bpm|t\/m|HR)/i) || note.match(/(\d+(?:[.,]\d+)?)\s*(?:bpm|t\/m)/i);
      if (hrMatch) avgHr = Math.round(toNum(hrMatch[1]));
    }

    const rawDec = toOptNum(a.decouplingPct);
    const decouplingPct = rawDec !== null ? round1(rawDec) : null;

    const sportCode = resolveActivitySport(a);
    const sportMeta = getSportMeta(sportCode);
    const sport = sportCode === 'big3' ? 'Big 3' : sportMeta.label;

    const rawLoad = toOptNum(a.load);
    let load = rawLoad !== null && rawLoad > 0 ? Math.round(rawLoad) : 0;
    if (!load) {
      const loadMatch = value.match(/Load\s+(\d+(?:[.,]\d+)?)/i) || note.match(/Load\s+(\d+(?:[.,]\d+)?)/i);
      if (loadMatch) load = Math.round(toNum(loadMatch[1]));
    }

    const rawMaxHr = toOptNum(a.maxHr);
    const maxHr = rawMaxHr !== null && rawMaxHr > 0 ? Math.round(rawMaxHr) : 0;
    const rawZ5 = toOptNum(a.z5Min);
    const z5Min = rawZ5 !== null && rawZ5 > 0 ? round1(rawZ5) : 0;
    const rawHrrc = toOptNum(a.hrrc);
    const hrrc = rawHrrc !== null && rawHrrc > 0 ? Math.round(rawHrrc) : 0;
    const rawCad = toOptNum(a.avgCadence);
    const avgCadence = rawCad !== null && rawCad > 0 ? Math.round(rawCad) : 0;

    const rawEf = toOptNum(a.ef);
    const powerForEf = npWatts > 0 ? npWatts : avgWatts;
    const computedEf = (powerForEf > 0 && avgHr > 0) ? round2(powerForEf / avgHr) : 0;
    const ef = computedEf > 0 ? computedEf : (rawEf !== null && rawEf > 0 ? round2(rawEf) : 0);

    return {
      durationMin: durationMin,
      avgWatts: avgWatts,
      npWatts: npWatts,
      avgHr: avgHr,
      decouplingPct: decouplingPct,
      sportCode: sportCode,
      sport: sport,
      ef: ef,
      load: load,
      maxHr: maxHr,
      z5Min: z5Min,
      hrrc: hrrc,
      avgCadence: avgCadence
    };
  }

  function computeActivityEf(act) {
    return parseEnduranceMetrics(act).ef;
  }

  function renderActivityMetricPills(act) {
    const m = parseEnduranceMetrics(act);
    const pills = [];
    if (m.durationMin > 0) pills.push('<span class="badge tabular">' + m.durationMin + '\u00A0min</span>');
    if (m.avgHr > 0) pills.push('<span class="badge badge-red tabular">' + m.avgHr + '\u00A0bpm</span>');
    if (m.avgWatts > 0) pills.push('<span class="badge badge-gold tabular">' + m.avgWatts + '\u00A0W</span>');
    const bw = TOS && typeof TOS.getBodyWeightKg === 'function' ? TOS.getBodyWeightKg() : (TOS && TOS.state && TOS.state.settings ? toNum(TOS.state.settings.bodyWeightKg) : 0);
    if (m.avgWatts > 0 && bw > 0) pills.push('<span class="badge badge-blue tabular">' + fmtCZ(m.avgWatts / bw, 2, true) + '\u00A0W/kg</span>');
    if (m.npWatts > 0 && m.npWatts !== m.avgWatts) pills.push('<span class="badge badge-purple tabular">NP\u00A0' + m.npWatts + '\u00A0W</span>');
    if (m.ef > 0) pills.push('<span class="badge badge-green tabular">EF\u00A0' + fmtCZ(m.ef, 2, true) + '</span>');
    if (m.decouplingPct !== null) {
      const cls = m.decouplingPct <= 5 ? 'badge-green' : (m.decouplingPct <= 8 ? 'badge-gold' : 'badge-red');
      pills.push('<span class="badge ' + cls + ' tabular">Drift\u00A0' + fmtCZ(m.decouplingPct, 1, true) + '\u00A0%</span>');
    }
    const isIntense = String((act && act.phase) || '').toUpperCase() === 'F4' || m.z5Min >= 2;
    if (m.z5Min > 0 && (isIntense || m.z5Min >= 1)) {
      const z5Cls = (m.z5Min >= 10 && m.z5Min <= 16)
        ? 'badge-green'
        : (m.z5Min < 10 ? 'badge-gold' : (m.z5Min > 20 ? 'badge-red' : 'badge-blue'));
      pills.push('<span class="badge ' + z5Cls + ' tabular">Z5+\u00A0' + fmtCZ(m.z5Min, 1, true) + '\u00A0min</span>');
    }
    if (isIntense && m.maxHr > 0) {
      pills.push('<span class="badge tabular">Max\u00A0' + m.maxHr + '\u00A0bpm</span>');
    }
    if (isIntense && m.hrrc > 0) {
      pills.push('<span class="badge badge-purple tabular">HRRc\u00A0' + m.hrrc + '\u00A0bpm</span>');
    }
    if (m.avgCadence > 0 && m.avgWatts <= 0 && (isIntense || m.sportCode === 'airbike')) {
      const cadUnit = m.sportCode === 'run' ? ' SPM' : ' RPM';
      pills.push('<span class="badge badge-blue tabular">' + m.avgCadence + cadUnit + '</span>');
    }
    if (!pills.length && act && act.value) {
      pills.push('<span class="badge badge-gold tabular">' + esc(act.value) + '</span>');
    }
    return pills.join('');
  }

  /**
   * Vrací true, pokud aktivita nespadá do žádné plánované fáze F1–F7 (např. EXTRA / rekreace z Intervals.icu).
   */
  function isExtraActivity(act) {
    if (!act) return true;
    const ph = String(act.phase || '').trim().toUpperCase();
    const t = String(act.type || '').trim().toLowerCase();
    if (ph === 'EXTRA' || ph === 'REKREACE' || ph === 'MIMO' || t === 'extra') return true;
    if (/^F[1-7]$/.test(ph)) return false;
    // Zpětná kompatibilita pro starší záznamy bez vyplněného sloupce phase, které mají explicitní typ
    if (t.indexOf('big3') !== -1 || t === 'z2' || t.indexOf('vo2') !== -1 || t.indexOf('flush') !== -1 || t.indexOf('kompenz') !== -1) {
      return false;
    }
    return true;
  }

  function renderActivityPhaseBadge(act) {
    if (!act) return '';
    if (isExtraActivity(act)) {
      return '<span class="badge" style="opacity:.82">Extra</span>';
    }
    const ph = String(act.phase || '').trim().toUpperCase();
    if (ph === 'F2') return '<span class="badge badge-green">F2</span>';
    if (ph === 'F4') return '<span class="badge badge-gold">F4</span>';
    if (ph === 'F5') return '<span class="badge badge-blue">F5</span>';
    if (ph === 'F7') return '<span class="badge badge-purple">F7</span>';
    return '<span class="badge badge-blue">' + esc(ph || act.type || 'Plán') + '</span>';
  }

  /* ==================== AUDIO, HLAS & WAKE LOCK ==================== */

  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  const audio = {
    unlock: function () {
      try { getAudioCtx(); } catch (e) {}
    },
    beep: function (freq, durationMs, type, gainVal) {
      if (!TOS.state.settings.sound) return;
      try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.value = freq || 880;
        gain.gain.setValueAtTime(gainVal || 0.16, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (durationMs || 160) / 1000);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + (durationMs || 160) / 1000);
      } catch (e) {}
    },
    chime: function () {
      if (!TOS.state.settings.sound) return;
      audio.beep(660, 140, 'sine', 0.18);
      setTimeout(function () { audio.beep(880, 180, 'sine', 0.18); }, 150);
      setTimeout(function () { audio.beep(1100, 260, 'sine', 0.18); }, 320);
    },
    prChime: function () {
      if (!TOS.state.settings.sound) return;
      audio.beep(523, 120, 'triangle', 0.2);
      setTimeout(function () { audio.beep(659, 120, 'triangle', 0.2); }, 110);
      setTimeout(function () { audio.beep(784, 140, 'triangle', 0.2); }, 220);
      setTimeout(function () { audio.beep(1046, 280, 'triangle', 0.22); }, 340);
    },
    speak: function (text) {
      if (!TOS.state.settings.voice || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'cs-CZ';
        u.rate = 1.05;
        window.speechSynthesis.speak(u);
      } catch (e) {}
    }
  };

  // Reference-counted WakeLock s automatickým obnovením po návratu do okna a ochranou proti async úniku
  let wakeLockSentinel = null;
  let wakeLockPending = false;
  const wakeLockOwners = new Set();
  const wakeLock = {
    _request: async function () {
      try {
        if ('wakeLock' in navigator && !wakeLockSentinel && !wakeLockPending && document.visibilityState === 'visible') {
          wakeLockPending = true;
          const sentinel = await navigator.wakeLock.request('screen');
          wakeLockPending = false;
          if (wakeLockOwners.size === 0) {
            try { await sentinel.release(); } catch (e) {}
            return;
          }
          wakeLockSentinel = sentinel;
          wakeLockSentinel.addEventListener('release', function () { wakeLockSentinel = null; });
        }
      } catch (e) {
        wakeLockPending = false;
      }
    },
    acquire: async function (owner) {
      wakeLockOwners.add(owner || 'default');
      await this._request();
    },
    release: async function (owner) {
      if (owner) wakeLockOwners.delete(owner);
      else wakeLockOwners.clear();
      if (wakeLockOwners.size === 0 && wakeLockSentinel) {
        const s = wakeLockSentinel;
        wakeLockSentinel = null;
        try {
          await s.release();
        } catch (e) {}
      }
    },
    reacquireIfNeeded: function () {
      if (wakeLockOwners.size > 0 && !wakeLockSentinel) {
        this._request();
      }
    }
  };

  /* ==================== PLOVOUCÍ PAUZOVAČ ==================== */

  const restTimer = {
    endTime: 0,
    intervalId: null,
    readyTimeoutId: null,
    isReadyState: false,
    label: 'PAUZA',
    isWarmup: false,
    _externalProvider: null, // pro zobrazení běžícího F4/F7 časovače při přepnutí záložky
    clearReadyState: function () {
      if (this.readyTimeoutId) {
        clearTimeout(this.readyTimeoutId);
        this.readyTimeoutId = null;
      }
      this.isReadyState = false;
      const el = document.getElementById('floating-timer');
      if (el) {
        el.classList.remove('timer-ending');
        el.classList.remove('timer-ready');
      }
    },
    start: function (seconds, label, opts) {
      this.clearReadyState();
      const secs = Math.max(5, parseInt(seconds, 10) || 120);
      audio.unlock();
      this.label = label || 'PAUZA';
      this.isWarmup = !!(opts && opts.isWarmup);
      this.endTime = Date.now() + secs * 1000;
      const el = document.getElementById('floating-timer');
      const lbl = document.getElementById('ft-label');
      if (lbl) lbl.textContent = this.label;
      if (el) {
        el.classList.remove('hidden');
        el.classList.remove('ft-interval-mode');
      }
      document.body.classList.add('has-floating-timer');
      wakeLock.acquire('restTimer');
      if (this.intervalId) clearInterval(this.intervalId);
      this.tick();
      this.intervalId = setInterval(() => this.tick(), 250);
    },
    adjust: function (deltaSec) {
      if (!this.endTime) return;
      this.endTime = Math.max(Date.now() + 1000, this.endTime + deltaSec * 1000);
      this.tick();
    },
    tick: function () {
      const remMs = this.endTime - Date.now();
      const el = document.getElementById('floating-timer');
      const timeEl = document.getElementById('ft-time');
      if (remMs <= 0) {
        if (this.intervalId) {
          clearInterval(this.intervalId);
          this.intervalId = null;
        }
        const wasWarmup = !!this.isWarmup;
        this.endTime = 0;
        this.isWarmup = false;
        wakeLock.release('restTimer');
        audio.chime();
        audio.speak(wasWarmup ? 'Zahřátí hotovo.' : 'Pauza skončila, další série.');
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
        toast(wasWarmup ? 'Zahřátí / mobilita hotovo — můžeš na další!' : 'Pauza skončila — jdeme na další sérii!');
        if (this._externalProvider && this._externalProvider.isActive()) {
          this.syncExternalBar();
          return;
        }
        if (el) {
          const lbl = document.getElementById('ft-label');
          if (lbl) lbl.textContent = wasWarmup ? 'ZAHŘÁTÍ HOTOVO' : 'PAUZA SKONČILA';
          if (timeEl) timeEl.textContent = 'JDI NA TO!';
          el.classList.remove('hidden', 'ft-interval-mode', 'timer-ending');
          el.classList.add('timer-ready');
          document.body.classList.add('has-floating-timer');
          this.isReadyState = true;
          this.readyTimeoutId = setTimeout(() => {
            this.stop();
          }, 5000);
        } else {
          document.body.classList.remove('has-floating-timer');
        }
        return;
      }
      const totalSec = Math.ceil(remMs / 1000);
      const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const ss = String(totalSec % 60).padStart(2, '0');
      if (timeEl) timeEl.textContent = mm + ':' + ss;
      if (el) el.classList.toggle('timer-ending', totalSec <= 10 && totalSec > 0);
    },
    stop: function () {
      this.clearReadyState();
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = null;
      }
      this.endTime = 0;
      this.isWarmup = false;
      wakeLock.release('restTimer');
      if (this._externalProvider && this._externalProvider.isActive()) {
        this.syncExternalBar();
      } else {
        const el = document.getElementById('floating-timer');
        if (el) el.classList.add('hidden');
        document.body.classList.remove('has-floating-timer');
      }
    },
    setExternalProvider: function (provider) {
      this._externalProvider = provider;
    },
    syncExternalBar: function () {
      if (this.endTime > 0 || this.isReadyState) return; // pauzovač má přednost, pokud běží nebo zobrazuje JDI NA TO!
      const el = document.getElementById('floating-timer');
      const lbl = document.getElementById('ft-label');
      const timeEl = document.getElementById('ft-time');
      const pauseBtn = document.getElementById('ft-iv-pause');
      if (!el) return;
      if (this._externalProvider && this._externalProvider.shouldShowFloating()) {
        const info = this._externalProvider.getFloatingInfo();
        if (lbl) lbl.textContent = info.label;
        if (timeEl) timeEl.textContent = info.timeText;
        if (pauseBtn) pauseBtn.textContent = info.paused ? 'Pokračovat' : 'Pauza';
        el.classList.add('ft-interval-mode');
        el.classList.remove('hidden');
        document.body.classList.add('has-floating-timer');
      } else {
        if (pauseBtn) pauseBtn.textContent = 'Pauza';
        el.classList.remove('ft-interval-mode');
        el.classList.add('hidden');
        document.body.classList.remove('has-floating-timer');
      }
    }
  };

  /* ==================== UI HELPERY (TOAST + UNDO, MODAL + ESC/BACK) ==================== */

  let toastTimer = null;
  function toast(msg, ms, actionOpts) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);

    if (actionOpts && actionOpts.label && typeof actionOpts.onClick === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = actionOpts.label;
      btn.addEventListener('click', function () {
        if (toastTimer) clearTimeout(toastTimer);
        el.classList.add('hidden');
        actionOpts.onClick();
      });
      el.appendChild(btn);
    }

    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, ms || 2600);
  }

  let modalOpenFlag = false;
  let modalPushedHistory = false;
  let modalCleanupFn = null;
  let modalSeq = 0;
  let activeModalSeq = 0;
  let pendingModalPopBacks = 0;
  let modalBackTimer = null;

  function runModalCleanup() {
    if (typeof modalCleanupFn === 'function') {
      const fn = modalCleanupFn;
      modalCleanupFn = null;
      try { fn(); } catch (e) {}
    }
  }

  function openModal(title, htmlContent, onMount) {
    const overlay = document.getElementById('modal-overlay');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    if (!overlay || !titleEl || !bodyEl) return;
    let reusedPendingBack = false;
    if (modalBackTimer) {
      clearTimeout(modalBackTimer);
      modalBackTimer = null;
      reusedPendingBack = true;
    }
    runModalCleanup();
    titleEl.textContent = title;
    bodyEl.innerHTML = htmlContent;
    overlay.classList.remove('hidden');
    activeModalSeq = ++modalSeq;
    if (!modalOpenFlag && !reusedPendingBack) {
      modalOpenFlag = true;
      try {
        if (window.history && window.history.pushState && location.protocol.startsWith('http')) {
          window.history.pushState({ tosModal: true, tosModalId: activeModalSeq }, '');
          modalPushedHistory = true;
        }
      } catch (e) {}
    } else {
      modalOpenFlag = true;
      try {
        if (window.history && window.history.replaceState && location.protocol.startsWith('http')) {
          window.history.replaceState({ tosModal: true, tosModalId: activeModalSeq }, '');
          if (reusedPendingBack) modalPushedHistory = true;
        }
      } catch (e) {}
    }
    if (typeof onMount === 'function') {
      const maybeCleanup = onMount(bodyEl);
      if (typeof maybeCleanup === 'function') modalCleanupFn = maybeCleanup;
    }
  }

  function closeModal(fromPopState) {
    if (modalBackTimer) {
      clearTimeout(modalBackTimer);
      modalBackTimer = null;
    }
    runModalCleanup();
    const overlay = document.getElementById('modal-overlay');
    if (overlay) overlay.classList.add('hidden');
    const wasPushed = modalPushedHistory;
    modalOpenFlag = false;
    modalPushedHistory = false;
    activeModalSeq = 0;
    if (!fromPopState && wasPushed) {
      modalBackTimer = setTimeout(function () {
        modalBackTimer = null;
        if (modalOpenFlag) return;
        try {
          if (window.history && window.history.state && window.history.state.tosModal) {
            pendingModalPopBacks++;
            window.history.back();
          }
        } catch (e) {
          pendingModalPopBacks = Math.max(0, pendingModalPopBacks - 1);
        }
      }, 0);
    }
    if (TOS && TOS._deferredRender) {
      TOS._deferredRender = false;
      TOS.renderActiveTab();
    }
  }

  /* ==================== HLAVNÍ STORE OBJEKT ==================== */

  let lastHiddenAt = 0;

  const TOS = {
    state: loadState(),
    views: {},
    _enrichedCache: null,
    _enrichedIndex: null,
    _plateauCache: {},
    _syncing: false,
    _pulling: false,
    _syncingIntervals: false,
    _deferredRender: false,
    _pushRetryCount: 0,
    _pushRetryTimer: null,
    _mutationSeq: 0,
    _pendingUndoDeletes: 0,
    _flushPendingDeletes: [],
    _cancelPendingDeletes: [],
    _pauseAutoPullUntil: 0,
    _workoutUI: {
      nextUpSlotId: '',
      drafts: {},
      expandedInlineExIds: {},
      expandedDoneCards: {},
      expandedTechCards: {},
      openPlateauCardKey: '',
      doneDrawerOpen: false,
      doneDrawerClosedOnAllDone: false,
      f7Mode: 'full',
      expandedHistCards: {},
      _lastUnitZones: null,
      _pendingTransition: null,
      _scrollToDoneDrawer: false
    },
    _activeAnalyticsSub: 'strength',
    _activeCatalogSub: 'exercises',

    // Konstanty (jediný zdroj pravdy)
    MUSCLES: MUSCLES,
    PATTERNS: PATTERNS,
    PATTERN_DEFAULTS: PATTERN_DEFAULTS,
    SPORTS: SPORTS,
    isTimeExercise: isTimeExercise,
    resolveActivitySport: resolveActivitySport,
    getSportMeta: getSportMeta,
    renderActivitySportBadge: renderActivitySportBadge,

    // Utility
    esc: esc,
    calcProgressScore: calcProgressScore,
    parseTargetSetsRange: parseTargetSetsRange_,
    resolveEffectiveTargetSets: function (slot, ex, readiness) {
      let rng;
      if (slot && toNum(slot.targetSetsMin) > 0 && toNum(slot.targetSetsMax) > 0) {
        const mn = Math.max(1, Math.min(20, Math.round(toNum(slot.targetSetsMin))));
        const mx = Math.max(mn, Math.min(20, Math.round(toNum(slot.targetSetsMax))));
        rng = { min: mn, max: mx };
      } else if (slot && (slot.targetSetsRaw || slot.targetSets)) {
        rng = parseTargetSetsRange_(slot.targetSetsRaw || slot.targetSets);
      } else if (ex && ex.targetSetsReps) {
        rng = parseTargetSetsRange_(ex.targetSetsReps);
      } else {
        rng = { min: 2, max: 2 };
      }
      const cnsPriority = (ex && ex.cnsPriority !== undefined)
        ? ex.cnsPriority
        : getCnsPriority((ex && ex.pattern) || (slot && slot.slotName) || '');
      const isCompound = cnsPriority <= 7;
      const rd = String(readiness || (this.state && this.state.ui && this.state.ui.readiness) || 'full').trim().toLowerCase();
      if (rd === 'mild') {
        return isCompound ? rng.min : 1;
      }
      if (rd === 'high') {
        if (isCompound) return Math.min(2, Math.max(1, rng.min - 1));
        if (rng.max === 1 && (cnsPriority >= 18 || /voliteln/i.test(String((slot && slot.note) || '')))) {
          return 0;
        }
        return 1;
      }
      return rng.max;
    },
    dateToISO: dateToISO,
    todayISO: todayISO,
    shiftDateISO: shiftDateISO,
    formatDateCZ: formatDateCZ,
    formatDateShortCZ: formatDateShortCZ,
    formatDaysAgoCZ: formatDaysAgoCZ,
    daysBetween: daysBetween,
    getISOWeekInfo: getISOWeekInfo,
    formatWeekLabelCZ: formatWeekLabelCZ,
    getBodyWeightKg: function () {
      const s = (this.state && this.state.settings) || {};
      return Math.max(0, round1(toNum(s.bodyWeightKg || 96)));
    },
    toNum: toNum,
    round1: round1,
    round2: round2,
    fmtCZ: fmtCZ,
    resolveDefaultTargetRir: resolveDefaultTargetRir,
    isBodyweightPlaceholderExercise: isBodyweightPlaceholderExercise,
    calcE1RM: calcE1RM,
    calcTonnage: calcTonnage,
    computeMachineKey: computeMachineKey,
    phaseIdxToSplitKey: phaseIdxToSplitKey,
    phaseIdxToCode: phaseIdxToCode,
    isWeightedBodyweightName: isWeightedBodyweightName,
    isDumbbellOrKbName: isDumbbellOrKbName,
    centerChipHorizontally: centerChipHorizontally,
    computeBackoffWeight: computeBackoffWeight,
    parseTargetSetsCount: parseTargetSetsCount,
    parseEnduranceMetrics: parseEnduranceMetrics,
    computeActivityEf: computeActivityEf,
    renderActivityMetricPills: renderActivityMetricPills,
    isExtraActivity: isExtraActivity,
    renderActivityPhaseBadge: renderActivityPhaseBadge,
    normalizeState: normalizeState,

    // Hardware & UI
    audio: audio,
    wakeLock: wakeLock,
    restTimer: restTimer,
    toast: toast,
    openModal: openModal,
    closeModal: closeModal,

    ensureTodayReadiness: function () {
      const today = todayISO();
      if (this.state.ui.readinessDate !== today) {
        this.state.ui.readiness = 'full';
        this.state.ui.readinessDate = today;
        this.state.ui.readinessManualOverride = false;
      }
      if (!this.state.ui.readinessManualOverride) {
        this.syncReadinessFromWellness();
      }
      if (this.state.ui.activeSlotChoicesDate !== today) {
        this.state.ui.activeSlotChoices = {};
        this.state.ui.activeSlotChoicesDate = today;
      }
      if (this.state.ui.extraExercisesDate !== today) {
        this.state.ui.extraExercisesByPhase = {};
        this.state.ui.extraExercisesDate = today;
      }
      if (this.state.ui.completedEarlyDate !== today) {
        this.state.ui.completedEarlyCards = {};
        this.state.ui.completedEarlyDate = today;
      }
      if (this.state.ui.finishedPhasesDate !== today) {
        this.state.ui.finishedPhasesToday = {};
        this.state.ui.finishedPhasesDate = today;
      }
      if (this.state.ui.dailySplitOverridesDate !== today) {
        this.state.ui.dailySplitOverrides = {};
        this.state.ui.dailySplitOverridesDate = today;
      }
    },

    isCardCompletedEarly: function (cardKey) {
      if (!cardKey) return false;
      const ui = this.state && this.state.ui;
      if (!ui || ui.completedEarlyDate !== todayISO()) return false;
      return Boolean(ui.completedEarlyCards && ui.completedEarlyCards[cardKey]);
    },

    getCardCompletedEarlyAt: function (cardKey) {
      if (!cardKey) return 0;
      const ui = this.state && this.state.ui;
      if (!ui || ui.completedEarlyDate !== todayISO()) return 0;
      const v = ui.completedEarlyCards && ui.completedEarlyCards[cardKey];
      return (typeof v === 'number' && isFinite(v) && v > 0) ? v : 0;
    },

    setCardCompletedEarly: function (cardKey, flag) {
      if (!cardKey) return;
      const today = todayISO();
      if (!this.state.ui.completedEarlyCards || typeof this.state.ui.completedEarlyCards !== 'object' || this.state.ui.completedEarlyDate !== today) {
        this.state.ui.completedEarlyCards = {};
      }
      this.state.ui.completedEarlyDate = today;
      if (flag) {
        this.state.ui.completedEarlyCards[cardKey] = Date.now();
      } else {
        delete this.state.ui.completedEarlyCards[cardKey];
      }
      this.save({ uiOnly: true });
    },

    isPhaseFinishedToday: function (phaseCode) {
      const ph = String(phaseCode || '').trim().toUpperCase();
      if (!ph) return false;
      const ui = this.state && this.state.ui;
      if (!ui || ui.finishedPhasesDate !== todayISO()) return false;
      return Boolean(ui.finishedPhasesToday && ui.finishedPhasesToday[ph]);
    },

    setPhaseFinishedToday: function (phaseCode, flag) {
      const ph = String(phaseCode || '').trim().toUpperCase();
      if (!ph) return;
      const today = todayISO();
      if (!this.state.ui.finishedPhasesToday || typeof this.state.ui.finishedPhasesToday !== 'object' || this.state.ui.finishedPhasesDate !== today) {
        this.state.ui.finishedPhasesToday = {};
      }
      this.state.ui.finishedPhasesDate = today;
      if (flag) {
        this.state.ui.finishedPhasesToday[ph] = true;
      } else {
        delete this.state.ui.finishedPhasesToday[ph];
      }
      this.save({ uiOnly: true });
    },

    syncReadinessFromWellness: function () {
      const w = this.state.data.latestWellness;
      if (!w || !w.cnsStatus) return;
      const wDate = w.hrvDate || w.date;
      if (wDate) {
        const age = daysBetween(wDate, todayISO());
        if (age !== null && (age < 0 || age > 2)) return;
      }
      const cns = String(w.cnsStatus).toLowerCase();
      if (cns === 'green') this.state.ui.readiness = 'full';
      else if (cns === 'amber') this.state.ui.readiness = 'mild';
      else if (cns === 'red') this.state.ui.readiness = 'high';
    },

    setReadiness: function (level, isManual) {
      this.state.ui.readiness = level;
      this.state.ui.readinessDate = todayISO();
      this.state.ui.readinessManualOverride = isManual !== false;
      this.save({ uiOnly: true });
    },

    resetReadinessToAuto: function () {
      this.state.ui.readinessManualOverride = false;
      this.state.ui.readinessDate = todayISO();
      this.syncReadinessFromWellness();
      this.save({ uiOnly: true });
    },

    /**
     * Vrací množinu kódů fází ('F1'..'F7') splněných v aktuálním ISO týdnu.
     */
    getCompletedPhasesThisWeek: function () {
      const done = new Set();
      const thisWk = getISOWeekInfo(todayISO()).key;
      if (!thisWk) return done;

      (this.state.data.strengthLogs || []).forEach((l) => {
        if (!l.date || getISOWeekInfo(l.date).key !== thisWk) return;
        const ph = this.resolvePhaseCodeForLog(l);
        if (ph) done.add(ph);
      });

      (this.state.data.activityLogs || []).forEach(function (a) {
        if (!a.date || getISOWeekInfo(a.date).key !== thisWk) return;
        const t = String(a.type || '').toLowerCase();
        if (t.indexOf('big3') !== -1) return;
        if (isExtraActivity(a)) return;
        const ph = String(a.phase || '').toUpperCase();
        if (/^F[1-7]$/.test(ph)) done.add(ph);
        else if (t.indexOf('z2') !== -1) done.add('F2');
        else if (t.indexOf('vo2') !== -1) done.add('F4');
        else if (t.indexOf('flush') !== -1) done.add('F5');
        else if (t.indexOf('kompenz') !== -1) done.add('F7');
      });
      return done;
    },

    /**
     * Kompaktní týdenní přehled fází pro horní lištu Dnes:
     * počet unikátních splněných silových (F1/F3/F6) a vytrvalostních (F2/F4) fází
     * + stáří každé silové fáze ve dnech.
     */
    getWeeklyPhaseOverview: function () {
      const done = this.getCompletedPhasesThisWeek();
      const today = todayISO();
      const strengthPhases = ['F1', 'F3', 'F6'];
      const lastStrDate = { F1: '', F3: '', F6: '' };
      (this.state.data.strengthLogs || []).forEach((l) => {
        if (!l || !l.date || l.date > today) return;
        const ph = this.resolvePhaseCodeForLog(l);
        if (strengthPhases.indexOf(ph) !== -1 && (!lastStrDate[ph] || l.date > lastStrDate[ph])) {
          lastStrDate[ph] = l.date;
        }
      });
      return {
        strengthDoneCount: strengthPhases.filter(function (ph) { return done.has(ph); }).length,
        enduranceDoneCount: ['F2', 'F4'].filter(function (ph) { return done.has(ph); }).length,
        daysSinceByPhase: {
          F1: lastStrDate.F1 ? daysBetween(lastStrDate.F1, today) : null,
          F3: lastStrDate.F3 ? daysBetween(lastStrDate.F3, today) : null,
          F6: lastStrDate.F6 ? daysBetween(lastStrDate.F6, today) : null
        }
      };
    },

    /**
     * Vrací množinu kódů fází ('F1'..'F7') přeskočených v aktuálním ISO týdnu (mimo již splněné).
     */
    getSkippedPhasesThisWeek: function () {
      const skipped = new Set();
      const thisWk = getISOWeekInfo(todayISO()).key;
      if (!thisWk) return skipped;
      const raw = this.state.ui && this.state.ui.skippedPhases && this.state.ui.skippedPhases[thisWk];
      if (!Array.isArray(raw) || !raw.length) return skipped;
      const done = this.getCompletedPhasesThisWeek();
      raw.forEach(function (ph) {
        const code = String(ph || '').toUpperCase();
        if (/^F[1-7]$/.test(code) && !done.has(code)) skipped.add(code);
      });
      return skipped;
    },

    skipPhaseThisWeek: function (phaseCode) {
      const code = String(phaseCode || '').toUpperCase();
      if (!/^F[1-7]$/.test(code)) return;
      const thisWk = getISOWeekInfo(todayISO()).key;
      if (!thisWk) return;
      const curList = (this.state.ui.skippedPhases && Array.isArray(this.state.ui.skippedPhases[thisWk]))
        ? this.state.ui.skippedPhases[thisWk].slice()
        : [];
      if (curList.indexOf(code) === -1) curList.push(code);
      const nextMap = {};
      nextMap[thisWk] = curList;
      this.state.ui.skippedPhases = nextMap;
      this.save({ uiOnly: true });
    },

    unskipPhaseThisWeek: function (phaseCode) {
      const code = String(phaseCode || '').toUpperCase();
      const thisWk = getISOWeekInfo(todayISO()).key;
      if (!thisWk || !this.state.ui.skippedPhases || !Array.isArray(this.state.ui.skippedPhases[thisWk])) return;
      const filtered = this.state.ui.skippedPhases[thisWk].filter(function (ph) {
        return String(ph || '').toUpperCase() !== code;
      });
      if (filtered.length) this.state.ui.skippedPhases[thisWk] = filtered;
      else delete this.state.ui.skippedPhases[thisWk];
      this.save({ uiOnly: true });
    },

    /**
     * Double Progression: vypočítá konkrétní cíl pro dnešní Top Set na základě preskripce, minulého Top Setu a únavy.
     */
    computeDoubleProgressionTarget: function (slot, ex, lastTop, readiness) {
      if (!lastTop || toNum(lastTop.reps) <= 0) return null;
      const rawPresc = String((slot && slot.targetReps) || (ex && ex.targetSetsReps) || '');
      // Odstranit úvodní počet sérií (např. "2-3 × 8-10" -> "8-10"), aby regex nechytil rozsah sérií
      const repsStr = rawPresc.replace(/^\s*\d+(?:\s*[–\-]\s*\d+)?\s*[×xX*]\s*/, '');
      const rirStr = String((slot && slot.targetRir) || (ex && ex.targetRir) || '');
      const targetRir = resolveDefaultTargetRir(rirStr);
      const minAllowedRir = resolveMinAllowedRir(rirStr);
      const isTimeBased = isTimeExercise(ex, slot);

      const rangeMatch = repsStr.match(/(\d+)\s*[–\-]\s*(\d+)/);
      const singleMatch = !rangeMatch ? repsStr.match(/(\d+)/) : null;
      const minReps = rangeMatch ? parseInt(rangeMatch[1], 10) : (singleMatch ? parseInt(singleMatch[1], 10) : (isTimeBased ? 30 : 6));
      const maxReps = rangeMatch ? parseInt(rangeMatch[2], 10) : (singleMatch ? parseInt(singleMatch[1], 10) : (isTimeBased ? 60 : 10));

      const prevW = Math.max(0, toNum(lastTop.weight));
      const prevR = Math.max(1, Math.round(toNum(lastTop.reps)));
      const prevRirRaw = lastTop.rir !== undefined && lastTop.rir !== '' ? parseInt(String(lastTop.rir), 10) : NaN;
      const overshotFailure = !isNaN(prevRirRaw) && prevRirRaw < minAllowedRir;

      const step = this.getWeightStepForExercise(ex, prevW);
      const stepLbl = fmtCZ(step, 2);
      const fmtW = function (v) { return fmtCZ(v, 2); };

      if (isTimeBased) {
        if (readiness === 'high' || readiness === 'mild') {
          const holdRir = readiness === 'high' ? '2' : targetRir;
          return {
            weight: prevW,
            reps: prevR,
            rir: holdRir,
            mode: 'maintain',
            shortLabel: 'Udržet',
            label: (prevW > 0 ? ('+' + fmtW(prevW) + '\u00A0kg × ') : '') + prevR + '\u00A0s (udržet)'
          };
        }
        if (prevR >= maxReps && maxReps > minReps) {
          const nextW = round2(prevW + step);
          return {
            weight: nextW,
            reps: minReps,
            rir: targetRir,
            mode: 'weight',
            shortLabel: '+' + stepLbl + '\u00A0kg',
            label: '+' + fmtW(nextW) + '\u00A0kg × ' + minReps + '\u00A0s (+' + stepLbl + '\u00A0kg)'
          };
        }
        const nextSec = prevR + 5;
        return {
          weight: prevW,
          reps: nextSec,
          rir: targetRir,
          mode: 'time',
          shortLabel: '+5\u00A0s',
          label: (prevW > 0 ? ('+' + fmtW(prevW) + '\u00A0kg × ') : '') + nextSec + '\u00A0s (+5\u00A0s)'
        };
      }

      if (readiness === 'high') {
        const reducedW = prevW >= 10 ? Math.max(0, round2(Math.round((prevW * 0.95) / step) * step)) : 0;
        if (prevW >= 10 && reducedW > 0 && reducedW < prevW) {
          const autoReps = Math.max(minReps, prevR - 1);
          return {
            weight: reducedW,
            reps: autoReps,
            rir: '2',
            mode: 'maintain',
            shortLabel: '−5\u00A0% • RIR\u00A02',
            label: 'Autoregulace ' + fmtW(reducedW) + '\u00A0kg × ' + autoReps + ' (−5\u00A0%, RIR\u00A02)'
          };
        }
        const autoBwReps = Math.max(minReps, prevR - 2);
        return {
          weight: prevW,
          reps: autoBwReps,
          rir: '2',
          mode: 'maintain',
          shortLabel: 'RIR\u00A02',
          label: prevW > 0
            ? ('Autoregulace ' + fmtW(prevW) + '\u00A0kg × ' + autoBwReps + ' (RIR\u00A02)')
            : ('Autoregulace BW × ' + autoBwReps + ' (RIR\u00A02)')
        };
      }

      if (readiness === 'mild' || overshotFailure) {
        return {
          weight: prevW,
          reps: prevR,
          rir: targetRir,
          mode: 'maintain',
          shortLabel: 'Upevnit RIR\u00A0' + targetRir,
          label: (prevW > 0 ? (fmtW(prevW) + '\u00A0kg × ') : 'BW × ') + prevR + ' (upevnit RIR\u00A0' + targetRir + ')'
        };
      }

      if (prevW <= 0) {
        if (prevR >= maxReps && isWeightedBodyweightName(ex && ex.name, ex && ex.resistanceType)) {
          return {
            weight: step,
            reps: minReps,
            rir: targetRir,
            mode: 'weight',
            shortLabel: '+' + stepLbl + '\u00A0kg',
            label: '+' + stepLbl + '\u00A0kg × ' + minReps + '\u00A0op. (přidat zátěž)'
          };
        }
        const nextR = prevR + 1;
        return {
          weight: 0,
          reps: nextR,
          rir: targetRir,
          mode: 'reps',
          shortLabel: '+1\u00A0op.',
          label: 'Vlastní váha × ' + nextR + '\u00A0op. (+1)'
        };
      }

      if (prevR >= maxReps) {
        const nextW = round2(prevW + step);
        return {
          weight: nextW,
          reps: minReps,
          rir: targetRir,
          mode: 'weight',
          shortLabel: '+' + stepLbl + '\u00A0kg',
          label: fmtW(nextW) + '\u00A0kg × ' + minReps + ' (+' + stepLbl + '\u00A0kg)'
        };
      }

      const nextR = prevR + 1;
      return {
        weight: prevW,
        reps: nextR,
        rir: targetRir,
        mode: 'reps',
        shortLabel: '+1\u00A0op.',
        label: fmtW(prevW) + '\u00A0kg × ' + nextR + ' (+1\u00A0op.)'
      };
    },

    /**
     * Kalkulačka kotoučů na osu (výchozí olympijská osa 20 kg) — vrací rozpis kotoučů na 1 stranu.
     */
    calcBarbellPlates: function (totalWeight, barWeight) {
      const total = toNum(totalWeight);
      const bar = barWeight !== undefined ? toNum(barWeight) : 20;
      if (total <= bar) return { bar: bar, perSide: 0, plates: [], remainder: 0 };
      let rem = round2((total - bar) / 2);
      const avail = [25, 20, 15, 10, 5, 2.5, 1.25];
      const plates = [];
      avail.forEach(function (p) {
        const cnt = Math.floor((rem + 0.001) / p);
        if (cnt > 0) {
          plates.push({ weight: p, count: cnt });
          rem = round2(rem - cnt * p);
        }
      });
      return {
        bar: bar,
        perSide: round2((total - bar) / 2),
        plates: plates,
        remainder: rem > 0.05 ? rem : 0
      };
    },

    save: function (opts) {
      if (!opts || !opts.uiOnly) {
        this._enrichedCache = null;
        this._enrichedIndex = null;
        this._plateauCache = {};
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (e) {
        console.error('Chyba ukládání stavu:', e);
        toast('Úložiště prohlížeče je plné — ulož zálohu JSON v Sync!', 4500);
      }
      this.updateTopbar();
    },

    registerView: function (name, renderFn) {
      this.views[name] = renderFn;
    },

    switchTab: function (tabName) {
      this.ensureTodayReadiness();
      this.state.ui.activeTab = tabName;
      document.querySelectorAll('.tab-view').forEach(function (sec) {
        sec.classList.toggle('active', sec.id === 'tab-' + tabName);
      });
      document.querySelectorAll('.nav-item').forEach(function (btn) {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
      });
      this.save({ uiOnly: true });
      this.renderActiveTab();
      restTimer.syncExternalBar();
      window.scrollTo({ top: 0, behavior: 'instant' });
    },

    renderActiveTab: function () {
      this._deferredRender = false;
      const tab = this.state.ui.activeTab || 'workout';
      const container = document.getElementById('tab-' + tab);
      if (!container) return;
      if (typeof this.views[tab] === 'function') {
        this.views[tab](container);
      } else {
        container.innerHTML =
          '<div class="card">' +
          '<h3 class="card-title">Modul „' + esc(tab) + '“ čeká na připojení</h3>' +
          '<p class="muted small" style="margin:6px 0 0">Datové jádro je aktivní. Načteno: <strong>' +
          this.state.data.gyms.length + '</strong> posiloven, <strong>' +
          this.state.data.catalog.length + '</strong> cviků v katalogu a <strong>' +
          this.state.data.strengthLogs.length + '</strong> sérií v historii.</p>' +
          '</div>';
      }
    },

    renderAll: function () {
      this.updateTopbar();
      this.renderActiveTab();
      restTimer.syncExternalBar();
    },

    dismissExtraActivity: function (actId) {
      const id = String(actId || '').trim();
      if (!id) return;
      if (!this.state.ui.dismissedExtraIds || typeof this.state.ui.dismissedExtraIds !== 'object') {
        this.state.ui.dismissedExtraIds = {};
      }
      this.state.ui.dismissedExtraIds[id] = true;
      this.save({ uiOnly: true });
    },

    undismissExtraActivity: function (actId) {
      const id = String(actId || '').trim();
      if (!id || !this.state.ui.dismissedExtraIds) return;
      delete this.state.ui.dismissedExtraIds[id];
      this.save({ uiOnly: true });
    },

    updateTopbar: function () {
      const tab = this.state.ui.activeTab || 'workout';
      const gym = this.getActiveGym();
      const gymBtn = document.getElementById('btn-quick-gym');
      const gymLabel = document.getElementById('quick-gym-label');
      if (gymLabel) gymLabel.textContent = gym ? gym.name : 'Všechna fitka';

      const isStrengthPhaseNow = tab === 'workout' && !!phaseIdxToSplitKey(this.state.ui.currentPhaseIdx || 0);
      const aSub = this._activeAnalyticsSub || 'strength';
      const cSub = this._activeCatalogSub || 'exercises';
      const showGymPill = isStrengthPhaseNow || tab === 'catalog' || (tab === 'analytics' && (aSub === 'strength' || aSub === 'pr'));
      if (gymBtn) gymBtn.classList.toggle('hidden', !showGymPill);

      const sub = document.getElementById('topbar-subtitle');
      const sched = this.state.data.schedule[this.state.ui.currentPhaseIdx];
      if (sub) {
        if (tab === 'calendar') {
          sub.textContent = 'Kalendář • Přehled týdne';
        } else if (tab === 'analytics') {
          const aLblMap = { strength: 'Vývoj síly', endurance: 'Vytrvalost', stats: 'Statistiky', pr: 'Síň slávy (PR)' };
          sub.textContent = 'Progres • ' + (aLblMap[aSub] || 'Vývoj síly');
        } else if (tab === 'catalog') {
          sub.textContent = 'Katalog • ' + (cSub === 'splits' ? 'Splity' : 'Cviky');
        } else if (tab === 'settings') {
          sub.textContent = 'Sync & Nastavení';
        } else if (sched) {
          sub.textContent = sched.phase + ' • ' + sched.unit;
        }
      }

      const outboxLen = this.state.outbox.length;
      const badge = document.getElementById('outbox-badge');
      if (badge) {
        badge.textContent = String(outboxLen);
        badge.classList.toggle('hidden', outboxLen === 0);
      }

      const dot = document.getElementById('sync-dot');
      if (dot) {
        dot.className = 'sync-dot';
        if (this.state.ui.syncStatus === 'error') dot.classList.add('error');
        else if (outboxLen > 0) dot.classList.add('pending');
        else if (this.state.ui.lastSyncAt) dot.classList.add('online');
      }
    },

    /* ==================== MULTI-GYM & ANALYTICKÉ DOTAZY ==================== */

    getActiveGym: function () {
      const id = this.state.ui.activeGymId;
      if (!id) return null;
      return this.state.data.gyms.find(function (g) { return g.id === id; }) || null;
    },

    setActiveGym: function (gymId) {
      const nextGymId = gymId || '';
      this.state.ui.activeGymId = nextGymId;
      // Přepočítat předvyplněné varianty pro sloty bez dnešní zalogované série
      this.recomputeEmptySlotChoices(nextGymId);
      this.save({ uiOnly: true });
      this.renderActiveTab();
    },

    /* ==================== TRÉNINKOVÉ SLOTY (Plan_Sloty) ==================== */

    isExerciseAvailableInGym: function (ex, gymId) {
      if (!ex) return false;
      if (!gymId) return true;
      return ex.resistanceType === 'Volna_Vaha' || !ex.gymId || ex.gymId === gymId;
    },

    _getLegacyPlanSlotsForPhase: function (phaseCode) {
      const slots = this.state.data.planSlots || [];
      if (!slots.length) return [];
      const target = String(phaseCode || '').trim().toUpperCase();
      const phaseNumMatch = target.match(/(\d+)/);
      const targetNum = phaseNumMatch ? phaseNumMatch[1] : '';

      return slots
        .filter(function (s) {
          if (!s || !s.slotId) return false;
          const p = String(s.phase || '').trim().toUpperCase();
          if (p === target) return true;
          if (targetNum) {
            const m = p.match(/^F(?:ÁZE|AZE)?\s*(\d+)$/);
            if (m && m[1] === targetNum) return true;
          }
          return false;
        })
        .slice()
        .sort(function (a, b) {
          const oa = toNum(a.order);
          const ob = toNum(b.order);
          if (oa !== ob) return oa - ob;
          return String(a.slotId).localeCompare(String(b.slotId), 'cs');
        });
    },

    hasCustomTrainingSplits: function () {
      return !!(this.state.settings && this.state.settings.trainingSplits && this.state.settings.trainingSplits.splits);
    },

    buildDefaultTrainingSplits: function () {
      const phaseMap = {};
      const splits = {};
      const phases = ['F1', 'F3', 'F6'];
      (this.state.data.planSlots || []).forEach(function (sl) {
        if (!sl || !sl.phase) return;
        const p = String(sl.phase).trim().toUpperCase();
        const m = p.match(/^F(?:ÁZE|AZE)?\s*(\d+)$/);
        const norm = m ? ('F' + m[1]) : p;
        if (norm && phases.indexOf(norm) === -1) phases.push(norm);
      });
      phases.forEach((ph) => {
        const meta = DEFAULT_SPLIT_PHASE_META[ph] || { id: 'split_' + ph, name: ph };
        const legacy = this._getLegacyPlanSlotsForPhase(ph);
        const items = legacy.map(function (sl) {
          const rawEx = [];
          if (sl.defaultExerciseId) rawEx.push(sl.defaultExerciseId);
          if (Array.isArray(sl.alternativeIds)) {
            sl.alternativeIds.forEach(function (id) { if (id) rawEx.push(id); });
          }
          const rng = parseTargetSetsRange_(sl.targetSets);
          const itemObj = {
            uid: String(sl.slotId).trim(),
            sourceSlotId: String(sl.slotId).trim(),
            slotName: String(sl.slotName || sl.slotId).trim(),
            exerciseIds: uniqueNonEmptyStrings_(rawEx),
            targetSets: rng.max,
            targetReps: String(sl.targetReps || '').trim(),
            targetRir: String(sl.targetRir || '').trim(),
            note: String(sl.note || '').trim(),
            onlyGymId: ''
          };
          if (rng.min !== rng.max) {
            itemObj.targetSetsRaw = rng.raw;
            itemObj.targetSetsMin = rng.min;
            itemObj.targetSetsMax = rng.max;
          }
          return itemObj;
        });
        phaseMap[ph] = meta.id;
        splits[meta.id] = {
          id: meta.id,
          name: meta.name,
          items: items,
          gymOverrides: {}
        };
      });
      return {
        version: 1,
        updatedAt: Date.now(),
        phaseMap: phaseMap,
        splits: splits
      };
    },

    getDailySplitOverride: function (phaseCode) {
      this.ensureTodayReadiness();
      const ph = String(phaseCode || '').trim().toUpperCase();
      if (!ph) return '';
      if (this.state.ui.dailySplitOverridesDate !== todayISO() || !this.state.ui.dailySplitOverrides) return '';
      const sid = String(this.state.ui.dailySplitOverrides[ph] || '').trim();
      if (!sid) return '';
      const ts = (this.state.settings && this.state.settings.trainingSplits && this.state.settings.trainingSplits.splits)
        ? this.state.settings.trainingSplits
        : this.buildDefaultTrainingSplits();
      return (ts && ts.splits && ts.splits[sid]) ? sid : '';
    },

    setDailySplitOverride: function (phaseCode, splitId) {
      const ph = String(phaseCode || '').trim().toUpperCase();
      if (!ph) return;
      this.ensureTodayReadiness();
      if (!this.state.ui.dailySplitOverrides || typeof this.state.ui.dailySplitOverrides !== 'object') {
        this.state.ui.dailySplitOverrides = {};
      }
      const cleanId = String(splitId || '').trim();
      if (cleanId) {
        this.state.ui.dailySplitOverrides[ph] = cleanId;
      } else {
        delete this.state.ui.dailySplitOverrides[ph];
      }
      this.state.ui.dailySplitOverridesDate = todayISO();
      this.recomputeEmptySlotChoices(this.state.ui.activeGymId);
      this.save({ uiOnly: true });
    },

    getActiveSplitForPhase: function (phaseCode, splitsOverride) {
      const ph = String(phaseCode || '').trim().toUpperCase();
      const ts = (splitsOverride !== undefined && splitsOverride !== null)
        ? splitsOverride
        : ((this.state.settings && this.state.settings.trainingSplits && this.state.settings.trainingSplits.splits)
          ? this.state.settings.trainingSplits
          : this.buildDefaultTrainingSplits());
      if (!ts || !ts.splits) return null;
      const ovId = (splitsOverride === undefined) ? this.getDailySplitOverride(ph) : '';
      if (ovId && ts.splits[ovId]) return ts.splits[ovId];
      const mappedId = ts.phaseMap ? ts.phaseMap[ph] : '';
      if (mappedId && ts.splits[mappedId]) return ts.splits[mappedId];
      return null;
    },

    getActiveSplitLogName: function (phaseCode) {
      const ph = String(phaseCode || '').trim().toUpperCase();
      const legacyMap = { F1: 'Full Body (A)', F3: 'Upper', F6: 'Full Body (B)' };
      const sp = this.getActiveSplitForPhase(ph);
      if (!sp) return legacyMap[ph] || '';
      if (sp.id === 'split_F1' && (sp.name === 'Full Body A' || sp.name === 'Full Body (A)')) return 'Full Body (A)';
      if (sp.id === 'split_F3' && sp.name === 'Upper') return 'Upper';
      if (sp.id === 'split_F6' && (sp.name === 'Full Body B' || sp.name === 'Full Body (B)')) return 'Full Body (B)';
      return String(sp.name || legacyMap[ph] || '').trim();
    },

    resolvePhaseCodeForLog: function (log) {
      if (!log) return '';
      const spStr = String(log.split || '').trim();
      if (spStr === 'Full Body (A)' || spStr === 'Full Body A') return 'F1';
      if (spStr === 'Upper') return 'F3';
      if (spStr === 'Full Body (B)' || spStr === 'Full Body B') return 'F6';
      const ts = this.state.settings && this.state.settings.trainingSplits;
      if (ts && ts.splits) {
        const phases = ['F1', 'F3', 'F6'];
        for (let i = 0; i < phases.length; i++) {
          const ph = phases[i];
          const activeSp = this.getActiveSplitForPhase(ph);
          if (activeSp && (
            (spStr && activeSp.name === spStr) ||
            (log.slotId && Array.isArray(activeSp.items) && activeSp.items.some(function (it) { return it && it.uid === log.slotId; }))
          )) return ph;
          const mappedId = ts.phaseMap ? ts.phaseMap[ph] : '';
          const mappedSp = mappedId ? ts.splits[mappedId] : null;
          if (mappedSp && (
            (spStr && mappedSp.name === spStr) ||
            (log.slotId && Array.isArray(mappedSp.items) && mappedSp.items.some(function (it) { return it && it.uid === log.slotId; }))
          )) return ph;
        }
      }
      return '';
    },

    doesLogMatchPhase: function (log, phaseCode) {
      if (!log) return false;
      const ph = String(phaseCode || '').trim().toUpperCase();
      if (!log.split) return true;
      const legacyMap = { F1: 'Full Body (A)', F3: 'Upper', F6: 'Full Body (B)' };
      if (legacyMap[ph] && log.split === legacyMap[ph]) return true;
      const activeLogName = this.getActiveSplitLogName(ph);
      if (activeLogName && log.split === activeLogName) return true;
      const activeSp = this.getActiveSplitForPhase(ph);
      if (activeSp && (
        log.split === activeSp.name ||
        (log.slotId && Array.isArray(activeSp.items) && activeSp.items.some(function (it) { return it && it.uid === log.slotId; }))
      )) return true;
      return this.resolvePhaseCodeForLog(log) === ph;
    },

    getPhaseSplitMeta: function (phaseCode, gymId) {
      const target = String(phaseCode || '').trim().toUpperCase();
      const rawTs = this.state.settings ? this.state.settings.trainingSplits : null;
      const hasCustom = !!(rawTs && rawTs.phaseMap && rawTs.splits);
      const effGymId = gymId !== undefined ? gymId : (this.state.ui.activeGymId || '');
      const dailyOvId = this.getDailySplitOverride(target);
      const assignedSplitId = (hasCustom && rawTs.phaseMap[target]) ? rawTs.phaseMap[target] : ((DEFAULT_SPLIT_PHASE_META[target] && DEFAULT_SPLIT_PHASE_META[target].id) || '');
      if (!hasCustom && !dailyOvId) {
        return {
          hasCustomSplits: false,
          hasGymOverrides: false,
          isDailyOverride: false,
          splitName: '',
          splitId: assignedSplitId,
          assignedSplitId: assignedSplitId
        };
      }
      const sp = this.getActiveSplitForPhase(target);
      if (!sp) {
        return {
          hasCustomSplits: hasCustom,
          hasGymOverrides: false,
          isDailyOverride: false,
          splitName: '',
          splitId: '',
          assignedSplitId: assignedSplitId
        };
      }
      const ov = (effGymId && sp.gymOverrides && sp.gymOverrides[effGymId]) ? sp.gymOverrides[effGymId] : null;
      const hasOv = !!(ov && ((Array.isArray(ov.order) && ov.order.length > 0) || (Array.isArray(ov.hiddenUids) && ov.hiddenUids.length > 0)));
      const hasOnlyGym = Array.isArray(sp.items) && effGymId && sp.items.some(function (it) { return it && it.onlyGymId === effGymId; });
      return {
        hasCustomSplits: hasCustom,
        hasGymOverrides: hasOv || hasOnlyGym,
        isDailyOverride: !!dailyOvId && dailyOvId !== assignedSplitId,
        splitName: sp.name || '',
        splitId: sp.id || '',
        assignedSplitId: assignedSplitId
      };
    },

    getPlanSlotsForPhase: function (phaseCode, opts) {
      const o = opts || {};
      const target = String(phaseCode || '').trim().toUpperCase();
      let ts = (o.splitsOverride !== undefined)
        ? o.splitsOverride
        : (this.state.settings ? this.state.settings.trainingSplits : null);

      let sp = null;
      if (o.splitId) {
        const effTs = (ts && ts.splits) ? ts : this.buildDefaultTrainingSplits();
        sp = effTs && effTs.splits ? effTs.splits[o.splitId] : null;
      } else {
        const ovId = (o.splitsOverride === undefined) ? this.getDailySplitOverride(target) : '';
        if (ovId) {
          const effTs = (ts && ts.splits) ? ts : this.buildDefaultTrainingSplits();
          sp = effTs && effTs.splits ? effTs.splits[ovId] : null;
        } else if (ts && ts.phaseMap && ts.splits) {
          const splitId = ts.phaseMap[target];
          sp = splitId ? ts.splits[splitId] : null;
        } else {
          return this._getLegacyPlanSlotsForPhase(phaseCode);
        }
      }

      if (!sp || !Array.isArray(sp.items)) {
        return o.splitId ? [] : this._getLegacyPlanSlotsForPhase(phaseCode);
      }

      const effGymId = o.gymId !== undefined ? String(o.gymId || '') : String(this.state.ui.activeGymId || '');
      const origBySlotId = {};
      (this.state.data.planSlots || []).forEach(function (sl) {
        if (sl && sl.slotId) origBySlotId[sl.slotId] = sl;
      });
      const ov = (effGymId && sp.gymOverrides && sp.gymOverrides[effGymId]) ? sp.gymOverrides[effGymId] : null;
      const hiddenSet = new Set((ov && Array.isArray(ov.hiddenUids)) ? ov.hiddenUids : []);
      const orderMap = {};
      if (ov && Array.isArray(ov.order)) {
        ov.order.forEach(function (id, i) { orderMap[id] = i; });
      }

      const filtered = [];
      sp.items.forEach(function (it, origIdx) {
        if (!it || !it.uid) return;
        if (effGymId && it.onlyGymId && it.onlyGymId !== effGymId) return;
        if (hiddenSet.has(it.uid)) return;
        filtered.push({ item: it, origIdx: origIdx });
      });

      if (ov && Array.isArray(ov.order) && ov.order.length > 0) {
        filtered.sort(function (a, b) {
          const hasA = Object.prototype.hasOwnProperty.call(orderMap, a.item.uid);
          const hasB = Object.prototype.hasOwnProperty.call(orderMap, b.item.uid);
          if (hasA && hasB) return orderMap[a.item.uid] - orderMap[b.item.uid];
          if (hasA) return -1;
          if (hasB) return 1;
          return a.origIdx - b.origIdx;
        });
      }

      return filtered.map(function (entry, idx) {
        const it = entry.item;
        const orig = it.sourceSlotId ? origBySlotId[it.sourceSlotId] : null;
        const exIds = Array.isArray(it.exerciseIds) ? it.exerciseIds : [];
        const rng = parseTargetSetsRange_(it.targetSetsRaw || ((it.targetSetsMin && it.targetSetsMax) ? (it.targetSetsMin + '–' + it.targetSetsMax) : it.targetSets));
        return {
          slotId: it.uid,
          sourceSlotId: it.sourceSlotId || null,
          phase: target,
          order: idx + 1,
          slotName: it.slotName || it.uid,
          targetSets: rng.raw,
          targetSetsMin: rng.min,
          targetSetsMax: rng.max,
          targetReps: String(it.targetReps || ''),
          targetRir: String(it.targetRir || ''),
          defaultExerciseId: exIds[0] || '',
          alternativeIds: exIds.length > 1 ? exIds.slice(1) : [],
          note: (it.note !== undefined && it.note !== null) ? String(it.note) : (orig ? String(orig.note || '') : ''),
          supersetGroup: String(it.supersetGroup || '').trim().toUpperCase(),
          onlyGymId: String(it.onlyGymId || ''),
          _isCustomSplitItem: true,
          _isHiddenInGym: false
        };
      });
    },

    listSplits: function () {
      const ts = (this.state.settings && this.state.settings.trainingSplits && this.state.settings.trainingSplits.splits)
        ? this.state.settings.trainingSplits
        : this.buildDefaultTrainingSplits();
      const phaseOrder = ['F1', 'F3', 'F6'];
      const assignedBySplit = {};
      phaseOrder.forEach(function (ph) {
        const sid = ts.phaseMap ? ts.phaseMap[ph] : '';
        if (!sid) return;
        if (!assignedBySplit[sid]) assignedBySplit[sid] = [];
        assignedBySplit[sid].push(ph);
      });
      const list = Object.keys(ts.splits || {}).map(function (sid) {
        const sp = ts.splits[sid];
        const items = Array.isArray(sp.items) ? sp.items : [];
        const totalSets = items.reduce(function (sum, it) {
          return sum + Math.max(1, Math.round(toNum((it && (it.targetSetsMax || it.targetSets)) || 2)));
        }, 0);
        return {
          id: sp.id || sid,
          name: sp.name || sid,
          items: items,
          gymOverrides: sp.gymOverrides || {},
          assignedPhases: assignedBySplit[sp.id || sid] || [],
          itemCount: items.length,
          totalSets: totalSets
        };
      });
      list.sort(function (a, b) {
        const ia = a.assignedPhases.length ? phaseOrder.indexOf(a.assignedPhases[0]) : 99;
        const ib = b.assignedPhases.length ? phaseOrder.indexOf(b.assignedPhases[0]) : 99;
        if (ia !== ib) return ia - ib;
        return String(a.name).localeCompare(String(b.name), 'cs');
      });
      return list;
    },

    createSplit: function (name, copyFromSplitId) {
      const cleanName = String(name || '').trim();
      if (!cleanName) return '';
      const next = this.cloneTrainingSplitsForEdit();
      let newId = 'split_' + Date.now();
      let suffix = 1;
      while (next.splits[newId]) {
        newId = 'split_' + Date.now() + '_' + (suffix++);
      }
      const src = (copyFromSplitId && next.splits[copyFromSplitId]) ? next.splits[copyFromSplitId] : null;
      const items = (src && Array.isArray(src.items))
        ? src.items.map(function (it) {
            const rng = parseTargetSetsRange_(it.targetSetsRaw || ((it.targetSetsMin && it.targetSetsMax) ? (it.targetSetsMin + '–' + it.targetSetsMax) : it.targetSets));
            const ssGroup = String(it.supersetGroup || '').trim().toUpperCase().slice(0, 4);
            const copy = {
              uid: uid('it'),
              sourceSlotId: null,
              slotName: String(it.slotName || '').trim(),
              exerciseIds: uniqueNonEmptyStrings_(it.exerciseIds),
              targetSets: rng.max,
              targetReps: String(it.targetReps || '').trim(),
              targetRir: String(it.targetRir || '').trim(),
              note: String(it.note || '').trim(),
              onlyGymId: String(it.onlyGymId || '').trim()
            };
            if (rng.min !== rng.max) {
              copy.targetSetsRaw = rng.raw;
              copy.targetSetsMin = rng.min;
              copy.targetSetsMax = rng.max;
            }
            if (ssGroup) copy.supersetGroup = ssGroup;
            return copy;
          })
        : [];
      next.splits[newId] = {
        id: newId,
        name: cleanName,
        items: items,
        gymOverrides: {}
      };
      const res = this.saveTrainingSplits(next);
      return (res && res.ok) ? newId : '';
    },

    renameSplit: function (splitId, newName) {
      const cleanName = String(newName || '').trim();
      if (!splitId || !cleanName) return { ok: false, reason: 'invalid' };
      const next = this.cloneTrainingSplitsForEdit();
      if (!next.splits || !next.splits[splitId]) return { ok: false, reason: 'not_found' };
      next.splits[splitId].name = cleanName;
      return this.saveTrainingSplits(next);
    },

    deleteSplit: function (splitId) {
      const next = this.cloneTrainingSplitsForEdit();
      if (!next.splits || !next.splits[splitId]) return { ok: false, reason: 'not_found' };
      const assignedIds = Object.keys(next.phaseMap || {}).map(function (ph) { return next.phaseMap[ph]; });
      if (assignedIds.indexOf(splitId) !== -1) return { ok: false, reason: 'assigned' };
      if (Object.keys(next.splits).length <= 1) return { ok: false, reason: 'last' };
      delete next.splits[splitId];
      if (this.state.ui && this.state.ui.dailySplitOverrides) {
        Object.keys(this.state.ui.dailySplitOverrides).forEach((ph) => {
          if (this.state.ui.dailySplitOverrides[ph] === splitId) {
            delete this.state.ui.dailySplitOverrides[ph];
          }
        });
      }
      return this.saveTrainingSplits(next);
    },

    assignSplitToPhase: function (phaseCode, splitId) {
      const ph = String(phaseCode || '').trim().toUpperCase();
      if (['F1', 'F3', 'F6'].indexOf(ph) === -1) return { ok: false, reason: 'invalid_phase' };
      const next = this.cloneTrainingSplitsForEdit();
      if (!next.splits || !next.splits[splitId]) return { ok: false, reason: 'not_found' };
      next.phaseMap[ph] = splitId;
      if (this.state.ui && this.state.ui.dailySplitOverrides && this.state.ui.dailySplitOverrides[ph]) {
        delete this.state.ui.dailySplitOverrides[ph];
      }
      return this.saveTrainingSplits(next);
    },

    getSlotById: function (slotId, phaseCodeHint) {
      if (!slotId) return null;
      if (phaseCodeHint) {
        const hit = this.getPlanSlotsForPhase(phaseCodeHint).find(function (s) { return s.slotId === slotId; });
        if (hit) return hit;
      }
      const phases = ['F1', 'F3', 'F6'];
      for (let i = 0; i < phases.length; i++) {
        if (phases[i] === phaseCodeHint) continue;
        const hit = this.getPlanSlotsForPhase(phases[i]).find(function (s) { return s.slotId === slotId; });
        if (hit) return hit;
      }
      return (this.state.data.planSlots || []).find(function (s) { return s.slotId === slotId; }) || null;
    },

    cloneTrainingSplitsForEdit: function () {
      const base = (this.state.settings && this.state.settings.trainingSplits)
        ? this.state.settings.trainingSplits
        : this.buildDefaultTrainingSplits();
      return JSON.parse(JSON.stringify(base));
    },

    moveDraftSplitItem: function (draft, phaseOrSplitId, itemUid, delta, scope, gymId) {
      const sp = resolveTargetSplit_(draft, phaseOrSplitId, this.state.ui.dailySplitOverrides);
      if (!sp || !itemUid || !delta) return false;
      const effGymId = (scope === 'gym' && gymId) ? String(gymId) : '';
      if (effGymId) {
        const curSlots = this.getPlanSlotsForPhase(phaseOrSplitId, { gymId: effGymId, splitsOverride: draft, splitId: sp.id });
        const ids = curSlots.map(function (s) { return s.slotId; });
        const idx = ids.indexOf(itemUid);
        const nextIdx = idx + delta;
        if (idx === -1 || nextIdx < 0 || nextIdx >= ids.length) return false;
        const tmp = ids[idx];
        ids[idx] = ids[nextIdx];
        ids[nextIdx] = tmp;
        if (!sp.gymOverrides[effGymId]) sp.gymOverrides[effGymId] = { order: [], hiddenUids: [] };
        sp.gymOverrides[effGymId].order = ids;
        return true;
      }
      const idx = sp.items.findIndex(function (it) { return it && it.uid === itemUid; });
      const nextIdx = idx + delta;
      if (idx === -1 || nextIdx < 0 || nextIdx >= sp.items.length) return false;
      const tmp = sp.items[idx];
      sp.items[idx] = sp.items[nextIdx];
      sp.items[nextIdx] = tmp;
      return true;
    },

    addDraftSplitItem: function (draft, phaseOrSplitId, itemData, scope, gymId) {
      const sp = resolveTargetSplit_(draft, phaseOrSplitId, this.state.ui.dailySplitOverrides);
      if (!sp) return null;
      const d = itemData || {};
      const newUid = uid('it');
      const onlyGym = (scope === 'gym' && gymId) ? String(gymId) : String(d.onlyGymId || '').trim();
      const rng = parseTargetSetsRange_(d.targetSetsRaw || ((d.targetSetsMin && d.targetSetsMax) ? (d.targetSetsMin + '–' + d.targetSetsMax) : d.targetSets));
      const ssGroup = String(d.supersetGroup || '').trim().toUpperCase().slice(0, 4);
      const newItem = {
        uid: newUid,
        sourceSlotId: null,
        slotName: String(d.slotName || 'Nový slot').trim(),
        exerciseIds: uniqueNonEmptyStrings_(d.exerciseIds),
        targetSets: rng.max,
        targetReps: String(d.targetReps || '').trim(),
        targetRir: String(d.targetRir || '').trim(),
        note: String(d.note || '').trim(),
        onlyGymId: onlyGym
      };
      if (rng.min !== rng.max) {
        newItem.targetSetsRaw = rng.raw;
        newItem.targetSetsMin = rng.min;
        newItem.targetSetsMax = rng.max;
      }
      if (ssGroup) newItem.supersetGroup = ssGroup;
      sp.items.push(newItem);
      if (onlyGym && sp.gymOverrides[onlyGym] && Array.isArray(sp.gymOverrides[onlyGym].order) && sp.gymOverrides[onlyGym].order.length > 0) {
        sp.gymOverrides[onlyGym].order.push(newUid);
      } else if (scope === 'gym' && gymId && sp.gymOverrides[gymId] && Array.isArray(sp.gymOverrides[gymId].order) && sp.gymOverrides[gymId].order.length > 0) {
        sp.gymOverrides[gymId].order.push(newUid);
      }
      return newItem;
    },

    updateDraftSplitItem: function (draft, phaseOrSplitId, itemUid, patch) {
      const sp = resolveTargetSplit_(draft, phaseOrSplitId, this.state.ui.dailySplitOverrides);
      if (!sp || !itemUid || !patch) return false;
      const item = sp.items.find(function (it) { return it && it.uid === itemUid; });
      if (!item) return false;
      if (patch.slotName !== undefined) item.slotName = String(patch.slotName || '').trim() || item.slotName;
      if (patch.targetSets !== undefined || patch.targetSetsRaw !== undefined) {
        const rng = parseTargetSetsRange_(patch.targetSetsRaw !== undefined ? patch.targetSetsRaw : patch.targetSets);
        item.targetSets = rng.max;
        if (rng.min !== rng.max) {
          item.targetSetsRaw = rng.raw;
          item.targetSetsMin = rng.min;
          item.targetSetsMax = rng.max;
        } else {
          delete item.targetSetsRaw;
          delete item.targetSetsMin;
          delete item.targetSetsMax;
        }
      }
      if (patch.targetReps !== undefined) item.targetReps = String(patch.targetReps || '').trim();
      if (patch.targetRir !== undefined) item.targetRir = String(patch.targetRir || '').trim();
      if (patch.note !== undefined) item.note = String(patch.note || '').trim();
      if (patch.supersetGroup !== undefined) {
        const ssGroup = String(patch.supersetGroup || '').trim().toUpperCase().slice(0, 4);
        if (ssGroup) item.supersetGroup = ssGroup;
        else delete item.supersetGroup;
      }
      if (patch.onlyGymId !== undefined) item.onlyGymId = String(patch.onlyGymId || '').trim();
      if (Array.isArray(patch.exerciseIds)) {
        const cleanEx = uniqueNonEmptyStrings_(patch.exerciseIds);
        if (cleanEx.length > 0) item.exerciseIds = cleanEx;
      }
      return true;
    },

    removeDraftSplitItem: function (draft, phaseOrSplitId, itemUid, scope, gymId) {
      const sp = resolveTargetSplit_(draft, phaseOrSplitId, this.state.ui.dailySplitOverrides);
      if (!sp || !itemUid) return false;
      const item = sp.items.find(function (it) { return it && it.uid === itemUid; });
      if (!item) return false;
      const effGymId = (scope === 'gym' && gymId) ? String(gymId) : '';
      if (effGymId && item.onlyGymId !== effGymId) {
        if (!sp.gymOverrides[effGymId]) sp.gymOverrides[effGymId] = { order: [], hiddenUids: [] };
        if (sp.gymOverrides[effGymId].hiddenUids.indexOf(itemUid) === -1) {
          sp.gymOverrides[effGymId].hiddenUids.push(itemUid);
        }
        sp.gymOverrides[effGymId].order = (sp.gymOverrides[effGymId].order || []).filter(function (id) { return id !== itemUid; });
        return true;
      }
      sp.items = sp.items.filter(function (it) { return !it || it.uid !== itemUid; });
      Object.keys(sp.gymOverrides || {}).forEach(function (gId) {
        const ov = sp.gymOverrides[gId];
        if (!ov) return;
        ov.order = (ov.order || []).filter(function (id) { return id !== itemUid; });
        ov.hiddenUids = (ov.hiddenUids || []).filter(function (id) { return id !== itemUid; });
        if (!ov.order.length && !ov.hiddenUids.length) delete sp.gymOverrides[gId];
      });
      return true;
    },

    saveTrainingSplits: function (nextSplits) {
      if (nextSplits === null) {
        this.updateSettings({ trainingSplits: null });
        this.recomputeEmptySlotChoices(this.state.ui.activeGymId);
        this.save({ uiOnly: true });
        return { ok: true };
      }
      const clean = normalizeTrainingSplits_(nextSplits);
      if (!clean) {
        toast('Neplatná konfigurace splitů.');
        return { ok: false, error: 'Neplatná konfigurace splitů.' };
      }
      clean.updatedAt = Date.now();
      const jsonLen = JSON.stringify(clean).length;
      if (jsonLen > TRAINING_SPLITS_MAX_LEN) {
        const msg = 'Konfigurace splitů přesahuje limit 45 000 znaků (' + jsonLen + ').';
        toast(msg, 4500);
        return { ok: false, error: msg };
      }
      this.updateSettings({ trainingSplits: clean });
      this.recomputeEmptySlotChoices(this.state.ui.activeGymId);
      this.save({ uiOnly: true });
      return { ok: true };
    },

    /**
     * Vrací unikátní seznam [slot.defaultExerciseId, ...slot.alternativeIds] spárovaný s objekty z katalogu cviků.
     */
    getSlotVariants: function (slot) {
      if (!slot) return [];
      const rawIds = [];
      if (slot.defaultExerciseId) rawIds.push(String(slot.defaultExerciseId).trim());
      if (Array.isArray(slot.alternativeIds)) {
        slot.alternativeIds.forEach(function (id) {
          const clean = String(id || '').trim();
          if (clean) rawIds.push(clean);
        });
      }
      const seen = new Set();
      const result = [];
      for (let i = 0; i < rawIds.length; i++) {
        const id = rawIds[i];
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const cat = this.getCatalogById(id);
        if (cat && !cat.archived) result.push(cat);
      }
      return result;
    },

    getSlotIdsForExercise: function (exerciseId) {
      if (!exerciseId) return [];
      const res = [];
      (this.state.data.planSlots || []).forEach(function (sl) {
        if (!sl || !sl.slotId) return;
        const inDef = sl.defaultExerciseId === exerciseId;
        const inAlt = Array.isArray(sl.alternativeIds) && sl.alternativeIds.indexOf(exerciseId) !== -1;
        if (inDef || inAlt) res.push(sl.slotId);
      });
      return res;
    },

    syncLocalPlanSlotsForExercise: function (exerciseId, slotIds, mode) {
      if (!exerciseId || !Array.isArray(slotIds)) return;
      const m = mode || 'replace';
      const wanted = new Set(slotIds.map(function (s) { return String(s || '').trim(); }).filter(Boolean));
      (this.state.data.planSlots || []).forEach(function (sl) {
        if (!sl || !sl.slotId) return;
        if (!Array.isArray(sl.alternativeIds)) sl.alternativeIds = [];
        const hasWanted = wanted.has(sl.slotId);
        const isDef = sl.defaultExerciseId === exerciseId;
        const altIdx = sl.alternativeIds.indexOf(exerciseId);
        if (hasWanted) {
          if (!isDef && altIdx === -1) sl.alternativeIds.push(exerciseId);
        } else if (m === 'replace') {
          if (altIdx !== -1) sl.alternativeIds.splice(altIdx, 1);
        }
      });
      const ts = this.state.settings && this.state.settings.trainingSplits;
      if (ts && ts.splits && typeof ts.splits === 'object') {
        Object.keys(ts.splits).forEach(function (sId) {
          const sp = ts.splits[sId];
          if (!sp || !Array.isArray(sp.items)) return;
          sp.items.forEach(function (it) {
            if (!it || !Array.isArray(it.exerciseIds)) return;
            const hasWanted = wanted.has(it.uid) || (it.sourceSlotId && wanted.has(it.sourceSlotId));
            const exIdx = it.exerciseIds.indexOf(exerciseId);
            if (hasWanted) {
              if (exIdx === -1) it.exerciseIds.push(exerciseId);
            } else if (m === 'replace') {
              if (exIdx !== -1 && it.exerciseIds.length > 1) it.exerciseIds.splice(exIdx, 1);
            }
          });
        });
      }
    },

    hasTodaySetForSlot: function (slot) {
      if (!slot) return false;
      const today = todayISO();
      const variantIds = new Set(this.getSlotVariants(slot).map(function (v) { return v.id; }));
      const activeChoice = (this.state.ui.activeSlotChoices || {})[slot.slotId];
      if (activeChoice) variantIds.add(activeChoice);

      return (this.state.data.strengthLogs || []).some(function (l) {
        if (l.date !== today) return false;
        if (l.slotId && l.slotId === slot.slotId) return true;
        if (!l.slotId && l.exerciseId && variantIds.has(l.exerciseId)) return true;
        return false;
      });
    },

    /**
     * Deterministická kaskáda předvyplnění cviku pro slot:
     * 1. Poslední zalogovaný exerciseId, kde log.slotId === slot.slotId A log.gymId === gymId.
     * 2. Zpětná kompatibilita (bez slotId): poslední exerciseId v gymId patřící do variant slotu.
     * 3. Poslední zalogovaný exerciseId pro daný slotId (příp. variantu slotu) v jakémkoli fitku.
     * 4. Výchozí slot.defaultExerciseId (pokud pasuje do fitka, příp. první varianta z daného fitka).
     */
    resolveDefaultExerciseForSlot: function (slot, gymId) {
      if (!slot) return '';
      const gId = gymId !== undefined ? gymId : this.state.ui.activeGymId;
      const variants = this.getSlotVariants(slot);
      const variantIds = new Set(variants.map(function (v) { return v.id; }));
      const logs = this.getEnrichedLogs();
      const getActiveCat = (id) => {
        if (!id) return null;
        const c = this.getCatalogById(id);
        return (c && !c.archived) ? c : null;
      };

      // 1. Poslední log se stejným slotId a gymId
      if (gId) {
        for (let i = logs.length - 1; i >= 0; i--) {
          const l = logs[i];
          const cat1 = getActiveCat(l.exerciseId);
          if (l.slotId === slot.slotId && l.gymId === gId && cat1 && this.isExerciseAvailableInGym(cat1, gId)) {
            return l.exerciseId;
          }
        }
        // 2. Zpětná kompatibilita: starší historie bez slotId ve stejném gymId patřící do variant slotu
        for (let i = logs.length - 1; i >= 0; i--) {
          const l = logs[i];
          if (!l.slotId && l.gymId === gId && l.exerciseId && variantIds.has(l.exerciseId) && getActiveCat(l.exerciseId)) {
            return l.exerciseId;
          }
        }
      }

      // 3a. Poslední log se stejným slotId v jakémkoli fitku (preferuje cvik dostupný v aktuálním fitku)
      for (let i = logs.length - 1; i >= 0; i--) {
        const l = logs[i];
        const cat = getActiveCat(l.exerciseId);
        if (l.slotId === slot.slotId && cat && this.isExerciseAvailableInGym(cat, gId)) {
          return l.exerciseId;
        }
      }
      // 3b. Poslední log patřící do variant slotu v jakémkoli fitku (dostupný v aktuálním fitku)
      for (let i = logs.length - 1; i >= 0; i--) {
        const l = logs[i];
        const cat = getActiveCat(l.exerciseId);
        if (cat && variantIds.has(l.exerciseId) && this.isExerciseAvailableInGym(cat, gId)) {
          return l.exerciseId;
        }
      }

      // 4. Výchozí defaultExerciseId (případně první varianta z daného fitka)
      const defEx = getActiveCat(slot.defaultExerciseId);
      if (defEx && this.isExerciseAvailableInGym(defEx, gId)) {
        return defEx.id;
      }
      if (gId) {
        const firstInGym = variants.find((v) => this.isExerciseAvailableInGym(v, gId));
        if (firstInGym) return firstInGym.id;
      }
      // Fallback: pokud v aktuálním fitku není žádná dostupná varianta, vrať poslední z jakéhokoli fitka nebo default
      for (let i = logs.length - 1; i >= 0; i--) {
        const l = logs[i];
        if (l.exerciseId && (l.slotId === slot.slotId || variantIds.has(l.exerciseId)) && getActiveCat(l.exerciseId)) {
          return l.exerciseId;
        }
      }
      if (defEx) return defEx.id;
      return variants.length ? variants[0].id : '';
    },

    getActiveExerciseIdForSlot: function (slot) {
      if (!slot) return '';
      this.ensureTodayReadiness();
      const choices = this.state.ui.activeSlotChoices || {};
      const chosenId = choices[slot.slotId];
      const chosenCat = chosenId ? this.getCatalogById(chosenId) : null;
      if (chosenCat && !chosenCat.archived) {
        return chosenId;
      }
      return this.resolveDefaultExerciseForSlot(slot, this.state.ui.activeGymId);
    },

    setActiveSlotChoice: function (slotId, exerciseId) {
      if (!slotId || !exerciseId) return;
      this.ensureTodayReadiness();
      if (!this.state.ui.activeSlotChoices || typeof this.state.ui.activeSlotChoices !== 'object') {
        this.state.ui.activeSlotChoices = {};
      }
      this.state.ui.activeSlotChoices[slotId] = exerciseId;
      this.state.ui.activeSlotChoicesDate = todayISO();
      this.save({ uiOnly: true });
    },

    recomputeEmptySlotChoices: function (gymId) {
      this.ensureTodayReadiness();
      let slots = [];
      ['F1', 'F3', 'F6'].forEach((ph) => {
        slots = slots.concat(this.getPlanSlotsForPhase(ph, { gymId: gymId }));
      });
      if (!slots.length) slots = this.state.data.planSlots || [];
      if (!slots.length) return;
      if (!this.state.ui.activeSlotChoices || typeof this.state.ui.activeSlotChoices !== 'object') {
        this.state.ui.activeSlotChoices = {};
      }
      slots.forEach((slot) => {
        if (!slot || !slot.slotId) return;
        if (!this.hasTodaySetForSlot(slot)) {
          const resolved = this.resolveDefaultExerciseForSlot(slot, gymId);
          if (resolved) this.state.ui.activeSlotChoices[slot.slotId] = resolved;
          else delete this.state.ui.activeSlotChoices[slot.slotId];
        }
      });
      this.state.ui.activeSlotChoicesDate = todayISO();
    },

    /**
     * Vrátí, která varianta byla v tomto slotu cvičena naposledy v aktuálním fitku (Minule zde)
     * a naposledy celkově (Minule).
     */
    getLastUsedInSlot: function (slot, gymId) {
      const res = { lastHereExerciseId: '', lastOverallExerciseId: '' };
      if (!slot) return res;
      const gId = gymId !== undefined ? gymId : this.state.ui.activeGymId;
      const variantIds = new Set(this.getSlotVariants(slot).map(function (v) { return v.id; }));
      const logs = this.getEnrichedLogs();

      if (gId) {
        for (let i = logs.length - 1; i >= 0; i--) {
          const l = logs[i];
          if (l.gymId === gId && l.exerciseId && (l.slotId === slot.slotId || (!l.slotId && variantIds.has(l.exerciseId)))) {
            res.lastHereExerciseId = l.exerciseId;
            break;
          }
        }
      }
      for (let i = logs.length - 1; i >= 0; i--) {
        const l = logs[i];
        if (l.exerciseId && (l.slotId === slot.slotId || (!l.slotId && variantIds.has(l.exerciseId)))) {
          res.lastOverallExerciseId = l.exerciseId;
          break;
        }
      }
      return res;
    },

    /**
     * Vyhledá poslední výkon pro daný exerciseId + gymId (striktně, s fallbackem na jinou posilovnu).
     */
    getLastPerformanceForExercise: function (exerciseId, gymId, excludeDate) {
      if (!exerciseId) return null;
      const logs = this.getEnrichedLogs();
      const cat = this.getCatalogById(exerciseId);
      const isFree = cat && cat.resistanceType === 'Volna_Vaha';
      const today = todayISO();

      function findMatch(requireGym, preferTop) {
        for (let i = logs.length - 1; i >= 0; i--) {
          const l = logs[i];
          if (l.exerciseId !== exerciseId) continue;
          if (excludeDate && l.date === excludeDate) continue;
          if (preferTop && l.setType !== 'Top Set') continue;
          if (requireGym && gymId && !isFree && l.gymId !== gymId) continue;
          return l;
        }
        return null;
      }

      let found = findMatch(true, true) || findMatch(true, false);
      let fromOtherGym = false;
      if (!found && gymId && !isFree) {
        found = findMatch(false, true) || findMatch(false, false);
        if (found) fromOtherGym = true;
      }
      if (!found) return null;
      return {
        log: found,
        daysAgo: daysBetween(found.date, today),
        fromOtherGym: fromOtherGym
      };
    },

    getGymById: function (id) {
      return this.state.data.gyms.find(function (g) { return g.id === id; }) || null;
    },

    getCatalogById: function (id) {
      return this.state.data.catalog.find(function (c) { return c.id === id; }) || null;
    },

    getExercisesForSplit: function (splitKey, gymId) {
      const gId = gymId !== undefined ? gymId : this.state.ui.activeGymId;
      return this.state.data.catalog
        .filter(function (ex) {
          if (ex.archived) return false;
          const matchesSplit = !splitKey ||
            (Array.isArray(ex.targetSplits) && ex.targetSplits.indexOf(splitKey) !== -1) ||
            ex.split === splitKey;
          if (!matchesSplit) return false;
          if (!gId) return true;
          return ex.resistanceType === 'Volna_Vaha' || !ex.gymId || ex.gymId === gId;
        })
        .sort(function (a, b) {
          const pa = a.cnsPriority !== undefined ? a.cnsPriority : 99;
          const pb = b.cnsPriority !== undefined ? b.cnsPriority : 99;
          if (pa !== pb) return pa - pb;
          return String(a.name).localeCompare(String(b.name), 'cs');
        });
    },

    /**
     * Vrací obohacenou historii všech silových sérií s přísnou izolací přes Stroj_Gym_Klic:
     * - správná podpora cviků s vlastní váhou i s přídavnou zátěží (BW + kg -> efektivní 1RM)
     * - isProgress: překonání nejlepší série z PŘEDCHOZÍHO tréninkového dne (nikoli v rámci téhož dne)
     * - isPR: striktní překonání dosavadního historického maxima (ne opakované vyrovnání)
     * - isAllTimeBest: nejlepší záznam historie daného stroje (pro Síň slávy)
     */
    getEnrichedLogs: function () {
      if (this._enrichedCache) return this._enrichedCache;

      const bwFallback = this.getBodyWeightKg();
      const bwManualOverride = !!this.state.settings.bodyWeightManualOverride;
      // Historická váha z weightHistory + wellnessLogs podle data pro přesný výpočet 1RM u dipů/shybů v čase
      const weightMap = {};
      (this.state.data.weightHistory || []).forEach(function (pt) {
        const d = Array.isArray(pt) ? String(pt[0] || '') : String((pt && pt.date) || '');
        const w = round1(toNum(Array.isArray(pt) ? pt[1] : (pt && pt.weight)));
        if (d && w >= 35) weightMap[d] = w;
      });
      (this.state.data.wellnessLogs || []).forEach(function (w) {
        const wd = w && (w.date || w.hrvDate);
        if (wd && toNum(w.weight) >= 35) {
          weightMap[wd] = round1(toNum(w.weight));
        }
      });
      const weightTimeline = Object.keys(weightMap)
        .sort(function (a, b) { return a.localeCompare(b); })
        .map(function (d) { return { date: d, weight: weightMap[d] }; });
      function bwForDate(iso) {
        if (bwManualOverride || !weightTimeline.length || !iso) return bwFallback;
        let best = weightTimeline[0].weight;
        for (let i = 0; i < weightTimeline.length; i++) {
          if (weightTimeline[i].date <= iso) best = weightTimeline[i].weight;
          else break;
        }
        return best;
      }

      const logs = this.state.data.strengthLogs.slice().sort(function (a, b) {
        if (a.date !== b.date) return String(a.date).localeCompare(String(b.date));
        return (a.rowNumber || 0) - (b.rowNumber || 0);
      });

      const catById = {};
      const catByName = {};
      const gymNameById = {};
      (this.state.data.gyms || []).forEach(function (g) {
        if (g && g.id) gymNameById[g.id] = g.name || '';
      });
      (this.state.data.catalog || []).forEach(function (c) {
        if (c && c.id) catById[c.id] = c;
        if (c && c.name) catByName[String(c.name).trim().toLowerCase()] = c;
      });

      const resolveCanonicalKey = function (l) {
        if (l.machineKey) return String(l.machineKey).trim();
        const cat = (l.exerciseId && catById[l.exerciseId]) ||
          (l.exerciseName ? catByName[String(l.exerciseName).trim().toLowerCase()] : null);
        const resType = (cat && cat.resistanceType) || l.resistanceType || '';
        const gName = resType === 'Volna_Vaha'
          ? ''
          : (l.gymName || (cat && cat.gymName) || (l.gymId && gymNameById[l.gymId]) || '');
        return computeMachineKey(resType, gName, l.exerciseName || (cat && cat.name) || '');
      };

      // Detekce systémových cviků (dipy/shyby na volné váze s přídavnou zátěží) — NIKDY pro stroje ani náhodnou 0 kg
      const keyStats = {};
      logs.forEach(function (l) {
        const key = resolveCanonicalKey(l);
        const cat = (l.exerciseId && catById[l.exerciseId]) ||
          (l.exerciseName ? catByName[String(l.exerciseName).trim().toLowerCase()] : null);
        const resType = (cat && cat.resistanceType) || l.resistanceType || '';
        if (!keyStats[key]) {
          keyStats[key] = { hasPos: false, isBwNamed: isWeightedBodyweightName(l.exerciseName, resType) };
        }
        if (toNum(l.weight) > 0) keyStats[key].hasPos = true;
      });

      const usesCombinedBW = {};
      Object.keys(keyStats).forEach(function (k) {
        const st = keyStats[k];
        usesCombinedBW[k] = bwFallback > 0 && st.isBwNamed && st.hasPos;
      });

      const runningMaxByMachine = {};
      const runningMaxDayByMachine = {};
      const currentDayMaxByMachine = {};
      const bestIndexByMachine = {};
      const bestScoreByMachine = {};
      const bestPrIdxByMachineDate = {};
      const prevSessionBest = {};   // objekt { score, weight, reps, rir, date } nejlepší série z PŘEDCHOZÍHO dne pro (machineKey || setType)
      const currentDayBest = {};    // objekt { score, weight, reps, rir, date } průběžně sbíraného maxima dne
      const currentDayDate = {};
      const seenSession = {};

      const enriched = logs.map(function (l, idx) {
        const key = resolveCanonicalKey(l);
        const setType = l.setType || 'Top Set';
        const pairKey = key + '||' + setType;
        const w = Math.max(0, toNum(l.weight));
        const r = Math.max(0, toNum(l.reps));
        const catRef = (l.exerciseId && catById[l.exerciseId]) ||
          (l.exerciseName ? catByName[String(l.exerciseName).trim().toLowerCase()] : null);
        const catalogPattern = catRef && catRef.pattern ? String(catRef.pattern).trim() : '';
        const cnsPriority = catRef && catRef.cnsPriority !== undefined
          ? catRef.cnsPriority
          : (catalogPattern ? getCnsPriority(catalogPattern) : 99);
        const catMetric = catRef && catRef.metricType ? String(catRef.metricType).toLowerCase() : '';
        const isTime = catMetric
          ? (catMetric === 'time')
          : (String(l.metricType || '').toLowerCase() === 'time' || isTimeExercise(catRef || l, null));

        const stMeta = keyStats[key] || { hasPos: false, isBwNamed: false };
        const isPureBW = !isTime && !usesCombinedBW[key] && !stMeta.hasPos && w <= 0;
        const usesBW = !isTime && !!usesCombinedBW[key];
        const dayBw = usesBW ? bwForDate(l.date) : bwFallback;

        const effWeight = isTime ? w : (usesBW ? round1(dayBw + w) : w);
        const e1rm = (isTime || isPureBW) ? 0 : calcE1RM(effWeight, r);
        const tonnageVal = isTime ? 0 : calcTonnage(w, r);
        const score = isTime ? (r * (1 + w * 0.02)) : (isPureBW ? r : calcProgressScore(effWeight, r));

        // Uzavřít předchozí den při přechodu na nové datum
        if (currentDayDate[pairKey] && currentDayDate[pairKey] !== l.date) {
          prevSessionBest[pairKey] = currentDayBest[pairKey];
          currentDayBest[pairKey] = null;
        }
        currentDayDate[pairKey] = l.date;

        const prevRef = prevSessionBest[pairKey] || null;
        const prevBest = prevRef ? prevRef.score : 0;
        const isProgress = prevBest > 0 && score > prevBest;
        const deltaWeight = prevRef ? round2(w - prevRef.weight) : 0;
        const deltaReps = prevRef ? (r - prevRef.reps) : 0;
        const weightUp = !!(prevRef && deltaWeight > 0);
        const repsUp = !!(prevRef && deltaWeight >= 0 && deltaReps > 0);

        if (!currentDayBest[pairKey] || score > currentDayBest[pairKey].score) {
          currentDayBest[pairKey] = {
            score: score,
            weight: w,
            reps: r,
            rir: l.rir !== undefined ? l.rir : '',
            date: l.date
          };
        }

        // Striktní chronologické PR po dnech (nikdy 1. den nového cviku, a max. 1 nejvyšší PR série za den)
        if (runningMaxDayByMachine[key] && runningMaxDayByMachine[key] !== l.date) {
          const prevDayBestScore = currentDayMaxByMachine[key] || 0;
          if (prevDayBestScore > (runningMaxByMachine[key] || 0)) {
            runningMaxByMachine[key] = prevDayBestScore;
          }
          currentDayMaxByMachine[key] = 0;
        }
        runningMaxDayByMachine[key] = l.date;
        const prevClosedMax = runningMaxByMachine[key] || 0;
        if (score > (currentDayMaxByMachine[key] || 0)) {
          currentDayMaxByMachine[key] = score;
          if (score > 0 && prevClosedMax > 0 && score > prevClosedMax) {
            bestPrIdxByMachineDate[key + '||' + l.date] = idx;
          }
        }
        const isPR = false;

        // Sledování absolutního rekordu pro Síň slávy (při rovnosti vyhrává novější záznam)
        if (score > 0 && score >= (bestScoreByMachine[key] || 0)) {
          bestScoreByMachine[key] = score;
          bestIndexByMachine[key] = idx;
        }

        const wk = getISOWeekInfo(l.date);
        const sessKey = l.date + '||' + (l.split || '');
        const isUniqueSession = !seenSession[sessKey];
        seenSession[sessKey] = true;

        const hasRir = l.rir !== '' && l.rir !== undefined && l.rir !== null;
        const wFmt = fmtCZ(w, 2);
        let perfText = '';
        if (isTime) {
          perfText = (w > 0 ? ('+' + wFmt + '\u00A0kg × ' + r + '\u00A0s') : ('Výdrž ' + r + '\u00A0s')) +
            (hasRir ? (' (RIR\u00A0' + l.rir + ')') : '');
        } else if (w <= 0) {
          perfText = 'Vlastní váha × ' + r + (hasRir ? ' (RIR\u00A0' + l.rir + ')' : '');
        } else if (usesBW) {
          perfText = 'BW +' + wFmt + '\u00A0kg × ' + r + (hasRir ? ' (RIR\u00A0' + l.rir + ')' : '');
        } else {
          perfText = wFmt + '\u00A0kg × ' + r + (hasRir ? ' (RIR\u00A0' + l.rir + ')' : '');
        }

        return Object.assign({}, l, {
          machineKey: key,
          weight: w,
          reps: r,
          effectiveWeight: effWeight,
          e1rm: e1rm,
          tonnage: tonnageVal,
          isBW: isPureBW,
          usesBW: usesBW,
          isTime: isTime,
          metricType: isTime ? 'time' : 'reps',
          score: score,
          isProgress: isProgress,
          prevWeight: prevRef ? prevRef.weight : null,
          prevReps: prevRef ? prevRef.reps : null,
          prevDate: prevRef ? prevRef.date : null,
          deltaWeight: deltaWeight,
          deltaReps: deltaReps,
          weightUp: weightUp,
          repsUp: repsUp,
          catalogPattern: catalogPattern,
          cnsPriority: cnsPriority,
          isPR: isPR,
          isAllTimeBest: false,
          weekKey: wk.key,
          isUniqueSession: isUniqueSession,
          perfText: perfText
        });
      });

      Object.keys(bestPrIdxByMachineDate).forEach(function (k) {
        const i = bestPrIdxByMachineDate[k];
        if (enriched[i]) enriched[i].isPR = true;
      });
      const lastTopByMachine = {};
      const lastBackByMachine = {};
      const bestPRByMachine = {};
      enriched.forEach(function (l) {
        if (!l.machineKey) return;
        if (l.setType === 'Top Set') lastTopByMachine[l.machineKey] = l;
        else if (l.setType === 'Back-off Set') lastBackByMachine[l.machineKey] = l;
      });
      Object.keys(bestIndexByMachine).forEach(function (k) {
        const i = bestIndexByMachine[k];
        if (enriched[i]) {
          enriched[i].isAllTimeBest = true;
          bestPRByMachine[k] = enriched[i];
        }
      });

      this._enrichedCache = enriched;
      this._enrichedIndex = {
        lastTopByMachine: lastTopByMachine,
        lastBackByMachine: lastBackByMachine,
        bestPRByMachine: bestPRByMachine
      };
      return enriched;
    },

    getLastSetForMachine: function (machineKey, setType, excludeDate) {
      const logs = this.getEnrichedLogs();
      const targetType = setType || 'Top Set';
      const idx = this._enrichedIndex;
      if (idx) {
        const hit = targetType === 'Top Set'
          ? idx.lastTopByMachine[machineKey]
          : (targetType === 'Back-off Set' ? idx.lastBackByMachine[machineKey] : null);
        if (hit && (!excludeDate || hit.date !== excludeDate)) return hit;
        if (!hit && (targetType === 'Top Set' || targetType === 'Back-off Set')) return null;
      }
      for (let i = logs.length - 1; i >= 0; i--) {
        if (logs[i].machineKey === machineKey && logs[i].setType === targetType) {
          if (excludeDate && logs[i].date === excludeDate) continue;
          return logs[i];
        }
      }
      return null;
    },

    /**
     * Vrací posledních `limit` předchozích tréninkových dnů pro daný `machineKey` (< excludeDate),
     * seřazených od nejnovějšího. Využívá cache z `getEnrichedLogs()`.
     */
    getRecentSessionsForMachine: function (machineKey, limit, excludeDate) {
      if (!machineKey) return [];
      const maxSessions = Math.max(1, Math.round(toNum(limit) || 3));
      const cutoff = excludeDate === undefined ? todayISO() : String(excludeDate || '');
      const logs = this.getEnrichedLogs();
      const byDate = {};
      for (let i = 0; i < logs.length; i++) {
        const l = logs[i];
        if (!l || l.machineKey !== machineKey || !l.date) continue;
        if (cutoff && l.date >= cutoff) continue;
        if (!byDate[l.date]) byDate[l.date] = [];
        byDate[l.date].push(l);
      }
      const dates = Object.keys(byDate).sort(function (a, b) {
        return b.localeCompare(a);
      }).slice(0, maxSessions);
      return dates.map(function (dt) {
        const sets = byDate[dt];
        const topSets = sets.filter(function (s) { return s.setType === 'Top Set'; });
        const pool = topSets.length > 0 ? topSets : sets;
        let bestSet = pool[0] || null;
        for (let j = 1; j < pool.length; j++) {
          if (toNum(pool[j].score) > toNum(bestSet.score)) bestSet = pool[j];
        }
        let note = '';
        for (let k = 0; k < sets.length; k++) {
          const n = sets[k] && sets[k].setupNote ? String(sets[k].setupNote).trim() : '';
          if (n) { note = n; break; }
        }
        return { date: dt, sets: sets, bestSet: bestSet, note: note };
      });
    },

    getBestPRForMachine: function (machineKey) {
      this.getEnrichedLogs();
      return (this._enrichedIndex && this._enrichedIndex.bestPRByMachine[machineKey]) || null;
    },

    getRestForExercise: function (ex) {
      const s = this.state.settings || {};
      const map = s.exerciseRestSec || {};
      if (ex && ex.id && toNum(map[ex.id]) > 0) {
        return Math.max(15, Math.round(toNum(map[ex.id])));
      }
      return ((ex && ex.cnsPriority !== undefined ? ex.cnsPriority : 99) <= 7)
        ? (s.restCompound || 150)
        : (s.restIso || 75);
    },

    setRestForExercise: function (exId, sec) {
      if (!exId) return;
      if (!this.state.settings.exerciseRestSec || typeof this.state.settings.exerciseRestSec !== 'object') {
        this.state.settings.exerciseRestSec = {};
      }
      const n = Math.round(toNum(sec));
      if (n >= 15) {
        this.state.settings.exerciseRestSec[exId] = n;
      } else {
        delete this.state.settings.exerciseRestSec[exId];
      }
      this.save({ uiOnly: true });
    },

    getWeightStepForExercise: function (ex, refWeight) {
      const s = this.state.settings || {};
      const map = s.exerciseWeightStep || {};
      if (ex && ex.id && toNum(map[ex.id]) >= 0.25) {
        return round2(toNum(map[ex.id]));
      }
      const w = toNum(refWeight);
      if (w > 0 && w <= 12.5 && (!ex || ex.resistanceType !== 'Volna_Vaha' || isDumbbellOrKbName(ex.name))) {
        return 1.25;
      }
      return 2.5;
    },

    setWeightStepForExercise: function (exId, step) {
      if (!exId) return;
      if (!this.state.settings.exerciseWeightStep || typeof this.state.settings.exerciseWeightStep !== 'object') {
        this.state.settings.exerciseWeightStep = {};
      }
      const n = round2(toNum(step));
      if (n >= 0.25) {
        this.state.settings.exerciseWeightStep[exId] = n;
      } else {
        delete this.state.settings.exerciseWeightStep[exId];
      }
      this.save({ uiOnly: true });
    },

    getSupersetMapForPhase: function (phaseCode, planSlots) {
      const map = {};
      if (!phaseCode || !Array.isArray(planSlots) || planSlots.length < 2) return map;
      const overrides = (this.state.ui && this.state.ui.supersetOverrides) || {};
      const letters = 'ABCDEFGH';
      let pairIdx = 0;

      const hasSsNote = function (txt) {
        const s = String(txt || '');
        return /supers[eé]r/i.test(s) && !/\bbez\s+supers[eé]r/i.test(s);
      };
      const blockedByPrevUnpair = {};

      for (let i = 0; i < planSlots.length - 1; i++) {
        const a = planSlots[i];
        const b = planSlots[i + 1];
        if (!a || !b || !a.slotId || !b.slotId) continue;
        if (map[a.slotId] || map[b.slotId]) continue;

        const key = phaseCode + ':' + a.slotId + '+' + b.slotId;
        const ov = overrides[key];
        const grpA = String(a.supersetGroup || '').trim().toUpperCase();
        const grpB = String(b.supersetGroup || '').trim().toUpperCase();
        const explicitMatch = !!(grpA && grpB && grpA === grpB);
        const fallbackMatch = !grpA && !grpB && hasSsNote(a.note) && hasSsNote(b.note);
        const autoMatch = !blockedByPrevUnpair[a.slotId] && (explicitMatch || fallbackMatch);
        if (ov === false) {
          blockedByPrevUnpair[b.slotId] = true;
        }
        const isPaired = ov === true || (ov !== false && autoMatch);

        if (isPaired) {
          const letter = explicitMatch ? grpA : letters[pairIdx % letters.length];
          if (!explicitMatch) pairIdx++;
          map[a.slotId] = { role: 'A1', label: 'SS • ' + letter + '1', pairKey: key, partnerSlotId: b.slotId, partnerIdx: i + 1 };
          map[b.slotId] = { role: 'A2', label: 'SS • ' + letter + '2', pairKey: key, partnerSlotId: a.slotId, partnerIdx: i };
          i++; // přeskočit partnera, aby se neřetězil do dalšího páru
        }
      }
      return map;
    },

    toggleSupersetPair: function (phaseCode, slotIdA, slotIdB, currentlyPaired) {
      if (!phaseCode || !slotIdA || !slotIdB) return;
      if (!this.state.ui.supersetOverrides || typeof this.state.ui.supersetOverrides !== 'object') {
        this.state.ui.supersetOverrides = {};
      }
      const key = phaseCode + ':' + slotIdA + '+' + slotIdB;
      this.state.ui.supersetOverrides[key] = !currentlyPaired;
      this.save({ uiOnly: true });
    },

    getSessionDurationMin: function (isoDate, isLive) {
      const times = (this.state.ui && this.state.ui.sessionTimes) || {};
      const entry = isoDate ? times[isoDate] : null;
      if (!entry || !entry.firstAt) return 0;
      const now = Date.now();
      const inactiveMs = entry.lastAt ? (now - entry.lastAt) : 0;
      // Po 45 min bez nové série považovat jednotku za ukončenou (nezobrazovat 600 min večer)
      const endMs = (isLive && inactiveMs <= 45 * 60000) ? now : (entry.lastAt || entry.firstAt);
      const diffMin = Math.round((endMs - entry.firstAt) / 60000);
      return Math.max(1, diffMin);
    },

    detectExercisePlateau: function (machineKey) {
      if (!machineKey) return { isPlateau: false, count: 0 };
      if (this._plateauCache && Object.prototype.hasOwnProperty.call(this._plateauCache, machineKey)) {
        return this._plateauCache[machineKey];
      }
      const logs = this.getEnrichedLogs();
      const dailyBest = {};
      logs.forEach(function (l) {
        if (l.machineKey !== machineKey || l.setType !== 'Top Set') return;
        if (String(l.readiness || '').toLowerCase() === 'high') return;
        if (!l.date || !(l.score > 0)) return;
        const rirRaw = l.rir;
        const parsedRir = (rirRaw !== '' && rirRaw !== null && rirRaw !== undefined) ? parseFloat(String(rirRaw).replace(',', '.')) : NaN;
        const hasRir = !isNaN(parsedRir);
        const rirNum = hasRir ? Math.max(0, Math.min(3, Math.round(parsedRir))) : 0;
        const rawScore = l.score;
        const rirScore = (hasRir && !l.isTime)
          ? (l.effectiveWeight > 0 ? calcProgressScore(l.effectiveWeight, l.reps + rirNum) : (l.reps + rirNum))
          : rawScore;
        const cur = dailyBest[l.date];
        const cmpVal = (cur && cur.hasRir && hasRir) ? rirScore : rawScore;
        const curCmp = cur ? ((cur.hasRir && hasRir) ? cur.rirScore : cur.rawScore) : -1;
        if (!cur || cmpVal > curCmp) {
          dailyBest[l.date] = { date: l.date, rawScore: rawScore, rirScore: rirScore, hasRir: hasRir, rirNum: rirNum, weight: l.weight, reps: l.reps, isTime: !!l.isTime };
        }
      });
      const days = Object.values(dailyBest).sort(function (a, b) {
        return String(a.date).localeCompare(String(b.date));
      });
      const cacheResult = (res) => {
        if (!this._plateauCache) this._plateauCache = {};
        this._plateauCache[machineKey] = res;
        return res;
      };
      if (days.length < 4) return cacheResult({ isPlateau: false, count: 0 });
      const last3 = days.slice(-3);
      // Platný krok Double Progression (zvýšení zátěže):
      // 1) Čerstvý skok váhy v posledním tréninku nikdy nesmí vyvolat falešné Plateau 3×
      if (last3[2].weight > last3[1].weight) return cacheResult({ isPlateau: false, count: 0 });
      // 2) Pokud byla zátěž zvýšena v předposledním tréninku a drží se, jde zatím jen o 2 tréninky na nové váze
      if (last3[1].weight > last3[0].weight && last3[2].weight >= last3[1].weight) return cacheResult({ isPlateau: false, count: 0 });
      const earlierAll = days.slice(0, -3);
      const firstLast3Date = last3[0].date;
      const in60 = earlierAll.filter(function (d) {
        const gap = daysBetween(d.date, firstLast3Date);
        return gap !== null && gap >= 1 && gap <= 60;
      });
      const earlier = (in60.length > 0 ? in60 : earlierAll).slice(-5);
      if (last3.some(function (d) { return d.isTime; })) {
        const last3MaxW = last3.reduce(function (m, d) { return Math.max(m, d.weight || 0); }, 0);
        const earlierMaxW = earlier.reduce(function (m, d) { return Math.max(m, d.weight || 0); }, 0);
        if (last3MaxW > earlierMaxW) return cacheResult({ isPlateau: false, count: 0 });
      }
      const useRirMetric = last3.every(function (d) { return d.hasRir; }) && earlier.every(function (d) { return d.hasRir; });
      const scoreOf = function (d) { return useRirMetric ? d.rirScore : d.rawScore; };
      const earlierMaxScore = earlier.reduce(function (m, d) { return Math.max(m, scoreOf(d)); }, 0);

      const brokeThrough = last3.some(function (d) {
        return scoreOf(d) > earlierMaxScore;
      });
      // Rozlišit návrat po deloadu (postupný růst 80 -> 85 -> 90) od oscilace (100x7 -> 100x6 -> 100x7)
      const strictlyRising = scoreOf(last3[2]) > scoreOf(last3[0]) && scoreOf(last3[2]) >= scoreOf(last3[1]) && scoreOf(last3[1]) >= scoreOf(last3[0]);
      // Zlepšení opakování nebo RIR v rámci posledních 3 tréninků při stejné váze
      const sameWeightRepsOrRirUp = last3[2].weight === last3[0].weight && (
        last3[2].reps > last3[0].reps ||
        (useRirMetric && last3[2].reps === last3[0].reps && last3[2].rirNum < last3[0].rirNum)
      );
      return cacheResult((brokeThrough || strictlyRising || sameWeightRepsOrRirUp) ? { isPlateau: false, count: 0 } : { isPlateau: true, count: 3 });
    },

    /**
     * Hybridní stav regenerace (Upper vs. Lower/CNS) + týdenní frekvence (bezpečné přes přelom roku!)
     * Zohledňuje silové tréninky, VO2max F4/Z5+ i dlouhé excentrické aktivity (běh, skialp, turistika ≥ 60 min nebo Load ≥ 65).
     */
    getRecoveryStatus: function (opts) {
      const self = this;
      const o = opts && typeof opts === 'object' ? opts : {};
      const exclPhase = o.excludeTodayPhase ? String(o.excludeTodayPhase).trim().toUpperCase() : '';
      const exclSplit = o.excludeTodaySplit ? String(o.excludeTodaySplit).trim().toLowerCase() : '';
      const exclIsStrength = exclPhase === 'F1' || exclPhase === 'F3' || exclPhase === 'F6';
      const logs = this.getEnrichedLogs();
      const activities = this.state.data.activityLogs || [];
      const today = todayISO();

      let lastUpperDate = '';
      let lastLowerDate = '';
      let lastLowerSource = '';
      let lastAny = null;
      let lastVo2Date = '';
      let lastZ2Date = '';

      logs.forEach(function (l) {
        if (!l.date || l.date > today) return;
        const sp = String(l.split || '');
        if (!lastAny || l.date >= lastAny.date) lastAny = l;
        if (l.date === today && (exclSplit || exclIsStrength)) {
          const spNorm = sp.trim().toLowerCase();
          const matchBySplit = !!(exclSplit && spNorm && spNorm === exclSplit);
          const matchByPhase = !!(exclIsStrength && (
            (spNorm && self.doesLogMatchPhase && self.doesLogMatchPhase(l, exclPhase)) ||
            (!spNorm && l.slotId && String(l.slotId).toUpperCase().indexOf(exclPhase + '_') === 0)
          ));
          if (matchBySplit || matchByPhase) return;
        }
        if ((sp === 'Upper' || sp.indexOf('Full Body') !== -1) && l.date > lastUpperDate) {
          lastUpperDate = l.date;
        }
        const legMuscles = ['Kvadricepsy', 'Hamstringy', 'Hýždě', 'Adduktory', 'Lýtka'];
        if ((sp === 'Lower' || sp.indexOf('Full Body') !== -1 || legMuscles.indexOf(String(l.muscle || '')) !== -1) && l.date >= lastLowerDate) {
          lastLowerDate = l.date;
          lastLowerSource = sp || 'Nohy';
        }
      });

      activities.forEach(function (a) {
        if (!a.date || a.date > today) return;
        const t = String(a.type || '').toLowerCase();
        if (t.indexOf('big3') !== -1) return;
        const ph = String(a.phase || '').toUpperCase();
        const m = parseEnduranceMetrics(a);
        const z5Val = m.z5Min || 0;
        const sport = resolveActivitySport(a);
        if (t.indexOf('z2') !== -1 || ph === 'F2') {
          if (a.date > lastZ2Date) lastZ2Date = a.date;
        }
        if (t.indexOf('vo2') !== -1 || ph === 'F4' || z5Val >= 2) {
          if (a.date > lastVo2Date) lastVo2Date = a.date;
          if (a.date >= lastLowerDate) {
            lastLowerDate = a.date;
            lastLowerSource = ph === 'F4' ? 'F4 VO2max' : 'VO2max / Z5+';
          }
        } else if (
          ((sport === 'run' || sport === 'ski' || sport === 'hike') && (m.durationMin >= 60 || m.load >= 65)) ||
          (sport === 'ride' && (m.durationMin >= 75 || m.load >= 65))
        ) {
          if (a.date > lastLowerDate || (a.date === lastLowerDate && !lastLowerSource)) {
            lastLowerDate = a.date;
            lastLowerSource = m.sport + (m.durationMin > 0 ? (' ' + m.durationMin + ' min') : '');
          }
        }
      });

      function classify(lastDate, source, kind) {
        if (!lastDate) return { days: null, date: '', source: '', label: 'Bez záznamu', level: 'muted' };
        const d = daysBetween(lastDate, today);
        if (d <= 0) return { days: d, date: lastDate, source: source, label: 'Dnes zatíženo', level: 'red' };
        if (d === 1) return { days: d, date: lastDate, source: source, label: '1 den po zátěži', level: 'gold' };
        if (d === 2) {
          return kind === 'lower'
            ? { days: d, date: lastDate, source: source, label: 'Obnova (2 dny)', level: 'gold' }
            : { days: d, date: lastDate, source: source, label: 'Zregenerováno (2 dny)', level: 'green' };
        }
        return { days: d, date: lastDate, source: source, label: 'Zregenerováno (3+ dny)', level: 'green' };
      }

      // Přesné ISO týdny bez chyby na přelomu roku 2026 -> 2027
      const wk0Key = getISOWeekInfo(today).key;
      const wk1Key = getISOWeekInfo(shiftDateISO(today, -7)).key;
      const wk2Key = getISOWeekInfo(shiftDateISO(today, -14)).key;

      let w0 = 0, w1 = 0, w2 = 0;
      logs.forEach(function (l) {
        if (!l.isUniqueSession) return;
        if (l.weekKey === wk0Key) w0++;
        else if (l.weekKey === wk1Key) w1++;
        else if (l.weekKey === wk2Key) w2++;
      });

      return {
        upper: classify(lastUpperDate, 'Síla', 'upper'),
        lower: classify(lastLowerDate, lastLowerSource, 'lower'),
        lastVo2Date: lastVo2Date,
        lastZ2Date: lastZ2Date,
        weeklyCounts: { thisWeek: w0, lastWeek: w1, twoWeeksAgo: w2 },
        lastSession: lastAny
      };
    },

    /**
     * Kontextová připravenost (Nohy vs. Vršek) pro konkrétní fázi F1–F7.
     */
    getContextualReadinessHint: function (phaseCode, opts) {
      const ph = String(phaseCode || '').trim().toUpperCase();
      if (!ph) return null;
      const o = opts && typeof opts === 'object' ? opts : {};
      if (o.isAllDone || this.isPhaseFinishedToday(ph)) return null;
      const isStrengthPhase = ph === 'F1' || ph === 'F3' || ph === 'F6';
      const activeSplit = isStrengthPhase
        ? (o.excludeTodaySplit || (this.getActiveSplitLogName ? this.getActiveSplitLogName(ph) : ''))
        : '';
      const rec = isStrengthPhase
        ? this.getRecoveryStatus({ excludeTodayPhase: ph, excludeTodaySplit: activeSplit })
        : this.getRecoveryStatus();
      const upper = (rec && rec.upper) || { days: null, source: '' };
      const lower = (rec && rec.lower) || { days: null, source: '' };
      const hasUpper = upper.days !== null && upper.days !== undefined;
      const hasLower = lower.days !== null && lower.days !== undefined;
      const rd = (this.state.ui && this.state.ui.readiness) || 'full';
      const vt1 = Math.round(toNum((this.state.settings && this.state.settings.vt1) || 132));

      if (ph === 'F3') {
        if ((!hasUpper || upper.days >= 2) && hasLower && lower.days <= 1) {
          return {
            level: 'green',
            text: 'Vršek čerstvý — i přes únavu nohou (' + (lower.source || (lower.days === 0 ? 'dnes' : 'včera')) + ') můžeš jet F3 naplno.'
          };
        }
        if (hasUpper && upper.days <= 1) {
          return {
            level: 'amber',
            text: 'Vršek zatížený ' + (upper.days === 0 ? 'dnes' : 'včera') + ' — hlídej lokty/ramena a drž RIR\u00A01–2.'
          };
        }
        return null;
      }
      if (ph === 'F1' || ph === 'F6') {
        if (hasLower && lower.days <= 1) {
          return {
            level: 'amber',
            text: 'Nohy zatížené ' + (lower.days === 0 ? 'dnes' : 'včera') + (lower.source ? (' (' + lower.source + ')') : '') + ' — zvaž posun o den, nebo uber na RIR\u00A02 / stroj.'
          };
        }
        if (hasLower && lower.days >= 3 && rd === 'full') {
          const dTxt = lower.days <= 4 ? (lower.days + '\u00A0dny') : (lower.days + '\u00A0dní');
          return {
            level: 'green',
            text: 'Nohy i CNS plně zregenerované (' + dTxt + ') — ideální den na progres.'
          };
        }
        return null;
      }
      if (ph === 'F2' || ph === 'F5') {
        if (hasLower && lower.days <= 1) {
          return {
            level: 'blue',
            text: 'Nohy po nedávné zátěži — drž tep přísně pod VT1 (' + vt1 + '\u00A0bpm).'
          };
        }
        return null;
      }
      if (ph === 'F4') {
        if (hasLower && lower.days <= 1) {
          return {
            level: 'amber',
            text: 'Nohy zatížené ' + (lower.days === 0 ? 'dnes' : 'včera') + (lower.source ? (' (' + lower.source + ')') : '') + ' — zvaž zkrácený protokol nebo posun F4 o den.'
          };
        }
        if (hasUpper && upper.days === 1) {
          return {
            level: 'blue',
            text: 'Vršek po včerejší síle — preferuj cyklotrenažér před AirBikem.'
          };
        }
        return null;
      }
      return null;
    },

    /**
     * Vrací true, pokud jsou všechny sloty/cviky dané fáze pro dnešek kompletní (nebo je aktivita zapsaná).
     */
    isPhaseAllSlotsDoneToday: function (phaseCode) {
      const ph = String(phaseCode || '').trim().toUpperCase();
      if (!/^F[1-7]$/.test(ph)) return false;
      const today = todayISO();
      const isStrength = ph === 'F1' || ph === 'F3' || ph === 'F6';
      if (!isStrength) {
        return (this.state.data.activityLogs || []).some(function (a) {
          if (!a || a.date !== today) return false;
          const t = String(a.type || '').toLowerCase();
          if (t.indexOf('big3') !== -1) return false;
          if (isExtraActivity(a)) return false;
          const aPh = String(a.phase || '').toUpperCase();
          if (aPh === ph) return true;
          if (ph === 'F2' && t.indexOf('z2') !== -1) return true;
          if (ph === 'F4' && t.indexOf('vo2') !== -1) return true;
          if (ph === 'F5' && t.indexOf('flush') !== -1) return true;
          if (ph === 'F7' && t.indexOf('kompenz') !== -1) return true;
          return false;
        });
      }
      const readiness = (this.state.ui && this.state.ui.readiness) || 'full';
      const self = this;
      const todayLogs = (this.state.data.strengthLogs || []).filter(function (l) {
        return l && l.date === today && (self.doesLogMatchPhase ? self.doesLogMatchPhase(l, ph) : false);
      });
      if (!todayLogs.length) return false;
      const planSlots = this.getPlanSlotsForPhase ? this.getPlanSlotsForPhase(ph) : [];
      const activeGym = this.getActiveGym ? this.getActiveGym() : null;
      if (planSlots.length > 0) {
        const claimed = new Set();
        return planSlots.every(function (slot) {
          const activeExId = self.getActiveExerciseIdForSlot ? self.getActiveExerciseIdForSlot(slot) : '';
          const variants = self.getSlotVariants ? self.getSlotVariants(slot) : [];
          const ex = (self.getCatalogById && self.getCatalogById(activeExId)) || variants[0] || {
            id: activeExId || slot.defaultExerciseId || slot.slotId,
            name: slot.slotName || slot.slotId,
            resistanceType: 'Stroj/Kladka'
          };
          const variantIds = new Set(variants.map(function (v) { return v.id; }));
          if (ex.id) variantIds.add(ex.id);
          let doneSets = 0;
          todayLogs.forEach(function (l) {
            if (claimed.has(l.id)) return;
            if (l.slotId) {
              if (l.slotId === slot.slotId) {
                claimed.add(l.id);
                doneSets++;
              }
            } else if (l.exerciseId && variantIds.has(l.exerciseId)) {
              claimed.add(l.id);
              doneSets++;
            }
          });
          const gymName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || (activeGym ? activeGym.name : ''));
          const mKey = computeMachineKey(ex.resistanceType, gymName, ex.name);
          const cardKey = slot.slotId + '__' + (ex.id || mKey);
          const targetSets = self.resolveEffectiveTargetSets(slot, ex, readiness);
          return targetSets === 0 || doneSets >= targetSets || self.isCardCompletedEarly(cardKey);
        });
      }
      const splitKey = ph === 'F1' ? 'Full Body (A)' : (ph === 'F3' ? 'Upper' : 'Full Body (B)');
      const exercises = this.getExercisesForSplit ? this.getExercisesForSplit(splitKey) : [];
      if (!exercises.length) return false;
      return exercises.every(function (ex) {
        const gymName = ex.resistanceType === 'Volna_Vaha' ? '' : (ex.gymName || (activeGym ? activeGym.name : ''));
        const mKey = computeMachineKey(ex.resistanceType, gymName, ex.name);
        const doneSets = todayLogs.filter(function (l) { return l.exerciseId === ex.id || l.machineKey === mKey; }).length;
        const cardKey = ex.id || mKey;
        const targetSets = self.resolveEffectiveTargetSets(null, ex, readiness);
        return targetSets === 0 || doneSets >= targetSets || self.isCardCompletedEarly(cardKey);
      });
    },

    /**
     * Chytrý návrh další fáze (F1–F7) podle posledního zapsaného tréninku (síla nebo aktivita)
     */
    getSuggestedNextPhase: function () {
      const today = todayISO();
      let latest = null; // { date, phaseIdx, label }
      const lastStrDate = { F1: '', F3: '', F6: '' };

      function consider(date, phaseIdx, label) {
        if (!date || date > today || phaseIdx < 0 || phaseIdx > 6) return;
        if (!latest || date > latest.date || (date === latest.date && phaseIdx > latest.phaseIdx)) {
          latest = { date: date, phaseIdx: phaseIdx, label: label };
        }
      }

      this.state.data.strengthLogs.forEach((l) => {
        if (!l.date || l.date > today) return;
        const ph = this.resolvePhaseCodeForLog(l);
        if (ph === 'F1') {
          if (!lastStrDate.F1 || l.date > lastStrDate.F1) lastStrDate.F1 = l.date;
          consider(l.date, 0, 'F1 ' + (l.split || 'Full Body A'));
        } else if (ph === 'F3') {
          if (!lastStrDate.F3 || l.date > lastStrDate.F3) lastStrDate.F3 = l.date;
          consider(l.date, 2, 'F3 ' + (l.split || 'Upper'));
        } else if (ph === 'F6') {
          if (!lastStrDate.F6 || l.date > lastStrDate.F6) lastStrDate.F6 = l.date;
          consider(l.date, 5, 'F6 ' + (l.split || 'Full Body B'));
        }
      });

      (this.state.data.activityLogs || []).forEach(function (a) {
        if (!a.date) return;
        const t = String(a.type || '').toLowerCase();
        if (t.indexOf('big3') !== -1) return; // Big 3 je denní rutina, neposouvá F1–F7
        if (isExtraActivity(a)) return; // Rekreační / EXTRA aktivity neposouvají tréninkový plán
        const ph = String(a.phase || '').toUpperCase();
        const m = ph.match(/^F([1-7])$/);
        if (m) {
          const idx = parseInt(m[1], 10) - 1;
          consider(a.date, idx, a.detail || ph);
        } else if (t.indexOf('z2') !== -1) consider(a.date, 1, 'F2 Zóna 2');
        else if (t.indexOf('vo2') !== -1) consider(a.date, 3, 'F4 VO2max');
        else if (t.indexOf('flush') !== -1) consider(a.date, 4, 'F5 Flush');
        else if (t.indexOf('kompenz') !== -1) consider(a.date, 6, 'F7 Kompenzace');
      });

      if (!latest) return null;
      const daysAgo = daysBetween(latest.date, today);
      const latestCode = 'F' + (latest.phaseIdx + 1);
      const isLatestDoneToday = latest.date === today && (this.isPhaseFinishedToday(latestCode) || this.isPhaseAllSlotsDoneToday(latestCode));
      let nextIdx = (latest.date === today && !isLatestDoneToday)
        ? latest.phaseIdx
        : ((latest.phaseIdx + 1) % 7);
      if (latest.date !== today || isLatestDoneToday) {
        const skippedSet = this.getSkippedPhasesThisWeek();
        let tries = 0;
        while (tries < 7 && skippedSet.has('F' + (nextIdx + 1))) {
          nextIdx = (nextIdx + 1) % 7;
          tries++;
        }
      }
      const daysSinceStrength = {
        F1: lastStrDate.F1 ? daysBetween(lastStrDate.F1, today) : null,
        F3: lastStrDate.F3 ? daysBetween(lastStrDate.F3, today) : null,
        F6: lastStrDate.F6 ? daysBetween(lastStrDate.F6, today) : null
      };
      let overdueStrengthPhase = null;
      if (nextIdx === 0 || nextIdx === 2 || nextIdx === 5) {
        const strPhases = [
          { code: 'F1', phaseIdx: 0 },
          { code: 'F3', phaseIdx: 2 },
          { code: 'F6', phaseIdx: 5 }
        ];
        strPhases.forEach(function (sp) {
          if (sp.phaseIdx === nextIdx) return;
          const d = daysSinceStrength[sp.code];
          if (d === null) return;
          const others = strPhases
            .filter(function (x) { return x.code !== sp.code; })
            .map(function (x) { return daysSinceStrength[x.code]; });
          const isOverdue = d >= 10 || (others.every(function (v) { return v !== null; }) && (d - Math.max(others[0], others[1])) >= 5);
          if (isOverdue && (!overdueStrengthPhase || d > overdueStrengthPhase.daysAgo)) {
            overdueStrengthPhase = { phaseIdx: sp.phaseIdx, code: sp.code, daysAgo: d };
          }
        });
      }
      return {
        lastDate: latest.date,
        daysAgo: daysAgo,
        lastPhaseIdx: latest.phaseIdx,
        lastLabel: latest.label,
        nextPhaseIdx: nextIdx,
        isLatestDoneToday: isLatestDoneToday,
        overdueStrengthPhase: overdueStrengthPhase,
        daysSinceStrength: daysSinceStrength
      };
    },

    /* ==================== MUTACE (OPTIMISTIC UI + OFFLINE FRONTA) ==================== */

    enqueue: function (actionObj) {
      this._mutationSeq++;
      const tagged = Object.assign({ _opId: uid('op') }, actionObj);
      this.state.outbox.push(tagged);
      this.state.ui.syncStatus = 'pending';
      this.save();
      if (navigator.onLine && this.state.settings.apiUrl && this.state.settings.apiToken) {
        this.pushOutbox(true, { skipFailed: true });
      }
    },

    logSet: function (payload, opts) {
      const cat = this.getCatalogById(payload.exerciseId);
      const gym = this.getGymById(payload.gymId);
      const gymName = gym ? gym.name : '';
      const exName = cat ? cat.name : (payload.exerciseName || '');
      const resType = cat ? cat.resistanceType : (payload.gymId ? 'Stroj/Kladka' : 'Volna_Vaha');
      const machineKey = computeMachineKey(resType, gymName, exName);
      const setType = payload.setType === 'Back-off Set' ? 'Back-off Set' : 'Top Set';
      const weight = Math.max(0, toNum(payload.weight));
      const reps = Math.max(1, Math.round(toNum(payload.reps)));
      const isTime = String(payload.metricType || '').toLowerCase() === 'time' || isTimeExercise(cat || payload, null);
      const bw = this.getBodyWeightKg();
      const usesBW = !isTime && isWeightedBodyweightName(exName, resType) && bw > 0;
      const effW = usesBW ? round1(bw + weight) : weight;
      const e1rm = isTime ? 0 : calcE1RM(effW, reps);
      const tonnage = isTime ? 0 : calcTonnage(weight, reps);
      const dateStr = payload.date || todayISO();

      const prev = this.getLastSetForMachine(machineKey, setType, dateStr);
      const prevPerformance = prev
        ? (prev.isTime
          ? (prev.weight > 0 ? ('+' + prev.weight + ' kg × ' + prev.reps + ' s') : ('Výdrž ' + prev.reps + ' s'))
          : (prev.isBW ? ('Vlastní váha × ' + prev.reps) : (prev.weight + ' kg × ' + prev.reps + ' (1RM: ' + prev.e1rm + ' kg)')))
        : '';

      const id = uid('s');
      const maxRow = this.state.data.strengthLogs.reduce(function (m, l) { return Math.max(m, l.rowNumber || 0); }, 1000);
      const setupNote = String(payload.setupNote || '').trim();
      const readiness = payload.readiness || this.state.ui.readiness || 'full';

      const slotId = String(payload.slotId || '').trim();
      const nowMs = Date.now();

      const record = {
        id: id,
        rowNumber: maxRow + 1,
        date: dateStr,
        gymId: payload.gymId || (cat ? cat.gymId : '') || '',
        gymName: gymName,
        split: payload.split || (cat ? cat.split : '') || '',
        muscle: payload.muscle || (cat ? cat.muscle : '') || '',
        slotId: slotId,
        exerciseId: payload.exerciseId || '',
        exerciseName: exName,
        resistanceType: resType,
        machineKey: machineKey,
        metricType: isTime ? 'time' : 'reps',
        setType: setType,
        weight: weight,
        reps: reps,
        rir: payload.rir !== undefined && payload.rir !== '' ? String(payload.rir) : '0',
        prevPerformance: prevPerformance,
        e1rm: e1rm,
        tonnage: tonnage,
        setupNote: setupNote,
        readiness: readiness,
        loggedAt: nowMs
      };

      this.state.data.strengthLogs.push(record);

      // Automatický časovač délky dnešního tréninku (bez tlačítka Start; ořez na posledních 60 dní)
      const todayStr = todayISO();
      if (record.date === todayStr) {
        if (!this.state.ui.sessionTimes || typeof this.state.ui.sessionTimes !== 'object') {
          this.state.ui.sessionTimes = {};
        }
        const stEntry = this.state.ui.sessionTimes[todayStr];
        if (!stEntry || !stEntry.firstAt) {
          this.state.ui.sessionTimes[todayStr] = { firstAt: nowMs, lastAt: nowMs };
        } else {
          stEntry.lastAt = nowMs;
        }
        const cutoff = shiftDateISO(todayStr, -60);
        Object.keys(this.state.ui.sessionTimes).forEach((dKey) => {
          if (dKey < cutoff) delete this.state.ui.sessionTimes[dKey];
        });
      }

      // Zamknout vybraný cvik pro tento slot v dnešním tréninku (aby se nepřepnul při změně fitka)
      if (slotId && record.exerciseId) {
        this.ensureTodayReadiness();
        if (!this.state.ui.activeSlotChoices || typeof this.state.ui.activeSlotChoices !== 'object') {
          this.state.ui.activeSlotChoices = {};
        }
        this.state.ui.activeSlotChoices[slotId] = record.exerciseId;
        this.state.ui.activeSlotChoicesDate = todayISO();
      }

      // Poznámka k dnešní sérii (setupNote) zůstává jen u série; trvalé nastavení stroje se upravuje odděleně přes updateExerciseSetup()

      this.enqueue({
        action: 'log_set',
        id: record.id,
        date: record.date,
        gymId: record.gymId,
        gymName: record.gymName,
        split: record.split,
        muscle: record.muscle,
        slotId: record.slotId,
        exerciseId: record.exerciseId,
        exerciseName: record.exerciseName,
        resistanceType: record.resistanceType,
        machineKey: record.machineKey,
        setType: record.setType,
        weight: record.weight,
        reps: record.reps,
        rir: record.rir,
        prevPerformance: record.prevPerformance,
        e1rm: record.e1rm,
        tonnage: record.tonnage,
        setupNote: record.setupNote,
        readiness: record.readiness
      });

      if (!(opts && opts.skipRender)) {
        this.renderActiveTab();
      }
      return record;
    },

    updateSet: function (id, patch) {
      const idx = this.state.data.strengthLogs.findIndex(function (l) { return l.id === id; });
      if (idx === -1) return false;
      const rec = this.state.data.strengthLogs[idx];

      if (patch.weight !== undefined) rec.weight = Math.max(0, toNum(patch.weight));
      if (patch.reps !== undefined) rec.reps = Math.max(1, Math.round(toNum(patch.reps)));
      if (patch.rir !== undefined) rec.rir = String(patch.rir);
      if (patch.setType !== undefined) rec.setType = patch.setType === 'Back-off Set' ? 'Back-off Set' : 'Top Set';
      if (patch.slotId !== undefined) rec.slotId = String(patch.slotId || '').trim();
      if (patch.setupNote !== undefined) {
        rec.setupNote = String(patch.setupNote).trim();
      }
      const catRec = this.getCatalogById(rec.exerciseId);
      const isTimeRec = String(rec.metricType || '').toLowerCase() === 'time' || isTimeExercise(catRec || rec, null);
      rec.metricType = isTimeRec ? 'time' : 'reps';
      const bwRec = this.getBodyWeightKg();
      const exNameRec = rec.exerciseName || (catRec ? catRec.name : '') || '';
      const resTypeRec = rec.resistanceType || (catRec ? catRec.resistanceType : '') || '';
      const usesBWRec = !isTimeRec && isWeightedBodyweightName(exNameRec, resTypeRec) && bwRec > 0;
      const effWRec = usesBWRec ? round1(bwRec + rec.weight) : rec.weight;
      rec.e1rm = isTimeRec ? 0 : calcE1RM(effWRec, rec.reps);
      rec.tonnage = isTimeRec ? 0 : calcTonnage(rec.weight, rec.reps);

      this.enqueue({
        action: 'update_set',
        id: id,
        slotId: rec.slotId || '',
        weight: rec.weight,
        reps: rec.reps,
        rir: rec.rir,
        setType: rec.setType,
        e1rm: rec.e1rm,
        tonnage: rec.tonnage,
        setupNote: rec.setupNote
      });

      this.renderActiveTab();
      return true;
    },

    deleteSet: function (id, opts) {
      const o = opts || {};
      const idx = this.state.data.strengthLogs.findIndex(function (l) { return l.id === id; });
      if (idx === -1) return;
      const removed = this.state.data.strengthLogs[idx];
      this.state.data.strengthLogs.splice(idx, 1);

      let prevSessionTime = null;
      if (removed && removed.date) {
        const hasOtherToday = this.state.data.strengthLogs.some(function (l) { return l.date === removed.date; });
        if (!hasOtherToday && this.state.ui && this.state.ui.sessionTimes && this.state.ui.sessionTimes[removed.date]) {
          prevSessionTime = Object.assign({}, this.state.ui.sessionTimes[removed.date]);
          delete this.state.ui.sessionTimes[removed.date];
        }
      }

      this.save();
      this.renderActiveTab();

      if (o.allowUndo) {
        let undone = false;
        this._pendingUndoDeletes++;
        const cleanupCallbacks = () => {
          this._flushPendingDeletes = this._flushPendingDeletes.filter((fn) => fn !== flushDelete);
          this._cancelPendingDeletes = this._cancelPendingDeletes.filter((fn) => fn !== cancelDelete);
        };
        const flushDelete = () => {
          if (undone) return;
          undone = true;
          clearTimeout(commitTimer);
          this._pendingUndoDeletes = Math.max(0, this._pendingUndoDeletes - 1);
          cleanupCallbacks();
          this.enqueue({ action: 'delete_set', id: id });
        };
        const cancelDelete = () => {
          if (undone) return;
          undone = true;
          clearTimeout(commitTimer);
          this._pendingUndoDeletes = Math.max(0, this._pendingUndoDeletes - 1);
          cleanupCallbacks();
        };
        this._flushPendingDeletes.push(flushDelete);
        this._cancelPendingDeletes.push(cancelDelete);
        const commitTimer = setTimeout(flushDelete, 5000);

        toast('Série smazána', 5000, {
          label: 'Vrátit zpět',
          onClick: () => {
            if (undone) return;
            undone = true;
            clearTimeout(commitTimer);
            this._pendingUndoDeletes = Math.max(0, this._pendingUndoDeletes - 1);
            cleanupCallbacks();
            this.state.data.strengthLogs.splice(Math.min(idx, this.state.data.strengthLogs.length), 0, removed);
            if (prevSessionTime && removed && removed.date) {
              if (!this.state.ui.sessionTimes || typeof this.state.ui.sessionTimes !== 'object') {
                this.state.ui.sessionTimes = {};
              }
              this.state.ui.sessionTimes[removed.date] = prevSessionTime;
            }
            this.save();
            this.renderActiveTab();
            toast('Série obnovena');
          }
        });
      } else {
        this.enqueue({ action: 'delete_set', id: id });
      }
    },

    addExercise: function (payload, opts) {
      const existing = this.state.data.catalog.map(function (c) { return c.id; });
      let maxNum = 0;
      existing.forEach(function (id) {
        if (String(id).indexOf('EX_') === 0) {
          const n = parseInt(String(id).slice(3), 10);
          if (!isNaN(n) && n > maxNum) maxNum = n;
        }
      });
      const newId = 'EX_' + String(maxNum + 1).padStart(2, '0');
      const resType = payload.resistanceType === 'Volna_Vaha' ? 'Volna_Vaha' : 'Stroj/Kladka';
      const gymId = resType === 'Volna_Vaha' ? '' : (payload.gymId || '');
      const gym = this.getGymById(gymId);
      const gymName = gym ? gym.name : '';
      const targetSplits = Array.isArray(payload.targetSplits) ? payload.targetSplits : [];
      const split = payload.split || (targetSplits[0] || 'Upper');

      const metricType = String(payload.metricType || '').toLowerCase() === 'time' ? 'time' : 'reps';
      const slotIds = Array.isArray(payload.slotIds)
        ? payload.slotIds.map(function (s) { return String(s || '').trim(); }).filter(Boolean)
        : [];

      const ex = {
        id: newId,
        name: String(payload.name || '').trim(),
        split: split,
        muscle: String(payload.muscle || '').trim(),
        resistanceType: resType,
        safetyProtocol: String(payload.safetyProtocol || '').trim(),
        gymId: gymId,
        gymName: gymName,
        machineKey: computeMachineKey(resType, gymName, payload.name),
        machineSetup: String(payload.machineSetup || '').trim(),
        pattern: String(payload.pattern || '').trim(),
        targetSplits: targetSplits,
        targetSetsReps: String(payload.targetSetsReps || '').trim(),
        targetRir: String(payload.targetRir || '').trim(),
        biomechanics: String(payload.biomechanics || '').trim(),
        metricType: metricType,
        archived: !!payload.archived,
        cnsPriority: getCnsPriority(payload.pattern)
      };

      this.state.data.catalog.push(ex);
      if (slotIds.length) {
        this.syncLocalPlanSlotsForExercise(ex.id, slotIds, 'add');
      }
      const outPayload = Object.assign({ action: 'add_exercise' }, ex);
      if (slotIds.length) outPayload.slotIds = slotIds;
      this.enqueue(outPayload);
      if (!(opts && opts.skipRender)) {
        this.renderActiveTab();
      }
      return ex;
    },

    updateExerciseSetup: function (exerciseId, patch, opts) {
      const cat = this.getCatalogById(exerciseId);
      if (!cat) return false;
      if (patch.name !== undefined && String(patch.name).trim()) cat.name = String(patch.name).trim();
      if (patch.muscle !== undefined) cat.muscle = String(patch.muscle).trim();
      if (patch.pattern !== undefined) {
        cat.pattern = String(patch.pattern).trim();
        cat.cnsPriority = getCnsPriority(cat.pattern);
      }
      if (patch.resistanceType !== undefined) {
        cat.resistanceType = patch.resistanceType === 'Volna_Vaha' ? 'Volna_Vaha' : 'Stroj/Kladka';
        if (cat.resistanceType === 'Volna_Vaha') {
          cat.gymId = '';
          cat.gymName = '';
        }
      }
      if (patch.gymId !== undefined && cat.resistanceType !== 'Volna_Vaha') {
        cat.gymId = String(patch.gymId).trim();
        const g = this.getGymById(cat.gymId);
        cat.gymName = g ? g.name : '';
      }
      if (patch.targetSplits !== undefined && Array.isArray(patch.targetSplits)) {
        cat.targetSplits = patch.targetSplits;
        if (patch.targetSplits.length) cat.split = patch.targetSplits[0];
      }
      if (patch.machineSetup !== undefined) cat.machineSetup = String(patch.machineSetup).trim();
      if (patch.biomechanics !== undefined) cat.biomechanics = String(patch.biomechanics).trim();
      if (patch.safetyProtocol !== undefined) cat.safetyProtocol = String(patch.safetyProtocol).trim();
      if (patch.targetSetsReps !== undefined) cat.targetSetsReps = String(patch.targetSetsReps).trim();
      if (patch.targetRir !== undefined) cat.targetRir = String(patch.targetRir).trim();
      if (patch.metricType !== undefined) {
        cat.metricType = String(patch.metricType).toLowerCase() === 'time' ? 'time' : 'reps';
      }
      if (patch.archived !== undefined) {
        cat.archived = !!patch.archived;
      }

      const hasSlotIds = Array.isArray(patch.slotIds);
      const cleanSlotIds = hasSlotIds
        ? patch.slotIds.map(function (s) { return String(s || '').trim(); }).filter(Boolean)
        : null;
      if (hasSlotIds) {
        this.syncLocalPlanSlotsForExercise(exerciseId, cleanSlotIds, 'replace');
      }

      cat.machineKey = computeMachineKey(cat.resistanceType, cat.gymName, cat.name);

      const enq = {
        action: 'update_setup',
        exerciseId: exerciseId,
        name: cat.name,
        muscle: cat.muscle,
        pattern: cat.pattern,
        resistanceType: cat.resistanceType,
        gymId: cat.gymId,
        targetSplits: cat.targetSplits,
        split: cat.split,
        machineSetup: cat.machineSetup,
        biomechanics: cat.biomechanics,
        safetyProtocol: cat.safetyProtocol,
        targetSetsReps: cat.targetSetsReps,
        targetRir: cat.targetRir,
        metricType: cat.metricType || 'reps',
        archived: !!cat.archived
      };
      if (hasSlotIds) enq.slotIds = cleanSlotIds;
      this.enqueue(enq);
      if (!(opts && opts.skipRender)) {
        this.renderActiveTab();
      }
      return true;
    },

    addGym: function (name, note) {
      let maxNum = 0;
      this.state.data.gyms.forEach(function (g) {
        if (String(g.id).indexOf('GYM_') === 0) {
          const n = parseInt(String(g.id).slice(4), 10);
          if (!isNaN(n) && n > maxNum) maxNum = n;
        }
      });
      const gym = {
        id: 'GYM_' + (maxNum + 1),
        name: String(name || '').trim(),
        note: String(note || '').trim()
      };
      this.state.data.gyms.push(gym);
      this.state.ui.activeGymId = gym.id;
      this.enqueue({ action: 'add_gym', id: gym.id, name: gym.name, note: gym.note });
      this.renderAll();
      return gym;
    },

    _rebuildBig3Dates: function () {
      const set = new Set();
      (this.state.data.activityLogs || []).forEach(function (a) {
        if (String(a.type || '').toLowerCase().indexOf('big3') !== -1 && a.date) {
          set.add(a.date);
        }
      });
      this.state.data.big3Dates = Array.from(set).sort();
    },

    logActivity: function (payload) {
      const dateStr = payload.date || todayISO();
      const durVal = toOptNum(payload.durationMin);
      const hrVal = toOptNum(payload.avgHr);
      const wVal = toOptNum(payload.avgWatts);
      const npVal = toOptNum(payload.npWatts);
      const decVal = toOptNum(payload.decouplingPct);
      const efPower = (npVal && npVal > 0) ? npVal : ((wVal && wVal > 0) ? wVal : 0);
      const efVal = toOptNum(payload.ef) !== null
        ? round2(toOptNum(payload.ef))
        : ((efPower > 0 && hrVal && hrVal > 0) ? round2(efPower / hrVal) : null);

      const item = {
        id: payload.id || uid('act'),
        timestamp: new Date().toISOString(),
        date: dateStr,
        type: payload.type || 'activity',
        phase: payload.phase || phaseIdxToCode(this.state.ui.currentPhaseIdx),
        detail: payload.detail || '',
        value: payload.value !== undefined ? payload.value : '',
        readiness: payload.readiness || this.state.ui.readiness,
        note: payload.note || '',
        durationMin: durVal !== null && durVal > 0 ? Math.round(durVal) : null,
        avgHr: hrVal !== null && hrVal > 0 ? Math.round(hrVal) : null,
        avgWatts: wVal !== null && wVal > 0 ? Math.round(wVal) : null,
        npWatts: npVal !== null && npVal > 0 ? Math.round(npVal) : null,
        ef: efVal,
        decouplingPct: decVal !== null ? round1(decVal) : null
      };
      const loadVal = toOptNum(payload.load);
      const maxHrVal = toOptNum(payload.maxHr);
      const z5Val = toOptNum(payload.z5Min);
      const hrrcVal = toOptNum(payload.hrrc);
      const cadVal = toOptNum(payload.avgCadence);
      if (loadVal !== null && loadVal > 0) item.load = Math.round(loadVal);
      if (maxHrVal !== null && maxHrVal > 0) item.maxHr = Math.round(maxHrVal);
      if (z5Val !== null && z5Val > 0) item.z5Min = round1(z5Val);
      if (hrrcVal !== null && hrrcVal > 0) item.hrrc = Math.round(hrrcVal);
      if (cadVal !== null && cadVal > 0) item.avgCadence = Math.round(cadVal);
      const outboxPayload = Object.assign({ action: 'log_activity' }, item);
      // Deduplikace Big 3 ve stejný den lokálně
      if (String(item.type).toLowerCase().indexOf('big3') !== -1) {
        const exists = this.state.data.activityLogs.some(function (a) {
          return a.date === dateStr && String(a.type || '').toLowerCase().indexOf('big3') !== -1;
        });
        if (exists) return item;
      }
      this.state.data.activityLogs.push(item);
      if (String(item.type).toLowerCase().indexOf('big3') !== -1) {
        if (this.state.data.big3Dates.indexOf(dateStr) === -1) {
          this.state.data.big3Dates.push(dateStr);
          this.state.data.big3Dates.sort();
        }
      }
      this.enqueue(outboxPayload);
      this.renderActiveTab();
      return item;
    },

    updateActivity: function (id, patch) {
      const idx = this.state.data.activityLogs.findIndex(function (a) { return a.id === id; });
      if (idx === -1) return false;
      const rec = this.state.data.activityLogs[idx];
      if (patch.date !== undefined) rec.date = patch.date;
      if (patch.type !== undefined) rec.type = patch.type;
      if (patch.phase !== undefined) rec.phase = patch.phase;
      if (patch.detail !== undefined) rec.detail = String(patch.detail).trim();
      if (patch.value !== undefined) rec.value = patch.value;
      if (patch.readiness !== undefined) rec.readiness = patch.readiness;
      if (patch.note !== undefined) rec.note = String(patch.note).trim();
      if (patch.durationMin !== undefined) {
        const d = toOptNum(patch.durationMin);
        rec.durationMin = d !== null && d > 0 ? Math.round(d) : null;
      }
      if (patch.avgHr !== undefined) {
        const h = toOptNum(patch.avgHr);
        rec.avgHr = h !== null && h > 0 ? Math.round(h) : null;
      }
      if (patch.avgWatts !== undefined) {
        const w = toOptNum(patch.avgWatts);
        rec.avgWatts = w !== null && w > 0 ? Math.round(w) : null;
      }
      if (patch.npWatts !== undefined) {
        const np = toOptNum(patch.npWatts);
        rec.npWatts = np !== null && np > 0 ? Math.round(np) : null;
      }
      if (patch.decouplingPct !== undefined) {
        const dec = toOptNum(patch.decouplingPct);
        rec.decouplingPct = dec !== null ? round1(dec) : null;
      }
      if (patch.maxHr !== undefined) {
        const mh = toOptNum(patch.maxHr);
        rec.maxHr = mh !== null && mh > 0 ? Math.round(mh) : null;
      }
      if (patch.z5Min !== undefined) {
        const z5 = toOptNum(patch.z5Min);
        rec.z5Min = z5 !== null && z5 > 0 ? round1(z5) : null;
      }
      if (patch.hrrc !== undefined) {
        const hr = toOptNum(patch.hrrc);
        rec.hrrc = hr !== null && hr > 0 ? Math.round(hr) : null;
      }
      if (patch.avgCadence !== undefined) {
        const cd = toOptNum(patch.avgCadence);
        rec.avgCadence = cd !== null && cd > 0 ? Math.round(cd) : null;
      }
      if (patch.load !== undefined) {
        const ld = toOptNum(patch.load);
        rec.load = ld !== null && ld > 0 ? Math.round(ld) : null;
      }
      if (patch.ef !== undefined) {
        const ef = toOptNum(patch.ef);
        rec.ef = ef !== null && ef > 0 ? round2(ef) : null;
      } else if (patch.avgWatts !== undefined || patch.npWatts !== undefined || patch.avgHr !== undefined) {
        const pWatts = rec.npWatts > 0 ? rec.npWatts : (rec.avgWatts > 0 ? rec.avgWatts : 0);
        if (pWatts > 0 && rec.avgHr > 0) {
          rec.ef = round2(pWatts / rec.avgHr);
        } else {
          rec.ef = null;
        }
      }

      const outItem = {
        action: 'update_activity',
        id: id,
        date: rec.date,
        type: rec.type,
        phase: rec.phase,
        detail: rec.detail,
        value: rec.value,
        readiness: rec.readiness,
        note: rec.note,
        durationMin: rec.durationMin !== undefined ? rec.durationMin : null,
        avgHr: rec.avgHr !== undefined ? rec.avgHr : null,
        avgWatts: rec.avgWatts !== undefined ? rec.avgWatts : null,
        npWatts: rec.npWatts !== undefined ? rec.npWatts : null,
        ef: rec.ef !== undefined ? rec.ef : null,
        decouplingPct: rec.decouplingPct !== undefined ? rec.decouplingPct : null
      };
      ['load', 'maxHr', 'z5Min', 'hrrc', 'avgCadence'].forEach(function (k) {
        if (patch && patch[k] !== undefined) outItem[k] = rec[k];
      });
      this.enqueue(outItem);
      this.renderActiveTab();
      return true;
    },

    deleteActivity: function (id, dateStr, typeHint) {
      const isBig3 = String(typeHint || '').toLowerCase().indexOf('big3') !== -1 || (!id && !!dateStr);
      this.state.data.activityLogs = this.state.data.activityLogs.filter(function (a) {
        if (isBig3 && dateStr && a.date === dateStr && String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
        if (id && a.id === id) return false;
        if (!id && dateStr && a.date === dateStr && String(a.type || '').toLowerCase().indexOf('big3') !== -1) return false;
        return true;
      });
      if (isBig3 && dateStr) {
        this.state.data.big3Dates = this.state.data.big3Dates.filter(function (d) { return d !== dateStr; });
      } else {
        this._rebuildBig3Dates();
      }
      this.enqueue({
        action: 'delete_activity',
        id: isBig3 && dateStr ? '' : (id || ''),
        date: dateStr || '',
        type: typeHint || ''
      });
      this.renderActiveTab();
    },

    /* ==================== CENTRÁLNÍ KALIBRACE (LIST NASTAVENI) ==================== */

    updateSettings: function (patch) {
      const s = this.state.settings;
      applySyncedSettings_(s, patch || {});

      // Pokud uživatel vypnul ruční váhu a máme čerstvou váhu z Intervals.icu, ihned ji promítneme
      if (patch && patch.bodyWeightManualOverride === false) {
        const wVal = this.state.data.latestWellness ? toNum(this.state.data.latestWellness.weight) : 0;
        if (wVal >= 35) {
          s.bodyWeightKg = round1(wVal);
        }
      }

      // Sestavit čistý payload obsahující výhradně 9 synchronizovaných klíčů (nikdy apiUrl / apiToken)
      const settingsPayload = {};
      SYNCED_SETTING_KEYS.forEach(function (k) {
        settingsPayload[k] = s[k];
      });

      // Deduplikace v offline frontě: ponechat vždy jen nejnovější update_settings
      this.state.outbox = (this.state.outbox || []).filter(function (it) {
        return !it || it.action !== 'update_settings';
      });
      this.enqueue({
        action: 'update_settings',
        settings: settingsPayload
      });
      this.renderActiveTab();
      return settingsPayload;
    },

    /* ==================== SYNCHRONIZACE S API v2.7 ==================== */

    _remapCreatedIds: function (map) {
      const keys = Object.keys(map || {});
      if (!keys.length) return;
      const remap = function (v) { return (v && map[v] && map[v] !== v) ? map[v] : v; };

      (this.state.data.catalog || []).forEach(function (c) {
        if (c && c.id) c.id = remap(c.id);
        if (c && c.gymId) c.gymId = remap(c.gymId);
      });
      (this.state.data.gyms || []).forEach(function (g) {
        if (g && g.id) g.id = remap(g.id);
      });
      (this.state.data.planSlots || []).forEach(function (sl) {
        if (!sl) return;
        if (sl.defaultExerciseId) sl.defaultExerciseId = remap(sl.defaultExerciseId);
        if (Array.isArray(sl.alternativeIds)) {
          sl.alternativeIds = sl.alternativeIds.map(remap);
        }
      });
      (this.state.data.strengthLogs || []).forEach(function (l) {
        if (!l) return;
        if (l.exerciseId) l.exerciseId = remap(l.exerciseId);
        if (l.gymId) l.gymId = remap(l.gymId);
      });
      if (this.state.ui.activeGymId) {
        this.state.ui.activeGymId = remap(this.state.ui.activeGymId);
      }
      if (this.state.ui.activeSlotChoices && typeof this.state.ui.activeSlotChoices === 'object') {
        Object.keys(this.state.ui.activeSlotChoices).forEach((k) => {
          this.state.ui.activeSlotChoices[k] = remap(this.state.ui.activeSlotChoices[k]);
        });
      }
      if (this.state.ui.extraExercisesByPhase && typeof this.state.ui.extraExercisesByPhase === 'object') {
        Object.keys(this.state.ui.extraExercisesByPhase).forEach((ph) => {
          const arr = this.state.ui.extraExercisesByPhase[ph];
          if (Array.isArray(arr)) {
            this.state.ui.extraExercisesByPhase[ph] = arr.map(remap);
          }
        });
      }
      if (this.state.settings && this.state.settings.exerciseRestSec && typeof this.state.settings.exerciseRestSec === 'object') {
        const nextRestMap = {};
        Object.keys(this.state.settings.exerciseRestSec).forEach((k) => {
          nextRestMap[remap(k)] = this.state.settings.exerciseRestSec[k];
        });
        this.state.settings.exerciseRestSec = nextRestMap;
      }
      if (this.state.settings && this.state.settings.exerciseWeightStep && typeof this.state.settings.exerciseWeightStep === 'object') {
        const nextStepMap = {};
        Object.keys(this.state.settings.exerciseWeightStep).forEach((k) => {
          nextStepMap[remap(k)] = this.state.settings.exerciseWeightStep[k];
        });
        this.state.settings.exerciseWeightStep = nextStepMap;
      }
      if (this.state.settings && this.state.settings.trainingSplits) {
        remapTrainingSplitsObject_(this.state.settings.trainingSplits, remap);
      }
      (this.state.outbox || []).forEach(function (item) {
        if (!item) return;
        if (item.exerciseId) item.exerciseId = remap(item.exerciseId);
        if (item.gymId) item.gymId = remap(item.gymId);
        if (item.id && (item.action === 'add_exercise' || item.action === 'add_gym')) item.id = remap(item.id);
        if (item.action === 'update_settings' && item.settings && item.settings.trainingSplits) {
          remapTrainingSplitsObject_(item.settings.trainingSplits, remap);
        }
      });
    },

    cancelPendingUndoDeletes: function () {
      if (this._cancelPendingDeletes && this._cancelPendingDeletes.length) {
        this._cancelPendingDeletes.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
      }
      this._flushPendingDeletes = [];
      this._cancelPendingDeletes = [];
      this._pendingUndoDeletes = 0;
    },

    pushOutbox: async function (silent, opts) {
      const allowDuringIntervals = !!(opts && opts.allowDuringIntervals);
      const skipFailed = !!(opts && opts.skipFailed);
      const url = (this.state.settings.apiUrl || '').trim();
      const token = (this.state.settings.apiToken || '').trim();
      if (!url || this.state.outbox.length === 0) return { ok: true, sent: 0 };
      if (!token) {
        if (!silent) toast('Nejdřív zadej API Token v záložce Sync.');
        return { ok: false, noToken: true };
      }
      if (skipFailed && !this.state.outbox.some(function (it) { return it && !it._lastError; })) {
        return { ok: true, sent: 0, skippedFailed: this.state.outbox.length };
      }
      if (!navigator.onLine) {
        if (!silent) toast('Offline — záznamy zůstávají ve frontě.');
        return { ok: false, offline: true };
      }
      if (this._syncing || this._pulling || (this._syncingIntervals && !allowDuringIntervals)) return { ok: false, busy: true };

      if (!silent && this._pushRetryTimer) {
        clearTimeout(this._pushRetryTimer);
        this._pushRetryTimer = null;
        this._pushRetryCount = 0;
      }

      this._syncing = true;
      let totalSent = 0;
      let lastJson = null;

      try {
        // Smyčka zaručí, že se odešlou i položky přidané během probíhajícího požadavku (bezpečné mazání přes _opId)
        while (this.state.outbox.length > 0) {
          const batch = skipFailed
            ? this.state.outbox.filter(function (it) { return it && !it._lastError; })
            : this.state.outbox.slice();
          if (!batch.length) break;
          batch.forEach(function (it) { if (it && !it._opId) it._opId = uid('op'); });
          const wireItems = batch.map(function (it) {
            const copy = Object.assign({}, it);
            delete copy._opId;
            delete copy._lastError;
            delete copy._failCount;
            return copy;
          });
          const res = await fetchWithTimeout_(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ token: token, items: wireItems })
          }, 22000);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const json = await res.json();
          if (json.status !== 'ok') throw new Error(json.message || 'Chyba zápisu API');

          const failedIdxSet = new Set(Array.isArray(json.failedIndices) ? json.failedIndices : []);
          const errByIdx = {};
          (Array.isArray(json.errors) ? json.errors : []).forEach(function (e) {
            if (e && typeof e.index === 'number') errByIdx[e.index] = e;
          });
          const succeededOpIds = new Set();
          const failedByOpId = {};
          batch.forEach(function (it, i) {
            if (!it || !it._opId) return;
            if (failedIdxSet.has(i)) failedByOpId[it._opId] = errByIdx[i] || null;
            else succeededOpIds.add(it._opId);
          });

          this.state.outbox = this.state.outbox.filter(function (it) {
            return !it || !succeededOpIds.has(it._opId);
          });
          this.state.outbox.forEach(function (it) {
            if (it && it._opId && Object.prototype.hasOwnProperty.call(failedByOpId, it._opId)) {
              it._failCount = (it._failCount || 0) + 1;
              const errObj = failedByOpId[it._opId];
              it._lastError = (errObj && errObj.message) ? String(errObj.message) : 'Chyba zápisu na serveru';
            }
          });

          // Přemapování dočasných EX_ / GYM_ ID, pokud server přiřadil nové ID
          if (json.createdIds && typeof json.createdIds === 'object') {
            this._remapCreatedIds(json.createdIds);
          }
          totalSent += (json.saved !== undefined ? json.saved : Math.max(0, batch.length - failedIdxSet.size));
          lastJson = json;
          this.state.ui.lastSyncAt = new Date().toISOString();

          if (failedIdxSet.size > 0) {
            this.state.ui.syncStatus = 'error';
            this.save();
            if (!silent) toast('Odesláno ' + totalSent + ' změn, ' + failedIdxSet.size + ' selhalo — detail v Sync', 4500);
            return {
              ok: false,
              partial: true,
              sent: totalSent,
              failed: failedIdxSet.size,
              error: failedIdxSet.size + ' položek selhalo (detail v Sync)',
              response: lastJson
            };
          }

          const hasFailedRem = this.state.outbox.some(function (it) { return !!(it && it._lastError); });
          this.state.ui.syncStatus = this.state.outbox.length ? (hasFailedRem ? 'error' : 'pending') : 'online';
          this.save();
        }
        if (this._pushRetryTimer) {
          clearTimeout(this._pushRetryTimer);
          this._pushRetryTimer = null;
        }
        this._pushRetryCount = 0;
        if (!silent) toast('Odesláno do Sheetu: ' + totalSent + ' změn');
        return { ok: true, sent: totalSent, response: lastJson };
      } catch (err) {
        this.state.ui.syncStatus = 'error';
        this.save();
        if (!silent) toast('Chyba odeslání: ' + err.message, 3600);
        if (this.state.outbox.length > 0 && navigator.onLine !== false && (this.state.settings.apiToken || '').trim() && this._pushRetryCount < 2) {
          const delayMs = this._pushRetryCount === 0 ? 15000 : 60000;
          this._pushRetryCount++;
          if (this._pushRetryTimer) clearTimeout(this._pushRetryTimer);
          this._pushRetryTimer = setTimeout(() => {
            this._pushRetryTimer = null;
            if (this.state.outbox.length > 0 && navigator.onLine !== false && (this.state.settings.apiToken || '').trim()) {
              this.pushOutbox(true, skipFailed ? { skipFailed: true } : undefined);
            }
          }, delayMs);
        }
        return { ok: false, error: err.message };
      } finally {
        this._syncing = false;
      }
    },

    pullFromServer: async function (silent, opts) {
      const allowDuringIntervals = !!(opts && opts.allowDuringIntervals);
      const baseUrl = (this.state.settings.apiUrl || '').trim();
      const token = (this.state.settings.apiToken || '').trim();
      if (!baseUrl || !token) {
        if (!silent) toast('Nejdřív zadej URL Web App a Token v záložce Sync.');
        return { ok: false };
      }
      if (!navigator.onLine) {
        if (!silent) toast('Jsi offline — zobrazuji lokální data.');
        return { ok: false, offline: true };
      }
      if (this._pulling || this._syncing || this._pendingUndoDeletes > 0 || (this._syncingIntervals && !allowDuringIntervals)) {
        return { ok: false, busy: true };
      }
      // Nikdy nepřepisovat lokální data, pokud čekají neodeslané (neselhané) položky ve frontě
      if (hasPendingUnsentOutbox_(this.state.outbox)) {
        if (!silent) toast('Ve frontě čekají neodeslané změny — nejdřív odešli frontu.');
        return { ok: false, pendingOutbox: true };
      }

      this._pulling = true;
      const seqAtStart = this._mutationSeq;
      const sep = baseUrl.indexOf('?') !== -1 ? '&' : '?';
      const url = token ? (baseUrl + sep + 'token=' + encodeURIComponent(token)) : baseUrl;

      try {
        const res = await fetchWithTimeout_(url, {}, 18000);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        if (json.status !== 'ok') throw new Error(json.message || 'API nevrátilo status ok');

        // Pokud mezitím uživatel za běhu fetch něco zapsal, nepřepisuj lokální stav
        if (hasPendingUnsentOutbox_(this.state.outbox) || this._mutationSeq !== seqAtStart || this._pendingUndoDeletes > 0) {
          this.state.ui.syncStatus = hasPendingUnsentOutbox_(this.state.outbox) ? 'pending' : this.state.ui.syncStatus;
          this.save();
          return { ok: true, deferredOverwrite: true };
        }

        if (json.settings && typeof json.settings === 'object') {
          applySyncedSettings_(this.state.settings, json.settings);
        }
        if (Array.isArray(json.schedule) && json.schedule.length) this.state.data.schedule = json.schedule;
        if (Array.isArray(json.planSlots)) this.state.data.planSlots = json.planSlots;
        if (Array.isArray(json.gyms)) this.state.data.gyms = json.gyms;
        if (Array.isArray(json.catalog)) this.state.data.catalog = json.catalog;
        if (json.logs && Array.isArray(json.logs.strength)) this.state.data.strengthLogs = json.logs.strength;
        if (json.logs && Array.isArray(json.logs.activities)) this.state.data.activityLogs = json.logs.activities;
        if (json.logs && Array.isArray(json.logs.wellness)) this.state.data.wellnessLogs = json.logs.wellness;
        if (Array.isArray(json.weightHistory)) this.state.data.weightHistory = json.weightHistory;
        const serverLatestW = (json.latestWellness && typeof json.latestWellness === 'object') ? json.latestWellness : null;
        if ((json.logs && Array.isArray(json.logs.wellness)) || json.latestWellness !== undefined) {
          this.state.data.latestWellness = computeWellnessSummary(this.state.data.wellnessLogs, serverLatestW);
          // Automatická aktualizace bodyWeightKg z Intervals.icu, pokud není zapnutý ruční override
          const wVal = this.state.data.latestWellness ? toNum(this.state.data.latestWellness.weight) : 0;
          if (!this.state.settings.bodyWeightManualOverride && wVal >= 35) {
            this.state.settings.bodyWeightKg = round1(wVal);
          }
          if (!this.state.ui.readinessManualOverride) {
            this.syncReadinessFromWellness();
          }
        }
        if (Array.isArray(json.big3Dates)) this.state.data.big3Dates = json.big3Dates;

        if (this.state.ui.activeGymId && Array.isArray(this.state.data.gyms) &&
            !this.state.data.gyms.some((g) => g.id === this.state.ui.activeGymId)) {
          this.state.ui.activeGymId = '';
        }
        if (!this.state.ui.activeGymId && json.lastGymId) {
          this.state.ui.activeGymId = json.lastGymId;
        }

        this.state.ui.lastSyncAt = new Date().toISOString();
        const hasUnsentAfterPull = hasPendingUnsentOutbox_(this.state.outbox);
        const hasFailedAfterPull = this.state.outbox.some(function (it) { return !!(it && it._lastError); });
        this.state.ui.syncStatus = hasUnsentAfterPull ? 'pending' : (hasFailedAfterPull ? 'error' : 'online');
        this.save();
        const activeEl = document.activeElement;
        const isEditingInput = !!(activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT'));
        if (silent && (modalOpenFlag || isEditingInput)) {
          this._deferredRender = true;
        } else {
          this._deferredRender = false;
          this.renderActiveTab();
        }
        if (!silent) toast('Synchronizováno (' + this.state.data.catalog.length + ' cviků, ' + this.state.data.strengthLogs.length + ' sérií)');
        return { ok: true, data: json };
      } catch (err) {
        this.state.ui.syncStatus = 'error';
        this.save();
        if (!silent) toast('Chyba synchronizace: ' + err.message, 3600);
        return { ok: false, error: err.message };
      } finally {
        this._pulling = false;
        if (hasPendingUnsentOutbox_(this.state.outbox) && navigator.onLine && !this._syncing && !this._syncingIntervals) {
          setTimeout(() => { this.pushOutbox(true, { skipFailed: true }); }, 0);
        }
      }
    },

    syncAll: async function (silent) {
      if (this._syncing || this._pulling || this._syncingIntervals) {
        if (!silent) toast('Synchronizace už probíhá...');
        return { ok: false, busy: true };
      }
      if (hasPendingUnsentOutbox_(this.state.outbox)) {
        const pushRes = await this.pushOutbox(true, { skipFailed: true });
        if (!pushRes.ok && !pushRes.partial) {
          if (!silent) {
            toast(pushRes.busy ? 'Synchronizace už probíhá...' : ('Nepodařilo se odeslat frontu: ' + (pushRes.error || 'offline')), 3500);
          }
          return pushRes;
        }
      }
      const pullRes = await this.pullFromServer(silent);
      if (hasPendingUnsentOutbox_(this.state.outbox)) {
        await this.pushOutbox(true, { skipFailed: true });
      }
      return pullRes;
    },

    getCnsMeta: function (cnsStatus) {
      const st = String(cnsStatus || 'neutral').toLowerCase();
      if (st === 'green') {
        return {
          status: 'green',
          badgeCls: 'badge-green',
          color: 'var(--green)',
          label: 'CNS připravena',
          guidance: 'CNS připravena na plný HIT výkon (Top Set RIR 0–1).'
        };
      }
      if (st === 'amber') {
        return {
          status: 'amber',
          badgeCls: 'badge-gold',
          color: 'var(--gold)',
          label: 'Mírná únava CNS',
          guidance: 'Mírná kumulace únavy — hlídej kvalitu PAPE pauz a techniku.'
        };
      }
      if (st === 'red') {
        return {
          status: 'red',
          badgeCls: 'badge-red',
          color: 'var(--red)',
          label: 'Zvýšená únava CNS',
          guidance: 'Zvýšená únava CNS / nízké HRV — zvaž ubrat back-off sérii nebo držet RIR 2.'
        };
      }
      return {
        status: 'neutral',
        badgeCls: '',
        color: 'var(--text-muted)',
        label: 'CNS neutrální',
        guidance: 'Neutrální stav CNS — řiď se subjektivním pocitem a rozcvičením.'
      };
    },

    syncIntervals: async function (days) {
      const url = (this.state.settings.apiUrl || '').trim();
      const token = (this.state.settings.apiToken || '').trim();
      if (!url || !token) {
        toast('Nejdřív zadej URL Web App a Token v záložce Sync.');
        return { ok: false };
      }
      if (!navigator.onLine) {
        toast('Jsi offline — nelze stáhnout data z Intervals.icu.');
        return { ok: false, offline: true };
      }
      if (this._syncingIntervals || this._syncing || this._pulling) {
        toast('Synchronizace už probíhá...');
        return { ok: false, busy: true };
      }
      this._syncingIntervals = true;
      try {
        // Commitnout případné čekající Undo smazání, aby následný pull nevrátil busy
        if (this._pendingUndoDeletes > 0 && this._flushPendingDeletes && this._flushPendingDeletes.length) {
          this._flushPendingDeletes.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
        }
        // Nejprve odeslat čekající (neselhané) lokální změny, aby je import z Intervals.icu nepřepsal
        if (hasPendingUnsentOutbox_(this.state.outbox)) {
          const prePush = await this.pushOutbox(true, { allowDuringIntervals: true, skipFailed: true });
          if (!prePush.ok && !prePush.partial) {
            toast('Nejdřív se musí odeslat čekající fronta.', 3200);
            return prePush;
          }
        }
        toast('Stahuji wellness data z Intervals.icu...');
        const res = await fetchWithTimeout_(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            token: token,
            items: [{ action: 'sync_intervals', days: days || 14 }]
          })
        }, 25000);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        if (json.status !== 'ok') throw new Error(json.message || 'Chyba synchronizace Intervals.icu');
        if (json.partial || (Array.isArray(json.failedIndices) && json.failedIndices.length > 0)) {
          const firstErr = Array.isArray(json.errors) && json.errors[0] && json.errors[0].message;
          throw new Error(firstErr || 'Chyba synchronizace Intervals.icu');
        }

        const pullRes = await this.pullFromServer(true, { allowDuringIntervals: true });
        if (pullRes && pullRes.ok) {
          if (pullRes.deferredOverwrite) {
            toast('Intervals.icu staženo na server (lokální změny čekají na odeslání)');
          } else {
            toast('Intervals.icu aktualizováno (' + (this.state.data.wellnessLogs || []).length + ' dnů wellness)');
          }
          return { ok: true, response: json };
        }
        toast('Intervals.icu staženo na server, ale nepodařilo se obnovit data.');
        return { ok: false, response: json };
      } catch (err) {
        toast('Chyba Intervals.icu: ' + err.message, 3800);
        return { ok: false, error: err.message };
      } finally {
        this._syncingIntervals = false;
      }
    },

    /* ==================== RYCHLÝ PŘEPÍNAČ POSILOVNY V LIŠTĚ ==================== */

    openQuickGymModal: function () {
      const gyms = this.state.data.gyms;
      const activeId = this.state.ui.activeGymId;
      let html = '<p class="muted small" style="margin-top:0">Vyber posilovnu, ve které dnes cvičíš. Stroje a kladky se automaticky vyfiltrují, volné váhy zůstanou společné.</p>';

      html += '<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px">';
      gyms.forEach(function (g) {
        const isAct = g.id === activeId;
        html +=
          '<button type="button" class="btn ' + (isAct ? 'btn-primary' : '') + ' btn-block" data-pick-gym="' + esc(g.id) + '" style="justify-content:space-between">' +
          '<span>' + esc(g.name) + '</span>' +
          '<span class="small" style="opacity:0.8">' + (isAct ? 'Aktivní' : esc(g.note || g.id)) + '</span>' +
          '</button>';
      });
      html +=
        '<button type="button" class="btn ' + (!activeId ? 'btn-primary' : 'btn-ghost') + ' btn-block" data-pick-gym="">' +
        'Zobrazit všechna fitka (bez filtru)' +
        '</button></div>';

      html +=
        '<div style="border-top:1px solid var(--border);padding-top:12px">' +
        '<div class="small muted" style="margin-bottom:6px;font-weight:700">Přidat novou posilovnu</div>' +
        '<div class="field"><input id="new-gym-name" class="input" placeholder="Název (např. Fitko Ostrava)"></div>' +
        '<div class="field"><input id="new-gym-note" class="input" placeholder="Poznámka (volitelné)"></div>' +
        '<button type="button" id="btn-save-new-gym" class="btn btn-green btn-block">+ Přidat posilovnu</button>' +
        '</div>';

      openModal('Aktivní posilovna', html, function (bodyEl) {
        bodyEl.querySelectorAll('[data-pick-gym]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            TOS.setActiveGym(btn.dataset.pickGym);
            closeModal();
            const g = TOS.getActiveGym();
            toast(g ? ('Aktivní fitko: ' + g.name) : 'Filtr fitka vypnut');
          });
        });
        const addBtn = bodyEl.querySelector('#btn-save-new-gym');
        if (addBtn) {
          addBtn.addEventListener('click', function () {
            const name = bodyEl.querySelector('#new-gym-name').value.trim();
            const note = bodyEl.querySelector('#new-gym-note').value.trim();
            if (!name) return toast('Zadej název posilovny.');
            TOS.addGym(name, note);
            closeModal();
            toast('Posilovna přidána: ' + name);
          });
        }
      });
    },

    /* ==================== START APLIKACE ==================== */

    init: function () {
      // Spodní navigace
      document.querySelectorAll('.nav-item').forEach(function (btn) {
        btn.addEventListener('click', function () {
          TOS.switchTab(btn.dataset.tab);
        });
      });

      // Horní tlačítka
      const gymBtn = document.getElementById('btn-quick-gym');
      if (gymBtn) gymBtn.addEventListener('click', function () { TOS.openQuickGymModal(); });

      const syncBtn = document.getElementById('btn-quick-sync');
      if (syncBtn) syncBtn.addEventListener('click', function () {
        if (!TOS._syncing && !TOS._pulling && !TOS._syncingIntervals) {
          toast('Synchronizuji...');
        }
        TOS.syncAll(false);
      });

      // Plovoucí pauzovač (i návrat do běžícího intervalového časovače nebo zavření JDI NA TO!)
      const ftBar = document.getElementById('floating-timer');
      if (ftBar) {
        ftBar.addEventListener('click', function (e) {
          if (restTimer.isReadyState) {
            restTimer.stop();
            return;
          }
          if (e.target.closest('button')) return;
          if (ftBar.classList.contains('ft-interval-mode') && restTimer._externalProvider) {
            restTimer._externalProvider.focusTimer();
          }
        });
      }
      document.querySelectorAll('[data-timer-delta]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (restTimer.endTime > 0) {
            restTimer.adjust(parseInt(btn.dataset.timerDelta, 10));
          } else if (restTimer._externalProvider && restTimer._externalProvider.isActive()) {
            restTimer._externalProvider.focusTimer();
          }
        });
      });
      const ivPauseBtn = document.getElementById('ft-iv-pause');
      if (ivPauseBtn) {
        ivPauseBtn.addEventListener('click', function () {
          if (restTimer._externalProvider && typeof restTimer._externalProvider.togglePause === 'function') {
            restTimer._externalProvider.togglePause();
          }
        });
      }
      const stopBtn = document.getElementById('ft-stop');
      if (stopBtn) stopBtn.addEventListener('click', function () {
        if (restTimer.endTime > 0 || restTimer.isReadyState) {
          restTimer.stop();
        } else if (restTimer._externalProvider && restTimer._externalProvider.isActive()) {
          restTimer._externalProvider.stop();
        }
      });

      // Modální okno (včetně klávesy Escape a Android gesta Zpět)
      const closeBtn = document.getElementById('modal-close');
      const overlay = document.getElementById('modal-overlay');
      if (closeBtn) closeBtn.addEventListener('click', function () { closeModal(false); });
      if (overlay) {
        overlay.addEventListener('click', function (e) {
          if (e.target === overlay) closeModal(false);
        });
      }
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && modalOpenFlag) {
          closeModal(false);
        }
      });
      window.addEventListener('popstate', function (e) {
        if (pendingModalPopBacks > 0) {
          pendingModalPopBacks--;
          return;
        }
        if (modalOpenFlag && (!e.state || e.state.tosModalId !== activeModalSeq)) {
          closeModal(true);
        }
      });

      // Doručit odložený background re-render hned po opuštění inputu/selectu
      document.addEventListener('focusout', function () {
        if (!TOS._deferredRender) return;
        setTimeout(function () {
          if (!TOS._deferredRender || modalOpenFlag) return;
          const activeEl = document.activeElement;
          const isEditing = !!(activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT'));
          if (!isEditing) {
            TOS._deferredRender = false;
            TOS.renderActiveTab();
          }
        }, 0);
      });

      // Automatické odeslání fronty při návratu signálu
      window.addEventListener('online', function () {
        if (TOS._pushRetryTimer) {
          clearTimeout(TOS._pushRetryTimer);
          TOS._pushRetryTimer = null;
        }
        TOS._pushRetryCount = 0;
        if (TOS.state.outbox.length > 0 && TOS.state.settings.apiUrl && TOS.state.settings.apiToken) {
          TOS.pushOutbox(true, { skipFailed: true });
        }
      });

      // Při odchodu ze stránky ihned zapsat čekající Undo smazání, aby se neztratila při reloadu
      window.addEventListener('pagehide', function () {
        if (TOS._flushPendingDeletes && TOS._flushPendingDeletes.length) {
          TOS._flushPendingDeletes.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
        }
      });

      // Obnovení WakeLock + tichý auto-sync při návratu do okna (např. z externí Big 3 aplikace)
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') {
          lastHiddenAt = Date.now();
          return;
        }
        wakeLock.reacquireIfNeeded();
        TOS.ensureTodayReadiness();
        const autoPullPaused = (TOS.state.ui.pauseAutoPullUntil && Date.now() < TOS.state.ui.pauseAutoPullUntil) ||
          (TOS._pauseAutoPullUntil && Date.now() < TOS._pauseAutoPullUntil);
        if (!autoPullPaused && lastHiddenAt && (Date.now() - lastHiddenAt) > 10000 && navigator.onLine && TOS.state.settings.apiUrl && TOS.state.settings.apiToken) {
          TOS.syncAll(true);
        }
      });

      // Aktivovat uloženou záložku a stáhnout čerstvá data na pozadí
      this.switchTab(this.state.ui.activeTab || 'workout');
      const splashEl = document.getElementById('boot-splash');
      if (splashEl) {
        const hideSplash = function () {
          if (!splashEl.parentNode) return;
          splashEl.classList.add('hide');
          setTimeout(function () {
            if (splashEl.parentNode) splashEl.remove();
          }, 240);
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(hideSplash);
        else hideSplash();
      }
      const bootPullPaused = (this.state.ui.pauseAutoPullUntil && Date.now() < this.state.ui.pauseAutoPullUntil) ||
        (this._pauseAutoPullUntil && Date.now() < this._pauseAutoPullUntil);
      if (!bootPullPaused && navigator.onLine && this.state.settings.apiUrl && this.state.settings.apiToken) {
        this.syncAll(true);
      }
    }
  };

  window.TOS = TOS;

  document.addEventListener('DOMContentLoaded', function () {
    TOS.init();
  });
})();
