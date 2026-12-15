// 경영지원 연동(거래처 명부 · 청구 요청 구분 · 연동 패널) 브라우저 테스트 — node tools/test-biz.js [screenshot.png]
const path=require('path'); const {chromium}=require('playwright'); const makeMock=require('./mock-data'); const fs=require('fs')
const HTML=path.resolve(__dirname,'../app/console/index.html'); const OUT=process.argv[2]
let fails=0; const ok=(c,m)=>{ console.log((c?'✓ ':'✗ ')+m); if(!c)fails++ }
;(async()=>{
  const b=await chromium.launch(); const pg=await b.newPage({viewport:{width:1600,height:1000}})
  const errs=[]; pg.on('pageerror',e=>errs.push(e.message))
  await pg.route(/cdn\.jsdelivr\.net|cdnjs/,r=>r.fulfill({status:200,contentType:'application/javascript',body:''}))
  await pg.addInitScript(()=>{ window.__calls=[]; window.__idc=0
    const chain=(state)=>new Proxy(function(){},{ get(t,k){ if(k==='then')return (res)=>{ let data=null; if(state.op==='invoke'){ data=window.__invokeData||null } if(state.op==='insert'){ const rows=Array.isArray(state.payload)?state.payload:[state.payload]; const w=rows.map(r=>({id:'gen-'+(++window.__idc),created_at:new Date().toISOString(),...r})); data=state.single?w[0]:w } if(state.op==='update'&&state.single)data={...state.payload}; res({data,error:null}) }
        if(k==='data'||k==='error')return null
        if(k==='functions'||k==='storage'||k==='auth')return chain(state)
        return (...args)=>{ const ns={...state}; if(k==='from')ns.table=args[0]; else if(k==='insert'){ns.op='insert';ns.payload=args[0]} else if(k==='update'){ns.op='update';ns.payload=args[0]} else if(k==='delete'){ns.op='delete'} else if(k==='single')ns.single=true; else if(k==='invoke'){ns.op='invoke'; window.__invoked=args} if(['insert','update','delete','upsert'].includes(k))window.__calls.push({table:ns.table,op:k,payload:args[0]}); return chain(ns) } }, apply(){ return chain(state) } })
    window.supabase={createClient:()=>chain({})}
    window.__prompts=[]; window.prompt=(q,d)=>{ window.__prompts.push(q); return d }; window.confirm=()=>true; window.alert=(m)=>{ (window.__alerts=window.__alerts||[]).push(m) } })
  await pg.goto('file://'+HTML,{waitUntil:'load'}); await pg.waitForTimeout(300)
  const mock=makeMock(); const stagesSrc=fs.readFileSync(path.resolve(__dirname,'../app/js/stages.js'),'utf8')
  await pg.evaluate(({mock,stagesSrc})=>{ if(!window.STAGE_SETS){try{eval(stagesSrc)}catch(e){}} Object.assign(window,mock); Object.keys(mock).forEach(k=>{try{eval(k+'=window["'+k+'"]')}catch(e){}}); PHASEB_OK={sales:true,roadmap:true,docs:true,csites:true,scontracts:true,receivables:true,partners:true,vatmode:true}; SCONTRACTS=[]; RITEMS=[]; RNOTES=[]; PARTNERS=[]; BIZC=[{id:'B1',complex_name:'대전 파밀리에',contract_name:'외벽 감리',client_name:'(주)가나건설',total_amount:3300000,phases:{}},{id:'B2',complex_name:'아무단지',contract_name:'x',client_name:'y',total_amount:1}]; BIZLOG=[{at:'2026-11-25T01:00:00Z',direction:'info',action:'run',detail:'그쪽 계약 2건 읽음',ok:true}]; document.getElementById('login').style.display='none'; document.getElementById('app').style.display='' },{mock,stagesSrc})
  await pg.evaluate(async()=>{ await ensureContractsForApts(); await ensureReceivableItems(); renderAll(); go('receivables') }); await pg.waitForTimeout(150)
  // 1) 목록 툴바 버튼 · 레일 카드
  const r1=await pg.evaluate(()=>({btns:[...document.querySelectorAll('#arRoot .toolbar button')].map(b=>b.textContent.trim()),rail:!!document.querySelector('#arRoot .card h3')&&[...document.querySelectorAll('#arRoot .card h3')].some(h=>/경영지원팀 연동/.test(h.textContent))}))
  ok(r1.btns.includes('거래처 명부')&&r1.btns.some(x=>/경영지원 연동/.test(x))&&r1.rail,'미수금 탭: 거래처 명부 · 경영지원 연동 버튼 + 레일 카드')
  // 2) 거래처 명부: 추가 → 저장
  await pg.evaluate(()=>openPartners()); await pg.waitForTimeout(80)
  const emptyTxt=await pg.evaluate(()=>document.querySelector('#ptRoot').textContent)
  ok(/등록된 거래처가 없어요/.test(emptyTxt),'거래처 명부 빈 상태')
  await pg.evaluate(()=>openPartnerEdit(null)); await pg.waitForTimeout(50)
  await pg.fill('#pt-name','주식회사 한빛건설'); await pg.fill('#pt-reg_no','123-45-67890'); await pg.fill('#pt-rep_name','김대표'); await pg.fill('#pt-email','tax@hanbit.co.kr')
  await pg.evaluate(()=>{ window.__calls.length=0 }); await pg.evaluate(()=>savePartner(null)); await pg.waitForTimeout(100)
  const p1=await pg.evaluate(()=>({n:PARTNERS.length,name:PARTNERS[0]&&PARTNERS[0].name,calls:window.__calls.map(c=>c.table+'.'+c.op),rows:document.querySelectorAll('#ptRoot tbody tr').length,txt:document.querySelector('#ptRoot').textContent.replace(/\s+/g,' ')}))
  ok(p1.n===1&&p1.name==='주식회사 한빛건설'&&p1.calls.includes('partners.insert')&&p1.rows===1&&/없음/.test(p1.txt),'거래처 추가 저장 · 목록에 1건 · 사업자등록증 없음 표시')
  // 3) 계약 건 수정 모달: 거래처 선택 + 연동 체크
  const cid=await pg.evaluate(()=>aptContracts('a2')[0].id)
  await pg.evaluate((cid)=>openContractEdit(cid),cid); await pg.waitForTimeout(80)
  const m3=await pg.evaluate(()=>({sel:!!document.getElementById('sc-partner'),opts:[...document.querySelectorAll('#sc-partner option')].map(o=>o.textContent),chk:!!document.getElementById('sc-bizsync')}))
  ok(m3.sel&&m3.chk&&m3.opts.some(o=>/한빛건설/.test(o)),'계약 건 수정 모달: 거래처 select(명부 반영) + 연동 체크박스')
  const mv=await pg.evaluate(()=>({sel:!!document.getElementById('sc-vat'),v:(document.getElementById('sc-vat')||{}).value})); ok(mv.sel&&mv.v==='excl','계약 건 수정 모달: 금액 기준 선택(기본 = 계약서 금액 VAT 별도)')
  await pg.selectOption('#sc-vat','excl')
  // 연동 체크만 하고 거래처 없음 → 막힘
  await pg.check('#sc-bizsync'); await pg.selectOption('#sc-partner',{index:1}); await pg.evaluate((cid)=>submitContractEdit(cid),cid); await pg.waitForTimeout(100)
  const m3c=await pg.evaluate((cid)=>{ const c=SCONTRACTS.find(x=>x.id===cid); return {pid:c.partner_id,sync:c.biz_sync,up:window.__calls.filter(x=>x.table==='site_contracts'&&x.op==='update').pop()} },cid)
  ok(m3c.pid&&m3c.sync===true&&m3c.up&&m3c.up.payload.biz_sync===true&&m3c.up.payload.partner_id===m3c.pid&&m3c.up.payload.vat_mode==='excl','거래처 + 연동 + 금액 기준 저장 → site_contracts.partner_id/biz_sync/vat_mode')
  await pg.evaluate((cid)=>{ SCONTRACTS.find(x=>x.id===cid).vat_mode='incl' },cid)
  // 새 거래처 인라인 생성 (계약 추가 모달)
  await pg.evaluate(()=>openContractAdd('a3')); await pg.waitForTimeout(60)
  await pg.evaluate(()=>toggleNewPartner()); await pg.fill('#sc-pn-name','태전종합건설(주)'); await pg.fill('#sc-ca','2200000')
  await pg.evaluate(()=>{ window.__calls.length=0 }); await pg.evaluate(()=>submitContractAdd('a3',2)); await pg.waitForTimeout(120)
  const m3d=await pg.evaluate(()=>({n:PARTNERS.length,last:PARTNERS[PARTNERS.length-1].name,calls:window.__calls.map(c=>c.table+'.'+c.op)}))
  ok(m3d.n===2&&m3d.last==='태전종합건설(주)'&&m3d.calls.indexOf('partners.insert')<m3d.calls.indexOf('site_contracts.insert'),'계약 건 추가 모달에서 새 거래처 인라인 생성 → 거래처 먼저 저장 후 계약 건 저장')
  // 4) 청구 요청 모달: 구분 선택 · 묶음 · biz_push pending
  const downId=await pg.evaluate((cid)=>{ const its=arItems(cid); its.forEach(i=>{ i.paid_amount=null; i.status='open'; i.request_at=null }); return its.find(i=>i.kind==='down').id },cid)
  await pg.evaluate((id)=>openArRequest(id),downId); await pg.waitForTimeout(80)
  const q1=await pg.evaluate(()=>({opts:[...document.querySelectorAll('input[name="arq-kind"]')].map(r=>r.value),txt:document.querySelector('#modalBox').textContent.replace(/\s+/g,' ')}))
  ok(q1.opts.join(',')==='down,downAndFinal'&&/자동 전송/.test(q1.txt)&&/사업자등록증 없음/.test(q1.txt),'청구 요청 모달: 계약금 / 계약금+잔금 선택 · 자동 전송 안내 · 등록증 없음 경고')
  await pg.check('input[name="arq-kind"][value="downAndFinal"]'); await pg.fill('#arq-memo','착공 후 일괄 청구')
  await pg.evaluate(()=>{ window.__calls.length=0 }); await pg.evaluate((id)=>submitArRequest(id),downId); await pg.waitForTimeout(150)
  const q2=await pg.evaluate((cid)=>{ const its=arItems(cid); return {items:its.map(i=>[i.kind,i.request_at,i.request_kind,i.biz_group,i.biz_push,i.request_memo]),ups:window.__calls.filter(x=>x.table==='receivable_items'&&x.op==='update').length,alerts:arAlerts(SCONTRACTS.find(x=>x.id===cid)).map(x=>x.step)} },cid)
  console.log('  항목:',JSON.stringify(q2.items))
  const dn=q2.items.find(x=>x[0]==='down'), fn=q2.items.find(x=>x[0]==='final')
  ok(dn&&fn&&dn[1]&&fn[1]===dn[1]&&dn[2]==='downAndFinal'&&fn[2]==='downAndFinal'&&dn[3]&&dn[3]===fn[3]&&dn[4]==='pending'&&fn[4]==='pending'&&dn[5]==='착공 후 일괄 청구'&&q2.ups===2,'계약금+잔금 한 번에 → 두 항목 같은 요청일·묶음 id·전송 대기')
  ok(!q2.alerts.includes('request'),'청구 후 "청구 필요" 알림 사라짐')
  // 5) 상세 카드: 경영지원 시스템 줄 · 묶음 배지 · 목록 셀 · 전송 오류 → 다시 전송
  await pg.evaluate((cid)=>openArDetail(cid),cid); await pg.waitForTimeout(80)
  const d1=await pg.evaluate(()=>({txt:document.querySelector('#arDetail').textContent.replace(/\s+/g,' '),bizRows:[...document.querySelectorAll('#arDetail .ar-st')].filter(e=>/경영지원 시스템/.test(e.textContent)).length,bundle:document.querySelectorAll('#arDetail .ar-item .pill[title]').length}))
  ok(d1.bizRows===2&&/전송 대기/.test(d1.txt)&&d1.bundle===2&&/거래처 주식회사 한빛건설/.test(d1.txt)&&/경영지원 연동/.test(d1.txt),'상세: 항목마다 경영지원 시스템 줄(전송 대기) · 묶음 배지 · 머리글 거래처/연동 표시')
  await pg.evaluate((id)=>{ const i=RITEMS.find(x=>x.id===id); i.biz_push='error'; i.biz_error='거래처가 지정되지 않아 전송하지 못함'; renderArDetail() },downId); await pg.waitForTimeout(50)
  const d2=await pg.evaluate(()=>({retry:[...document.querySelectorAll('#arDetail button')].some(b=>b.textContent==='다시 전송'),txt:document.querySelector('#arDetail').textContent}))
  ok(d2.retry&&/전송 오류/.test(d2.txt)&&/거래처가 지정되지 않아/.test(d2.txt),'전송 오류 → 사유 + 다시 전송 버튼')
  await pg.evaluate((id)=>arRetryPush(id),downId); await pg.waitForTimeout(80)
  const d3=await pg.evaluate((id)=>RITEMS.find(x=>x.id===id).biz_push,downId); ok(d3==='pending','다시 전송 → 전송 대기')
  // 그쪽에서 발행완료가 반영된 모습 (함수가 쓰는 값) → 상태 pill
  await pg.evaluate((id)=>{ const i=RITEMS.find(x=>x.id===id); Object.assign(i,{biz_push:'sent',biz_request_id:'R1',biz_request_no:'TIR-26-0003',biz_request_status:'발행완료',invoice_at:'2026-11-26',invoice_amount:1650000,invoice_by:'경영지원 연동'}); renderReceivables(); renderArDetail() },downId); await pg.waitForTimeout(80)
  const d4=await pg.evaluate(()=>({det:document.querySelector('#arDetail').textContent.replace(/\s+/g,' '),list:[...document.querySelectorAll('.ar-table tbody tr')].find(t=>/대전 파밀리에/.test(t.textContent)).textContent.replace(/\s+/g,' ')}))
  ok(/발행완료 · TIR-26-0003/.test(d4.det)&&/경영지원 발행완료/.test(d4.list)&&/2026-11-26/.test(d4.det),'발행완료 반영 → 상세 요청번호·발행일, 목록 셀 경영지원 상태')
  // 6) 연동 패널: 현황 · 비슷한 계약 제안 → 연결 · 로그 · 지금 동기화 호출
  await pg.evaluate(()=>openBizPanel()); await pg.waitForTimeout(80)
  const b1=await pg.evaluate(()=>({txt:document.querySelector('#bizRoot').textContent.replace(/\s+/g,' '),rows:document.querySelectorAll('#bizRoot tbody tr').length,sel:!!document.querySelector('#bizRoot tbody select'),selOpts:[...document.querySelectorAll('#bizRoot tbody select option')].map(o=>o.textContent)}))
  ok(b1.rows===1&&b1.sel&&b1.selOpts.some(o=>/대전 파밀리에 · 외벽 감리/.test(o))&&!b1.selOpts.some(o=>/아무단지/.test(o))&&/그쪽 계약 2건 읽음/.test(b1.txt)&&/마지막 2026-11-25/.test(b1.txt),'연동 패널: 연동 계약 1건 · 이름 비슷한 그쪽 계약만 제안 · 로그 · 마지막 동기화')
  await pg.evaluate((cid)=>bizLinkContract(cid,'B1'),cid); await pg.waitForTimeout(80)
  const b2=await pg.evaluate((cid)=>{ const c=SCONTRACTS.find(x=>x.id===cid); return {id:c.biz_contract_id,name:c.biz_contract_name,txt:document.querySelector('#bizRoot').textContent.replace(/\s+/g,' ')} },cid)
  ok(b2.id==='B1'&&b2.name==='대전 파밀리에 · 외벽 감리'&&/연결 해제/.test(b2.txt),'계약 연결 → biz_contract_id 저장 · 해제 링크')
  await pg.evaluate(()=>bizSyncNow()); await pg.waitForTimeout(150)
  const b3=await pg.evaluate(()=>({inv:window.__invoked,msg:(document.getElementById('biz-msg')||{}).textContent}))
  ok(b3.inv&&b3.inv[0]==='biz-sync'&&b3.inv[1].body.source==='console','지금 동기화 → biz-sync 함수 호출(source=console)'); console.log('  동기화 메시지:',b3.msg)
  // 7) 현장 상세 계약·수금 카드 거래처 줄
  await pg.evaluate(()=>{ closeModal(); go('projects'); openProj('a2') }); await pg.waitForTimeout(120)
  const pj=await pg.evaluate(()=>document.querySelector('#projDetail').textContent.replace(/\s+/g,' '))
  ok(/거래처 \(세금계산서\) ?주식회사 한빛건설/.test(pj)&&/경영지원 연동/.test(pj),'현장 상세 계약·수금 카드에 거래처 · 연동 표시'); if(!/한빛건설/.test(pj))console.log('   proj:',pj.slice(0,400))
  // 8) 엑셀 열 추가
  await pg.evaluate(()=>{ window.__sheets={}; window.XLSX={utils:{book_new:()=>({}),json_to_sheet:r=>r,book_append_sheet:(wb,ws,n)=>{window.__sheets[n]=ws}},writeFile:()=>{}}; exportArExcel() })
  const xl=await pg.evaluate(()=>Object.keys((window.__sheets['청구 항목']||[{}])[0]||{}))
  ok(xl.includes('청구구분')&&xl.includes('경영지원요청번호')&&xl.includes('경영지원상태'),'엑셀 청구 항목 시트에 청구구분 · 경영지원 열')
  // 9) 간소화: 현장 추가 모달에 거래처·연동 칸, 청구 요청 모달에서 거래처·연동 지정
  await pg.evaluate(()=>{ closeModal(); openAptAdd() }); await pg.waitForTimeout(60)
  const s9=await pg.evaluate(()=>({partner:!!document.getElementById('sc-partner'),sync:!!document.getElementById('sc-bizsync'),sf:!!document.getElementById('m-sf'),vat:(document.getElementById('m-vat')||{}).value,lbl:[...document.querySelectorAll('#modalBox label')].map(l=>l.textContent).join('|')}))
  ok(s9.partner&&s9.sync&&!s9.sf&&/계약서대로/.test(s9.lbl)&&s9.vat==='excl','현장 추가 모달: 거래처·연동 칸 포함 · 감리비 칸 제거 · 금액 기준 기본 공급가(계약서대로)')
  const cid3=await pg.evaluate(()=>{ const c=aptContracts('a4')[0]; c.partner_id=null; c.biz_sync=false; const its=arItems(c.id); its.forEach(i=>{ i.request_at=null; i.paid_amount=null; i.status='open'; i.biz_push=null }); return c.id })
  const d9=await pg.evaluate((cid)=>arItems(cid).find(i=>i.kind==='down').id,cid3)
  await pg.evaluate((id)=>openArRequest(id),d9); await pg.waitForTimeout(60)
  const s9b=await pg.evaluate(()=>({partner:!!document.getElementById('sc-partner'),on:document.getElementById('arq-on').style.display,off:document.getElementById('arq-off').style.display}))
  ok(s9b.partner&&s9b.on==='none'&&s9b.off!=='none','청구 요청 모달: 연동 꺼진 계약 건 → 거래처 select + 연동 체크 제공 · 안내는 "기존 방식"')
  await pg.selectOption('#sc-partner',{index:1}); await pg.check('#sc-bizsync'); await pg.evaluate(()=>arqSyncNote())
  const s9c=await pg.evaluate(()=>document.getElementById('arq-on').style.display); ok(s9c!=='none','연동 체크하면 자동 전송 안내로 전환')
  // 연동만 체크하고 거래처 없이 요청 → 전송은 막고 안내 (읽기 연동은 거래처 없이도 가능)
  await pg.selectOption('#sc-partner',{index:0}); await pg.evaluate((id)=>submitArRequest(id),d9); await pg.waitForTimeout(100)
  const s9x=await pg.evaluate(()=>(document.getElementById('m-msg')||{}).textContent); ok(/거래처를 골라/.test(s9x||''),'연동 체크 + 거래처 없이 청구 요청 → 전송 전 안내')
  await pg.selectOption('#sc-partner',{index:1})
  await pg.evaluate(()=>{ window.__calls.length=0 }); await pg.evaluate((id)=>submitArRequest(id),d9); await pg.waitForTimeout(150)
  const s9d=await pg.evaluate((cid)=>{ const c=SCONTRACTS.find(x=>x.id===cid); const i=arItems(cid).find(x=>x.kind==='down'); const calls=window.__calls.map(x=>x.table+'.'+x.op); return {pid:c.partner_id,sync:c.biz_sync,push:i.biz_push,order:calls.indexOf('site_contracts.update')<calls.indexOf('receivable_items.update')} },cid3)
  ok(s9d.pid&&s9d.sync===true&&s9d.push==='pending'&&s9d.order,'청구 요청에서 거래처·연동 저장(계약 건 먼저) → 전송 대기')
  // 9b) 청구 요청 모달 첨부: 계약서를 여기서 올리면 contracts 표(공사관리)에 저장
  // 9a) 거래처 미선택 상태에서도 사업자등록증 입력란 · VAT 기준(공급가) 계약 건의 금액 표시
  const cidN=await pg.evaluate(()=>{ const c=aptContracts('a7')[0]; c.biz_sync=true; c.partner_id=null; c.vat_mode='excl'; c.contract_amount=2000000; const i=arItems(c.id).find(x=>x.kind==='down'); i.request_at=null; i.paid_amount=null; i.status='open'; i.biz_request_id=null; i.amount_override=null; openArRequest(i.id); return c.id })
  await pg.waitForTimeout(60)
  const aN=await pg.evaluate((cid)=>{ const c=SCONTRACTS.find(x=>x.id===cid); return {cert:!!document.getElementById('arq-cert'),txt:document.querySelector('#modalBox').textContent.replace(/\s+/g,' '),fee:arFee(c),down:arItemAmount(c,arItems(cid).find(x=>x.kind==='down'))} },cidN)
  ok(aN.cert&&/새로 만든 거래처에 저장/.test(aN.txt),'거래처를 아직 안 골라도 사업자등록증 파일 입력란이 보임')
  ok(aN.fee===2200000&&aN.down===1100000&&/계약금액 합계 2,200,000원/.test(aN.txt)&&/계약서 공급가 2,000,000원/.test(aN.txt)&&/공급가 1,000,000 \+ VAT 100,000/.test(aN.txt),'공급가 기준 계약 건: 합계 ×1.1 · 항목 금액 1,100,000 · 모달에 공급가+VAT 표시')
  await pg.evaluate(()=>closeModal())
  const cidA=await pg.evaluate(()=>{ const c=aptContracts('a6')[0]; c.biz_sync=true; c.partner_id=PARTNERS[0].id; const its=arItems(c.id); its.forEach(i=>{ i.request_at=null; i.paid_amount=null; i.status='open'; i.biz_push=null; i.biz_request_id=null }); return c.id })
  const dA=await pg.evaluate((cid)=>arItems(cid).find(i=>i.kind==='down').id,cidA)
  await pg.evaluate((id)=>openArRequest(id),dA); await pg.waitForTimeout(60)
  const a1=await pg.evaluate(()=>({txt:document.querySelector('#modalBox').textContent.replace(/\s+/g,' '),ci:!!document.getElementById('arq-contract'),ce:!!document.getElementById('arq-cert')}))
  ok(/첨부 \(경영지원팀 요청에 함께 보내요\)/.test(a1.txt)&&/첫 요청/.test(a1.txt)&&a1.ci&&a1.ce&&/공사관리에 올린 계약서 없음/.test(a1.txt),'청구 요청 모달: 첨부 칸(사업자등록증 · 계약서 파일 입력) · 첫 요청 안내')
  await pg.setInputFiles('#arq-contract',{name:'영통_감리계약서.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 test')})
  await pg.evaluate(()=>{ window.__calls.length=0 }); await pg.evaluate((id)=>submitArRequest(id),dA); await pg.waitForTimeout(200)
  const a2=await pg.evaluate((cid)=>{ const f=CONTRACTS.find(x=>x.site_contract_id===cid); const i=arItems(cid).find(x=>x.kind==='down'); return {f:f&&{name:f.name,kind:f.kind,apt:f.apartment_id,path:f.file_url},push:i.biz_push,calls:window.__calls.map(x=>x.table+'.'+x.op)} },cidA)
  ok(a2.f&&a2.f.name==='영통_감리계약서.pdf'&&a2.f.kind==='pdf'&&a2.f.apt==='a6'&&/^a6\//.test(a2.f.path)&&a2.push==='pending'&&a2.calls.includes('contracts.insert'),'모달에서 올린 계약서 → contracts 표에 공사관리와 같은 경로로 저장 → 요청 전송 대기')
  await pg.evaluate(()=>{ go('projects'); openProj('a6') }); await pg.waitForTimeout(120)
  const a3=await pg.evaluate(()=>document.querySelector('#projDetail').textContent.replace(/\s+/g,' ')); ok(/영통_감리계약서\.pdf/.test(a3),'현장 상세 계약서 카드에도 같은 파일이 보임')
  // 11) 미수금 검색창: 글자를 쳐도 입력창이 유지되고(포커스·값), 한글 조합 중에는 화면을 다시 그리지 않음
  await pg.evaluate(()=>{ closeModal(); go('receivables'); arResetFilters(); renderReceivables() }); await pg.waitForTimeout(80)
  await pg.click('#ar-q'); await pg.type('#ar-q','대전'); await pg.waitForTimeout(120)
  const q11=await pg.evaluate(()=>({val:document.getElementById('ar-q').value,focused:document.activeElement&&document.activeElement.id==='ar-q',rows:[...document.querySelectorAll('.ar-table tbody tr .pj-name')].map(e=>e.textContent)}))
  console.log('  q11:',JSON.stringify(q11).slice(0,300))
  ok(q11.val==='대전'&&q11.focused&&q11.rows.includes('대전 파밀리에아파트')&&!q11.rows.includes('가온12단지더하이스트'),'미수금 검색: 두 글자 입력 후에도 입력창 값·포커스 유지 · 목록이 걸러짐')
  const q12=await pg.evaluate(()=>{ const e=document.getElementById('ar-q'); e.value='대전 파'; const before=e; e.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true})); const same=document.getElementById('ar-q')===before; e.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})); return {same,q:arF.q,val:document.getElementById('ar-q').value,rows:document.querySelectorAll('.ar-table tbody tr').length} })
  console.log('  q12:',JSON.stringify(q12))
  ok(q12.same&&q12.q==='대전 파'&&q12.val==='대전 파'&&q12.rows>=1,'한글 조합 중(isComposing)엔 화면 유지 · 조합 끝나면 검색 반영')
  // 한 글자씩(조합 과정처럼) 바꿔도 입력창 요소가 교체되지 않고 값이 남는지: 태 → 태ㅇ → 태영
  const q13=await pg.evaluate(()=>{ const e0=document.getElementById('ar-q'); const steps=['태','태ㅇ','태영']; const same=[]; for(const v of steps){ const e=document.getElementById('ar-q'); e.value=v; e.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true})); same.push(document.getElementById('ar-q')===e0); } return {same,val:document.getElementById('ar-q').value,q:arF.q,rows:[...document.querySelectorAll('.ar-table tbody tr .pj-name')].map(e=>e.textContent)} })
  ok(q13.same.every(Boolean)&&q13.val==='태영'&&q13.q==='태영'&&q13.rows.length===1&&/태영데시앙/.test(q13.rows[0]),'조합 중 한 글자씩 바뀌어도 입력창 요소 유지 · 마지막 글자 안 지워짐 · 표만 갱신')
  await pg.evaluate(()=>arResetFilters())
  // 거래처 명부 검색도 표만 갱신
  await pg.evaluate(()=>openPartners()); await pg.waitForTimeout(60)
  const q14=await pg.evaluate(()=>{ const e0=document.getElementById('pt-q'); e0.value='한빛'; e0.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true})); return {same:document.getElementById('pt-q')===e0,rows:document.querySelectorAll('#pt-tbl tr').length,txt:document.querySelector('#pt-tbl').textContent} })
  ok(q14.same&&q14.rows===1&&/한빛건설/.test(q14.txt),'거래처 명부 검색: 입력창 유지 · 표만 갱신')
  await pg.evaluate(()=>closeModal())
  // 12) VAT 기준 재정비: 기본 VAT 별도 · 목록에 계약서 금액+합계 · VAT 포함 특이 배지·필터 · 상세에서 기준 변경 · 전액 입금이면 미수 0
  const v1=await pg.evaluate(async()=>{ closeModal(); const cs=SCONTRACTS.slice(0,3); cs[0].contract_amount=3500000; cs[0].vat_mode=undefined; cs[1].contract_amount=2200000; cs[1].vat_mode='incl';
    const its=arItems(cs[0].id); its.forEach(i=>{ i.amount_override=null; i.paid_amount=arItemAmount(cs[0],i); i.status='paid'; });
    go('receivables'); arResetFilters(); renderReceivables();
    const row=n=>[...document.querySelectorAll('.ar-table tbody tr')].find(t=>t.querySelector('.pj-name').textContent===n);
    const r1=row(arAptOf(cs[1]).name); const inAll=!!row(arAptOf(cs[0]).name)&&[...document.querySelectorAll('.ar-table tbody tr')].some(t=>t.getAttribute('onclick')===`openArDetail('${cs[0].id}')`);
    setArTab('paid'); const r0=[...document.querySelectorAll('.ar-table tbody tr')].find(t=>t.getAttribute('onclick')===`openArDetail('${cs[0].id}')`); const paidTab=!!r0;
    return {fee0:arFee(cs[0]),out0:arOut(cs[0]),items0:arItems(cs[0].id).map(i=>[i.kind,arItemSupply(cs[0],i),arItemAmount(cs[0],i)]),cell0:r0&&r0.querySelectorAll('td')[1].textContent.replace(/\s+/g,' ').trim(),cell1:r1&&r1.querySelectorAll('td')[1].textContent.replace(/\s+/g,' ').trim(),inAll,paidTab,fee1:arFee(cs[1]),vatOpts:[...document.querySelectorAll('#ar-vat option')].map(o=>o.textContent),ids:[cs[0].id,cs[1].id]} })
  console.log('  VAT:',JSON.stringify(v1).slice(0,400))
  ok(v1.fee0===3850000&&v1.out0===0&&v1.items0.every(x=>x[2]===x[1]+Math.round(x[1]*0.1)),'기본 VAT 별도: 계약서 3,500,000 → 합계 3,850,000 · 항목마다 공급가+VAT · 전액 입금이면 미수 0')
  ok(!v1.inAll&&v1.paidTab&&/^3,500,000\s*합계 3,850,000$/.test(v1.cell0)&&/2,200,000 VAT 포함/.test(v1.cell1)&&v1.fee1===2200000,'완납 건은 전체 탭에서 빠지고 입금 완료 탭으로 · 계약금액 칸 = 계약서 금액 + 합계 · VAT 포함 특이 계약은 배지')
  ok(v1.vatOpts.length===3&&/VAT 포함 \(특이 계약 1\)/.test(v1.vatOpts[2]),'금액 기준 필터: 전체 / VAT 별도 / VAT 포함(특이 계약 수)')
  const v2=await pg.evaluate(()=>{ setArTab('all'); document.getElementById('ar-vat').value='incl'; arFilterChange(); return [...document.querySelectorAll('.ar-table tbody tr .pj-name')].map(e=>e.textContent) })
  ok(v2.length===1,'VAT 포함 필터 → 특이 계약만 표시')
  const v3=await pg.evaluate(async(cid)=>{ arResetFilters(); openArDetail(cid); const before=document.querySelector('#arDetail .ar-kv').textContent.replace(/\s+/g,' '); window.__calls.length=0; await arSetVat(cid,'excl'); const c=SCONTRACTS.find(x=>x.id===cid); return {before,vm:c.vat_mode,fee:arFee(c),up:window.__calls.filter(x=>x.table==='site_contracts'&&x.op==='update').map(x=>x.payload.vat_mode)} },v1.ids[1])
  ok(/계약서 금액/.test(v3.before)&&v3.vm==='excl'&&v3.fee===2420000&&v3.up[0]==='excl','상세에서 금액 기준 변경 → 저장 · 합계 재계산')
  await pg.evaluate(()=>closeModal())
  // 13) 전송 대기 요청: 지금 보내기(함수 즉시 호출) · 요청 취소(묶음 포함) · 이미 올라간 요청은 취소 막음
  const t13=await pg.evaluate(async()=>{ closeModal(); const c=SCONTRACTS.find(x=>arItems(x.id).length>=2&&x.biz_sync); const its=arItems(c.id); const g='gT'+Date.now();
    its.forEach(i=>{ Object.assign(i,{request_at:'2026-12-14',request_kind:'downAndFinal',biz_group:g,biz_push:'pending',biz_request_id:null,biz_request_no:null,paid_amount:null,status:'open',amount_override:null}) });
    openArDetail(c.id); const btns=[...document.querySelectorAll('#arDetail button')].map(b=>b.textContent);
    window.__alerts=[]; window.__invoked=null; window.__invokeData={ok:true,summary:'요청 전송 0'}; await bizPushNow(its[0].id); const inv=window.__invoked&&window.__invoked[0]; const pendAlert=(window.__alerts||[]).some(a=>/아직 전송 대기/.test(a));
    window.__calls.length=0; await arCancelRequest(its[0].id); const after=arItems(c.id).map(i=>[i.request_at,i.biz_push,i.biz_group]); const ups=window.__calls.filter(x=>x.table==='receivable_items'&&x.op==='update').length;
    its[0].request_at='2026-12-14'; its[0].biz_request_id='R9'; its[0].biz_request_no='TIR-26-0099'; window.__alerts=[]; await arCancelRequest(its[0].id); const blocked=(window.__alerts||[]).some(a=>/이미 경영지원팀 시스템에 올라간/.test(a))&&its[0].request_at==='2026-12-14';
    its[0].biz_request_id=null; its[0].request_at=null; closeModal();
    return {btns,inv,pendAlert,after,ups,blocked} })
  console.log('  t13:',JSON.stringify(t13).slice(0,300))
  ok(t13.btns.includes('지금 보내기')&&t13.btns.includes('요청 취소')&&t13.btns.some(b=>/취소·다시 요청/.test(b)),'전송 대기 항목: 지금 보내기 · 요청 취소 · 취소·다시 요청 버튼')
  ok(t13.inv==='biz-sync'&&t13.pendAlert,'지금 보내기 → biz-sync 즉시 호출 · 그래도 대기면 이유 안내')
  ok(t13.ups===2&&t13.after.every(x=>x[0]==null&&x[1]==null&&x[2]==null),'요청 취소 → 묶음 두 항목 모두 요청일·전송 대기 해제')
  ok(t13.blocked,'이미 올라간 요청은 취소 막고 경영지원팀에 요청하라고 안내')
  // 10) 대조 기능
  await pg.evaluate(()=>{ window.__invokeData={ok:true,mode:'compare',at:'2026-11-30T05:00:00Z',rows:[
    {site:'대전 파밀리에아파트',contract_id:'x1',seq:1,stage:'공사중',contract_amount:12000000,biz_sync:true,linked:true,match:'linked',their:{id:'B1',complex:'대전 파밀리에',name:'외벽 감리',client:'(주)가나건설',total:12000000},ours:[{kind:'down',amount:6000000,invoice_at:'2026-11-26',paid_amount:null},{kind:'final',amount:6000000}],theirs:[{phase:'downPayment',kinds:['down'],amount:6000000,requestNo:'TIR-26-0003',status:'발행완료',issueDate:'2026-11-26',total:6000000,depSum:6000000,depDate:'2026-11-28'},{phase:'finalPayment',kinds:['final'],amount:6000000}]},
    {site:'수원 매탄임광아파트',contract_id:'x2',seq:1,stage:'준공처리중',contract_amount:3080000,biz_sync:false,linked:false,match:'name',their:{id:'B7',complex:'수원 매탄임광',name:'감리',client:'ㅇㅇ건설',total:3080000},ours:[{kind:'down',amount:1540000,invoice_at:'2026-11-24',paid_amount:1540000},{kind:'final',amount:1540000,invoice_at:'2026-11-24'}],theirs:[{phase:'downPayment',kinds:['down'],amount:1540000,requestNo:'TIR-26-0001',status:'발행완료',issueDate:'2026-10-02',total:1540000,depSum:1540000,depDate:'2026-10-10'},{phase:'finalPayment',kinds:['final'],amount:1540000,requestNo:'TIR-26-0002',status:'발행완료',issueDate:'2026-11-20',total:1540000,depSum:0}]},
    {site:'없는현장',contract_id:'x3',seq:1,stage:'계약',contract_amount:1000000,biz_sync:false,linked:false,match:'none',their:null,ours:[],theirs:[]}],unmatched:[{id:'B9',complex:'모르는단지',name:'x',client:'y',total:5,status:'진행중'}]}; openBizPanel(); return bizCompare() }); await pg.waitForTimeout(200)
  const c10=await pg.evaluate(()=>({txt:document.querySelector('#bizRoot').textContent.replace(/\s+/g,' '),pills:[...document.querySelectorAll('#bizRoot .ar-sec .ar-table tbody .pill')].map(p=>p.textContent),link:[...document.querySelectorAll('#bizRoot button')].filter(b=>b.textContent==='이 계약과 연결').length}))
  ok(/경영지원팀 데이터 대조/.test(c10.txt)&&/일치 1 · 차이 1 · 미매칭 1/.test(c10.txt)&&/입금 0 vs 그쪽 6,000,000/.test(c10.txt)&&c10.link===1&&/그쪽에만 있는 계약 1건/.test(c10.txt)&&/이름이 같은 1건 모두 연결/.test(c10.txt),'대조 표: 일치/차이/미매칭 판정 · 입금 차이 설명 · 미연결 건 "이 계약과 연결" · 모두 연결 버튼 · 그쪽에만 있는 계약')
  await pg.evaluate(()=>{ SCONTRACTS.push({id:'x2',apartment_id:'a5',seq:1,stage:'준공처리중',contract_amount:3080000}); window.__calls.length=0; return bizLinkAllExact() }); await pg.waitForTimeout(100)
  const c11=await pg.evaluate(()=>({linked:SCONTRACTS.find(x=>x.id==='x2').biz_contract_id,up:window.__calls.filter(x=>x.table==='site_contracts'&&x.op==='update').length,txt:document.querySelector('#bizRoot').textContent}))
  ok(c11.linked==='B7'&&c11.up===1&&/연결 완료/.test(c11.txt),'모두 연결 → 정확히 같은 이름만 biz_contract_id 저장')
  if(!/일치 1 · 차이 1 · 미매칭 1/.test(c10.txt))console.log('   cmp:',c10.txt.slice(0,600))
  if(OUT){ await pg.evaluate(()=>{ go('receivables'); renderReceivables(); openBizPanel() }); await pg.waitForTimeout(150); await pg.screenshot({path:OUT,fullPage:false}); await pg.evaluate((id)=>openArRequest(id),downId); await pg.waitForTimeout(120); await pg.screenshot({path:OUT.replace('.png','-request.png'),fullPage:false}) }
  console.log('alerts:',await pg.evaluate(()=>window.__alerts||[])); console.log('errors:',errs.filter(e=>!/reading 'user'|getUser/.test(e))); console.log(fails?'FAIL '+fails:'ALL PASS'); await b.close(); process.exit(fails?1:0)
})()
