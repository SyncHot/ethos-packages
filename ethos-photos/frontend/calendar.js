// EthOS NAS — PhotoStation: calendar panel view (#251 — P3-05d, child 4 of 7).
// createCalendarModule(H) destructures the static helpers (shared.js + the
// app.js host surface) at creation time and resolves live state (H._calMonth,
// H._calDay, H._calendarView, …) through the host getters/setters at call time
// — the same pattern as grid.js (#250) and lightbox.js (#249). It must load
// BEFORE grid.js: the grid destructures _loadCalendar from the host at
// factory-creation time (search/day filters refresh the month panel).

export function createCalendarModule(H) {
    const { apiFetch, _active, _viewParams, _renderShell, _reloadView,
            _svg, _escHtml, _jsArg, _thumbUrl, _fmtDate } = H;

// ── Calendar view (P0.6) ─────────────────────────────────────────────────────

function _calCurrentMonth() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function _psNavCalendar() {
    if (H._calendarView && !H._query) return;
    H._favView = false;
    H._albumView = null;
    H._cameraView = null;
    H._calendarView = true;
    H._privateView = false;
    H._momentsView = false;
    H._mapView = false;
    H._facesView = false;
    H._currentFolder = '';
    H._calDay = null;
    H._calMonth = _calCurrentMonth();
    H._calDays = [];
    H._query = '';
    const si = document.getElementById('ps-search-input');
    if (si) si.value = '';
    _renderShell();
    // Opening the calendar on an empty current month (library's newest photo
    // may be months/years old) looks broken — jump to the latest month that
    // actually has media.
    await _calPickDefaultMonth();
}

async function _calPickDefaultMonth() {
    if (!H._calendarView) return;
    const params = _viewParams();
    params.delete('sort'); params.delete('day'); params.delete('offset'); params.delete('limit');
    try {
        const r = await apiFetch(`/api/gallery/months?${params.toString()}`);
        if (!r.ok || !_active() || !H._calendarView) return;
        const months = (await r.json()).months || [];
        const newest = months[0]?.month;
        const currentHasMedia = months.some(m => m.month === H._calMonth);
        if (newest && !currentHasMedia && newest !== H._calMonth) {
            H._calMonth = newest;
            await _loadCalendar();
        }
    } catch (e) { /* calendar still usable with the current month */ }
}

function _psCalShift(delta) {
    let [y, m] = H._calMonth.split('-').map(Number);
    m += delta;
    while (m < 1) { m += 12; y--; }
    while (m > 12) { m -= 12; y++; }
    H._calMonth = `${y}-${String(m).padStart(2, '0')}`;
    H._calDay = null;
    _loadCalendar();
}

function _psCalPickDay(dateStr) {
    if (H._calDay === dateStr) return;
    H._calDay = dateStr;
    _reloadView();
    _renderCalendarPanel();   // re-render from cache to show the selection ring
}

function _psCalClearDay() {
    H._calDay = null;
    _reloadView();
    _renderCalendarPanel();
}

async function _loadCalendar() {
    const host = document.getElementById('ps-cal-host');
    if (!host || !H._calendarView) return;
    host.innerHTML = '<div class="ps-loading"><span class="ps-spinner"></span><span>Loading calendar…</span></div>';
    const month = H._calMonth;
    const params = _viewParams({ month });
    params.delete('sort'); params.delete('day');
    try {
        const r = await apiFetch(`/api/gallery/calendar?${params.toString()}`);
        if (!r.ok || !_active() || month !== H._calMonth || !H._calendarView) return;
        const d = await r.json();
        H._calDays = d.days || [];
        _renderCalendarPanel();
    } catch (e) {
        host.innerHTML = `<div class="ps-empty"><span class="ps-empty-ic">${_svg('calendar')}</span><b>Could not load calendar</b><span>${_escHtml(e.message)}</span></div>`;
    }
}

function _calMonthLabel() {
    const [y, m] = H._calMonth.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

function _renderCalendarPanel() {
    const host = document.getElementById('ps-cal-host');
    if (!host || !H._calendarView) return;
    const byDate = {};
    for (const d of H._calDays) byDate[d.date] = d;
    const [y, m] = H._calMonth.split('-').map(Number);
    const firstDow = (new Date(y, m - 1, 1).getDay() + 6) % 7;   // Monday-first grid
    const daysInMonth = new Date(y, m, 0).getDate();
    let cells = '';
    for (let i = 0; i < firstDow; i++) cells += '<div class="ps-cal-empty"></div>';
    for (let dnum = 1; dnum <= daysInMonth; dnum++) {
        const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(dnum).padStart(2, '0')}`;
        const dd = byDate[dateStr];
        const has = !!(dd && dd.count > 0);
        const sel = H._calDay === dateStr;
        const s0 = has && dd.samples && dd.samples[0] ? dd.samples[0] : null;
        const bg = s0
            ? `<img class="ps-cal-bg" src="${_thumbUrl({ path: s0.path, name: s0.name, type: s0.type, private: s0.private }, 200)}" alt="" loading="lazy">`
            : '';
        cells += `<div class="ps-cal-day${has ? ' has' : ''}${sel ? ' sel' : ''}" data-testid="ps-cal-day-${dnum}" ${has ? `data-action="_psCalPickDay" data-args="[${_jsArg(dateStr)}]"` : ''} title="${dateStr}${dd ? ` — ${dd.count} item${dd.count === 1 ? '' : 's'}` : ''}">
            ${bg}
            <span class="ps-cal-num">${dnum}</span>
            ${dd ? `<span class="ps-cal-count" data-testid="ps-cal-count-${dnum}">${dd.count}</span>` : ''}
        </div>`;
    }
    host.innerHTML = `
        <div class="ps-cal-card" data-testid="ps-cal-panel">
            <div class="ps-cal-head">
                <span class="ps-cal-month" data-testid="ps-cal-label">${_calMonthLabel()}</span>
                <div class="ps-cal-nav">
                    <button class="ps-cal-navbtn" data-testid="ps-cal-prev" data-action="_psCalShift" data-args="[-1]" title="Previous month">${_svg('chevronLeft')}</button>
                    <button class="ps-cal-navbtn" data-testid="ps-cal-next" data-action="_psCalShift" data-args="[1]" title="Next month">${_svg('chevronRight')}</button>
                </div>
            </div>
            <div class="ps-cal-week">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => `<span>${w}</span>`).join('')}</div>
            <div class="ps-cal-grid">${cells}</div>
        </div>
        ${H._calDay ? `<div class="ps-cal-quickbar">
            <button class="ps-cal-qbtn" data-testid="ps-cal-day-prev" data-action="_psCalShiftDay" data-args="[-1]" title="Previous day">${_svg('chevronLeft')}</button>
            <button class="ps-cal-daychip" data-testid="ps-cal-daychip" data-action="_psCalClearDay" title="Show the whole month again">${_svg('calendar')}<span>${_escHtml(_fmtDate(Date.parse(H._calDay + 'T12:00:00') / 1000))}</span><span style="color:var(--ps-muted);">· that day only</span>${_svg('close')}</button>
            <button class="ps-cal-qbtn" data-testid="ps-cal-day-next" data-action="_psCalShiftDay" data-args="[1]" title="Next day">${_svg('chevronRight')}</button>
        </div>` : ''}`;
    const grid = document.getElementById('ps-grid');
    if (grid && !H._calDay) {
        grid.innerHTML = `<div class="ps-empty" data-testid="ps-cal-hint"><span class="ps-empty-ic">${_svg('calendar')}</span><b>Pick a day</b><span>Days with photos are highlighted on the calendar.</span></div>`;
    }
}

function _psCalShiftDay(delta) {
    if (!H._calDay) return;
    const d = new Date(H._calDay + 'T12:00:00');
    d.setDate(d.getDate() + delta);
    const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const newDate = `${mk}-${String(d.getDate()).padStart(2, '0')}`;
    if (mk !== H._calMonth) {
        H._calMonth = mk;
        H._calDay = null;
        _loadCalendar();
    } else {
        H._calDay = newDate;
        _reloadView();
        _renderCalendarPanel();
    }
}


    return { _psNavCalendar, _psCalShift, _psCalPickDay, _psCalClearDay,
             _psCalShiftDay, _loadCalendar };
}
