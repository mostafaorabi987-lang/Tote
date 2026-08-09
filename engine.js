(function(){
'use strict';
/* ================================================================
   محرك تحليل الكلام العربي (لهجة مصرية) -> لوحات سعودية 3 حروف + 4 أرقام
   ================================================================ */

const AR_DIAC = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const AR_IND  = { '٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9',
                  '۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9' };

function toWestDigits(s){ return String(s==null?'':s).replace(/[٠-٩۰-۹]/g, d => AR_IND[d] || d); }

function norm(s){
  return toWestDigits(s)
    .replace(AR_DIAC,'')
    .replace(/[أإآٱ]/g,'ا')
    .replace(/[ىي]/g,'ي')
    .replace(/[ةه]/g,'ه')
    .replace(/ؤ/g,'و')
    .replace(/ئ/g,'ي')
    .replace(/ء/g,'')
    .replace(/[^0-9\u0621-\u064A\s]/g,' ')
    .replace(/\s+/g,' ')
    .trim();
}

/* الحروف الرسمية للوحات السعودية (17) */
const OFFICIAL = ['ا','ب','ح','د','ر','س','ص','ط','ع','ق','ك','ل','م','ن','ه','و','ي'];
const OFFICIAL_SET = new Set(OFFICIAL);
/* الحروف المسموح بتهجئتها داخل كلمة واحدة */
const SPELL_SET = new Set([...OFFICIAL,'ج','ز','ف','ت','خ','ش']);

const LAT2AR = { A:'ا',B:'ب',J:'ح',D:'د',R:'ر',S:'س',X:'ص',T:'ط',E:'ع',
                 G:'ق',K:'ك',L:'ل',Z:'م',N:'ن',H:'ه',U:'و',V:'ي' };

/* ---------- قاموس أسماء الحروف (فصحى + عامية مصرية) ---------- */
const LETTER_WORDS = {
  'ا':['الف','الفا','اليف','همزه','هامزه','ا'],
  'ب':['باء','با','به','بيه','بي','بيه','ب'],
  'ت':['تاء','تا','ته','تيه','ت'],
  'ث':['ثاء','ثا','ثه','ث'],
  'ج':['جيم','جي','جم','ج'],
  'ح':['حاء','حا','حه','حي','حيه','ح'],
  'خ':['خاء','خا','خه','خ'],
  'د':['دال','دا','دل','ديه','د'],
  'ذ':['ذال','ذا','ذ'],
  'ر':['راء','را','ره','رع','ري','ريه','ر'],
  'ز':['زاي','زين','زي','زا','ز'],
  'س':['سين','سي','سن','سيه','س'],
  'ش':['شين','شي','ش'],
  'ص':['صاد','صا','صد','صيه','ص'],
  'ض':['ضاد','ضا','ض'],
  'ط':['طاء','طا','طه','طي','طيه','ط'],
  'ظ':['ظاء','ظا','ظه','ظ'],
  'ع':['عين','عي','عن','عيه','ع'],
  'غ':['غين','غي','غ'],
  'ف':['فاء','فا','فه','ف'],
  'ق':['قاف','قا','قف','اف','قيه','ق'],
  'ك':['كاف','كا','كف','كيه','ك'],
  'ل':['لام','لا','لم','ل'],
  'م':['ميم','مي','مم','م'],
  'ن':['نون','نو','نن','نيه','ن'],
  'ه':['هاء','ها','هه','هي','ه'],
  'و':['واو','وا','وو','و'],
  'ي':['ياء','يا','يه','يي','ي']
};

const W2L = new Map();
for (const [ltr, words] of Object.entries(LETTER_WORDS)){
  for (const w of words){
    const k = norm(w).replace(/[^\u0621-\u064A]/g,'');
    if (k && !W2L.has(k)) W2L.set(k, ltr);
  }
}

/* ---------- قاموس الأرقام بالعامية ---------- */
/* cat: Z=صفر U=آحاد T=عشرات E=11..19 H=مئات K=آلاف MH=مضاعف«مية» MK=مضاعف«آلاف» */
const NUM_WORDS = {};
function addNum(cat, val, words){
  for (const w of words){ const k = norm(w).replace(/\s/g,''); if (k && !(k in NUM_WORDS)) NUM_WORDS[k]={cat,val}; }
}
addNum('Z',0,['صفر','سفر','زيرو']);
addNum('U',1,['واحد','واحده','وحد','احد','احده','وحده']);
addNum('U',2,['اتنين','اثنين','تنين','اتنان','اثنان']);
addNum('U',3,['تلاته','ثلاثه','تلات','ثلاث','تلاثه']);
addNum('U',4,['اربعه','اربع','ربعه']);
addNum('U',5,['خمسه','خمس']);
addNum('U',6,['سته','ست']);
addNum('U',7,['سبعه','سبع']);
addNum('U',8,['تمانيه','ثمانيه','تمانه','تمان','ثمان','تمنيه']);
addNum('U',9,['تسعه','تسع']);
addNum('T',10,['عشره','عشر']);
addNum('E',11,['حداشر','احداشر','احدعشر','حدعشر']);
addNum('E',12,['اتناشر','اثناشر','اتنعشر','اثناعشر']);
addNum('E',13,['تلاتاشر','ثلاثتاشر','تلتاشر','تلاتهعشر']);
addNum('E',14,['اربعتاشر','اربعتشر','اربعهعشر']);
addNum('E',15,['خمستاشر','خمستشر','خمسهعشر']);
addNum('E',16,['ستاشر','ستشر','ستهعشر']);
addNum('E',17,['سبعتاشر','سبعتشر','سبعهعشر']);
addNum('E',18,['تمنتاشر','تمانتاشر','تمانيهعشر']);
addNum('E',19,['تسعتاشر','تسعتشر','تسعهعشر']);
addNum('T',20,['عشرين']);
addNum('T',30,['تلاتين','ثلاثين']);
addNum('T',40,['اربعين','ربعين']);
addNum('T',50,['خمسين']);
addNum('T',60,['ستين']);
addNum('T',70,['سبعين']);
addNum('T',80,['تمانين','ثمانين']);
addNum('T',90,['تسعين']);
addNum('MH',100,['ميه','مايه','مئه','مايت','ميت']);
addNum('H',200,['ميتين','مئتين','متين','مايتين']);
addNum('H',300,['تلتميه','ثلثمايه','تلاتميه','تلتمايه','ثلاثمئه']);
addNum('H',400,['ربعميه','اربعميه','اربعمايه','ربعمايه']);
addNum('H',500,['خمسميه','خمسمايه','خمسمئه']);
addNum('H',600,['ستميه','ستمايه','ستمئه']);
addNum('H',700,['سبعميه','سبعمايه','سبعمئه']);
addNum('H',800,['تمنميه','تمانميه','تمنمايه']);
addNum('H',900,['تسعميه','تسعمايه','تسعمئه']);
addNum('K',2000,['الفين','الفان']);
addNum('MK',1000,['الاف','الالاف']);
/* «ألف» ليها معنيين: حرف أ أو رقم 1000 -> تتحدد حسب السياق */
const DUAL_ALEF = new Set(['الف']);

const SEPARATORS = new Set(['لوحه','لوحات','اللوحه','التاليه','التالي','بعدين','كمان','تاني','التاني','خلاص','تمام','نقطه','جديده','جديد','اوك','ok','next','ثم']);
const IGNORE = new Set(['رقم','رقمها','حروف','حروفها','ارقام','ارقامها','هو','ال','يعني','اه','امم','ممم','من','في','علي','عن','مع','ده','دي','دول','كده','كان','بس','مش','لسه','هنا','احنا','انا','انت','ايوه','ايوا','والله','طيب','ماشي','شويه','واحده؟','هيه']);

/* ---------- أدوات ---------- */
function levenshtein(a,b){
  if (a===b) return 0;
  const m=a.length, n=b.length;
  if (!m||!n) return m||n;
  let prev=new Array(n+1), cur=new Array(n+1);
  for (let j=0;j<=n;j++) prev[j]=j;
  for (let i=1;i<=m;i++){
    cur[0]=i;
    for (let j=1;j<=n;j++) cur[j]=Math.min(prev[j]+1, cur[j-1]+1, prev[j-1]+(a[i-1]===b[j-1]?0:1));
    const tmp=prev; prev=cur; cur=tmp;
  }
  return prev[n];
}
const LETTER_KEYS = [...W2L.keys()].filter(k=>k.length>=2);
function fuzzyLetter(tok){
  if (tok.length<2 || tok.length>5) return null;
  let best=null, bd=99, bo=9;
  for (const k of LETTER_KEYS){
    if (Math.abs(k.length-tok.length)>1) continue;
    const d = levenshtein(tok,k);
    if (d>1) continue;
    const off = OFFICIAL_SET.has(W2L.get(k)) ? 0 : 1;
    if (d<bd || (d===bd && off<bo)){ bd=d; bo=off; best=k; }
  }
  return best ? W2L.get(best) : null;
}
const NUM_KEYS = Object.keys(NUM_WORDS).filter(k=>k.length>=4);
function fuzzyNumber(tok){
  if (tok.length<4) return null;
  let best=null, bd=99;
  for (const k of NUM_KEYS){
    if (Math.abs(k.length-tok.length)>1) continue;
    const d = levenshtein(tok,k);
    if (d<bd){ bd=d; best=k; }
  }
  return (bd<=1 && best) ? {key:best, ...NUM_WORDS[best]} : null;
}
/* هل التوكن يتهجّى لـ3 حروف لوحة؟ (ربك -> ر ب ك) */
function spell3(tok){
  if (tok.length!==3) return null;
  const out=[];
  for (const ch of tok){ if(!SPELL_SET.has(ch)) return null; out.push(ch); }
  return out;
}

/* ---------- تصنيف التوكن ---------- */
function classify(t){
  if (!t) return null;
  if (/^\d+$/.test(t)) return {k:'digits', v:t, src:t};
  if (/\d/.test(t)) return {k:'mixed', v:t, src:t};
  if (IGNORE.has(t)) return null;
  if (SEPARATORS.has(t)) return {k:'sep', src:t};

  if (DUAL_ALEF.has(t)) return {k:'letter', v:'ا', alt:null, dual:{cat:'K',val:1000}, src:t};
  if (W2L.has(t))       return {k:'letter', v:W2L.get(t), alt:spell3(t), src:t};
  if (t in NUM_WORDS)   return {k:'num', cat:NUM_WORDS[t].cat, val:NUM_WORDS[t].val, src:t};

  if (t.length>1 && t[0]==='و'){
    const r=t.slice(1);
    if (r in NUM_WORDS) return {k:'num', cat:NUM_WORDS[r].cat, val:NUM_WORDS[r].val, src:t};
    if (DUAL_ALEF.has(r)) return {k:'num', cat:'K', val:1000, src:t};
    if (W2L.has(r))     return {k:'letter', v:W2L.get(r), alt:spell3(t), src:t};
  }
  if (t.length>2 && t.startsWith('ال')){
    const r=t.slice(2);
    if (r in NUM_WORDS) return {k:'num', cat:NUM_WORDS[r].cat, val:NUM_WORDS[r].val, src:t};
    if (W2L.has(r))     return {k:'letter', v:W2L.get(r), alt:spell3(r), src:t};
  }

  const sp = spell3(t);
  if (sp) return {k:'spell', v:sp, src:t};

  const fl = fuzzyLetter(t);
  if (fl) return {k:'letter', v:fl, alt:null, src:t};
  const fn = fuzzyNumber(t);
  if (fn) return {k:'num', cat:fn.cat, val:fn.val, src:t};
  return {k:'noise', src:t};
}

function tokenize(text){
  const n = norm(text);
  if (!n) return [];
  const out=[];
  for (const p of n.split(' ')){
    if (!p) continue;
    if (/\d/.test(p) && /[\u0621-\u064A]/.test(p)){
      for (const c of (p.match(/\d+|[\u0621-\u064A]+/g)||[])) out.push(c);
    } else out.push(p);
  }
  return out.map(classify).filter(Boolean);
}

/* ---------- تجميع عبارة رقمية ---------- */
function numberPhrase(toks, i){
  let th=0, hu=0, te=0, un=null, teen=null, last=null, used=0;
  const canFollow = (c)=>{
    if (last===null) return true;
    if (last==='K') return c==='H'||c==='U'||c==='T'||c==='E';
    if (last==='H') return c==='U'||c==='T'||c==='E';
    if (last==='U') return c==='T';
    return false;
  };
  while (i+used < toks.length){
    const t = toks[i+used];
    if (t.k!=='num') break;
    const c=t.cat;
    if (c==='Z'){ if(last!==null) break; un=0; last='Z'; used++; break; }
    if (c==='MH'){
      if (last==='U' && un!=null){ hu=un*100; un=null; last='H'; used++; continue; }
      if (last===null || last==='K'){ hu=100; last='H'; used++; continue; }
      break;
    }
    if (c==='MK'){
      if (last==='U' && un!=null){ th=un*1000; un=null; last='K'; used++; continue; }
      break;
    }
    if (!canFollow(c)) break;
    if (c==='K'){ th=t.val; last='K'; used++; continue; }
    if (c==='H'){ hu=t.val; last='H'; used++; continue; }
    if (c==='E'){ teen=t.val; last='E'; used++; continue; }
    if (c==='T'){ te=t.val; last='T'; used++; continue; }
    if (c==='U'){ un=t.val; last='U'; used++; continue; }
    break;
  }
  if (!used) return null;
  const val = (teen!=null) ? th+hu+teen : th+hu+te+(un||0);
  return { used, str:String(val) };
}

/* ---------- حالة التجميع ---------- */
function newState(){ return { lt:[], digits:'' }; }
function cloneState(s){ return { lt:s.lt.map(o=>({v:o.v, alt:o.alt?[...o.alt]:null})), digits:s.digits }; }

/* يحاول يوصل لـ3 حروف: يوسّع التوكنز اللي تتهجّى (دال -> د ا ل) لو محتاج */
function resolveLetters(lt){
  const base = lt.map(o=>o.v);
  if (base.length===3 || base.length===0) return base;
  const n=lt.length;
  if (n<=6){
    let best=null, bestExp=99;
    for (let mask=1; mask<(1<<n); mask++){
      const out=[]; let exp=0, ok=true;
      for (let i=0;i<n;i++){
        if (mask & (1<<i)){
          if (!lt[i].alt){ ok=false; break; }
          out.push(...lt[i].alt); exp++;
        } else out.push(lt[i].v);
        if (out.length>3){ ok=false; break; }
      }
      if (ok && out.length===3 && exp<bestExp){ bestExp=exp; best=out; }
    }
    if (best) return best;
  }
  return base.slice(0,3);
}

/* ---------- المحرك ---------- */
function parseChunk(text, stateIn){
  const st = cloneState(stateIn||newState());
  const toks = tokenize(text);
  const plates = [];

  const flush = ()=>{
    if (!st.lt.length && !st.digits) return;
    const L = resolveLetters(st.lt);
    const D = st.digits;
    const full = (L.length===3 && D.length>=4);
    plates.push({ letters:L.slice(0,3), digits:D.slice(0,4), complete:full });
    st.lt=[]; st.digits = D.length>4 ? D.slice(4) : '';
  };
  const tryEmit = ()=>{
    if (st.digits.length>=4 && resolveLetters(st.lt).length===3) flush();
  };

  for (let i=0;i<toks.length;i++){
    const t = toks[i];

    if (t.k==='sep'){ flush(); continue; }
    if (t.k==='noise') continue;

    if (t.k==='mixed'){
      const sub = (t.v.match(/\d+|[\u0621-\u064A]+/g)||[]).join(' ');
      const r = parseChunk(sub, st);
      plates.push(...r.plates);
      st.lt = r.state.lt; st.digits = r.state.digits;
      continue;
    }

    if (t.k==='letter' || t.k==='spell'){
      /* «ألف» وسط الأرقام = 1000 مش حرف */
      if (t.dual && (st.digits.length>0 || st.lt.length>=3)){
        const ph = numberPhrase([{k:'num',cat:t.dual.cat,val:t.dual.val}, ...toks.slice(i+1)], 0);
        if (ph){ st.digits += ph.str; i += ph.used-1; tryEmit(); continue; }
      }
      const adding = (t.k==='spell') ? t.v.length : 1;
      if (st.digits.length>0 && resolveLetters(st.lt).length>=3) flush();
      if (st.lt.length + adding > 3 && st.digits.length===0) flush();
      if (t.k==='spell') st.lt.push(...t.v.map(v=>({v,alt:null})));
      else st.lt.push({v:t.v, alt:t.alt});
      tryEmit();
      continue;
    }

    if (t.k==='digits'){
      st.digits += t.v;
      tryEmit();
      if (st.digits.length>8) st.digits = st.digits.slice(0,4);
      continue;
    }

    if (t.k==='num'){
      const ph = numberPhrase(toks, i);
      if (ph){ st.digits += ph.str; i += ph.used-1; tryEmit(); }
      continue;
    }
  }
  return { plates, state: st };
}

function scoreResult(r){
  let s=0;
  for (const p of r.plates) s += p.complete ? 100 : -30;
  s += resolveLetters(r.state.lt).length*4 + Math.min(r.state.digits.length,4)*3;
  return s;
}

const PlateEngine = { norm, tokenize, parseChunk, newState, cloneState, resolveLetters,
                      scoreResult, OFFICIAL, OFFICIAL_SET, LAT2AR, toWestDigits, W2L, NUM_WORDS };
if (typeof window!=='undefined') window.PlateEngine = PlateEngine;
})();
