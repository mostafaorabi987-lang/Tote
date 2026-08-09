/* ================================================================
   بوابة العربي - منطق التطبيق
   ================================================================ */
(function(){
'use strict';
const PE = window.PlateEngine;
const $  = id => document.getElementById(id);

/* ---------------- تخزين دائم (يشتغل في كل البيئات) ---------------- */
const Store = (()=>{
  const mem = {};
  const hasWS = (typeof window.storage!=='undefined' && window.storage && typeof window.storage.get==='function');
  let hasLS = false;
  try { localStorage.setItem('__t','1'); localStorage.removeItem('__t'); hasLS = true; } catch(e){ hasLS = false; }
  return {
    async get(k, def){
      try{
        if (hasWS){ const r = await window.storage.get(k); return r ? JSON.parse(r.value) : def; }
        if (hasLS){ const v = localStorage.getItem(k); return v==null ? def : JSON.parse(v); }
      }catch(e){}
      return (k in mem) ? mem[k] : def;
    },
    async set(k, v){
      mem[k]=v;
      try{
        if (hasWS){ await window.storage.set(k, JSON.stringify(v)); return true; }
        if (hasLS){ localStorage.setItem(k, JSON.stringify(v)); return true; }
      }catch(e){}
      return false;
    }
  };
})();

const K = { WANTED:'arb_wanted', LOG:'arb_log', MATCH:'arb_match', CFG:'arb_cfg' };

/* ---------------- الحالة ---------------- */
const S = {
  cfg: { user:'elaraby', pass:'elaraby', dark:false, fast:false, sound:true },
  wanted: [],          /* [{L,D,key,name,type,vin}] */
  wmap: new Map(),
  log: [],             /* كل الفحوصات */
  match: [],           /* المطابقات */
  session: [],         /* لوحات الجلسة الحالية */
  view: 'scan',
  listening: false,
  lastPlate: '', lastPlateTs: 0
};

/* ---------------- أدوات عامة ---------------- */
const pad = n => String(n).padStart(2,'0');
function fmtDate(ts){
  const d = new Date(ts);
  return `${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function toast(msg, kind){
  const t = document.createElement('div');
  t.className = 'toast' + (kind ? ' '+kind : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(()=>{ t.style.opacity='0'; t.style.transition='opacity .25s'; setTimeout(()=>t.remove(),260); }, 2300);
}
function normKey(letters, digits){
  return letters.replace(/\s/g,'') + '#' + String(parseInt(digits,10)||0);
}
function beep(times){
  if (!S.cfg.sound) return;
  try{
    const C = window.AudioContext || window.webkitAudioContext; if(!C) return;
    const ctx = new C(); let t = ctx.currentTime;
    for (let i=0;i<(times||1);i++){
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type='square'; o.frequency.setValueAtTime(i%2?760:980, t);
      g.gain.setValueAtTime(.0001,t); g.gain.exponentialRampToValueAtTime(.22,t+.02);
      g.gain.exponentialRampToValueAtTime(.0001,t+.20);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t+.22);
      t += .26;
    }
    setTimeout(()=>{ try{ctx.close();}catch(e){} }, 1600);
  }catch(e){}
}
function buzz(p){ try{ navigator.vibrate && navigator.vibrate(p); }catch(e){} }

/* ---------------- نوافذ ---------------- */
function closeOv(){ $('ovRoot').innerHTML=''; }
function showModal(html, cls){
  $('ovRoot').innerHTML =
    `<div class="ov" data-x="1"><div class="modal ${cls||''}">${html}</div></div>`;
  $('ovRoot').querySelector('.ov').addEventListener('click', e=>{ if(e.target.dataset.x) closeOv(); });
  const c = $('ovRoot').querySelector('[data-close]');
  if (c) c.addEventListener('click', closeOv);
}
function showSheet(html){
  $('ovRoot').innerHTML =
    `<div class="sheet-ov" data-x="1"><div class="sheet"><div class="grab"></div>${html}</div></div>`;
  $('ovRoot').querySelector('.sheet-ov').addEventListener('click', e=>{ if(e.target.dataset.x) closeOv(); });
}
const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* ---------------- بناء خريطة المطلوب ---------------- */
function rebuildWanted(){
  S.wmap = new Map();
  for (const w of S.wanted){
    S.wmap.set(w.key, w);
    S.wmap.set(w.L + '#' + w.D, w);
  }
}
function findWanted(letters, digits){
  return S.wmap.get(normKey(letters,digits)) || S.wmap.get(letters+'#'+digits) || null;
}

/* ================================================================
   العرض
   ================================================================ */
const IC_OK  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.4 12.3l2.5 2.5 4.7-5"/></svg>';
const IC_BAD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2M12 16.4h.01"/></svg>';
const IC_WARN= '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';

function renderScan(){
  const tb = $('tbScan'), em = $('tbEmpty');
  const rows = S.session.slice(-40).reverse();
  if (!rows.length){ tb.innerHTML=''; em.classList.remove('hide'); }
  else {
    em.classList.add('hide');
    tb.innerHTML = rows.map(r=>{
      const cls = r.wanted ? 'wanted' : (r.complete ? 'ok' : 'bad');
      const ic  = r.wanted ? IC_WARN : (r.complete ? IC_OK : IC_BAD);
      return `<tr class="${cls}" data-k="${esc(r.id)}"><td>${r.L.split('').join(' ')}</td><td>${esc(r.D||'—')}</td><td class="st">${ic}</td></tr>`;
    }).join('');
    tb.querySelectorAll('tr').forEach(tr=>tr.addEventListener('click',()=>openRow(tr.dataset.k)));
  }
  $('cnSession').textContent = S.session.length;
}

function renderWanted(){
  const box = $('wList');
  if (!S.match.length){
    box.innerHTML = `<div class="empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>
      <b>مفيش مطابقات لحد دلوقتي</b>
      ارفع ملف اللوحات المطلوبة من أيقونة الملف فوق،<br>وابدأ الفحص الصوتي
    </div>`;
    $('wSub').textContent = `قاعدة البيانات: ${S.wanted.length} لوحة مطلوبة`;
    return;
  }
  $('wSub').textContent = `${S.match.length} مطابقة — قاعدة البيانات: ${S.wanted.length} لوحة`;
  box.innerHTML = S.match.slice().reverse().map(m=>`
    <div class="wcard">
      <div class="top">
        <span class="plate">${m.L.split('').join('')}${m.D}</span>
        <span class="tag">مطلوبة ${IC_WARN}</span>
      </div>
      <div class="ln"><i>الجهة:</i> ${esc(m.name||'—')}</div>
      <div class="ln"><i>النوع:</i> ${esc(m.type||'—')}</div>
      <div class="ln"><i>رقم الشاسية:</i> ${esc(m.vin||'—')}</div>
      <div class="dt">${fmtDate(m.t)}</div>
    </div>`).join('');
}

function renderAll(){
  const cutoff = Date.now() - 48*3600*1000;
  const rows = S.log.filter(r=>r.t>=cutoff).slice().reverse();
  const box = $('aList');
  if (!rows.length){
    box.innerHTML = `<div class="empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 3h6v3H9zM8 11h8M8 15h5"/></svg>
      <b>السجل فاضي</b>
      كل لوحة تتفحص هتتسجل هنا لمدة 48 ساعة
    </div>` + settingsLink();
    const s0 = box.querySelector('#lnkSet'); if (s0) s0.addEventListener('click', openSettings);
    return;
  }
  box.innerHTML = rows.map(r=>`
    <div class="row-card">
      <span class="plate">${r.L}${r.D}</span>
      <span class="mid"><span class="badge ${r.wanted?'w':''}">${r.wanted?'مطلوبة':'سليمة'} ${r.wanted?IC_WARN:IC_OK}</span></span>
      <span class="date">${fmtDate(r.t)}</span>
    </div>`).join('') + settingsLink();
  const sl = box.querySelector('#lnkSet'); if (sl) sl.addEventListener('click', openSettings);
}
function settingsLink(){
  return `<div style="text-align:center;margin:18px 0 4px"><button id="lnkSet" style="color:var(--muted);font-size:13px;font-weight:700;padding:8px 14px">الإعدادات وبيانات الدخول</button></div>`;
}

function render(){
  $('vScan').classList.toggle('hide', S.view!=='scan');
  $('vWanted').classList.toggle('hide', S.view!=='wanted');
  $('vAll').classList.toggle('hide', S.view!=='all');
  document.querySelectorAll('.nb').forEach(b=>b.classList.toggle('on', b.dataset.v===S.view));
  if (S.view==='scan') renderScan();
  if (S.view==='wanted') renderWanted();
  if (S.view==='all') renderAll();
}

/* ================================================================
   تسجيل لوحة
   ================================================================ */
async function addPlate(letters, digits, complete, silent){
  const L = letters.join('');
  const D = digits || '';
  const now = Date.now();

  if (complete){
    const sig = L+D;
    if (sig===S.lastPlate && now - S.lastPlateTs < 2500) return;
    S.lastPlate = sig; S.lastPlateTs = now;
  }

  const hit = complete ? findWanted(L, D) : null;
  const rec = { id:'p'+now+'_'+Math.random().toString(36).slice(2,6), L, D, t:now,
                complete:!!complete, wanted:!!hit,
                name:hit?hit.name:'', type:hit?hit.type:'', vin:hit?hit.vin:'' };

  S.session.push(rec);
  if (complete){
    S.log.push(rec);
    if (S.log.length>3000) S.log = S.log.slice(-2000);
    await Store.set(K.LOG, S.log);
  }
  if (hit){
    S.match.push(rec);
    if (S.match.length>1500) S.match = S.match.slice(-1000);
    await Store.set(K.MATCH, S.match);
    if (!silent) alertWanted(rec);
  }
  if (S.view==='scan') renderScan(); else render();
}

const IC_TRI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4.2M12 17h.01"/></svg>';

function alertWanted(rec){
  beep(3); buzz([220,90,220,90,320]);
  pauseForWanted();
  showModal(`
    <div class="dt-ic">${IC_TRI}</div>
    <div class="dt-title">تم رصد لوحة مطلوبة</div>
    <div class="dt-plate">${rec.L} ${rec.D}</div>
    <div class="dt-row"><span class="lb">الجهة</span><span class="vl ar">${esc(rec.name||'—')}</span></div>
    <div class="dt-row"><span class="lb">رقم الشاسية</span><span class="vl">${esc(rec.vin||'—')}</span></div>
    <div class="dt-row"><span class="lb">نوع المركبة</span><span class="vl">${esc(rec.type||'—')}</span></div>
    <button class="dt-close" data-close>
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      إغلاق
    </button>`, 'detect');
}

function openRow(id){
  const r = S.session.find(x=>x.id===id); if(!r) return;
  showModal(`
    <div class="mp">${r.L.split('').join(' ')} <span class="ltr">${(r.D||'').split('').join(' ')}</span></div>
    <div class="mline">الحالة: <i>${r.wanted?'مطلوبة':(r.complete?'سليمة':'ناقصة — أعد النطق')}</i></div>
    ${r.wanted?`<div class="mline">مطلوب لدى: <i>${esc(r.name||'—')}</i></div>
                <div class="mline">رقم الشاسية: <i>${esc(r.vin||'-')}</i></div>
                <div class="mline">نوع المركبة: <i>${esc(r.type||'-')}</i></div>`:''}
    <div class="mline">الوقت: <i>${fmtDate(r.t)}</i></div>
    <button class="close" style="color:var(--bad)" id="delRow">حذف من الجلسة</button>
    <button class="close" data-close>إغلاق</button>`);
  $('delRow').addEventListener('click', ()=>{
    S.session = S.session.filter(x=>x.id!==id);
    closeOv(); renderScan();
  });
}

/* --- يكمل في الجزء التالي --- */

/* ================================================================
   محرك الاستماع الصوتي
   ================================================================ */
const SRClass = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, want = false, procIdx = 0, pending = PE.newState();
let idleTimer = null, restartTimer = null, audioCtx = null, analyser = null, micStream = null, volRAF = 0;
let fbMeter = false, fbLevel = 0, fbTimer = 0, alertPaused = false;

/* مؤشر صوت بديل لو المتصفح مانع getUserMedia (مثلاً فتح الملف مباشرة) */
function startFallbackMeter(){
  fbMeter = true; fbLevel = 8;
  clearInterval(fbTimer);
  fbTimer = setInterval(()=>{
    if (!want){ clearInterval(fbTimer); setVol(0); return; }
    fbLevel = Math.max(6, fbLevel * 0.82 + (Math.random()*6 - 3));
    setVol(fbLevel);
  }, 120);
}
function fbPing(){ if (fbMeter) fbLevel = Math.min(99, 55 + Math.random()*44); }

function setVol(p){
  const v = Math.max(0, Math.min(100, Math.round(p)));
  $('volFill').style.width = v + '%';
  $('volPc').textContent = v + '%';
}

async function startMeter(){
  try{
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    micStream = await navigator.mediaDevices.getUserMedia({ audio:{ echoCancellation:true, noiseSuppression:true } });
    const C = window.AudioContext || window.webkitAudioContext;
    audioCtx = new C();
    if (audioCtx.state==='suspended') await audioCtx.resume();
    const src = audioCtx.createMediaStreamSource(micStream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512; analyser.smoothingTimeConstant = .55;
    src.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    let shown = 0;
    const loop = ()=>{
      if (!want){ setVol(0); return; }
      analyser.getByteTimeDomainData(buf);
      let sum=0;
      for (let i=0;i<buf.length;i++){ const d=(buf[i]-128)/128; sum += d*d; }
      const rms = Math.sqrt(sum/buf.length);
      const target = Math.min(100, rms*470);
      shown = shown*0.55 + target*0.45;
      setVol(shown);
      volRAF = requestAnimationFrame(loop);
    };
    loop();
    return true;
  }catch(e){ return false; }
}
function stopMeter(){
  cancelAnimationFrame(volRAF); clearInterval(fbTimer); fbMeter=false;
  try{ micStream && micStream.getTracks().forEach(t=>t.stop()); }catch(e){}
  try{ audioCtx && audioCtx.close(); }catch(e){}
  micStream=null; audioCtx=null; analyser=null;
  setVol(0);
}

function clearIdle(){ if (idleTimer){ clearTimeout(idleTimer); idleTimer=null; } }
function armIdle(){
  clearIdle();
  const wait = S.cfg.fast ? 900 : 2000;
  idleTimer = setTimeout(()=>{
    const L = PE.resolveLetters(pending.lt);
    if (L.length || pending.digits){
      addPlate(L.slice(0,3), pending.digits.slice(0,4), false);
      pending = PE.newState();
    }
  }, wait);
}

/* معالجة نتيجة نهائية مع اختيار أفضل بديل */
function handleFinal(alts){
  let best = null, bestScore = -1e9;
  for (const a of alts){
    if (!a || !a.trim()) continue;
    const r = PE.parseChunk(a, pending);
    const sc = PE.scoreResult(r);
    if (sc > bestScore){ bestScore = sc; best = r; }
  }
  if (!best) return;
  for (const p of best.plates){
    if (!p.letters.length && !p.digits) continue;
    addPlate(p.letters, p.digits, p.complete);
  }
  pending = best.state;
  armIdle();
}

function startRec(){
  if (!SRClass) return;
  try{
    rec = new SRClass();
    rec.lang = 'ar-EG';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    procIdx = 0;

    rec.onstart = ()=>{ procIdx = 0; };

    rec.onresult = (ev)=>{
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++){
        const r = ev.results[i];
        if (r.isFinal){
          if (i < procIdx) continue;
          procIdx = i + 1;
          const alts = [];
          for (let j=0;j<r.length;j++) alts.push(r[j].transcript);
          clearIdle();
          handleFinal(alts);
        } else {
          interim += r[0].transcript + ' ';
        }
        fbPing();
      }
      const liveEl = $('liveTxt');
      if (interim.trim()) liveEl.textContent = interim.trim();
    };

    rec.onerror = (e)=>{
      const err = e.error || '';
      if (err==='not-allowed' || err==='service-not-allowed'){
        want = false; updateMicUI(); stopMeter();
        toast('لازم تسمح باستخدام الميكروفون من إعدادات المتصفح', 'err');
        return;
      }
      if (err==='audio-capture'){
        stopMeter(); startFallbackMeter();
      }
      if (err==='network'){
        toast('التعرّف على الكلام محتاج إنترنت', 'err');
      }
    };

    rec.onend = ()=>{
      if (want){
        clearTimeout(restartTimer);
        restartTimer = setTimeout(()=>{ if (want) { try{ rec.start(); }catch(e){ try{ startRec(); }catch(_){} } } }, 220);
      }
    };

    rec.start();
  }catch(e){
    toast('تعذّر تشغيل الاستماع — جرّب تاني', 'err');
  }
}

async function startSession(){
  alertPaused = false;
  if (!SRClass){
    showModal(`<div class="mtag">${IC_BAD} المتصفح غير مدعوم</div>
      <div class="mline">التعرّف على الكلام مش شغال في المتصفح ده.</div>
      <div class="mline">افتح البرنامج من <b>جوجل كروم</b> على أندرويد أو من كروم/إيدج على الكمبيوتر.</div>
      <div class="mline">تقدر برضه تدخل اللوحات يدويًا من زرار «لوحات الجلسة».</div>
      <button class="close" data-close>تمام</button>`,'alarm');
    return;
  }
  want = true;
  pending = PE.newState();
  updateMicUI();
  $('liveTxt').textContent = 'بيسمع… انطق اللوحة: حروف الأول وبعدين الأرقام';
  const ok = await startMeter();
  if (!ok) startFallbackMeter();
  startRec();
}

function stopSession(){
  want = false;
  clearIdle(); clearTimeout(restartTimer);
  try{ rec && rec.stop(); }catch(e){}
  const L = PE.resolveLetters(pending.lt);
  if (L.length || pending.digits){
    addPlate(L.slice(0,3), pending.digits.slice(0,4), L.length===3 && pending.digits.length>=4);
  }
  pending = PE.newState();
  stopMeter();
  updateMicUI();
  $('liveTxt').textContent = 'الجلسة وقفت. اضغط «بدء الجلسة الصوتية» عشان تكمل';
}

/* عند رصد لوحة مطلوبة: يوقف الاستماع لحد ما المستخدم يضغط استئناف */
function pauseForWanted(){
  if (!want) return;
  want = false;
  clearIdle(); clearTimeout(restartTimer);
  try{ rec && rec.stop(); }catch(e){}
  pending = PE.newState();
  stopMeter();
  alertPaused = true;
  updateMicUI();
  $('liveTxt').textContent = 'الفحص متوقف — راجع بيانات اللوحة واضغط استئناف';
}

const SVG_MIC   = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8"/></svg>';
const SVG_TRI   = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4.2M12 17h.01"/></svg>';
const SVG_CHECK = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5.2 5.2L20 6.6"/></svg>';
const SVG_PLAY  = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>';
const SVG_STOP  = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>';

function updateMicUI(){
  const bar = $('micBar');
  bar.classList.toggle('live',  want);
  bar.classList.toggle('alarm', !want && alertPaused);
  if (alertPaused && !want){
    $('micTitle').textContent = 'استئناف الفحص الصوتي';
    $('micSub').textContent   = 'متوقف حتى تضغط استئناف';
    $('btnMic').innerHTML  = SVG_TRI;
    $('btnMic2').innerHTML = SVG_CHECK;
  } else {
    $('micTitle').textContent = want ? 'إيقاف الجلسة الصوتية' : 'بدء الجلسة الصوتية';
    $('micSub').textContent   = want ? 'يستمع الآن' : 'جاهز للاستماع والتعبئة التلقائية';
    $('btnMic').innerHTML  = SVG_MIC;
    $('btnMic2').innerHTML = want ? SVG_STOP : SVG_PLAY;
  }
  S.listening = want;
}
function toggleSession(){
  if (want) { alertPaused = false; stopSession(); }
  else { alertPaused = false; startSession(); }
}

/* ================================================================
   قراءة ملفات الإكسل (xlsx) و CSV بدون أي مكتبات خارجية
   ================================================================ */
async function inflateRaw(bytes){
  if (typeof DecompressionStream === 'undefined') throw new Error('nozip');
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function unzip(u8){
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= 0 && i > u8.length - 66000; i--){
    if (dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ملف غير صالح');
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let n = 0; n < count; n++){
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const cSize  = dv.getUint32(off + 20, true);
    const nLen   = dv.getUint16(off + 28, true);
    const xLen   = dv.getUint16(off + 30, true);
    const cLen   = dv.getUint16(off + 32, true);
    const lho    = dv.getUint32(off + 42, true);
    const name   = new TextDecoder('utf-8').decode(u8.subarray(off + 46, off + 46 + nLen));
    const lnLen  = dv.getUint16(lho + 26, true);
    const lxLen  = dv.getUint16(lho + 28, true);
    const dStart = lho + 30 + lnLen + lxLen;
    const data   = u8.subarray(dStart, dStart + cSize);
    if (/\.xml$/i.test(name) || /rels$/i.test(name)){
      out[name] = (method === 0) ? data : await inflateRaw(data);
    }
    off += 46 + nLen + xLen + cLen;
  }
  return out;
}
function xmlDoc(bytes){
  return new DOMParser().parseFromString(new TextDecoder('utf-8').decode(bytes), 'application/xml');
}
function colIdx(ref){
  const m = /^([A-Z]+)/.exec(ref || ''); if (!m) return 0;
  let n = 0; for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
async function readXlsx(file){
  const files = await unzip(new Uint8Array(await file.arrayBuffer()));
  let shared = [];
  if (files['xl/sharedStrings.xml']){
    const d = xmlDoc(files['xl/sharedStrings.xml']);
    shared = [...d.getElementsByTagName('si')].map(si =>
      [...si.getElementsByTagName('t')].map(t => t.textContent).join(''));
  }
  const sheetNames = Object.keys(files)
    .filter(k => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a,b)=> (parseInt(a.match(/(\d+)/)[1]) - parseInt(b.match(/(\d+)/)[1])));
  if (!sheetNames.length) throw new Error('مفيش شيتات في الملف');
  const rows = [];
  const doc = xmlDoc(files[sheetNames[0]]);
  for (const row of doc.getElementsByTagName('row')){
    const arr = [];
    for (const c of row.getElementsByTagName('c')){
      const i = colIdx(c.getAttribute('r'));
      const t = c.getAttribute('t');
      let v = '';
      if (t === 'inlineStr'){
        v = [...c.getElementsByTagName('t')].map(x=>x.textContent).join('');
      } else {
        const vn = c.getElementsByTagName('v')[0];
        v = vn ? vn.textContent : '';
        if (t === 's') v = shared[parseInt(v,10)] ?? '';
      }
      arr[i] = String(v);
    }
    for (let i=0;i<arr.length;i++) if (arr[i]===undefined) arr[i]='';
    if (arr.some(x => String(x).trim() !== '')) rows.push(arr);
  }
  return rows;
}
function parseCSV(text){
  text = text.replace(/^\uFEFF/, '');
  const first = (text.split(/\r?\n/)[0] || '');
  const delim = (first.split(';').length > first.split(',').length) ? ';'
              : (first.split('\t').length > first.split(',').length ? '\t' : ',');
  const rows = []; let row = [], cell = '', q = false;
  for (let i=0;i<text.length;i++){
    const ch = text[i];
    if (q){
      if (ch === '"'){ if (text[i+1] === '"'){ cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else {
      if (ch === '"') q = true;
      else if (ch === delim){ row.push(cell); cell=''; }
      else if (ch === '\n'){ row.push(cell); cell=''; if (row.some(x=>x.trim()!=='')) rows.push(row); row=[]; }
      else if (ch !== '\r') cell += ch;
    }
  }
  row.push(cell);
  if (row.some(x=>x.trim()!=='')) rows.push(row);
  return rows;
}

/* ---------- تحويل صفوف الملف إلى قائمة مطلوب ---------- */
const H_PLATE = ['اللوحه','لوحه','رقم اللوحه','اللوحة','لوحة','رقم اللوحة','plate','platenumber','رقم لوحه','رقم المركبه','لوحة المركبة'];
const H_LET   = ['الحروف','حروف','letters','حروف اللوحه','حروف اللوحة'];
const H_NUM   = ['الارقام','ارقام','numbers','ارقام اللوحه','الأرقام'];
const H_NAME  = ['البنك','الجهه','الجهة','المالك','الاسم','اسم','مطلوب لدي','bank','name','owner','جهه الطلب'];
const H_TYPE  = ['النوع','نوع المركبه','نوع المركبة','type','model','الموديل','السياره','السيارة'];
const H_VIN   = ['الشاسيه','رقم الشاسيه','رقم الشاسية','chassis','vin','الهيكل'];

function hnorm(s){ return PE.norm(s).replace(/\s+/g,' ').trim(); }
function findCol(header, list){
  for (let i=0;i<header.length;i++){
    const h = hnorm(header[i]).toLowerCase();
    if (!h) continue;
    for (const w of list){ if (h === hnorm(w).toLowerCase()) return i; }
  }
  for (let i=0;i<header.length;i++){
    const h = hnorm(header[i]).toLowerCase();
    if (!h) continue;
    for (const w of list){ if (h.includes(hnorm(w).toLowerCase())) return i; }
  }
  return -1;
}
/* يفصل نص اللوحة إلى حروف + أرقام */
function splitPlate(raw){
  let s = PE.toWestDigits(String(raw||''))
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g,'')
    .toUpperCase();
  let letters = '', digits = '';
  for (const ch of s){
    if (/[0-9]/.test(ch)) digits += ch;
    else if (/[\u0621-\u064A]/.test(ch)) letters += ch;
    else if (PE.LAT2AR[ch]) letters += PE.LAT2AR[ch];
  }
  letters = PE.norm(letters).replace(/\s/g,'');
  return { letters, digits };
}
function rowsToWanted(rows){
  if (!rows.length) return { list:[], skipped:0 };
  let header = rows[0].map(x=>String(x||''));
  let hasHeader = false;
  const probe = header.map(h=>hnorm(h).toLowerCase()).join('|');
  for (const w of [...H_PLATE,...H_LET,...H_NAME,...H_VIN,...H_TYPE,...H_NUM]){
    if (probe.includes(hnorm(w).toLowerCase())){ hasHeader = true; break; }
  }
  let iP=-1,iL=-1,iN=-1,iNm=-1,iT=-1,iV=-1;
  if (hasHeader){
    iP=findCol(header,H_PLATE); iL=findCol(header,H_LET); iN=findCol(header,H_NUM);
    iNm=findCol(header,H_NAME); iT=findCol(header,H_TYPE); iV=findCol(header,H_VIN);
  }
  const body = hasHeader ? rows.slice(1) : rows;
  const list = []; const seen = new Set(); let skipped = 0;

  for (const r of body){
    let letters='', digits='';
    if (iL>=0 && iN>=0){
      const a = splitPlate(r[iL]); const b = splitPlate(r[iN]);
      letters = a.letters || b.letters; digits = b.digits || a.digits;
    } else if (iP>=0){
      const a = splitPlate(r[iP]); letters=a.letters; digits=a.digits;
    } else {
      /* بدون رؤوس: دوّر على أول خلية فيها حروف وأرقام */
      for (const cell of r){
        const a = splitPlate(cell);
        if (a.letters.length>=2 && a.digits.length>=1){ letters=a.letters; digits=a.digits; break; }
      }
      if (!letters){
        const a = splitPlate(r[0]||''), b = splitPlate(r[1]||'');
        letters = a.letters; digits = a.digits || b.digits;
      }
    }
    if (!letters || !digits){ skipped++; continue; }
    letters = letters.slice(0,3);
    digits  = digits.slice(-4);
    const name = iNm>=0 ? String(r[iNm]||'').trim() : (findFree(r,[iP,iL,iN,iT,iV]) || '');
    const type = iT>=0 ? String(r[iT]||'').trim() : '';
    const vin  = iV>=0 ? String(r[iV]||'').trim() : '';
    const key  = letters + '#' + (parseInt(digits,10)||0);
    if (seen.has(key)) { continue; }
    seen.add(key);
    list.push({ L:letters, D:digits, key, name, type, vin });
  }
  return { list, skipped };
}
function findFree(row, used){
  for (let i=0;i<row.length;i++){
    if (used.includes(i)) continue;
    const v = String(row[i]||'').trim();
    if (v && !/^\d+$/.test(v) && v.length>2) return v;
  }
  return '';
}

/* ---------- التصدير ---------- */
function download(name, content, mime){
  const blob = new Blob([content], { type: mime || 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(()=>{ URL.revokeObjectURL(url); a.remove(); }, 1200);
}
function toCSV(rows){
  const q = v => '"' + String(v==null?'':v).replace(/"/g,'""') + '"';
  return '\uFEFF' + rows.map(r=>r.map(q).join(',')).join('\r\n');
}
function exportAll(){
  const cutoff = Date.now() - 48*3600*1000;
  const rows = [['اللوحة','الحروف','الأرقام','الحالة','الجهة','النوع','رقم الشاسية','التاريخ']];
  for (const r of S.log.filter(x=>x.t>=cutoff)){
    rows.push([r.L+r.D, r.L.split('').join(' '), r.D, r.wanted?'مطلوبة':'سليمة', r.name||'', r.type||'', r.vin||'', fmtDate(r.t)]);
  }
  if (rows.length===1) return toast('السجل فاضي', 'err');
  download('السجل_الشامل.csv', toCSV(rows));
  toast('تم تنزيل السجل', 'ok');
}
function exportMatches(){
  const rows = [['اللوحة','الحروف','الأرقام','الجهة','النوع','رقم الشاسية','التاريخ']];
  for (const r of S.match) rows.push([r.L+r.D, r.L.split('').join(' '), r.D, r.name||'', r.type||'', r.vin||'', fmtDate(r.t)]);
  if (rows.length===1) return toast('مفيش مطابقات', 'err');
  download('سجل_المطابقات.csv', toCSV(rows));
  toast('تم تنزيل المطابقات', 'ok');
}
function exportTemplate(){
  const rows = [['اللوحة','الجهة','النوع','رقم الشاسية'],
                ['ربك2345','بنك الراجحي','Toyota Camry','JTNB14HK8R3250855'],
                ['د ر ب 5451','أبو أحمد أشرف','Hyundai Elantra',''],
                ['رال1512','','','']];
  download('نموذج_اللوحات_المطلوبة.csv', toCSV(rows));
  toast('نزّل النموذج، املاه، وارفعه تاني', 'ok');
}

/* ================================================================
   شاشة ملف المطلوب
   ================================================================ */
function openFileSheet(){
  showSheet(`
    <h3>ملف اللوحات المطلوبة</h3>
    <p class="sh-sub">ارفع ملف Excel أو CSV فيه اللوحات المطلوبة</p>
    <div class="stat">
      <div><b id="stW">${S.wanted.length}</b><span>لوحة مطلوبة</span></div>
      <div><b id="stM">${S.match.length}</b><span>مطابقة</span></div>
      <div><b>${S.log.length}</b><span>فحص مسجّل</span></div>
    </div>
    <button class="opt" id="optUp">
      <span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z"/><path d="M14 2v5h5"/><path d="M12 18v-6M9.5 14.5L12 12l2.5 2.5"/></svg></span>
      <span class="ot"><b>رفع ملف اللوحات المطلوبة</b><span>xlsx أو csv — هيستبدل القائمة الحالية</span></span>
    </button>
    <button class="opt green" id="optAdd">
      <span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg></span>
      <span class="ot"><b>إضافة ملف للقائمة الحالية</b><span>يضيف من غير ما يمسح اللي موجود</span></span>
    </button>
    <button class="opt gold" id="optTpl">
      <span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 11l5 5 5-5M4 20h16"/></svg></span>
      <span class="ot"><b>تنزيل نموذج الملف</b><span>عمود اللوحة + الجهة + النوع + الشاسية</span></span>
    </button>
    <button class="opt danger" id="optClr">
      <span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg></span>
      <span class="ot"><b>مسح قائمة المطلوب</b><span>يمسح كل اللوحات المرفوعة</span></span>
    </button>
    ${S.wanted.length ? `
      <h3 style="margin-top:18px">قائمة المطلوب</h3>
      <p class="sh-sub">اضغط ✕ لحذف لوحة</p>
      <input class="search" id="wSearch" placeholder="ابحث بالحروف أو الأرقام…" inputmode="search">
      <div class="wlist" id="wlBox"></div>` : ''}
  `);
  $('optUp').addEventListener('click', ()=>pickFile(false));
  $('optAdd').addEventListener('click', ()=>pickFile(true));
  $('optTpl').addEventListener('click', exportTemplate);
  $('optClr').addEventListener('click', clearWanted);
  if (S.wanted.length){
    const draw = (q)=>{
      const term = PE.norm(q||'').replace(/\s/g,'');
      const list = !term ? S.wanted : S.wanted.filter(w => (w.L+w.D).includes(term) || (w.name||'').includes(q));
      $('wlBox').innerHTML = list.slice(0,400).map(w=>`
        <div class="wl-item">
          <span class="p">${w.L}${w.D}</span>
          <span class="n">${esc(w.name||'—')}</span>
          <button class="x" data-k="${esc(w.key)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </div>`).join('') || '<div style="padding:18px;text-align:center;color:var(--muted);font-size:13px">مفيش نتايج</div>';
      $('wlBox').querySelectorAll('.x').forEach(b=>b.addEventListener('click', async ()=>{
        S.wanted = S.wanted.filter(x=>x.key!==b.dataset.k);
        rebuildWanted(); await Store.set(K.WANTED, S.wanted);
        $('stW').textContent = S.wanted.length;
        draw($('wSearch').value);
      }));
    };
    draw('');
    $('wSearch').addEventListener('input', e=>draw(e.target.value));
  }
}
let addMode = false;
function pickFile(add){ addMode = add; $('fileIn').value=''; $('fileIn').click(); }

async function clearWanted(){
  S.wanted = []; rebuildWanted();
  await Store.set(K.WANTED, S.wanted);
  closeOv(); render();
  toast('اتمسحت قائمة المطلوب', 'ok');
}

async function onFile(e){
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  try{
    let rows;
    if (/\.(xlsx|xlsm)$/i.test(f.name)) rows = await readXlsx(f);
    else rows = parseCSV(await f.text());

    const { list, skipped } = rowsToWanted(rows);
    if (!list.length){
      showModal(`<div class="mtag">${IC_BAD} الملف مفيهوش لوحات</div>
        <div class="mline">تأكد إن فيه عمود اسمه <b>اللوحة</b> (أو <b>الحروف</b> و<b>الأرقام</b>).</div>
        <div class="mline">تقدر تنزّل النموذج الجاهز وتملاه.</div>
        <button class="close" data-close>تمام</button>`,'alarm');
      return;
    }
    if (addMode){
      const have = new Set(S.wanted.map(w=>w.key));
      for (const w of list) if (!have.has(w.key)){ S.wanted.push(w); have.add(w.key); }
    } else {
      S.wanted = list;
    }
    rebuildWanted();
    await Store.set(K.WANTED, S.wanted);
    closeOv();
    S.view = 'wanted'; render();
    toast(`تم تحميل ${list.length} لوحة مطلوبة${skipped?` (${skipped} صف اتجاهل)`:''}`, 'ok');
    recheckSession();
  }catch(err){
    const msg = String(err && err.message || err);
    showModal(`<div class="mtag">${IC_BAD} مش عارف أقرا الملف</div>
      <div class="mline">${msg==='nozip' ? 'المتصفح ده مش بيدعم فك ضغط xlsx — احفظ الملف بصيغة CSV وارفعه.' : 'جرّب تحفظ الملف بصيغة <b>xlsx</b> أو <b>CSV UTF-8</b> وارفعه تاني.'}</div>
      <button class="close" data-close>تمام</button>`,'alarm');
  }
}
/* بعد رفع ملف جديد: يراجع لوحات الجلسة الحالية */
function recheckSession(){
  let hits = 0;
  for (const r of S.session){
    if (!r.complete || r.wanted) continue;
    const h = findWanted(r.L, r.D);
    if (h){ r.wanted = true; r.name=h.name; r.type=h.type; r.vin=h.vin; S.match.push(r); hits++; }
  }
  if (hits){ Store.set(K.MATCH, S.match); render(); toast(`${hits} لوحة من الجلسة طلعت مطلوبة`, 'err'); beep(3); }
}

/* ================================================================
   الإدخال اليدوي + الإعدادات
   ================================================================ */
function openManual(){
  showSheet(`
    <h3>إدخال لوحة يدويًا</h3>
    <p class="sh-sub">3 حروف و4 أرقام</p>
    <div class="manual-plate">
      <input id="mL" maxlength="3" placeholder="ر ب ك" inputmode="text">
      <input id="mD" class="num" maxlength="4" placeholder="2345" inputmode="numeric">
    </div>
    <button class="btn-main" id="mGo">فحص اللوحة</button>
    <div class="kbd-help" style="margin-top:14px">
      <b>طريقة النطق:</b> قول الحروف الأول وبعدين الأرقام —
      «راء باء كاف اتنين تلاتة أربعة خمسة»<br>
      <b>تقدر تقول:</b> «ره به كاف» أو «ر ب ك» أو الأرقام مزدوجة «أربعة وعشرين أربعة وعشرين»
    </div>
    <button class="opt danger" id="mClr" style="margin-top:6px">
      <span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg></span>
      <span class="ot"><b>تفريغ جدول الجلسة</b><span>السجل الشامل مش هيتمسح</span></span>
    </button>
  `);
  const go = async ()=>{
    const L = PE.norm($('mL').value).replace(/\s/g,'').slice(0,3);
    const D = PE.toWestDigits($('mD').value).replace(/\D/g,'').slice(0,4);
    if (L.length!==3 || D.length!==4) return toast('لازم 3 حروف و4 أرقام', 'err');
    closeOv();
    S.lastPlate=''; await addPlate(L.split(''), D, true);
  };
  $('mGo').addEventListener('click', go);
  $('mD').addEventListener('keydown', e=>{ if(e.key==='Enter') go(); });
  $('mClr').addEventListener('click', ()=>{ S.session=[]; closeOv(); renderScan(); toast('اتفرّغ جدول الجلسة','ok'); });
  setTimeout(()=>$('mL').focus(), 260);
}

function openSettings(){
  showSheet(`
    <h3>الإعدادات</h3>
    <p class="sh-sub">بيانات الدخول وتنبيهات البرنامج</p>
    <div class="field"><label class="fl">اسم المستخدم</label><input class="fi" id="stU" value="${esc(S.cfg.user)}"></div>
    <div class="field"><label class="fl">كلمة المرور</label><input class="fi" id="stP" value="${esc(S.cfg.pass)}"></div>
    <button class="opt ${S.cfg.sound?'green':''}" id="stSnd">
      <span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg></span>
      <span class="ot"><b>صوت التنبيه عند لوحة مطلوبة</b><span>${S.cfg.sound?'مفعّل':'مقفول'}</span></span>
    </button>
    <button class="opt gold" id="stLogo">
      <span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M4 18l5-5 4 4 3-2 4 3"/></svg></span>
      <span class="ot"><b>شعار البرنامج</b><span>${S.cfg.logo ? 'اضغط لتغييره — أو امسحه' : 'ارفع صورة الشعار بتاعك'}</span></span>
    </button>
    ${S.cfg.logo ? `<button class="opt danger" id="stLogoDel"><span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></span><span class="ot"><b>حذف الشعار</b><span>يرجع للشعار الافتراضي</span></span></button>` : ''}
    <button class="opt gold" id="stLogo">
      <span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17l5-5 4 4 2.5-2.5L20 17"/></svg></span>
      <span class="ot"><b>شعار البرنامج</b><span>ارفع صورة الشعار بتاعك</span></span>
    </button>
    <button class="opt danger" id="stWipe">
      <span class="oi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg></span>
      <span class="ot"><b>مسح السجل الشامل والمطابقات</b><span>قائمة المطلوب مش هتتمسح</span></span>
    </button>
    <button class="btn-main" id="stSave" style="margin-top:8px">حفظ</button>
  `);
  $('stSnd').addEventListener('click', async ()=>{ S.cfg.sound=!S.cfg.sound; await Store.set(K.CFG,S.cfg); openSettings(); });
  $('stLogo').addEventListener('click', ()=>{ $('imgIn').value=''; $('imgIn').click(); });
  $('stLogo').addEventListener('click', ()=>{ $('logoIn').value=''; $('logoIn').click(); });
  const dl = $('stLogoDel');
  if (dl) dl.addEventListener('click', async ()=>{ S.cfg.logo=''; await Store.set(K.CFG,S.cfg); applyLogo(); openSettings(); toast('رجع الشعار الافتراضي','ok'); });
  $('stWipe').addEventListener('click', async ()=>{
    S.log=[]; S.match=[];
    await Store.set(K.LOG,S.log); await Store.set(K.MATCH,S.match);
    closeOv(); render(); toast('اتمسح السجل','ok');
  });
  $('stSave').addEventListener('click', async ()=>{
    const u=$('stU').value.trim(), p=$('stP').value.trim();
    if (!u||!p) return toast('املا الاسم وكلمة المرور','err');
    S.cfg.user=u; S.cfg.pass=p; await Store.set(K.CFG,S.cfg);
    closeOv(); toast('اتحفظت الإعدادات','ok');
  });
}

/* ---------- شعار البرنامج ---------- */
const DEFAULT_MARK = document.getElementById('lgMark') ? document.getElementById('lgMark').innerHTML : '';
function applyLogo(){
  const el = $('lgMark'); if (!el) return;
  if (S.cfg.logo) el.innerHTML = `<img src="${S.cfg.logo}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:16px">`;
  else el.innerHTML = DEFAULT_MARK;
}
async function onLogo(e){
  const f = e.target.files && e.target.files[0]; if (!f) return;
  if (f.size > 1.6*1024*1024) return toast('الصورة كبيرة — استخدم صورة أصغر من 1.5 ميجا','err');
  const fr = new FileReader();
  fr.onload = async ()=>{
    S.cfg.logo = fr.result;
    await Store.set(K.CFG, S.cfg);
    applyLogo(); closeOv(); toast('اتغيّر الشعار','ok');
  };
  fr.readAsDataURL(f);
}

/* ---------- شعار البرنامج ---------- */
function applyLogo(){
  const box = $('lgMark'); if (!box) return;
  if (S.cfg.logo){
    box.innerHTML = `<img src="${S.cfg.logo}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:16px">`;
    box.style.padding = '0';
  }
}
async function onLogoFile(e){
  const f = e.target.files && e.target.files[0]; if (!f) return;
  if (f.size > 900*1024) return toast('الصورة كبيرة — اختار صورة أصغر من 900 كيلوبايت', 'err');
  const fr = new FileReader();
  fr.onload = async ()=>{
    S.cfg.logo = String(fr.result);
    await Store.set(K.CFG, S.cfg);
    applyLogo(); closeOv(); toast('اتغيّر الشعار', 'ok');
  };
  fr.readAsDataURL(f);
}

/* ================================================================
   التشغيل والأحداث
   ================================================================ */
function applyTheme(){
  document.documentElement.setAttribute('data-theme', S.cfg.dark ? 'dark' : 'light');
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', S.cfg.dark ? '#0a1424' : '#0b5cab');
  const mo = document.getElementById('icMoon'), su = document.getElementById('icSun');
  if (mo && su){ mo.classList.toggle('hide', !!S.cfg.dark); su.classList.toggle('hide', !S.cfg.dark); }
}

function showApp(){
  $('login').classList.add('hide');
  $('app').classList.remove('hide');
  render();
}

async function doLogin(){
  const u = $('lgU').value.trim(), p = $('lgP').value;
  if (u === S.cfg.user && p === S.cfg.pass){
    $('lgErr').textContent = '';
    sessionStorageSafe('arb_in','1');
    showApp();
  } else {
    $('lgErr').textContent = 'اسم المستخدم أو كلمة المرور غلط';
    buzz(120);
  }
}
function sessionStorageSafe(k,v){ try{ sessionStorage.setItem(k,v); }catch(e){} }
function sessionGetSafe(k){ try{ return sessionStorage.getItem(k); }catch(e){ return null; } }

async function init(){
  S.cfg    = Object.assign(S.cfg, await Store.get(K.CFG, {}));
  S.wanted = await Store.get(K.WANTED, []) || [];
  S.log    = await Store.get(K.LOG, []) || [];
  S.match  = await Store.get(K.MATCH, []) || [];
  rebuildWanted();
  applyTheme();
  applyLogo();
  $('btnFast').classList.toggle('on', !!S.cfg.fast);

  /* الدخول */
  $('lgGo').addEventListener('click', doLogin);
  $('lgP').addEventListener('keydown', e=>{ if(e.key==='Enter') doLogin(); });
  $('lgU').addEventListener('keydown', e=>{ if(e.key==='Enter') $('lgP').focus(); });
  if (sessionGetSafe('arb_in') === '1') showApp();

  /* الهيدر */
  $('btnTheme').addEventListener('click', async ()=>{
    S.cfg.dark = !S.cfg.dark; applyTheme(); await Store.set(K.CFG, S.cfg);
  });
  $('btnOut').addEventListener('click', ()=>{
    if (S.listening) stopSession();
    sessionStorageSafe('arb_in','0');
    $('app').classList.add('hide'); $('login').classList.remove('hide');
    $('lgP').value = '';
  });

  /* التنقّل */
  document.querySelectorAll('.nb').forEach(b=>{
    b.addEventListener('click', ()=>{ S.view = b.dataset.v; render(); });
  });

  /* الفحص */
  $('btnMic').addEventListener('click', toggleSession);
  $('btnMic2').addEventListener('click', toggleSession);
  $('btnFast').addEventListener('click', async ()=>{
    S.cfg.fast = !S.cfg.fast;
    $('btnFast').classList.toggle('on', S.cfg.fast);
    await Store.set(K.CFG, S.cfg);
    toast(S.cfg.fast ? 'الوضع السريع: اللوحة تتسجّل أسرع' : 'الوضع العادي: دقة أعلى', 'ok');
  });
  $('btnManual').addEventListener('click', openManual);

  /* المطلوب والسجل */
  $('btnFile').addEventListener('click', openFileSheet);
  $('btnDlMatch').addEventListener('click', exportMatches);
  $('btnDlAll').addEventListener('click', exportAll);
  $('fileIn').addEventListener('change', onFile);
  $('imgIn').addEventListener('change', onLogoFile);
  $('logoIn').addEventListener('change', onLogo);
  applyLogo();

  /* لو الصفحة اتقفلت وهي بتسمع */
  document.addEventListener('visibilitychange', ()=>{
    if (document.hidden && S.listening){ /* أندرويد بيوقف التعرّف تلقائيًا، الـ onend هيعيد التشغيل */ }
  });
  window.addEventListener('beforeunload', ()=>{ if (S.listening) { want = false; try{ rec && rec.stop(); }catch(e){} } });

  /* منفذ اختبار: تقدر تجرّب النطق من الكونسول من غير مايك
     مثال: simulateVoice('راء باء كاف اتنين تلاتة اربعة خمسة') */
  window.simulateVoice = (txt)=>{ clearIdle(); handleFinal([String(txt||'')]); armIdle(); };
  window.__arb = { S, addPlate, PE };

  render();
}

document.addEventListener('DOMContentLoaded', init);
})();
