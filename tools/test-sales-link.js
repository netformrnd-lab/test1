// 영업탭 정리: 등록된 현장과 같은 이름의 딜 자동 성사 · 비슷한 이름 배지 · 삭제한 딜 시트 재생성 방지 — node tools/test-sales-link.js
const path=require('path'); const {chromium}=require('playwright'); const makeMock=require('./mock-data'); const fs=require('fs')
const HTML=path.resolve(__dirname,'../app/console/index.html')
let fails=0; const ok=(c,m)=>{ console.log((c?'✓ ':'✗ ')+m); if(!c)fails++ }
;(async()=>{
  const b=await chromium.launch(); const pg=await b.newPage({viewport:{width:1500,height:1000}})
  const errs=[]; pg.on('pageerror',e=>errs.push(e.message))
  await pg.route(/cdn\.jsdelivr\.net|cdnjs/,r=>r.fulfill({status:200,contentType:'application/javascript',body:''}))
  await pg.addInitScript(()=>{ window.__calls=[]; window.__idc=0; window.__trash=[]
    const chain=(state)=>new Proxy(function(){},{ get(t,k){ if(k==='then')return (res)=>{ let data=null; if(state.table==='trash'&&state.op==='select'){ data=window.__trash } if(state.op==='insert'){ const rows=Array.isArray(state.payload)?state.payload:[state.payload]; const w=rows.map(r=>({id:'gen-'+(++window.__idc),created_at:new Date().toISOString(),...r})); data=state.single?w[0]:w } res({data,error:null}) }
        if(k==='data'||k==='error')return null
        if(k==='functions'||k==='storage'||k==='auth')return chain(state)
        return (...args)=>{ const ns={...state}; if(k==='from')ns.table=args[0]; else if(k==='select'){ns.op='select'} else if(k==='insert'){ns.op='insert';ns.payload=args[0]} else if(k==='update'){ns.op='update';ns.payload=args[0]} else if(k==='delete'){ns.op='delete'} else if(k==='single')ns.single=true; if(['insert','update','delete','upsert'].includes(k))window.__calls.push({table:ns.table,op:k,payload:args[0]}); return chain(ns) } }, apply(){ return chain(state) } })
    window.supabase={createClient:()=>chain({})}
    window.prompt=(q,d)=>d; window.confirm=()=>true; window.alert=(m)=>{ (window.__alerts=window.__alerts||[]).push(m) } })
  await pg.goto('file://'+HTML,{waitUntil:'load'}); await pg.waitForTimeout(300)
  const mock=makeMock(); const stagesSrc=fs.readFileSync(path.resolve(__dirname,'../app/js/stages.js'),'utf8')
  await pg.evaluate(({mock,stagesSrc})=>{ if(!window.STAGE_SETS){try{eval(stagesSrc)}catch(e){}} Object.assign(window,mock); Object.keys(mock).forEach(k=>{try{eval(k+'=window["'+k+'"]')}catch(e){}}); PHASEB_OK={sales:true,roadmap:true,docs:true,csites:true,scontracts:true,receivables:true,partners:true}; SCONTRACTS=[]; RITEMS=[]; RNOTES=[]; PARTNERS=[];
    // 이미 등록된 현장과 같은 이름(공백·'아파트' 차이)의 딜 + 비슷한 이름의 딜 추가
    SALES.push({id:'L6',name:'[경기] 수원 영통 SK뷰',stage:'meeting',region:'수원',owner:'정정훈',created_at:new Date().toISOString()});
    SALES.push({id:'L7',name:'태전 이편한세상',stage:'quote',region:'광주',owner:'조현식',created_at:new Date().toISOString()});
    document.getElementById('login').style.display='none'; document.getElementById('app').style.display='' },{mock,stagesSrc})
  await pg.evaluate(async()=>{ await ensureContractsForApts(); renderAll(); go('sales'); window.__calls.length=0; await autoLinkLeadsToApts(null) }); await pg.waitForTimeout(150)
  const r=await pg.evaluate(()=>({l6:SALES.find(s=>s.id==='L6'),l7:SALES.find(s=>s.id==='L7'),l1:SALES.find(s=>s.id==='L1').stage,ups:window.__calls.filter(c=>c.table==='sales_leads'&&c.op==='update').length,board:[...document.querySelectorAll('#salesBoard .lead .ln')].map(e=>e.textContent),badge:[...document.querySelectorAll('#salesBoard .lead .lnx')].map(e=>e.textContent.replace(/\s+/g,' ')).filter(t=>/비슷해요/.test(t))}))
  ok(r.l6.stage==='won'&&r.l6.apartment_id==='a4'&&r.ups===1,'같은 이름 딜(표기만 다름) → 자동 성사 + 현장 연결 (DB 1회 갱신)')
  ok(!r.board.includes('[경기] 수원 영통 SK뷰')&&r.board.includes('부천 중동 대림아파트')&&r.l1==='inquiry','성사된 딜은 보드에서 내려가고 다른 딜은 그대로')
  ok(r.l7.stage==='quote'&&r.badge.length===1&&/태전1차이편한세상아파트/.test(r.badge[0]),'이름이 일부만 같은 딜은 자동 처리 없이 "등록된 현장과 비슷해요" 배지 + 연결 링크')
  await pg.evaluate(()=>linkLeadToApt('L7','a10')); await pg.waitForTimeout(100)
  const r2=await pg.evaluate(()=>{ const s=SALES.find(x=>x.id==='L7'); return {stage:s.stage,apt:s.apartment_id} })
  ok(r2.stage==='won'&&r2.apt==='a10','배지의 현장명을 누르면 성사 + 연결')
  // 삭제한 딜은 시트 동기화 때 재생성 안 함: 휴지통에 같은 서명이 있으면 insert 건너뜀
  const r3=await pg.evaluate(async()=>{ window.__trash=[{data:{name:'부천 중동 대림아파트',contact:'홍길동 010-1111-2222'}}]; const sigs=await gsTrashedSigs(); return {has:sigs.has(gsSig({name:'부천 중동 대림아파트',contact:'홍길동 010-1111-2222'})),n:sigs.size} })
  ok(r3.has&&r3.n===1,'휴지통의 딜 서명을 읽어 동기화 제외 목록으로 사용')
  // 시트 표기 그대로의 이름들(확인표 7곳) → 자동/배지 판정
  const r5=await pg.evaluate(()=>{ APTS.push({id:'x1',name:'여주 하리현대아파트'},{id:'x2',name:'인천 옥련현대4차아파트'},{id:'x3',name:'우암센스뷰아파트'}); const names=['여주하리현대아파트','장미마을삼성래미안2차아파트','옥련현대4차아파트','광주 태전1차e편한세상아파트','신봉마을동부센트레빌5단지','청담삼성1차아파트','우암센스뷰아파트','창원 중리동신2차아파트']; return names.map(n=>{ const m=leadAptMatch({name:n}); return n+'→'+(m.exact?'자동:'+m.exact.name:(m.partial.length?'배지:'+m.partial.map(a=>a.name).join('|'):'없음')) }) })
  console.log('  매칭:',r5.join(' / '))
  ok(/여주하리현대아파트→자동/.test(r5[0])&&/옥련현대4차아파트→자동:인천 옥련현대4차아파트/.test(r5[2])&&/청담삼성1차아파트→자동/.test(r5[5])&&/우암센스뷰아파트→자동/.test(r5[6]),'표기만 다른 이름(공백·지역 접두어)은 자동 성사 대상')
  ok(/장미마을삼성래미안2차아파트→배지:.*장미마을 래미안2차/.test(r5[1])&&/태전1차e편한세상아파트→자동:태전1차이편한세상/.test(r5[3])&&/신봉마을동부센트레빌5단지→배지:.*신봉동부센트레빌5단지/.test(r5[4]),'이름이 다르게 적힌 현장은 유사도로 배지 후보 제시 · 브랜드 표기(e편한세상)는 자동')
  ok(/창원 중리동신2차아파트→없음/.test(r5[7]),'등록 안 된 현장(1차만 있고 2차 딜)은 자동 처리 없음')
  // 시트 동기화: 연락처 표기가 달라져도 같은 이름 딜이 하나면 새로 만들지 않음 (성사된 딜 포함)
  const r4=await pg.evaluate(async()=>{ window.__calls.length=0; const csv='현장명,고객성함,연락처,진행상태\n조흥아파트,김소장,010-9999-0000,미팅\n'; SALES.push({id:'L8',name:'조흥아파트',contact:'김소장(관리소장) 010-9999-0000',stage:'won',apartment_id:'a13',owner:'구글시트'});
    const origFetch=window.fetch, origLoad=window.loadAll; window.fetch=async()=>({ok:true,text:async()=>csv}); window.loadAll=async()=>{}; localStorage.setItem('aptsq_gsheet_url','https://docs.google.com/spreadsheets/d/x/pub?output=csv'); try{ await syncGSheet(false); }finally{ window.fetch=origFetch; window.loadAll=origLoad; }
    return {ins:window.__calls.filter(c=>c.table==='sales_leads'&&c.op==='insert').length,n:SALES.filter(s=>/조흥/.test(s.name)).length,stage:SALES.find(s=>s.id==='L8').stage} })
  ok(r4.ins===0&&r4.n===1&&r4.stage==='won','시트 연락처 표기가 달라도 같은 이름 딜(성사됨)이 있으면 중복 생성 없음 · 성사 유지')
  console.log('alerts:',await pg.evaluate(()=>window.__alerts||[])); console.log('errors:',errs.filter(e=>!/reading 'user'|getUser/.test(e))); console.log(fails?'FAIL '+fails:'ALL PASS'); await b.close(); process.exit(fails?1:0)
})()
