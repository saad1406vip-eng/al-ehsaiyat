// =====================================================================
//  الإحصائيات: عسير (سنوي تراكمي) + الفحوص المخبرية (شهري) + بنك الدم
//  التعبئة تتم داخل الملف الأصلي نفسه عبر xlsx-fill.js فلا يتغير التصميم
// =====================================================================

const MONTHS_AR = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

// الشهر الافتراضي: الشهر الحالي إذا كنا في آخره (من يوم 20)، وإلا الشهر السابق
function defaultPeriod() {
  const d = new Date();
  let m = d.getMonth() + 1, y = d.getFullYear();
  if (d.getDate() < 20) { m--; if (m === 0) { m = 12; y--; } }
  return { m, y };
}

// ===== حفظ الملفات الأصلية في الجهاز (حتى لا ترفعها كل شهر) =====
function bufToB64(buf) {
  const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBuf(b64) {
  const s = atob(b64), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}
function saveTemplate(key, name, buf) {
  try {
    localStorage.setItem('tpl_' + key, JSON.stringify({ name, date: new Date().toISOString(), data: bufToB64(buf) }));
    return true;
  } catch (e) { return false; }
}
function loadTemplate(key) {
  try {
    const t = JSON.parse(localStorage.getItem('tpl_' + key) || 'null');
    return t ? { ...t, buf: b64ToBuf(t.data) } : null;
  } catch (e) { return null; }
}
function templateStatusHTML(key, label) {
  const t = loadTemplate(key);
  if (!t) return `<p style="color:#b45309;">لم يتم رفع ${label}</p>`;
  const d = new Date(t.date);
  return `<p style="color:green;">✅ ${label}: <strong>${t.name}</strong> <span style="color:#64748b;">— آخر تحديث ${d.toLocaleDateString('en-GB')}</span></p>`;
}

function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
}

const num = id => parseInt(document.getElementById(id)?.value || 0) || 0;
const fmt = n => (n || 0).toLocaleString('en-US');
function box(html, ok = true) {
  return `<div style="margin-top:10px;padding:12px;background:${ok ? '#e6f7e6' : '#fdecec'};border-radius:8px;">${html}</div>`;
}

// ===== بيانات فيدا المشتركة بين التبويبات =====
window.vidaTests = null;     // تقرير الفحوصات
window.vidaPatients = null;  // تقرير المرضى

async function handleVidaUpload(file, kind) {
  const targets = kind === 'tests' ? ['vidaTestsAseerResult', 'vidaTestsLabResult'] : ['vidaPatientsAseerResult'];
  try {
    const data = await Vida.readFile(file);
    if (kind === 'tests') window.vidaTests = data; else window.vidaPatients = data;

    let warn = '';
    if (window.vidaTests && window.vidaPatients && window.vidaPatients.totals.total > window.vidaTests.totals.total)
      warn = '<p style="color:#b45309;">⚠️ تقرير المرضى أكبر من تقرير الفحوصات، يرجى التحقق من الملفات</p>';
    const mism = Object.entries(data.divisions).filter(([, d]) => d.mismatch != null).map(([k]) => k);
    if (mism.length) warn += `<p style="color:#b45309;">⚠️ عدم تطابق الإجمالي في: ${mism.join('، ')}</p>`;

    const html = box(`<p style="color:green;">✅ ${file.name}</p>
      <p>عدد الأقسام: ${Object.keys(data.divisions).length} — الإجمالي: <strong>${fmt(data.totals.total)}</strong></p>${warn}`);
    targets.forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = html; });

    if (kind === 'tests') { fillAseerDeptsFromVida(); fillLabFromVida(); }
    else fillAseerBeneficiariesFromVida();
  } catch (err) {
    targets.forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = box('❌ ' + err.message, false); });
  }
}

// =====================================================================
//  إحصائية عسير — ملف سنوي تراكمي، عمود لكل شهر
// =====================================================================
const ASEER = {
  sheet: 'التجمع الصحي',
  yearCell: 'B3',
  topFirstCol: 3,   // C = يناير في الجزء العلوي (المستفيدين)
  deptFirstCol: 2,  // B = يناير في جدول الأقسام
  ben: { total: 6, saudi: 8, nsaudi: 9, male: 11, female: 12 }
};

const Aseer_DEPTS = [
  { ar: 'المناعة', en: 'Immunology', row: 15, vida: ['Immunology'] },
  { ar: 'فيروسات', en: 'Virology', row: 16, vida: ['Virology'] },
  { ar: 'الفيروسات بنك الدم', en: 'Virology in Blood Bank', row: 17, vida: [] },
  { ar: 'الطفيليات', en: 'Parasitology', row: 18, vida: ['Parasitology'] },
  { ar: 'البول', en: 'Urine', row: 19, vida: ['Urine', 'Urinalysis'] },
  { ar: 'البكتيريا', en: 'Bacteriology', row: 20, vida: ['Microbiology', 'Bacteriology'] },
  { ar: 'الهرمونات', en: 'Hormones', row: 21, vida: ['Hormones'] },
  { ar: 'الكيمياء الحيوية', en: 'Biochemistry', row: 22, vida: ['Biochemistry'] },
  { ar: 'السموم', en: 'Toxicology (TDM)', row: 23, vida: ['Toxicology', 'TDM'] },
  { ar: 'المصليات', en: 'Serology', row: 24, vida: ['Serology'] },
  { ar: 'الوراثة', en: 'Genetics', row: 25, vida: ['Genetics'] },
  { ar: 'التشريح النسيجي', en: 'Histology', row: 26, vida: ['Histopathology', 'Histology'] },
  { ar: 'أمراض الدم', en: 'Hematology', row: 27, vida: ['Hematology'] },
  { ar: 'الجزيئات الحيوية', en: 'Molecular Biology', row: 28, vida: ['Molecular Biology', 'Molecular'] },
  { ar: 'الدرن', en: 'T.B', row: 29, vida: ['TB', 'T.B'] },
  { ar: 'علم الخلايا', en: 'Cytology', row: 30, vida: ['Cytology'] },
  { ar: 'التدفق الخلوي', en: 'Flowcytometry', row: 31, vida: ['Flowcytometry'] },
  { ar: 'الوراثة الخلوية', en: 'Cytogenetics', row: 32, vida: ['Cytogenetics'] },
  { ar: 'أخرى', en: 'Others', row: 33, vida: [], others: true }
];

let aseerPrev = {}; // قيم الشهر السابق من الملف الأصلي للمقارنة

function renderAseerDepts() {
  const tbody = document.getElementById('aseerDeptsBody');
  if (!tbody) return;
  tbody.innerHTML = Aseer_DEPTS.map((d, i) => `
    <tr>
      <td>${i + 1}. ${d.ar} <small style="color:#64748b;">(${d.en})</small><div id="aseer-src-${i}" style="font-size:11px;color:#64748b;"></div></td>
      <td><input type="number" id="aseer-dept-${i}" value="0" oninput="updateAseerTotal()"></td>
      <td id="aseer-prev-${i}" style="color:#64748b;">—</td>
    </tr>`).join('') + `
    <tr style="background:#f0f4f8;font-weight:bold;">
      <td>المجموع</td><td><span id="aseer-dept-total">0</span></td><td id="aseer-prev-total" style="color:#64748b;">—</td>
    </tr>`;
}

function updateAseerTotal() {
  let total = 0;
  Aseer_DEPTS.forEach((d, i) => { total += num(`aseer-dept-${i}`); });
  const el = document.getElementById('aseer-dept-total');
  if (el) el.textContent = fmt(total);
  checkAseerBeneficiaries();
}

function fillAseerDeptsFromVida() {
  if (!window.vidaTests) return;
  const { rows } = Vida.mapToRows(window.vidaTests, Aseer_DEPTS);
  rows.forEach((r, i) => {
    const el = document.getElementById(`aseer-dept-${i}`);
    if (el) el.value = r.total;
    const src = document.getElementById(`aseer-src-${i}`);
    if (src) src.textContent = r.from.join(' + ');
  });
  updateAseerTotal();
}

function fillAseerBeneficiariesFromVida() {
  const p = window.vidaPatients;
  if (!p) return;
  const { name, d } = beneficiariesFromPatients(p) || {};
  if (!d) return;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  set('aseer-ben-total', d.total); set('aseer-ben-saudi', d.saudi); set('aseer-ben-nsaudi', d.nsaudi);
  set('aseer-ben-male', d.male); set('aseer-ben-female', d.female);
  const note = document.getElementById('aseer-ben-note');
  if (note) note.textContent = 'المصدر: ' + name;
  checkAseerBeneficiaries();
}

function checkAseerBeneficiaries() {
  const el = document.getElementById('aseer-ben-check');
  if (!el) return;
  const t = num('aseer-ben-total'), s = num('aseer-ben-saudi'), ns = num('aseer-ben-nsaudi'), m = num('aseer-ben-male'), f = num('aseer-ben-female');
  const msgs = [];
  if (s + ns !== t) msgs.push(`سعودي + غير سعودي = ${fmt(s + ns)}`);
  if (m + f !== t) msgs.push(`ذكر + أنثى = ${fmt(m + f)}`);
  el.innerHTML = msgs.length ? `<p style="color:#b45309;">⚠️ ${msgs.join(' — ')} (الإجمالي ${fmt(t)})</p>` : '';
}

// المستفيدون: أكبر قسم في تقرير المرضى (المريض يتكرر بين الأقسام في تقرير فيدا)
function beneficiariesFromPatients(p) {
  const top = Object.entries(p.divisions).sort((a, b) => b[1].total - a[1].total)[0];
  return top ? { name: top[0], d: top[1] } : null;
}

async function aseerMonthValue(book, sh, month) {
  const v = await book.get(sh, XlsxFill.numToCol(ASEER.topFirstCol + month - 1) + ASEER.ben.total);
  const w = await book.get(sh, XlsxFill.numToCol(ASEER.deptFirstCol + month - 1) + 34);
  return (typeof v === 'number' && v) || (typeof w === 'number' && w) || 0;
}

async function writeAseerMonth(book, sh, month, ben, deptValues) {
  const topCol = XlsxFill.numToCol(ASEER.topFirstCol + month - 1);
  const deptCol = XlsxFill.numToCol(ASEER.deptFirstCol + month - 1);
  if (ben && ben.total) {
    for (const k of Object.keys(ASEER.ben)) await book.set(sh, topCol + ASEER.ben[k], ben[k]);
  }
  for (let i = 0; i < Aseer_DEPTS.length; i++) await book.set(sh, deptCol + Aseer_DEPTS[i].row, deptValues[i] || 0);
}

async function getAseerSheetName(book) {
  const names = book.sheetNames();
  return names.includes(ASEER.sheet) ? ASEER.sheet : names[0];
}

async function refreshAseerTemplateInfo() {
  const st = document.getElementById('aseerTplStatus');
  if (st) st.innerHTML = templateStatusHTML('aseer', 'الملف');
  const t = getAseerTemplate();
  aseerPrev = {};
  if (!t) return;
  try {
    const book = await XlsxFill.open(t.buf);
    const sh = await getAseerSheetName(book);
    const year = await book.get(sh, ASEER.yearCell);
    if (year && document.getElementById('aseerYear')) document.getElementById('aseerYear').value = parseInt(year) || document.getElementById('aseerYear').value;
    // آخر شهر معبأ في الملف
    let lastFilled = 0;
    for (let m = 1; m <= 12; m++) {
      const v = await book.get(sh, XlsxFill.numToCol(ASEER.topFirstCol + m - 1) + ASEER.ben.total);
      if (v !== null && v !== '' && v !== 0) lastFilled = m;
    }
    const info = document.getElementById('aseerTplInfo');
    if (info) info.innerHTML = lastFilled ? `آخر شهر مُدخل: <strong>${MONTHS_AR[lastFilled - 1]}</strong>` : '';
    aseerPrev = { book, sh, lastFilled };
    await showAseerPrevMonth();
  } catch (e) {
    if (st) st.innerHTML += box('❌ تعذر قراءة الملف المحفوظ: ' + e.message, false);
  }
}

// عرض قيم الشهر السابق للمقارنة
async function showAseerPrevMonth() {
  if (!aseerPrev.book) return;
  const month = parseInt(document.getElementById('aseerMonth').value);
  const prevM = month - 1;
  const hdr = document.getElementById('aseer-prev-hdr');
  if (hdr) hdr.textContent = prevM >= 1 ? MONTHS_AR[prevM - 1] : 'الشهر السابق';
  let tot = 0;
  for (let i = 0; i < Aseer_DEPTS.length; i++) {
    const cell = document.getElementById(`aseer-prev-${i}`);
    if (!cell) continue;
    if (prevM < 1) { cell.textContent = '—'; continue; }
    const v = await aseerPrev.book.get(aseerPrev.sh, XlsxFill.numToCol(ASEER.deptFirstCol + prevM - 1) + Aseer_DEPTS[i].row);
    cell.textContent = typeof v === 'number' ? fmt(v) : '—';
    if (typeof v === 'number') tot += v;
  }
  const t = document.getElementById('aseer-prev-total');
  if (t) t.textContent = prevM >= 1 ? fmt(tot) : '—';
}

async function onAseerTemplateUpload(file) {
  const buf = await file.arrayBuffer();
  try {
    const book = await XlsxFill.open(buf);
    const sh = await getAseerSheetName(book);
    const a14 = String(await book.get(sh, 'A14') || ''), c5 = String(await book.get(sh, 'C5') || ''), b14 = String(await book.get(sh, 'B14') || '');
    if (!/اقسام|أقسام/.test(a14) || !/jan/i.test(c5) || !/jan/i.test(b14))
      throw new Error('الملف المرفوع لا يطابق نموذج إحصائية خدمات المختبر');
    if (!saveTemplate('aseer', file.name, buf)) alert('⚠️ تعذر حفظ الملف');
    window._aseerSession = { name: file.name, buf };
    await refreshAseerTemplateInfo();
  } catch (e) {
    document.getElementById('aseerTplStatus').innerHTML = box('❌ ' + e.message, false);
  }
}

function getAseerTemplate() {
  return loadTemplate('aseer') || window._aseerSession || null;
}

function collectAseer() {
  const month = parseInt(document.getElementById('aseerMonth').value);
  const year = parseInt(document.getElementById('aseerYear').value);
  const depts = Aseer_DEPTS.map((d, i) => ({ ...d, value: num(`aseer-dept-${i}`) }));
  const ben = {
    total: num('aseer-ben-total'), saudi: num('aseer-ben-saudi'), nsaudi: num('aseer-ben-nsaudi'),
    male: num('aseer-ben-male'), female: num('aseer-ben-female')
  };
  return { month, year, monthName: MONTHS_AR[month - 1], depts, ben, total: depts.reduce((s, d) => s + d.value, 0) };
}

async function fillAseerExcel() {
  const tpl = getAseerTemplate();
  if (!tpl) { alert('⚠️ يرجى رفع ملف الإحصائية الرسمي'); return; }
  const d = collectAseer();
  if (!d.total) { alert('⚠️ لا توجد بيانات للأقسام'); return; }
  if (!d.ben.total && !confirm('عدد المستفيدين غير مُدخل. متابعة؟')) return;

  try {
    const book = await XlsxFill.open(tpl.buf.slice ? tpl.buf.slice(0) : tpl.buf);
    const sh = await getAseerSheetName(book);
    const fileYear = parseInt(await book.get(sh, ASEER.yearCell));
    if (fileYear && fileYear !== d.year && !confirm(`سنة الملف ${fileYear} والسنة المختارة ${d.year}. متابعة؟`)) return;

    const existing = await aseerMonthValue(book, sh, d.month);
    if (existing && !confirm(`شهر ${d.monthName} يحتوي بيانات سابقة (${fmt(existing)}). استبدال؟`)) return;

    await writeAseerMonth(book, sh, d.month, d.ben, d.depts.map(x => x.value));

    const blob = await book.toBlob();
    const filename = `إحصائية خدمات المختبر ${d.year} - ${d.monthName}.xlsx`;
    downloadBlob(blob, filename);

    // حفظ النسخة المعبأة لتكون أساس الشهر القادم (الملف تراكمي)
    const newBuf = await blob.arrayBuffer();
    saveTemplate('aseer', filename, newBuf);
    window._aseerSession = { name: filename, buf: newBuf };
    await refreshAseerTemplateInfo();
    document.getElementById('aseer-result').innerHTML = box(`✅ تم حفظ بيانات شهر <strong>${d.monthName}</strong> وتنزيل الملف`);
  } catch (e) {
    alert('❌ ' + e.message);
  }
}

function generateAseerModel() {
  const d = collectAseer();
  const headOfDept = STAFF.find(s => s.role === 'رئيس قسم المختبر') || STAFF[0];
  document.getElementById('aseer-result').innerHTML = `
    <div class="meeting-paper" id="aseer-result-paper">
      <h2 class="meeting-title">إحصائية خدمات المختبر - ${d.monthName} ${d.year}</h2>
      <table class="meeting-info-table">
        <tr><td class="label">عدد المستفيدين (المرضى)</td><td>${fmt(d.ben.total)}</td></tr>
        <tr><td class="label">سعودي</td><td>${fmt(d.ben.saudi)}</td></tr>
        <tr><td class="label">غير سعودي</td><td>${fmt(d.ben.nsaudi)}</td></tr>
        <tr><td class="label">ذكر</td><td>${fmt(d.ben.male)}</td></tr>
        <tr><td class="label">أنثى</td><td>${fmt(d.ben.female)}</td></tr>
      </table>
      <h3 class="meeting-section-title">أقسام المختبر (عدد الفحوصات)</h3>
      <table class="meeting-info-table" style="font-size:11px;">
        <thead><tr><th>القسم</th><th>Department</th><th>العدد</th></tr></thead>
        <tbody>
          ${d.depts.map(x => `<tr><td>${x.ar}</td><td>${x.en}</td><td>${fmt(x.value)}</td></tr>`).join('')}
          <tr style="background:#f0f4f8;font-weight:bold;"><td colspan="2">المجموع</td><td>${fmt(d.total)}</td></tr>
        </tbody>
      </table>
      <div class="head-signature">
        <p><strong>رئيس قسم المختبر:</strong></p><p>${headOfDept.name}</p>
        <p style="margin-top:20px;">التوقيع: _______________________</p>
      </div>
    </div>`;
}

// =====================================================================
//  إحصائية الفحوص المخبرية (المستشفى) — ملف شهري
// =====================================================================
const LAB = { sheet: 'الإحصائية الشهرية', monthCell: 'J1', yearCell: 'J2', cols: { er: 'D', opd: 'E', ip: 'F' } };

const Lab_DEPTS = [
  { ar: 'المناعة', en: 'Immunology', row: 5, vida: ['Immunology'] },
  { ar: 'عدد الفحوصات الفيروسية للمرضى', en: 'Patient Virology Tests', row: 6, vida: ['Virology'] },
  { ar: 'عدد الفحوصات الفيروسية بنك الدم', en: 'T.T.D. Tests', row: 7, vida: [] },
  { ar: 'الطفيليات', en: 'Parasitology', row: 8, vida: ['Parasitology'] },
  { ar: 'تحليل البول', en: 'Urine Analysis', row: 9, vida: ['Urine', 'Urinalysis'] },
  { ar: 'البكتيريا', en: 'Bacteriology', row: 10, vida: ['Microbiology', 'Bacteriology'] },
  { ar: 'الهرمونات', en: 'Hormones', row: 11, vida: ['Hormones'] },
  { ar: 'الكيمياء الحيوية', en: 'Biochemistry', row: 12, vida: ['Biochemistry'] },
  { ar: 'السموم الإكلينيكية', en: 'Clinical Toxicology', row: 13, vida: ['Toxicology', 'TDM'] },
  { ar: 'التفاعلات المصلية', en: 'Serology', row: 14, vida: ['Serology'] },
  { ar: 'الوراثة', en: 'Genetics', row: 15, vida: ['Genetics'] },
  { ar: 'تشريح الخلايا والأنسجة المريضة', en: 'Cyto&histopathology', row: 16, vida: ['Histopathology', 'Cytology'] },
  { ar: 'أمراض الدم', en: 'Hematology', row: 17, vida: ['Hematology'] },
  { ar: 'الجزيئات الحيوية', en: 'Molecular Biology', row: 18, vida: ['Molecular Biology', 'Molecular'] },
  { ar: 'الدرن', en: 'T.B', row: 19, vida: ['TB', 'T.B'] },
  { ar: 'إحصائيات فحوصات خدمات نقل الدم', en: 'Blood Bank Service Tests', row: 20, vida: ['Blood Banking'] },
  { ar: 'أخرى', en: 'Others', row: 21, vida: [], others: true }
];

const LAB_VIRAL = [
  { label: 'MERS (كورونا الجديد)', row: 26 },
  { label: 'H1N1 (أنفلونزا الخنازير)', row: 27 },
  { label: 'أخرى (أ)', row: 28 },
  { label: 'أخرى (ب)', row: 29 }
];

function renderLabDepts() {
  const tbody = document.getElementById('labDeptsBody');
  if (!tbody) return;
  tbody.innerHTML = Lab_DEPTS.map((d, i) => `
    <tr>
      <td>${i + 1}. ${d.ar}<div id="lab-src-${i}" style="font-size:11px;color:#64748b;"></div></td>
      <td><input type="number" id="lab-er-${i}" value="0" oninput="updateLabTotal()"></td>
      <td><input type="number" id="lab-opd-${i}" value="0" oninput="updateLabTotal()"></td>
      <td><input type="number" id="lab-ip-${i}" value="0" oninput="updateLabTotal()"></td>
      <td><strong id="lab-tot-${i}">0</strong></td>
    </tr>`).join('') + `
    <tr style="background:#f0f4f8;font-weight:bold;">
      <td>الإجمالي</td><td><span id="lab-er-total">0</span></td><td><span id="lab-opd-total">0</span></td>
      <td><span id="lab-ip-total">0</span></td><td><span id="lab-grand-total">0</span></td>
    </tr>`;
  const vb = document.getElementById('labViralBody');
  if (vb) vb.innerHTML = LAB_VIRAL.map((v, i) => `
    <tr><td>${v.label}</td>
      <td><input type="number" id="lab-vpos-${i}" value="0"></td>
      <td><input type="number" id="lab-vneg-${i}" value="0"></td></tr>`).join('');
}

function updateLabTotal() {
  let erT = 0, opdT = 0, ipT = 0;
  Lab_DEPTS.forEach((d, i) => {
    const er = num(`lab-er-${i}`), opd = num(`lab-opd-${i}`), ip = num(`lab-ip-${i}`);
    erT += er; opdT += opd; ipT += ip;
    const el = document.getElementById(`lab-tot-${i}`);
    if (el) el.textContent = fmt(er + opd + ip);
  });
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = fmt(v); };
  set('lab-er-total', erT); set('lab-opd-total', opdT); set('lab-ip-total', ipT); set('lab-grand-total', erT + opdT + ipT);
}

function fillLabFromVida() {
  if (!window.vidaTests) return;
  const { rows } = Vida.mapToRows(window.vidaTests, Lab_DEPTS);
  rows.forEach((r, i) => {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    set(`lab-er-${i}`, r.er); set(`lab-opd-${i}`, r.opd); set(`lab-ip-${i}`, r.ip);
    const src = document.getElementById(`lab-src-${i}`);
    if (src) src.textContent = r.from.join(' + ');
  });
  updateLabTotal();
}

async function onLabTemplateUpload(file) {
  const buf = await file.arrayBuffer();
  try {
    const book = await XlsxFill.open(buf);
    const sh = book.sheetNames().includes(LAB.sheet) ? LAB.sheet : book.sheetNames()[0];
    const c5 = String(await book.get(sh, 'C5') || '');
    if (!/immunology/i.test(c5)) throw new Error('الملف المرفوع لا يطابق نموذج إحصائية الفحوص المخبرية');
    if (!saveTemplate('lab', file.name, buf)) alert('⚠️ تعذر حفظ الملف');
    window._labSession = { name: file.name, buf };
    document.getElementById('labTplStatus').innerHTML = templateStatusHTML('lab', 'النموذج');
  } catch (e) {
    document.getElementById('labTplStatus').innerHTML = box('❌ ' + e.message, false);
  }
}

function collectLab() {
  const month = parseInt(document.getElementById('labMonth').value);
  const year = parseInt(document.getElementById('labYear').value);
  const rows = Lab_DEPTS.map((d, i) => {
    const er = num(`lab-er-${i}`), opd = num(`lab-opd-${i}`), ip = num(`lab-ip-${i}`);
    return { ...d, er, opd, ip, tot: er + opd + ip };
  });
  const totals = ['er', 'opd', 'ip', 'tot'].reduce((o, k) => (o[k] = rows.reduce((s, r) => s + r[k], 0), o), {});
  const viral = LAB_VIRAL.map((v, i) => ({ ...v, pos: num(`lab-vpos-${i}`), neg: num(`lab-vneg-${i}`) }));
  return { month, year, monthName: MONTHS_AR[month - 1], rows, totals, viral };
}

async function fillLabExcel() {
  const tpl = loadTemplate('lab') || window._labSession;
  if (!tpl) { alert('⚠️ يرجى رفع النموذج'); return; }
  const d = collectLab();
  if (!d.totals.tot) { alert('⚠️ لا توجد بيانات للأقسام'); return; }
  try {
    const blob = await buildLabFile(tpl, d.month, d.year, d.rows, d.viral);
    downloadBlob(blob, `إحصائية الفحوص المخبرية - ${d.monthName} ${d.year}.xlsx`);
    document.getElementById('lab-result').innerHTML = box(`✅ تم تنزيل إحصائية شهر <strong>${d.monthName} ${d.year}</strong>`);
  } catch (e) {
    alert('❌ ' + e.message);
  }
}

async function buildLabFile(tpl, month, year, rows, viral) {
  const book = await XlsxFill.open(tpl.buf.slice ? tpl.buf.slice(0) : tpl.buf);
  const sh = book.sheetNames().includes(LAB.sheet) ? LAB.sheet : book.sheetNames()[0];
  await book.set(sh, LAB.monthCell, `${MONTHS_AR[month - 1]} (${month})`);
  await book.set(sh, LAB.yearCell, year);
  for (const r of rows) {
    await book.set(sh, LAB.cols.er + r.row, r.er);
    await book.set(sh, LAB.cols.opd + r.row, r.opd);
    await book.set(sh, LAB.cols.ip + r.row, r.ip);
  }
  for (const v of (viral || LAB_VIRAL.map(x => ({ ...x, pos: 0, neg: 0 })))) {
    await book.set(sh, 'E' + v.row, v.pos);
    await book.set(sh, 'F' + v.row, v.neg);
  }
  return book.toBlob();
}

function generateLabModel() {
  const { rows, totals, monthName, year, viral } = collectLab();
  const headOfDept = STAFF.find(s => s.role === 'رئيس قسم المختبر') || STAFF[0];
  document.getElementById('lab-result').innerHTML = `
    <div class="meeting-paper" id="lab-result-paper">
      <h2 class="meeting-title">إحصائية الفحوص المخبرية لشهر ${monthName} لعام ${year} م</h2>
      <table class="meeting-info-table" style="font-size:11px;">
        <thead><tr><th>#</th><th>القسم</th><th>Department</th><th>ER</th><th>OPD</th><th>IP</th><th>Total</th></tr></thead>
        <tbody>
          ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${r.ar}</td><td>${r.en}</td><td>${fmt(r.er)}</td><td>${fmt(r.opd)}</td><td>${fmt(r.ip)}</td><td><strong>${fmt(r.tot)}</strong></td></tr>`).join('')}
          <tr style="background:#f0f4f8;font-weight:bold;"><td colspan="3">الإجمالي</td>
            <td>${fmt(totals.er)}</td><td>${fmt(totals.opd)}</td><td>${fmt(totals.ip)}</td><td>${fmt(totals.tot)}</td></tr>
        </tbody>
      </table>
      <h3 class="meeting-section-title">الفحوصات الفيروسية النوعية المحددة</h3>
      <table class="meeting-info-table" style="font-size:11px;">
        <thead><tr><th>الفحص</th><th>إيجابي</th><th>سلبي</th><th>الإجمالي</th></tr></thead>
        <tbody>${viral.map(v => `<tr><td>${v.label}</td><td>${v.pos}</td><td>${v.neg}</td><td>${v.pos + v.neg}</td></tr>`).join('')}</tbody>
      </table>
      <div class="head-signature">
        <p><strong>رئيس قسم المختبر:</strong></p><p>${headOfDept.name}</p>
        <p style="margin-top:20px;">التوقيع: _______________________</p>
      </div>
    </div>`;
}

// =====================================================================
//  بنك الدم (بدون تغيير)
// =====================================================================
function generateBloodBank() {
  const getVal = (id) => parseInt(document.getElementById('bb-' + id)?.value || 0);
  const data = {
    donorsTotal: getVal('donors-total'), donorsSaudi: getVal('donors-saudi'), donorsNSaudi: getVal('donors-nsaudi'),
    firstTime: getVal('first-time'), moreThanOne: getVal('more-than-one'),
    collectedSame: getVal('collected-same'), collectedOther: getVal('collected-other'),
    sentOther: getVal('sent-other'), totalUnits: getVal('total-units'),
    packedRBC: getVal('packed-rbc'), ffp: getVal('ffp'), cryo: getVal('cryo'), pc: getVal('pc'),
    whole: getVal('whole'), dispPacked: getVal('disp-packed'), dispPlatelets: getVal('disp-platelets'),
    dispFFP: getVal('disp-ffp'), dispCryo: getVal('disp-cryo'), dispPRBC: getVal('disp-prbc'),
    dispPLT: getVal('disp-plt'), dispIrrPRBC: getVal('disp-irr-prbc'), dispIrrPLT: getVal('disp-irr-plt'),
    dispOthers: getVal('disp-others'), taintWhole: getVal('taint-whole'), taintPacked: getVal('taint-packed'), taintPlatelets: getVal('taint-platelets'),
    taintFFP: getVal('taint-ffp'), taintCryo: getVal('taint-cryo'), taintPRBC: getVal('taint-prbc'), taintPLT: getVal('taint-plt'),
    cmMatched: getVal('cm-matched'), cmMismatched: getVal('cm-mismatched'), bg: getVal('bg'), as: getVal('as'), ai: getVal('ai'),
    hbv: getVal('hbv'), hcv: getVal('hcv'), hiv: getVal('hiv'), htlv: getVal('htlv'), cmv: getVal('cmv'), std: getVal('std'), malaria: getVal('malaria')
  };
  const headOfDept = STAFF.find(s => s.role === 'رئيس قسم المختبر') || STAFF[0];
  localStorage.setItem('bbData', JSON.stringify(data));
  const row = (l, v) => `<tr><td class="label">${l}</td><td>${v}</td></tr>`;
  document.getElementById('bb-result').innerHTML = `
    <div class="meeting-paper" id="bb-result-paper">
      <h2 class="meeting-title">إحصائيات خدمات بنك الدم - ${getGregorianDate()}</h2>
      <h3 class="meeting-section-title">المتبرعون بالدم</h3>
      <table class="meeting-info-table">${row('إجمالي عدد المتبرعين', data.donorsTotal)}${row('سعودي', data.donorsSaudi)}${row('غير سعودي', data.donorsNSaudi)}${row('تبرع لأول مرة', data.firstTime)}${row('تبرع أكثر من مرة', data.moreThanOne)}</table>
      <h3 class="meeting-section-title">تفاصيل الفحوص والوحدات</h3>
      <table class="meeting-info-table">${row('وحدات مجمعة في نفس البنك', data.collectedSame)}${row('وحدات مجمعة من بنوك أخرى', data.collectedOther)}${row('وحدات مرسلة لبنوك أخرى', data.sentOther)}${row('إجمالي عدد الوحدات', data.totalUnits)}</table>
      <h3 class="meeting-section-title">مشتقات الدم المحضرة</h3>
      <table class="meeting-info-table">${row('Packed RBC', data.packedRBC)}${row('FFP', data.ffp)}${row('Cryo.ppt', data.cryo)}${row('PC', data.pc)}</table>
      <h3 class="meeting-section-title">الوحدات المصروفة والتالفة</h3>
      <table class="meeting-info-table" style="font-size:11px;">
        <thead><tr><th>النوع</th><th>مصروف</th><th>تالف/منتهي</th></tr></thead>
        <tbody>
          <tr><td>Whole Blood</td><td>${data.whole || '-'}</td><td>${data.taintWhole || '-'}</td></tr>
          <tr><td>Packed RBC</td><td>${data.dispPacked || '-'}</td><td>${data.taintPacked || '-'}</td></tr>
          <tr><td>Conc. Platelets</td><td>${data.dispPlatelets || '-'}</td><td>${data.taintPlatelets || '-'}</td></tr>
          <tr><td>FFP</td><td>${data.dispFFP || '-'}</td><td>${data.taintFFP || '-'}</td></tr>
          <tr><td>Cryoprecipitate</td><td>${data.dispCryo || '-'}</td><td>${data.taintCryo || '-'}</td></tr>
          <tr><td>PRBCs Leukocyte Filtered</td><td>${data.dispPRBC || '-'}</td><td>${data.taintPRBC || '-'}</td></tr>
          <tr><td>Platelets Conc. Leukocyte Filtered</td><td>${data.dispPLT || '-'}</td><td>${data.taintPLT || '-'}</td></tr>
          <tr><td>Irradiated PRBCs</td><td>${data.dispIrrPRBC || '-'}</td><td>-</td></tr>
          <tr><td>Irradiated Platelets</td><td>${data.dispIrrPLT || '-'}</td><td>-</td></tr>
          <tr><td>Others</td><td>${data.dispOthers || '-'}</td><td>-</td></tr>
        </tbody>
      </table>
      <h3 class="meeting-section-title">فحوص الدم</h3>
      <table class="meeting-info-table" style="font-size:11px;"><tbody>
        <tr><td>Cross Matching (Matched)</td><td>${data.cmMatched}</td></tr>
        <tr><td>Cross Matching (Mismatched)</td><td>${data.cmMismatched}</td></tr>
        <tr><td>Blood Grouping & Rh Factor</td><td>${data.bg}</td></tr>
        <tr><td>Antibody Screening</td><td>${data.as}</td></tr>
        <tr><td>Antibody Identification</td><td>${data.ai}</td></tr>
        <tr><td>Hepatitis B</td><td>${data.hbv}</td></tr>
        <tr><td>Hepatitis C</td><td>${data.hcv}</td></tr>
        <tr><td>HIV</td><td>${data.hiv}</td></tr>
        <tr><td>HTLV</td><td>${data.htlv}</td></tr>
        <tr><td>CMV</td><td>${data.cmv}</td></tr>
        <tr><td>Other STD</td><td>${data.std}</td></tr>
        <tr><td>Malaria & Other Parasites</td><td>${data.malaria}</td></tr>
      </tbody></table>
      <div class="head-signature">
        <p><strong>رئيس قسم المختبر:</strong></p><p>${headOfDept.name}</p>
        <p style="margin-top:20px;">التوقيع: _______________________</p>
      </div>
    </div>`;
}

function saveBBExcel() {
  const data = JSON.parse(localStorage.getItem('bbData') || '{}');
  const rows = [
    ['إحصائيات خدمات بنك الدم - GDSI-15-1'], [],
    ['البند', 'القيمة'],
    ['إجمالي المتبرعين', data.donorsTotal || 0], ['سعودي', data.donorsSaudi || 0], ['غير سعودي', data.donorsNSaudi || 0],
    ['تبرع لأول مرة', data.firstTime || 0], ['تبرع أكثر من مرة', data.moreThanOne || 0], [],
    ['الوحدات'], ['مجمعة في نفس البنك', data.collectedSame || 0], ['من بنوك أخرى', data.collectedOther || 0], ['مرسلة لبنوك أخرى', data.sentOther || 0], ['إجمالي الوحدات', data.totalUnits || 0], [],
    ['مشتقات الدم'], ['Packed RBC', data.packedRBC || 0], ['FFP', data.ffp || 0], ['Cryo.ppt', data.cryo || 0], ['PC', data.pc || 0], [],
    ['الوحدات المصروفة'], ['Whole Blood', data.whole || 0], ['Packed RBC', data.dispPacked || 0], ['Conc. Platelets', data.dispPlatelets || 0], ['FFP', data.dispFFP || 0], ['Cryoprecipitate', data.dispCryo || 0], ['PRBCs Leukocyte Filtered', data.dispPRBC || 0], ['Platelets Conc. Leukocyte Filtered', data.dispPLT || 0], ['Irradiated PRBCs', data.dispIrrPRBC || 0], ['Irradiated Platelets', data.dispIrrPLT || 0], ['Others', data.dispOthers || 0], [],
    ['الوحدات التالفة'], ['Whole Blood', data.taintWhole || 0], ['Packed RBC', data.taintPacked || 0], ['Conc. Platelets', data.taintPlatelets || 0], ['FFP', data.taintFFP || 0], ['Cryoprecipitate', data.taintCryo || 0], ['PRBCs Leukocyte Filtered', data.taintPRBC || 0], ['Platelets Conc. Leukocyte Filtered', data.taintPLT || 0], [],
    ['فحوص الدم'], ['Cross Matching Matched', data.cmMatched || 0], ['Cross Matching Mismatched', data.cmMismatched || 0], ['Blood Grouping & Rh', data.bg || 0], ['Antibody Screening', data.as || 0], ['Antibody Identification', data.ai || 0], ['Hepatitis B', data.hbv || 0], ['Hepatitis C', data.hcv || 0], ['HIV', data.hiv || 0], ['HTLV', data.htlv || 0], ['CMV', data.cmv || 0], ['Other STD', data.std || 0], ['Malaria', data.malaria || 0]
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'بنك الدم');
  XLSX.writeFile(wb, `بنك_الدم_${getGregorianDate().replace(/\//g, '-')}.xlsx`);
}

// =====================================================================
//  التهيئة
// =====================================================================
document.addEventListener('DOMContentLoaded', () => {
  const { m, y } = defaultPeriod();
  ['aseerMonth', 'labMonth'].forEach(id => { const el = document.getElementById(id); if (el) el.value = m; });
  ['aseerYear', 'labYear'].forEach(id => { const el = document.getElementById(id); if (el) el.value = y; });

  const on = (id, fn) => document.getElementById(id)?.addEventListener('change', e => { if (e.target.files[0]) fn(e.target.files[0]); e.target.value = ''; });
  on('aseerTplFile', onAseerTemplateUpload);
  on('labTplFile', onLabTemplateUpload);
  on('vidaTestsAseer', f => handleVidaUpload(f, 'tests'));
  on('vidaTestsLab', f => handleVidaUpload(f, 'tests'));
  on('vidaPatientsAseer', f => handleVidaUpload(f, 'patients'));

  document.getElementById('aseerMonth')?.addEventListener('change', showAseerPrevMonth);
  ['aseer-ben-total', 'aseer-ben-saudi', 'aseer-ben-nsaudi', 'aseer-ben-male', 'aseer-ben-female']
    .forEach(id => document.getElementById(id)?.addEventListener('input', checkAseerBeneficiaries));

  refreshAseerTemplateInfo();
  const ls = document.getElementById('labTplStatus');
  if (ls) ls.innerHTML = templateStatusHTML('lab', 'النموذج');
});
