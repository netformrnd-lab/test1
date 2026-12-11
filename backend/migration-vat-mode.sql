-- ============================================================
-- 계약 건 금액 기준(vat_mode) — 계약서 금액이 공급가(VAT 미포함)인지, VAT 포함인지
-- 콘솔 공사관리의 계약금액은 계약서대로 적고(보통 공급가), 미수금·청구·경영지원 연동은 합계(VAT 포함)로 계산합니다.
-- Supabase → SQL Editor → Run (재실행 안전)
-- ============================================================
alter table public.site_contracts add column if not exists vat_mode text;   -- 'excl' = 공급가(VAT 미포함) · 'incl' = VAT 포함

-- 기존 계약 건 1회 분류: 금액이 11로 나누어떨어지면 VAT 포함으로, 아니면 공급가로 봅니다(공급가가 만원 단위면 ×1.1 은 항상 11의 배수).
update public.site_contracts
   set vat_mode = case when contract_amount is not null and contract_amount > 0 and contract_amount % 11 = 0 then 'incl' else 'excl' end
 where vat_mode is null;

-- 앞으로 새로 만드는 계약 건은 계약서 기준(공급가)이 기본
alter table public.site_contracts alter column vat_mode set default 'excl';

-- 확인용: 분류 결과 (틀린 현장은 콘솔 계약 건 수정에서 '금액 기준'을 바꾸면 됩니다)
select a.name as 현장, sc.seq as 차수, sc.contract_amount as 계약금액, sc.vat_mode as 금액기준,
       case when sc.vat_mode = 'excl' then round(sc.contract_amount * 1.1) else sc.contract_amount end as 합계_VAT포함
  from public.site_contracts sc join public.apartments a on a.id = sc.apartment_id
 order by a.name, sc.seq;
