/**
 * Training OS v2.1.7 — McGill Big 3 (kompaktní widget v Dnes + modální přehled, 4týdenní historie a zpětný zápis)
 */
(function () {
  'use strict';

  const EXTERNAL_BIG3_URL = 'https://michalspratek0311-byte.github.io/mcgill-big-3/';

  function toISO(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function getWeekMonday(offsetWeeks) {
    const now = new Date();
    const dow = now.getDay();
    const diffToMon = dow === 0 ? -6 : (1 - dow);
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon + (offsetWeeks * 7), 12, 0, 0);
  }

  function getLast4Weeks() {
    const doneSet = new Set(TOS.state.data.big3Dates || []);
    const today = TOS.todayISO();
    const labels = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
    const weeks = [];

    for (let w = 0; w >= -3; w--) {
      const mon = getWeekMonday(w);
      const days = [];
      let count = 0;
      for (let i = 0; i < 7; i++) {
        const d = new Date(mon.getTime() + i * 86400000);
        const iso = toISO(d);
        const done = doneSet.has(iso);
        if (done) count++;
        days.push({
          label: labels[i],
          dayNum: d.getDate(),
          iso: iso,
          isToday: iso === today,
          isFuture: iso > today,
          done: done
        });
      }
      weeks.push({
        title: w === 0 ? 'Tento týden' : (w === -1 ? 'Minulý týden' : ('Před ' + Math.abs(w) + ' týdny')),
        count: count,
        days: days
      });
    }
    return weeks;
  }

  function calcBig3Streak() {
    const set = new Set(TOS.state.data.big3Dates || []);
    if (!set.size) return 0;
    const now = new Date();
    let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
    if (!set.has(toISO(cursor))) {
      cursor = new Date(cursor.getTime() - 86400000);
    }
    let streak = 0;
    while (set.has(toISO(cursor))) {
      streak++;
      cursor = new Date(cursor.getTime() - 86400000);
    }
    return streak;
  }

  function toggleBig3Date(iso) {
    const doneSet = new Set(TOS.state.data.big3Dates || []);
    if (doneSet.has(iso)) {
      if (confirm('Zrušit záznam McGill Big 3 pro ' + TOS.formatDateCZ(iso) + '?')) {
        TOS.deleteActivity('big3_' + iso, iso, 'big3');
        TOS.toast('Big 3 zrušeno (' + TOS.formatDateShortCZ(iso) + ')');
      }
    } else {
      TOS.logActivity({
        id: 'big3_' + iso,
        date: iso,
        type: 'big3',
        phase: 'Big3',
        detail: 'McGill Big 3 (ruční zápis)',
        value: 'hotovo'
      });
      TOS.toast('McGill Big 3 zapsáno (' + TOS.formatDateShortCZ(iso) + ')');
    }
  }

  function buildBig3DetailHtml(keepHistOpen) {
    const weeks = getLast4Weeks();
    const thisWeek = weeks[0];
    const streak = calcBig3Streak();
    const today = TOS.todayISO();
    const yesterday = TOS.shiftDateISO(today, -1);
    const doneSet = new Set(TOS.state.data.big3Dates || []);
    const todayDone = doneSet.has(today);
    const yesterdayDone = doneSet.has(yesterday);

    return (
      '<div class="row-between" style="margin-bottom:10px">' +
        '<div class="small muted">Tento týden: <strong>' + thisWeek.count + '/7</strong> • Série: <strong>' + streak + ' dnů</strong></div>' +
        (todayDone ? '<span class="badge badge-green">Dnes splněno</span>' : '<span class="badge badge-gold">Dnes čeká</span>') +
      '</div>' +
      '<div class="cal-grid" style="margin-bottom:8px">' +
        thisWeek.days.map(function (d) {
          const canToggle = !d.isFuture;
          return '<button type="button" class="cal-cell ' + (d.isToday ? 'today' : '') + '" ' +
            (canToggle ? ('data-b3-toggle="' + d.iso + '" style="cursor:pointer;') : 'disabled style="opacity:0.45;cursor:default;') +
            (d.done ? 'background:var(--green-soft);border-color:rgba(16,185,129,0.5)' : '') + '">' +
            '<span class="small muted">' + d.label + '</span>' +
            '<strong class="tabular">' + d.dayNum + '</strong>' +
            '<span style="font-size:12px;font-weight:800;color:' + (d.done ? 'var(--green)' : 'var(--text-dim)') + '">' + (d.done ? '✓' : '·') + '</span>' +
          '</button>';
        }).join('') +
      '</div>' +
      '<div class="small muted" style="margin-bottom:10px">Kliknutím na libovolný den můžeš Big 3 dopsat zpětně nebo zrušit.</div>' +
      '<div class="grid-2">' +
        '<a href="' + TOS.esc(EXTERNAL_BIG3_URL) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="text-decoration:none">Otevřít Big 3 app</a>' +
        (todayDone
          ? '<button type="button" id="b3-undo-today" class="btn btn-ghost">Zrušit dnešek ✓</button>'
          : '<button type="button" id="b3-manual-log" class="btn btn-green">Zapsat dnešek</button>') +
      '</div>' +
      (!yesterdayDone
        ? '<button type="button" id="b3-log-yesterday" class="btn btn-sm btn-ghost btn-block" style="margin-top:8px">+ Dopsat včerejšek (' + TOS.formatDateShortCZ(yesterday) + ')</button>'
        : '') +
      '<details id="b3-hist-det" style="margin-top:12px"' + (keepHistOpen ? ' open' : '') + '><summary>Historie posledních 4 týdnů (klikni pro dopsání)</summary>' +
        '<div style="margin-top:8px">' +
          weeks.slice(1).map(function (wk) {
            return '<div class="row-between" style="padding:6px 0;border-bottom:1px solid var(--border)">' +
              '<span class="small muted">' + wk.title + ' (' + wk.count + '/7)</span>' +
              '<div class="row" style="gap:4px">' +
                wk.days.map(function (d) {
                  return '<button type="button" data-b3-toggle="' + d.iso + '" title="' + TOS.formatDateCZ(d.iso) + '" style="width:22px;height:22px;border-radius:5px;border:1px solid ' +
                    (d.done ? 'rgba(16,185,129,0.5);background:var(--green-soft);color:var(--green)' : 'var(--border);background:var(--surface-2);color:var(--text-dim)') +
                    ';display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;cursor:pointer;padding:0">' +
                    (d.done ? '✓' : d.label[0]) + '</button>';
                }).join('') +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</details>'
    );
  }

  function bindBig3Actions(rootEl, onRefresh) {
    const today = TOS.todayISO();
    const yesterday = TOS.shiftDateISO(today, -1);

    rootEl.querySelectorAll('[data-b3-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        toggleBig3Date(btn.dataset.b3Toggle);
        if (onRefresh) onRefresh();
      });
    });

    const manBtn = rootEl.querySelector('#b3-manual-log');
    if (manBtn) {
      manBtn.addEventListener('click', function () {
        toggleBig3Date(today);
        if (onRefresh) onRefresh();
      });
    }

    const undoBtn = rootEl.querySelector('#b3-undo-today');
    if (undoBtn) {
      undoBtn.addEventListener('click', function () {
        toggleBig3Date(today);
        if (onRefresh) onRefresh();
      });
    }

    const yestBtn = rootEl.querySelector('#b3-log-yesterday');
    if (yestBtn) {
      yestBtn.addEventListener('click', function () {
        toggleBig3Date(yesterday);
        if (onRefresh) onRefresh();
      });
    }
  }

  function openBig3Modal() {
    TOS.openModal('McGill Big 3 — denní rutina', buildBig3DetailHtml(false), function (bodyEl) {
      function refreshModal() {
        const det = bodyEl.querySelector('#b3-hist-det');
        const wasOpen = !!(det && det.open);
        bodyEl.innerHTML = buildBig3DetailHtml(wasOpen);
        bindBig3Actions(bodyEl, refreshModal);
      }
      bindBig3Actions(bodyEl, refreshModal);
    });
  }

  /**
   * Kompaktní 1-řádkový widget McGill Big 3 pro záložku Dnes.
   */
  function renderBig3QuickWidgetHtml() {
    const weeks = getLast4Weeks();
    const thisWeek = weeks[0];
    const streak = calcBig3Streak();
    const today = TOS.todayISO();
    const todayDone = (TOS.state.data.big3Dates || []).indexOf(today) !== -1;

    return (
      '<div class="card" style="padding:9px 12px;' + (todayDone ? 'border-color:rgba(16,185,129,0.4)' : '') + '">' +
        '<div class="row-between" style="gap:8px">' +
          '<button type="button" id="btn-open-big3-modal" style="background:none;border:0;padding:0;color:var(--text);text-align:left;cursor:pointer;flex:1;min-width:0">' +
            '<div class="row-wrap" style="gap:6px">' +
              '<strong style="font-size:13.5px">McGill Big 3</strong>' +
              '<span class="badge ' + (todayDone ? 'badge-green' : 'badge-gold') + '">' + (todayDone ? 'Dnes ✓' : 'Čeká') + '</span>' +
              '<span class="small muted tabular">' + thisWeek.count + '/7' + (streak > 1 ? (' • 🔥 ' + streak + 'd') : '') + '</span>' +
            '</div>' +
          '</button>' +
          '<div class="row" style="gap:6px;flex:0 0 auto">' +
            (!todayDone ? '<button type="button" id="btn-quick-big3-done" class="btn btn-sm btn-green">✓ Hotovo</button>' : '') +
            '<span class="small muted" style="pointer-events:none">›</span>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  /**
   * Kompaktní 1-čipová pilulka McGill Big 3 pro horní status-strip v záložce Dnes.
   */
  function renderBig3StatusPillHtml() {
    const today = TOS.todayISO();
    const todayDone = (TOS.state.data.big3Dates || []).indexOf(today) !== -1;
    if (todayDone) {
      return '<button type="button" id="btn-open-big3-modal" class="status-pill status-pill-ok" title="McGill Big 3 splněno — klikni pro přehled">Big 3: ✓</button>';
    }
    return '<div class="status-pill status-pill-wait">' +
      '<button type="button" id="btn-open-big3-modal" class="status-pill-link" title="Otevřít přehled McGill Big 3">Big 3: Čeká</button>' +
      '<button type="button" id="btn-quick-big3-done" class="status-pill-check" title="Splnit McGill Big 3 jedním klikem" aria-label="Splnit McGill Big 3">✓</button>' +
    '</div>';
  }

  TOS.openBig3Modal = openBig3Modal;
  TOS.renderBig3QuickWidgetHtml = renderBig3QuickWidgetHtml;
  TOS.renderBig3StatusPillHtml = renderBig3StatusPillHtml;
  TOS.toggleBig3Today = function () {
    toggleBig3Date(TOS.todayISO());
  };
})();
