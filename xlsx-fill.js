// ===== محرك تعبئة ملفات الإكسل الأصلية مع الحفاظ الكامل على التصميم =====
// يفتح ملف xlsx الأصلي ويعدّل قيم الخلايا فقط داخل XML
// فتبقى الألوان والحدود والدمج والمعادلات والقوائم المنسدلة كما هي.
(function (root) {
  const JSZipLib = root.JSZip || (typeof require !== 'undefined' ? require('jszip') : null);

  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const unesc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, '&');

  function colToNum(c) { let n = 0; for (const ch of c.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }
  function numToCol(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function parseRef(ref) { const m = /^\$?([A-Z]+)\$?(\d+)$/i.exec(ref); return m ? { col: colToNum(m[1]), row: +m[2] } : null; }
  const cellRe = ref => new RegExp('<c\\b([^>]*?)\\br="' + ref + '"([^>]*?)(\\/>|>([\\s\\S]*?)<\\/c>)');

  function attrsWithout(attrs, names) {
    let a = attrs;
    names.forEach(n => { a = a.replace(new RegExp('\\s' + n + '="[^"]*"', 'g'), ''); });
    return a;
  }

  class Book {
    constructor(zip, sheets, sst, wbPath) { this.zip = zip; this.sheets = sheets; this.sst = sst; this.wbPath = wbPath; this.xml = {}; }

    sheetNames() { return Object.keys(this.sheets); }

    async _load(name) {
      if (!this.sheets[name]) throw new Error('الورقة غير موجودة في الملف: ' + name);
      if (this.xml[name] == null) this.xml[name] = await this.zip.file(this.sheets[name]).async('string');
      return this.xml[name];
    }

    // قراءة قيمة خلية
    async get(sheet, ref) {
      const xml = await this._load(sheet);
      return this._valueFromXml(xml, ref);
    }

    _valueFromXml(xml, ref) {
      const m = cellRe(ref).exec(xml);
      if (!m || m[3] === '/>') return null;
      const attrs = m[1] + m[2], inner = m[4] || '';
      const t = (/\bt="([^"]*)"/.exec(attrs) || [])[1];
      if (t === 'inlineStr') return unesc((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(x => x.replace(/<[^>]+>/g, '')).join(''));
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
      if (!v) return null;
      if (t === 's') return this.sst[+v[1]] ?? '';
      if (t === 'str' || t === 'e') return unesc(v[1]);
      if (t === 'b') return v[1] === '1';
      const num = parseFloat(v[1]);
      return isNaN(num) ? unesc(v[1]) : num;
    }

    // كتابة قيمة في خلية مع الإبقاء على تنسيقها (s=)
    async set(sheet, ref, value) {
      let xml = await this._load(sheet);
      ref = ref.toUpperCase();
      const isEmpty = value === null || value === undefined || value === '';
      const isNum = !isEmpty && typeof value === 'number' && isFinite(value);
      const build = attrs => {
        const a = attrsWithout(attrs, ['t']);
        if (isEmpty) return `<c r="${ref}"${a}/>`;
        if (isNum) return `<c r="${ref}"${a}><v>${value}</v></c>`;
        return `<c r="${ref}"${a} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
      };
      const re = cellRe(ref);
      const m = re.exec(xml);
      if (m) {
        xml = xml.slice(0, m.index) + build(m[1] + m[2]) + xml.slice(m.index + m[0].length);
      } else {
        xml = this._insertCell(xml, ref, build(''));
      }
      this.xml[sheet] = xml;
    }

    _insertCell(xml, ref, cellXml) {
      const { col, row } = parseRef(ref);
      const rowRe = new RegExp('<row\\b([^>]*?)\\br="' + row + '"([^>]*?)(\\/>|>([\\s\\S]*?)<\\/row>)');
      const rm = rowRe.exec(xml);
      if (rm) {
        const open = `<row${rm[1]} r="${row}"${rm[2]}>`;
        let inner = rm[3] === '/>' ? '' : rm[4];
        const cells = [...inner.matchAll(/<c\b[^>]*?\br="([A-Z]+)\d+"/g)];
        const after = cells.find(c => colToNum(c[1]) > col);
        inner = after ? inner.slice(0, after.index) + cellXml + inner.slice(after.index) : inner + cellXml;
        return xml.slice(0, rm.index) + open + inner + '</row>' + xml.slice(rm.index + rm[0].length);
      }
      const newRow = `<row r="${row}">${cellXml}</row>`;
      if (/<sheetData\s*\/>/.test(xml)) return xml.replace(/<sheetData\s*\/>/, `<sheetData>${newRow}</sheetData>`);
      const rows = [...xml.matchAll(/<row\b[^>]*?\br="(\d+)"/g)];
      const nextRow = rows.find(r => +r[1] > row);
      if (nextRow) return xml.slice(0, nextRow.index) + newRow + xml.slice(nextRow.index);
      return xml.replace('</sheetData>', newRow + '</sheetData>');
    }

    // إعادة حساب القيم المخزنة للمعادلات (SUM والدمج النصي) حتى تظهر صحيحة حتى في عارض الجوال
    _recalc(sheet) {
      let xml = this.xml[sheet];
      const cells = {};
      const shared = {};
      const all = [...xml.matchAll(/<c\b([^>]*?)\br="([A-Z]+\d+)"([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g)];
      for (const m of all) {
        const inner = m[5] || '';
        const fm = /<f\b([^>]*?)(\/>|>([\s\S]*?)<\/f>)/.exec(inner);
        if (!fm) continue;
        const fa = fm[1];
        const si = (/\bsi="(\d+)"/.exec(fa) || [])[1];
        const text = fm[3] != null ? unesc(fm[3]) : null;
        if (/t="shared"/.test(fa) && text && si != null) shared[si] = { text, base: parseRef(m[2]) };
        cells[m[2]] = { si, text, shared: /t="shared"/.test(fa) };
      }
      const formulaOf = ref => {
        const c = cells[ref];
        if (!c) return null;
        if (c.text) return c.text;
        const s = shared[c.si];
        if (!s) return null;
        const p = parseRef(ref), dr = p.row - s.base.row, dc = p.col - s.base.col;
        return s.text.replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)/g, (all, d1, cl, d2, rw) =>
          d1 + (d1 ? cl : numToCol(colToNum(cl) + dc)) + d2 + (d2 ? rw : String(+rw + dr)));
      };
      const cache = {};
      const valueOf = (ref, depth = 0) => {
        ref = ref.replace(/\$/g, '');
        if (cache[ref] !== undefined) return cache[ref];
        if (depth > 50) throw new Error('loop');
        if (cells[ref]) {
          const f = formulaOf(ref);
          if (f == null) throw new Error('unsupported');
          return (cache[ref] = evalFormula(f, depth + 1));
        }
        const v = this._valueFromXml(xml, ref);
        return (cache[ref] = v == null ? 0 : v);
      };
      const rangeVals = (a, b, depth) => {
        const p = parseRef(a), q = parseRef(b), out = [];
        for (let r = Math.min(p.row, q.row); r <= Math.max(p.row, q.row); r++)
          for (let c = Math.min(p.col, q.col); c <= Math.max(p.col, q.col); c++) out.push(valueOf(numToCol(c) + r, depth));
        return out;
      };
      const evalFormula = (f, depth) => {
        const toks = f.match(/"(?:[^"]|"")*"|\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|SUM\(|\d+(?:\.\d+)?|[&+\-(),]|\S/gi) || [];
        let i = 0;
        const num = v => (typeof v === 'number' ? v : (parseFloat(v) || 0));
        const primary = () => {
          const t = toks[i++];
          if (t == null) throw new Error('unsupported');
          if (t[0] === '"') return t.slice(1, -1).replace(/""/g, '"');
          if (/^SUM\($/i.test(t)) {
            let s = 0;
            while (toks[i] !== ')') {
              const a = toks[i];
              if (/:/.test(a)) { const [x, y] = a.split(':'); rangeVals(x, y, depth).forEach(v => { if (typeof v === 'number') s += v; }); i++; }
              else s += num(expr());
              if (toks[i] === ',') i++;
            }
            i++; return s;
          }
          if (/^\$?[A-Z]{1,3}\$?\d+$/i.test(t)) return valueOf(t.toUpperCase(), depth);
          if (/^\d/.test(t)) return parseFloat(t);
          if (t === '(') { const v = expr(); i++; return v; }
          if (t === '-') return -num(primary());
          throw new Error('unsupported');
        };
        const expr = () => {
          let v = primary();
          while (toks[i] === '+' || toks[i] === '-' || toks[i] === '&') {
            const op = toks[i++], r = primary();
            v = op === '&' ? String(v === null ? '' : v) + String(r === null ? '' : r) : (op === '+' ? num(v) + num(r) : num(v) - num(r));
          }
          return v;
        };
        const v = expr();
        if (i !== toks.length) throw new Error('unsupported');
        return v;
      };
      // تحديث القيم المخزنة
      xml = xml.replace(/<c\b([^>\/]*?)\br="([A-Z]+\d+)"([^>\/]*)>([\s\S]*?)<\/c>/g, (whole, a1, ref, a2, inner) => {
        if (!cells[ref]) return whole;
        let v;
        try { v = valueOf(ref); } catch (e) { return `<c${a1} r="${ref}"${a2}>${inner.replace(/<v>[\s\S]*?<\/v>/, '')}</c>`; }
        let attrs = attrsWithout(a1 + a2, ['t']);
        const fPart = inner.replace(/<v>[\s\S]*?<\/v>/, '');
        if (typeof v === 'number') return `<c r="${ref}"${attrs}>${fPart}<v>${v}</v></c>`;
        return `<c r="${ref}"${attrs} t="str">${fPart}<v>${esc(v)}</v></c>`;
      });
      this.xml[sheet] = xml;
    }

    async toBlob() {
      for (const name of Object.keys(this.xml)) {
        this._recalc(name);
        this.zip.file(this.sheets[name], this.xml[name]);
      }
      // إجبار إكسل على إعادة الحساب عند الفتح
      let wb = await this.zip.file(this.wbPath).async('string');
      if (/<calcPr\b/.test(wb)) {
        wb = wb.replace(/<calcPr\b([^>]*?)(\/?)>/, (all, a, sl) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${sl}>`);
      } else {
        const anchors = ['<oleSize', '<customWorkbookViews', '<pivotCaches', '<smartTagPr', '<smartTagTypes', '<webPublishing', '<fileRecoveryPr', '<webPublishObjects', '<extLst', '</workbook>'];
        const at = anchors.map(a => wb.indexOf(a)).filter(x => x >= 0).sort((a, b) => a - b)[0];
        wb = wb.slice(0, at) + '<calcPr fullCalcOnLoad="1"/>' + wb.slice(at);
      }
      this.zip.file(this.wbPath, wb);
      const isNode = typeof window === 'undefined';
      return this.zip.generateAsync({
        type: isNode ? 'nodebuffer' : 'blob', compression: 'DEFLATE',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
    }
  }

  async function open(data) {
    const zip = await JSZipLib.loadAsync(data);
    const ct = await zip.file('[Content_Types].xml').async('string');
    const wbPath = ((/PartName="\/([^"]+)"[^>]*ContentType="application\/vnd\.(?:openxmlformats-officedocument\.spreadsheetml\.sheet|ms-excel\.sheet\.macroEnabled)\.main\+xml"/.exec(ct)) || [, 'xl/workbook.xml'])[1];
    const dir = wbPath.replace(/[^/]+$/, '');
    const relsPath = dir + '_rels/' + wbPath.split('/').pop() + '.rels';
    const wb = await zip.file(wbPath).async('string');
    const rels = await zip.file(relsPath).async('string');
    const relMap = {};
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = (/\bId="([^"]+)"/.exec(m[0]) || [])[1], target = (/\bTarget="([^"]+)"/.exec(m[0]) || [])[1];
      if (id && target) relMap[id] = target.startsWith('/') ? target.slice(1) : dir + target;
    }
    const sheets = {};
    for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
      const name = unesc((/\bname="([^"]*)"/.exec(m[0]) || [])[1] || '');
      const rid = (/\br:id="([^"]+)"/.exec(m[0]) || /\bid="([^"]+)"/.exec(m[0]) || [])[1];
      if (relMap[rid]) sheets[name] = relMap[rid];
    }
    let sst = [];
    const sstRel = /Target="([^"]*sharedStrings\.xml)"/.exec(rels);
    if (sstRel) {
      const p = sstRel[1].startsWith('/') ? sstRel[1].slice(1) : dir + sstRel[1];
      const sx = zip.file(p) ? await zip.file(p).async('string') : '';
      sst = [...sx.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(si =>
        unesc((si[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')));
    }
    return new Book(zip, sheets, sst, wbPath);
  }

  const api = { open, colToNum, numToCol, parseRef };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.XlsxFill = api;
})(typeof window !== 'undefined' ? window : globalThis);
