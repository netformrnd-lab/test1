-- ============================================================
-- 계약금액 기준 일괄 정리 (2026-12-15) — "계약서 금액(VAT 별도)"을 기본으로, VAT 포함은 특이 계약만
--
-- 하는 일
--  1) 계약 건: VAT 포함으로 분류된 금액(11의 배수)을 계약서 금액(공급가 = ÷1.1)으로 되돌리고 'VAT 별도'로 표시.
--     → 청구 합계(VAT 포함)는 그대로라 미수금 계산은 바뀌지 않고, 콘솔에는 계약서에 적힌 금액이 보입니다.
--  2) 청구 항목: 입금액·발행금액이 공급가로 적혀 있는 것(전액 입금인데 VAT만큼 미수가 남던 원인)을 VAT 포함 금액으로 고칩니다.
--     경영지원 연동이 가져온 값(입력자 '경영지원 연동')은 건드리지 않습니다.
--  3) 계약 건 수금액 → 현장 수금액·계약금액 합계를 다시 맞춥니다.
--
-- 쓰는 법
--  ① 그대로 Run → 맨 아래 "바뀌는 내용" 표와 "미수금 합계 전/후"를 확인 (DB는 아직 바뀌지 않음)
--  ② 아래 apply 값을 false → true 로 바꿔 다시 Run → 적용
--  재실행 안전(이미 맞춰진 건은 다시 바뀌지 않음). 선행: migration-vat-mode.sql
-- ============================================================
drop table if exists fx_cfg; create temp table fx_cfg (apply boolean);
insert into fx_cfg values (false);   -- ← 확인 후 true 로 바꿔 다시 실행

-- 지급 비율(콘솔과 같은 규칙: 세 값 합이 100 이 아니면 50/0/50)
create or replace function pg_temp.r_down(r jsonb) returns int language sql immutable as $$
  select case when coalesce(greatest(0,(r->>'down')::int),0)+coalesce(greatest(0,(r->>'mid')::int),0)+coalesce(greatest(0,(r->>'final')::int),0)=100
              then greatest(0,(r->>'down')::int) else 50 end $$;
create or replace function pg_temp.r_mid(r jsonb) returns int language sql immutable as $$
  select case when coalesce(greatest(0,(r->>'down')::int),0)+coalesce(greatest(0,(r->>'mid')::int),0)+coalesce(greatest(0,(r->>'final')::int),0)=100
              then coalesce(greatest(0,(r->>'mid')::int),0) else 0 end $$;
-- 항목 기본 금액(비율 분할: 계약금·중도금 반올림, 잔금 = 나머지)
create or replace function pg_temp.split(ca bigint, kind text, r jsonb) returns bigint language sql immutable as $$
  select case kind when 'down' then round(ca * pg_temp.r_down(r) / 100.0)::bigint
                   when 'mid'  then round(ca * pg_temp.r_mid(r)  / 100.0)::bigint
                   else ca - round(ca * pg_temp.r_down(r) / 100.0)::bigint - round(ca * pg_temp.r_mid(r) / 100.0)::bigint end $$;

-- 작업 사본
drop table if exists t_sc; create temp table t_sc as
  select sc.id, sc.apartment_id, a.name as site, sc.seq, sc.contract_amount, sc.contract_amount as ca_before, sc.vat_mode, sc.vat_mode as vm_before,
         coalesce(sc.pay_ratio,'{}'::jsonb) as pay_ratio, sc.received_amount
  from public.site_contracts sc join public.apartments a on a.id = sc.apartment_id;
drop table if exists t_ri; create temp table t_ri as
  select id, site_contract_id, kind, amount_override, paid_amount, paid_amount as paid_before, paid_by, status, status as status_before,
         invoice_amount, invoice_amount as inv_before, invoice_by
  from public.receivable_items;
drop table if exists fx_report; create temp table fx_report (ord serial, site text, seq int, what text, before text, after text);

-- 미수 합계(전) — 콘솔 계산과 같게: 항목 합계(VAT 포함) − 입금 합계
create or replace function pg_temp.item_gross(ca bigint, vm text, kind text, r jsonb, ov bigint) returns bigint language sql immutable as $$
  select case when ov is not null then ov
              when ca is null then 0
              when coalesce(vm,'excl') = 'incl' then pg_temp.split(ca, kind, r)
              else pg_temp.split(ca, kind, r) + round(pg_temp.split(ca, kind, r) * 0.1)::bigint end $$;
create or replace function pg_temp.item_supply(ca bigint, vm text, kind text, r jsonb, ov bigint) returns bigint language sql immutable as $$
  select case when ov is not null then round(ov / 1.1)::bigint
              when ca is null then 0
              when coalesce(vm,'excl') = 'incl' then round(pg_temp.split(ca, kind, r) / 1.1)::bigint
              else pg_temp.split(ca, kind, r) end $$;
drop table if exists fx_sum; create temp table fx_sum as
  select 'before'::text as k, sum(greatest(0, g.total - coalesce(p.paid,0))) as out_total
  from t_sc c
  join lateral (select sum(pg_temp.item_gross(c.contract_amount, c.vat_mode, k, c.pay_ratio, null)) total
                from unnest(array['down','mid','final']) k) g on true
  left join lateral (select sum(coalesce(paid_amount,0)) paid from t_ri where site_contract_id = c.id) p on true
  where c.contract_amount is not null;

-- 1) 계약 건: VAT 포함(11의 배수) → 계약서 금액(÷1.1) + VAT 별도 · 그 밖의 빈 값 → VAT 별도
update t_sc set contract_amount = contract_amount / 11 * 10, vat_mode = 'excl'
 where coalesce(vat_mode,'incl') = 'incl' and contract_amount is not null and contract_amount > 0 and contract_amount % 11 = 0;
update t_sc set vat_mode = 'excl' where vat_mode is null;
insert into fx_report(site, seq, what, before, after)
  select site, seq, '계약금액 · 기준', coalesce(ca_before::text,'-')||' ('||coalesce(vm_before,'미지정')||')', coalesce(contract_amount::text,'-')||' ('||vat_mode||')'
  from t_sc where ca_before is distinct from contract_amount or vm_before is distinct from vat_mode order by site, seq;

-- 2) 청구 항목: 공급가로 적힌 입금액·발행금액 → VAT 포함 금액 (경영지원 연동 값은 제외)
drop table if exists t_amt; create temp table t_amt as
  select i.id, pg_temp.item_gross(c.contract_amount, c.vat_mode, i.kind, c.pay_ratio, i.amount_override) as g,
               pg_temp.item_supply(c.contract_amount, c.vat_mode, i.kind, c.pay_ratio, i.amount_override) as s
  from t_ri i join t_sc c on c.id = i.site_contract_id;
update t_ri i set paid_amount = a.g, status = 'paid'
  from t_amt a where a.id = i.id and a.g > 0 and i.paid_amount is not null and i.paid_amount < a.g and abs(i.paid_amount - a.s) <= 1
   and i.paid_by is distinct from '경영지원 연동';
update t_ri i set invoice_amount = a.g
  from t_amt a where a.id = i.id and a.g > 0 and i.invoice_amount is not null and i.invoice_amount < a.g and abs(i.invoice_amount - a.s) <= 1
   and i.invoice_by is distinct from '경영지원 연동';
insert into fx_report(site, seq, what, before, after)
  select c.site, c.seq, case i.kind when 'down' then '계약금' when 'mid' then '중도금' else '잔금' end || ' 입금액',
         i.paid_before::text||' ('||coalesce(i.status_before,'')||')', i.paid_amount::text||' ('||i.status||')'
  from t_ri i join t_sc c on c.id = i.site_contract_id where i.paid_before is distinct from i.paid_amount order by c.site, c.seq, i.kind;
insert into fx_report(site, seq, what, before, after)
  select c.site, c.seq, case i.kind when 'down' then '계약금' when 'mid' then '중도금' else '잔금' end || ' 발행금액', i.inv_before::text, i.invoice_amount::text
  from t_ri i join t_sc c on c.id = i.site_contract_id where i.inv_before is distinct from i.invoice_amount order by c.site, c.seq, i.kind;

-- 3) 수금액 다시 합산
update t_sc c set received_amount = coalesce((select sum(coalesce(paid_amount,0)) from t_ri where site_contract_id = c.id), c.received_amount)
 where exists (select 1 from t_ri where site_contract_id = c.id);

insert into fx_sum
  select 'after', sum(greatest(0, g.total - coalesce(p.paid,0)))
  from t_sc c
  join lateral (select sum(pg_temp.item_gross(c.contract_amount, c.vat_mode, k, c.pay_ratio, null)) total
                from unnest(array['down','mid','final']) k) g on true
  left join lateral (select sum(coalesce(paid_amount,0)) paid from t_ri where site_contract_id = c.id) p on true
  where c.contract_amount is not null;

-- 적용 (apply = true 일 때만)
update public.site_contracts sc set contract_amount = t.contract_amount, vat_mode = t.vat_mode, received_amount = t.received_amount, updated_at = now()
  from t_sc t where t.id = sc.id and (select apply from fx_cfg)
   and (sc.contract_amount is distinct from t.contract_amount or sc.vat_mode is distinct from t.vat_mode or sc.received_amount is distinct from t.received_amount);
update public.receivable_items ri set paid_amount = t.paid_amount, status = t.status, invoice_amount = t.invoice_amount, updated_at = now()
  from t_ri t where t.id = ri.id and (select apply from fx_cfg)
   and (ri.paid_amount is distinct from t.paid_amount or ri.status is distinct from t.status or ri.invoice_amount is distinct from t.invoice_amount);
update public.apartments a set contract_amount = s.ca, supervision_fee = s.ca, received_amount = s.rc
  from (select apartment_id, sum(contract_amount) ca, sum(received_amount) rc from public.site_contracts group by apartment_id) s
 where s.apartment_id = a.id and (select apply from fx_cfg);

-- 결과: 위는 미수금 합계 전/후, 아래는 바뀌는 내용
select case k when 'before' then '미수금 합계 (전)' else '미수금 합계 (후)' end as 구분, out_total as 금액,
       case when (select apply from fx_cfg) then '적용됨' else '미리 보기 — apply 를 true 로 바꿔 다시 실행하면 적용' end as 상태
  from fx_sum
union all
select '— 바뀌는 내용 ' || (select count(*) from fx_report) || '줄 —', null, null
union all
select site || coalesce(' ' || nullif(seq,1) || '차','') || ' · ' || what, null, before || ' → ' || after from (select * from fx_report order by ord) r;
