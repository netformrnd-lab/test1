-- ⚠️ 사용 중지 (2026-12-15): 계약금액을 ×1.1 로 바꾸는 방식은 폐기했습니다.
--    대신 backend/migration-vat-mode.sql + backend/data-fix-vat-basis-2026-12-15.sql 을 쓰세요(계약서 금액 = VAT 별도 기본, VAT 포함은 특이 계약만).
-- ============================================================
-- 계약금액 VAT 포함으로 통일 — 콘솔 계약 건 금액이 공급가(VAT 별도)로 들어간 현장 보정
-- 미수금 탭·경영지원 연동은 VAT 포함 금액을 기준으로 합니다. (예: 영통SK뷰 4,000,000 → 4,400,000)
-- 1) 아래 SELECT 로 대상 목록을 먼저 봅니다. 판단 기준: 금액이 11로 나누어떨어지지 않으면 공급가로 봅니다
--    (공급가가 1만원 단위면 VAT 포함 금액은 항상 11의 배수: 2,000,000×1.1 = 2,200,000 = 11×200,000).
-- 2) 목록이 맞으면 맨 아래 DO 블록의 v_apply 를 true 로 바꿔 실행합니다. 항목 금액(amount_override 없는 것)은 자동으로 다시 계산됩니다.
-- ============================================================

-- 1) 미리 보기
select a.name as 현장, sc.seq as 차수, sc.stage as 단계, sc.contract_amount as 현재_계약금액,
       round(sc.contract_amount * 1.1) as 바꿀_금액_VAT포함,
       case when sc.contract_amount % 11 = 0 then '이미 VAT 포함으로 보임(제외)' else '공급가로 보임 → ×1.1' end as 판정
from public.site_contracts sc join public.apartments a on a.id = sc.apartment_id
where sc.contract_amount is not null and sc.contract_amount > 0
order by (sc.contract_amount % 11 = 0), a.name, sc.seq;

-- 2) 적용 (v_apply := true 로 바꾼 뒤 실행)
do $$
declare v_apply boolean := false; r record; n int := 0;
begin
  if not v_apply then raise notice '미리 보기만 했습니다. 적용하려면 v_apply 를 true 로 바꿔 다시 실행하세요.'; return; end if;
  for r in (select sc.id, sc.apartment_id, sc.contract_amount from public.site_contracts sc where sc.contract_amount is not null and sc.contract_amount > 0 and sc.contract_amount % 11 <> 0) loop
    update public.site_contracts set contract_amount = round(r.contract_amount * 1.1), updated_at = now() where id = r.id;
    -- 확인표 보정 때 기준일로 넣은 발행금액(= 당시 항목 금액)은 새 금액으로 맞춤 (사람이 직접 적은 것은 유지)
    update public.receivable_items i set invoice_amount = null where i.site_contract_id = r.id and i.invoice_by is null and i.amount_override is null and i.invoice_amount is not null;
    n := n + 1;
  end loop;
  -- 현장(apartments)의 계약금액·감리비도 계약 건 합계로 맞춤 (콘솔 syncAptFromContracts 와 같은 규칙)
  update public.apartments a set contract_amount = s.total, supervision_fee = s.total
    from (select apartment_id, sum(contract_amount) total from public.site_contracts where contract_amount is not null group by apartment_id) s
    where s.apartment_id = a.id and a.id in (select apartment_id from public.site_contracts);
  raise notice '계약 건 % 건의 계약금액을 VAT 포함으로 바꿨습니다.', n;
end $$;
