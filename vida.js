// ===== قراءة تقارير فيدا (الفحوصات / المرضى) =====
// يعتمد على أسماء الأعمدة وليس ترتيبها، فيتحمل اختلاف التقريرين (IP/IPD، Femail ...)
(function (root) {
  function normalizeHeader(h) {
    return String(h || '').toLowerCase().replace(/\s+/g, '').replace('ipd', 'ip').replace('inp', 'ip').replace('femail', 'female').replace('nonsaudi', 'nsaudi');
  }

  function parseCSV(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur.trim()); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur.trim()); rows.push(row); row = []; cur = '';
      } else cur += ch;
    }
    if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
    return rows.filter(r => r.some(c => c !== ''));
  }

  // rows: مصفوفة صفوف → { divisions: {اسم: {er, ip, opd, saudi, nsaudi, male, female, total}}, totals }
  function analyze(rows) {
    const hi = rows.findIndex(r => /division/i.test(String(r[0] || '')));
    if (hi === -1) throw new Error('لم يتم العثور على عمود Division في ملف فيدا');
    const headers = rows[hi].map(normalizeHeader);
    const parts = [];
    headers.forEach((h, idx) => {
      const m = /^(er|ip|opd)(saudi|nsaudi)(male|female)$/.exec(h);
      if (m) parts.push({ idx, loc: m[1], nat: m[2], sex: m[3] });
    });
    if (parts.length < 12) throw new Error('أعمدة ملف فيدا غير مكتملة (المتوقع 12 عموداً للطوارئ/التنويم/العيادات)');
    const totalIdx = headers.findIndex(h => h === 'grandtotal');
    const totalIdx2 = headers.findIndex(h => h === 'total');
    const tIdx = totalIdx >= 0 ? totalIdx : totalIdx2;

    const divisions = {};
    const totals = { er: 0, ip: 0, opd: 0, saudi: 0, nsaudi: 0, male: 0, female: 0, total: 0 };
    for (const r of rows.slice(hi + 1)) {
      const name = String(r[0] || '').trim();
      if (!name || /^total$/i.test(name)) continue;
      const d = { er: 0, ip: 0, opd: 0, saudi: 0, nsaudi: 0, male: 0, female: 0, total: 0 };
      parts.forEach(p => {
        const v = parseInt(String(r[p.idx]).replace(/,/g, '')) || 0;
        d[p.loc] += v; d[p.nat] += v; d[p.sex] += v; d.total += v;
      });
      const reported = tIdx >= 0 ? parseInt(String(r[tIdx]).replace(/,/g, '')) : NaN;
      if (!isNaN(reported) && reported !== d.total) d.mismatch = reported;
      divisions[name] = d;
      Object.keys(totals).forEach(k => { totals[k] += d[k]; });
    }
    // نوع التقرير حسب الأعمدة: تقرير الفحوصات فيه Grand Total / Division code
    const kind = headers.some(h => h === 'grandtotal' || h === 'divisioncode' || /^total(er|opd|ip)$/.test(h)) ? 'tests' : 'patients';
    return { divisions, totals, kind };
  }

  async function readFile(file) {
    let rows;
    if (/\.csv$/i.test(file.name)) {
      rows = parseCSV(await file.text());
    } else {
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
      rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
    }
    return analyze(rows);
  }

  // توزيع أقسام فيدا على صفوف النموذج. أي قسم غير معروف يذهب إلى "أخرى"
  function mapToRows(vida, rowsDef) {
    const used = new Set();
    const out = rowsDef.map(def => {
      const sum = { er: 0, ip: 0, opd: 0, total: 0, from: [] };
      (def.vida || []).forEach(name => {
        const key = Object.keys(vida.divisions).find(k => k.toLowerCase() === name.toLowerCase());
        if (!key) return;
        used.add(key);
        const d = vida.divisions[key];
        sum.er += d.er; sum.ip += d.ip; sum.opd += d.opd; sum.total += d.total; sum.from.push(key);
      });
      return sum;
    });
    const othersIdx = rowsDef.findIndex(d => d.others);
    const unmapped = Object.keys(vida.divisions).filter(k => !used.has(k) && vida.divisions[k].total > 0);
    if (othersIdx >= 0) {
      unmapped.forEach(k => {
        const d = vida.divisions[k], o = out[othersIdx];
        o.er += d.er; o.ip += d.ip; o.opd += d.opd; o.total += d.total; o.from.push(k);
      });
    }
    return { rows: out, unmapped };
  }

  // استخراج الشهر من اسم الملف
  const AR_M = [['يناير'], ['فبراير', 'فبرایر'], ['مارس'], ['ابريل', 'أبريل', 'إبريل'], ['مايو'], ['يونيو', 'يونيه'], ['يوليو', 'يوليه'], ['اغسطس', 'أغسطس'], ['سبتمبر'], ['اكتوبر', 'أكتوبر'], ['نوفمبر'], ['ديسمبر']];
  const EN_M = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function monthFromName(name) {
    const n = String(name).replace(/\.[^.]+$/, '').toLowerCase();
    for (let i = 0; i < 12; i++) if (AR_M[i].some(a => n.includes(a))) return i + 1;
    for (let i = 0; i < 12; i++) if (new RegExp('(^|[^a-z])' + EN_M[i]).test(n)) return i + 1;
    const nums = [...n.replace(/20\d\d/g, ' ').matchAll(/(?<!\d)(0?[1-9]|1[0-2])(?!\d)/g)].map(m => +m[1]);
    return nums.length ? nums[nums.length - 1] : null;
  }
  function kindFromName(name) {
    const n = String(name).toLowerCase();
    if (/فحص|فحوص|تحليل|تحاليل|test/.test(n)) return 'tests';
    if (/مرض|مريض|مراجع|مستفيد|patient/.test(n)) return 'patients';
    return null;
  }

  root.Vida = { readFile, analyze, parseCSV, mapToRows, monthFromName, kindFromName };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Vida;
})(typeof window !== 'undefined' ? window : globalThis);
