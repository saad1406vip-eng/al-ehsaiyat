// =====================================================================
//  الإدخال لعدة أشهر: رفع تقارير فيدا لأكثر من شهر دفعة واحدة
// =====================================================================

const batch = { aseer: [], lab: [] };

function monthSelectHTML(id, val) {
  return `<select id="${id}" style="padding:6px;">
    <option value="">—</option>
    ${MONTHS_AR.map((m, i) => `<option value="${i + 1}" ${val === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}
  </select>`;
}

async function batchAddFiles(scope, files) {
  for (const file of files) {
    const item = { name: file.name, data: null, kind: null, month: Vida.monthFromName(file.name), error: null };
    try {
      item.data = await Vida.readFile(file);
      item.kind = Vida.kindFromName(file.name) || item.data.kind;
    } catch (e) { item.error = e.message; }
    if (scope === 'lab' && item.kind === 'patients') item.error = item.error || 'تقرير مرضى';
    batch[scope].push(item);
  }
  renderBatchFiles(scope);
}

function batchRemove(scope, i) { batch[scope].splice(i, 1); renderBatchFiles(scope); }
function batchClear(scope) { batch[scope] = []; renderBatchFiles(scope); document.getElementById(scope + 'BatchReview').innerHTML = ''; }

function batchSync(scope) {
  batch[scope].forEach((it, i) => {
    const m = document.getElementById(`${scope}-bm-${i}`), k = document.getElementById(`${scope}-bk-${i}`);
    if (m) it.month = parseInt(m.value) || null;
    if (k) it.kind = k.value;
  });
}

function renderBatchFiles(scope) {
  const el = document.getElementById(scope + 'BatchFiles');
  if (!el) return;
  const list = batch[scope];
  if (!list.length) { el.innerHTML = ''; return; }
  const seen = {};
  list.forEach(it => { if (!it.error && it.month) { const k = it.kind + '-' + it.month; seen[k] = (seen[k] || 0) + 1; } });
  el.innerHTML = `
    <div style="overflow-x:auto;">
    <table class="input-table batch-table" style="margin-top:10px;">
      <thead><tr><th>الملف</th>${scope === 'aseer' ? '<th>النوع</th>' : ''}<th>الشهر</th><th>الإجمالي</th><th></th></tr></thead>
      <tbody>
        ${list.map((it, i) => {
          const dup = !it.error && it.month && seen[it.kind + '-' + it.month] > 1;
          const bad = it.error || !it.month || dup;
          return `<tr style="${bad ? 'background:#fdecec;' : ''}">
            <td style="font-size:13px;word-break:break-all;">${it.name}${it.error ? `<div style="color:#b91c1c;font-size:12px;">${it.error}</div>` : ''}${dup ? '<div style="color:#b91c1c;font-size:12px;">مكرر</div>' : ''}</td>
            ${scope === 'aseer' ? `<td><select id="${scope}-bk-${i}" onchange="batchSync('${scope}');renderBatchFiles('${scope}')" style="padding:6px;">
              <option value="tests" ${it.kind === 'tests' ? 'selected' : ''}>الفحوصات</option>
              <option value="patients" ${it.kind === 'patients' ? 'selected' : ''}>المرضى</option></select></td>` : ''}
            <td>${monthSelectHTML(`${scope}-bm-${i}`, it.month).replace('<select', `<select onchange="batchSync('${scope}');renderBatchFiles('${scope}')"`)}</td>
            <td>${it.data ? fmt(it.data.totals.total) : '—'}</td>
            <td><button class="btn-secondary" style="padding:6px 12px;font-size:12px;" onclick="batchRemove('${scope}',${i})">🗑️</button></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
    </div>`;
}

function batchValidItems(scope) {
  batchSync(scope);
  const out = {};
  for (const it of batch[scope]) {
    if (it.error || !it.month || !it.data) continue;
    out[it.month] = out[it.month] || {};
    if (out[it.month][it.kind]) return { error: `يوجد أكثر من ملف ${it.kind === 'tests' ? 'فحوصات' : 'مرضى'} لشهر ${MONTHS_AR[it.month - 1]}` };
    out[it.month][it.kind] = it.data;
  }
  return { months: out };
}

// ===== إحصائية خدمات المختبر (عسير) =====
async function aseerBatchReview() {
  const el = document.getElementById('aseerBatchReview');
  const tpl = getAseerTemplate();
  if (!tpl) { alert('⚠️ يرجى رفع ملف الإحصائية الرسمي'); return; }
  const { months, error } = batchValidItems('aseer');
  if (error) { alert('⚠️ ' + error); return; }
  const keys = Object.keys(months || {}).map(Number).sort((a, b) => a - b);
  if (!keys.length) { alert('⚠️ لا توجد ملفات صالحة'); return; }

  const book = await XlsxFill.open(tpl.buf.slice(0));
  const sh = await getAseerSheetName(book);
  window._aseerBatchPlan = [];
  for (const m of keys) {
    const t = months[m].tests, p = months[m].patients;
    const depts = t ? Vida.mapToRows(t, Aseer_DEPTS).rows.map(r => r.total) : null;
    const b = p ? beneficiariesFromPatients(p) : null;
    const existing = await aseerMonthValue(book, sh, m);
    window._aseerBatchPlan.push({ month: m, depts, ben: b ? b.d : null, existing });
  }

  el.innerHTML = `
    <div style="overflow-x:auto;">
    <table class="input-table" style="margin-top:12px;font-size:13px;">
      <thead><tr><th>الشهر</th><th>المستفيدون</th><th>سعودي</th><th>غير سعودي</th><th>ذكر</th><th>أنثى</th><th>إجمالي الفحوصات</th><th>البيانات الحالية</th><th>اعتماد</th></tr></thead>
      <tbody>
        ${window._aseerBatchPlan.map((r, i) => `
          <tr>
            <td><strong>${MONTHS_AR[r.month - 1]}</strong></td>
            <td>${r.ben ? fmt(r.ben.total) : '—'}</td>
            <td>${r.ben ? fmt(r.ben.saudi) : '—'}</td>
            <td>${r.ben ? fmt(r.ben.nsaudi) : '—'}</td>
            <td>${r.ben ? fmt(r.ben.male) : '—'}</td>
            <td>${r.ben ? fmt(r.ben.female) : '—'}</td>
            <td>${r.depts ? fmt(r.depts.reduce((a, b) => a + b, 0)) : '—'}</td>
            <td style="color:${r.existing ? '#b45309' : '#64748b'};">${r.existing ? fmt(r.existing) : '—'}</td>
            <td><input type="checkbox" id="aseer-bok-${i}" ${r.existing ? '' : 'checked'} style="width:20px;height:20px;"></td>
          </tr>`).join('')}
      </tbody>
    </table>
    </div>
    <div class="action-buttons">
      <button onclick="aseerBatchFill()" class="btn-primary">📥 حفظ وتنزيل الملف</button>
    </div>`;
}

async function aseerBatchFill() {
  const plan = (window._aseerBatchPlan || []).filter((r, i) => document.getElementById(`aseer-bok-${i}`)?.checked);
  if (!plan.length) { alert('⚠️ لم يتم اختيار أي شهر'); return; }
  const tpl = getAseerTemplate();
  try {
    const book = await XlsxFill.open(tpl.buf.slice(0));
    const sh = await getAseerSheetName(book);
    const year = parseInt(await book.get(sh, ASEER.yearCell)) || new Date().getFullYear();
    for (const r of plan) {
      const topCol = XlsxFill.numToCol(ASEER.topFirstCol + r.month - 1);
      if (r.ben) for (const k of Object.keys(ASEER.ben)) await book.set(sh, topCol + ASEER.ben[k], r.ben[k]);
      if (r.depts) {
        const deptCol = XlsxFill.numToCol(ASEER.deptFirstCol + r.month - 1);
        for (let i = 0; i < Aseer_DEPTS.length; i++) await book.set(sh, deptCol + Aseer_DEPTS[i].row, r.depts[i]);
      }
    }
    const blob = await book.toBlob();
    const last = Math.max(...plan.map(r => r.month));
    const filename = `إحصائية خدمات المختبر ${year} - ${MONTHS_AR[last - 1]}.xlsx`;
    downloadBlob(blob, filename);
    const newBuf = await blob.arrayBuffer();
    saveTemplate('aseer', filename, newBuf);
    window._aseerSession = { name: filename, buf: newBuf };
    await refreshAseerTemplateInfo();
    document.getElementById('aseerBatchReview').innerHTML = box(`✅ تم حفظ بيانات: ${plan.map(r => MONTHS_AR[r.month - 1]).join('، ')}`);
  } catch (e) { alert('❌ ' + e.message); }
}

// ===== إحصائية الفحوص المخبرية: ملف لكل شهر داخل ملف مضغوط =====
async function labBatchReview() {
  const el = document.getElementById('labBatchReview');
  const { months, error } = batchValidItems('lab');
  if (error) { alert('⚠️ ' + error); return; }
  const keys = Object.keys(months || {}).map(Number).filter(m => months[m].tests).sort((a, b) => a - b);
  if (!keys.length) { alert('⚠️ لا توجد ملفات صالحة'); return; }
  window._labBatchPlan = keys.map(m => {
    const rows = Vida.mapToRows(months[m].tests, Lab_DEPTS).rows.map((r, i) => ({ ...Lab_DEPTS[i], er: r.er, opd: r.opd, ip: r.ip }));
    const t = rows.reduce((o, r) => (o.er += r.er, o.opd += r.opd, o.ip += r.ip, o), { er: 0, opd: 0, ip: 0 });
    return { month: m, rows, t };
  });
  el.innerHTML = `
    <table class="input-table" style="margin-top:12px;font-size:13px;">
      <thead><tr><th>الشهر</th><th>ER</th><th>OPD</th><th>IP</th><th>الإجمالي</th></tr></thead>
      <tbody>${window._labBatchPlan.map(p => `<tr><td><strong>${MONTHS_AR[p.month - 1]}</strong></td><td>${fmt(p.t.er)}</td><td>${fmt(p.t.opd)}</td><td>${fmt(p.t.ip)}</td><td><strong>${fmt(p.t.er + p.t.opd + p.t.ip)}</strong></td></tr>`).join('')}</tbody>
    </table>
    <div class="action-buttons">
      <button onclick="labBatchFill()" class="btn-primary">📥 تنزيل الملفات</button>
    </div>`;
}

async function labBatchFill() {
  const tpl = loadTemplate('lab') || window._labSession;
  if (!tpl) { alert('⚠️ يرجى رفع النموذج'); return; }
  const year = parseInt(document.getElementById('labYear').value) || new Date().getFullYear();
  try {
    const zip = new JSZip();
    for (const p of window._labBatchPlan || []) {
      const blob = await buildLabFile(tpl, p.month, year, p.rows, null);
      zip.file(`${String(p.month).padStart(2, '0')} - إحصائية الفحوص المخبرية - ${MONTHS_AR[p.month - 1]} ${year}.xlsx`, await blob.arrayBuffer());
    }
    const out = await zip.generateAsync({ type: 'blob' });
    downloadBlob(out, `إحصائية الفحوص المخبرية ${year}.zip`);
    document.getElementById('labBatchReview').innerHTML = box(`✅ تم تنزيل ${(window._labBatchPlan || []).length} ملفات`);
  } catch (e) { alert('❌ ' + e.message); }
}

// ===== التبديل بين الإدخال الشهري ومتعدد الأشهر =====
function setEntryMode(scope, mode) {
  document.querySelectorAll(`[data-mode-scope="${scope}"]`).forEach(el => {
    el.style.display = el.dataset.mode === mode ? '' : 'none';
  });
  document.querySelectorAll(`[data-mode-btn="${scope}"]`).forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
}

document.addEventListener('DOMContentLoaded', () => {
  ['aseer', 'lab'].forEach(scope => {
    setEntryMode(scope, 'single');
    document.getElementById(scope + 'BatchInput')?.addEventListener('change', async e => {
      await batchAddFiles(scope, [...e.target.files]);
      e.target.value = '';
    });
  });
});
