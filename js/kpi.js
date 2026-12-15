// js/kpi.js — تاب المؤشرات
// كل الحسابات على الشهور المنتهية فقط (الشهر الجاري لسه ما خلصش) ومن بداية كل عقد.
// "مرفوع" = financeStatus === 'sent'. "في الميعاد" = وصل للمالية خلال مهلة (slaDays) من نهاية الشهر،
// وده محتاج سجل الحركة بتواريخه، فبيتحسب بس على المستخلصات اللي ليها سجل.
import { getStage, STAGES, esc, svg } from './ui.js';

const AR_M = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const DAY = 86400000;

function monthInfo(name) {
    const [m, y] = String(name).trim().split(/\s+/);
    const mi = AR_M.indexOf(m), yr = parseInt(y, 10);
    if (mi < 0 || !yr) return null;
    return { start: new Date(yr, mi, 1), end: new Date(yr, mi + 1, 1), year: yr, label: m };
}
function histOf(md) {
    return Object.values((md && md.history) || {}).filter(h => h && typeof h.at === 'number').sort((a, b) => a.at - b.at);
}
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const pct = (a, b) => b ? Math.round((a / b) * 100) : null;

export function availableYears(appData) {
    const ys = new Set();
    (appData.monthNames || []).forEach(n => { const i = monthInfo(n); if (i) ys.add(i.year); });
    return [...ys].sort((a, b) => b - a);
}

export function computeKpis(appData, { userRole, year, type, slaDays }) {
    const now = new Date();
    const curStart = new Date(now.getFullYear(), now.getMonth(), 1);
    let rows = Object.entries(appData.contracts || {}).map(([id, c]) => ({ ...c, id }));
    if (userRole === 'medical') rows = rows.filter(r => r.type === 'طبي');
    if (userRole === 'non_medical') rows = rows.filter(r => r.type === 'غير طبي');
    if (type && type !== 'all') rows = rows.filter(r => r.type === type);

    const months = (appData.monthNames || []).map((n, i) => ({ n, i, info: monthInfo(n) }))
        .filter(m => m.info && m.info.year == year && m.info.start < curStart)
        .sort((a, b) => a.info.start - b.info.start);

    const trend = months.map(m => ({ label: m.info.label, i: m.i, eligible: 0, sent: 0 }));
    const aging = [0, 0, 0, 0]; // 0-30, 31-60, 61-90, +90 يوم من نهاية الشهر
    const stageDur = { at_site: [], at_maintenance: [], received: [] };
    const contractors = {}, reviewers = {}, byType = {};
    const returns = [];
    const per = [];

    rows.forEach(r => {
        const start = new Date(r.startDate); start.setDate(1); start.setHours(0, 0, 0, 0);
        if (isNaN(start)) return;
        const s = { id: r.id, name: r.contractName || r.hospital || '-', type: r.type || '-', contractorId: r.contractorId,
                    eligible: 0, sent: 0, returned: 0, days: [], onTime: 0, timed: 0 };
        months.forEach((m, k) => {
            if (m.info.start < start) return;
            const md = (r.months || [])[m.i] || { financeStatus: 'late' };
            s.eligible++; trend[k].eligible++;
            if (md.financeStatus === 'sent') { s.sent++; trend[k].sent++; }
            else {
                const age = Math.floor((now - m.info.end) / DAY);
                aging[age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3]++;
            }
            const h = histOf(md);
            const fin = h.find(x => x.to === 'at_finance');
            if (fin) {
                const d = Math.max(0, Math.round((fin.at - m.info.end) / DAY));
                s.days.push(d); s.timed++; if (d <= slaDays) s.onTime++;
            }
            h.forEach((x, j) => { const nx = h[j + 1]; if (nx && stageDur[x.to]) stageDur[x.to].push((nx.at - x.at) / DAY); });
            const ret = h.filter(x => x.to === 'returned');
            if (ret.length) {
                s.returned += ret.length;
                ret.forEach(x => returns.push({ name: s.name, month: m.n, at: x.at, note: x.note || md.returnNotes || '' }));
            } else if (getStage(md) === 'returned') {
                s.returned++; returns.push({ name: s.name, month: m.n, at: md.updatedAt || 0, note: md.returnNotes || '' });
            }
            if (md.reviewerName) {
                const rv = reviewers[md.reviewerName] || (reviewers[md.reviewerName] = { name: md.reviewerName, count: 0, durs: [] });
                rv.count++;
                h.forEach((x, j) => { const nx = h[j + 1]; if (x.to === 'at_maintenance' && nx) rv.durs.push((nx.at - x.at) / DAY); });
            }
        });
        if (!s.eligible) return;
        s.rate = pct(s.sent, s.eligible);
        s.avgDays = avg(s.days);
        per.push(s);

        const cName = appData.contractors?.[r.contractorId]?.name || 'غير معروف';
        const c = contractors[cName] || (contractors[cName] = { name: cName, contracts: 0, eligible: 0, sent: 0, onTime: 0, timed: 0, returned: 0 });
        c.contracts++; c.eligible += s.eligible; c.sent += s.sent; c.onTime += s.onTime; c.timed += s.timed; c.returned += s.returned;

        const t = byType[s.type] || (byType[s.type] = { type: s.type, eligible: 0, sent: 0, onTime: 0, timed: 0 });
        t.eligible += s.eligible; t.sent += s.sent; t.onTime += s.onTime; t.timed += s.timed;
    });

    const tot = per.reduce((a, s) => ({ eligible: a.eligible + s.eligible, sent: a.sent + s.sent, onTime: a.onTime + s.onTime,
                                        timed: a.timed + s.timed, returned: a.returned + s.returned, days: a.days.concat(s.days) }),
                           { eligible: 0, sent: 0, onTime: 0, timed: 0, returned: 0, days: [] });

    const ranked = per.slice().sort((a, b) => (b.rate - a.rate) || ((b.timed ? b.onTime / b.timed : -1) - (a.timed ? a.onTime / a.timed : -1)) || a.name.localeCompare(b.name, 'ar'));

    return {
        year, slaDays, monthsCount: months.length, contracts: per.length,
        compliance: pct(tot.sent, tot.eligible), sent: tot.sent, eligible: tot.eligible,
        onTimeRate: pct(tot.onTime, tot.timed), onTime: tot.onTime, timed: tot.timed,
        avgDays: avg(tot.days), returned: tot.returned, late: tot.eligible - tot.sent,
        ranked, trend: trend.map(t => ({ ...t, rate: pct(t.sent, t.eligible) })), aging,
        stageDur: Object.fromEntries(Object.entries(stageDur).map(([k, v]) => [k, { avg: avg(v), n: v.length }])),
        contractors: Object.values(contractors).map(c => ({ ...c, rate: pct(c.sent, c.eligible), onTimeRate: pct(c.onTime, c.timed) }))
            .sort((a, b) => (b.rate - a.rate) || a.name.localeCompare(b.name, 'ar')),
        reviewers: Object.values(reviewers).map(r => ({ ...r, avgDays: avg(r.durs) })).sort((a, b) => b.count - a.count),
        byType: Object.values(byType).map(t => ({ ...t, rate: pct(t.sent, t.eligible), onTimeRate: pct(t.onTime, t.timed) })),
        returns: returns.sort((a, b) => (b.at || 0) - (a.at || 0))
    };
}

// ---------- العرض ----------
const tone = v => v === null ? 'k-none' : v >= 80 ? 'k-good' : v >= 50 ? 'k-mid' : 'k-bad';
const fmtPct = v => v === null ? '—' : v + '%';
const fmtDays = v => v === null ? '—' : (Math.round(v * 10) / 10) + ' يوم';
const bar = v => `<div class="k-bar"><i class="${tone(v)}" style="width:${v || 0}%"></i></div>`;

function rankTable(list, startRank) {
    if (!list.length) return '<div class="k-empty">لا توجد بيانات</div>';
    return `<table class="k-table"><thead><tr><th>#</th><th>العقد / الموقع</th><th>الالتزام</th><th>في الميعاد</th><th>متوسط الرفع</th></tr></thead><tbody>` +
        list.map((s, i) => `<tr><td class="k-rank">${startRank(i)}</td>
            <td class="k-name" title="${esc(s.name)}">${esc(s.name)}<small>${esc(s.type)}</small></td>
            <td class="k-num"><b class="${tone(s.rate)}-t">${fmtPct(s.rate)}</b>${bar(s.rate)}<small>${s.sent} من ${s.eligible}</small></td>
            <td class="k-num">${s.timed ? `${fmtPct(pct(s.onTime, s.timed))}<small>${s.onTime} من ${s.timed}</small>` : '<small>لا يوجد سجل</small>'}</td>
            <td class="k-num">${fmtDays(s.avgDays)}</td></tr>`).join('') + '</tbody></table>';
}

export function renderKpis(container, k) {
    if (!k.contracts) { container.innerHTML = '<div class="k-empty k-panel">لا توجد شهور منتهية أو عقود في هذه السنة</div>'; return; }
    const n = k.ranked.length;
    const half = n > 10 ? Math.min(10, Math.ceil(n / 2)) : n;
    const best = k.ranked.slice(0, half);
    const worst = n > 10 ? k.ranked.slice(n - Math.min(10, n - half)).reverse() : [];
    const maxAging = Math.max(1, ...k.aging);
    const agingLabels = ['حتى 30 يوم', '31 – 60 يوم', '61 – 90 يوم', 'أكثر من 90 يوم'];
    const agingCls = ['k-a1', 'k-a2', 'k-a3', 'k-a4'];
    const durLabels = { at_site: 'عند الموقع', at_maintenance: 'تحت المراجعة', received: 'من الاستلام للمالية' };

    container.innerHTML = `
    <div class="k-summary">
        <div class="k-tile"><span class="k-big ${tone(k.compliance)}-t">${fmtPct(k.compliance)}</span><span class="k-lbl">نسبة الالتزام</span><small>${k.sent} مرفوع من ${k.eligible} شهر مستحق</small></div>
        <div class="k-tile"><span class="k-big ${tone(k.onTimeRate)}-t">${fmtPct(k.onTimeRate)}</span><span class="k-lbl">رُفع في الميعاد (${k.slaDays} يوم)</span><small>${k.timed ? `${k.onTime} من ${k.timed} مستخلص له سجل` : 'لا يوجد سجل حركة بعد'}</small></div>
        <div class="k-tile"><span class="k-big">${fmtDays(k.avgDays)}</span><span class="k-lbl">متوسط زمن الرفع</span><small>من نهاية الشهر حتى المالية</small></div>
        <div class="k-tile"><span class="k-big k-bad-t">${k.aging[3]}</span><span class="k-lbl">متأخر أكثر من 90 يوم</span><small>من إجمالي ${k.late} شهر متأخر</small></div>
        <div class="k-tile"><span class="k-big">${k.returned}</span><span class="k-lbl">مرات الإرجاع</span><small>في ${k.contracts} عقد</small></div>
    </div>

    <div class="k-grid">
        <div class="k-panel"><h3>${worst.length ? 'الأعلى التزامًا' : 'ترتيب العقود بالالتزام'}</h3>${rankTable(best, i => i + 1)}</div>
        ${worst.length ? `<div class="k-panel"><h3>الأقل التزامًا</h3>${rankTable(worst, i => n - i)}</div>` : ''}
    </div>

    <div class="k-grid">
        <div class="k-panel"><h3>نسبة الالتزام شهريًا</h3>
            <div class="k-trend">${k.trend.map(t => `<div class="k-col" title="${t.label}: ${t.sent} من ${t.eligible}">
                <span class="k-col-v">${fmtPct(t.rate)}</span><div class="k-col-bar"><i class="${tone(t.rate)}" style="height:${t.rate || 0}%"></i></div><span class="k-col-l">${t.label}</span></div>`).join('')}</div></div>
        <div class="k-panel"><h3>عمر المتأخرات</h3><p class="k-hint">الشهور اللي لسه ما اترفعتش للمالية، حسب مرور الوقت من نهاية الشهر</p>
            ${k.aging.map((v, i) => `<div class="k-hrow"><span>${agingLabels[i]}</span><div class="k-hbar"><i class="${agingCls[i]}" style="width:${(v / maxAging) * 100}%"></i></div><b>${v}</b></div>`).join('')}</div>
    </div>

    <div class="k-grid">
        <div class="k-panel"><h3>متوسط الوقت في كل مرحلة</h3><p class="k-hint">بيوضح المستخلصات بتقف فين أكتر</p>
            <div class="k-stages">${Object.entries(k.stageDur).map(([key, v]) => `<div class="k-stage">
                <span class="pill st-${key}">${svg(STAGES[key].icon)}</span>
                <b>${fmtDays(v.avg)}</b><span>${durLabels[key]}</span><small>${v.n ? `على ${v.n} مستخلص` : 'لا يوجد سجل'}</small></div>`).join('')}</div></div>
        <div class="k-panel"><h3>طبي مقابل غير طبي</h3>
            ${k.byType.map(t => `<div class="k-hrow"><span>${esc(t.type)}</span><div class="k-hbar"><i class="${tone(t.rate)}" style="width:${t.rate || 0}%"></i></div><b>${fmtPct(t.rate)}</b></div>
                <div class="k-sub">في الميعاد: ${fmtPct(t.onTimeRate)} · ${t.sent} من ${t.eligible}</div>`).join('')}</div>
    </div>

    <div class="k-grid">
        <div class="k-panel"><h3>أداء المقاولين</h3>
            <table class="k-table"><thead><tr><th>المقاول</th><th>العقود</th><th>الالتزام</th><th>في الميعاد</th><th>مرات الإرجاع</th></tr></thead><tbody>
            ${k.contractors.map(c => `<tr><td class="k-name">${esc(c.name)}</td><td class="k-num">${c.contracts}</td>
                <td class="k-num"><b class="${tone(c.rate)}-t">${fmtPct(c.rate)}</b>${bar(c.rate)}</td><td class="k-num">${fmtPct(c.onTimeRate)}</td><td class="k-num">${c.returned}</td></tr>`).join('')}
            </tbody></table></div>
        <div class="k-panel"><h3>عبء المراجعين</h3>
            ${k.reviewers.length ? `<table class="k-table"><thead><tr><th>المراجع</th><th>المستخلصات</th><th>متوسط زمن المراجعة</th></tr></thead><tbody>
            ${k.reviewers.map(r => `<tr><td class="k-name">${esc(r.name)}</td><td class="k-num">${r.count}</td><td class="k-num">${fmtDays(r.avgDays)}</td></tr>`).join('')}
            </tbody></table>` : '<div class="k-empty">لا يوجد مراجعين مسجلين</div>'}</div>
    </div>

    <div class="k-panel"><h3>آخر حالات الإرجاع</h3>
        ${k.returns.length ? `<table class="k-table"><thead><tr><th>العقد</th><th>الشهر</th><th>السبب</th></tr></thead><tbody>
        ${k.returns.slice(0, 8).map(x => `<tr><td class="k-name">${esc(x.name)}</td><td>${esc(x.month)}</td><td class="k-note">${esc(x.note) || '—'}</td></tr>`).join('')}
        </tbody></table>` : '<div class="k-empty">لا توجد حالات إرجاع في هذه السنة</div>'}</div>

    <p class="k-foot">المؤشرات محسوبة على ${k.monthsCount} شهر منتهي في ${k.year} (الشهر الجاري غير محسوب).
    مؤشرات "في الميعاد" و"متوسط الرفع" و"الوقت في كل مرحلة" بتعتمد على سجل الحركة، فبتشمل المستخلصات اللي اتحدّثت بعد إضافة السجل بس.</p>`;
}
