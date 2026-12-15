-- ============================================================
-- 경영지원팀 연동 10분 자동 실행 (pg_cron) — 한 번만 실행
-- 이게 없으면 콘솔에서 '지금 보내기'/'지금 동기화'를 눌러야만 경영지원팀으로 올라가고 발행·입금이 반영됩니다.
--
-- 바꿀 곳은 바로 아래 한 줄(insert into fx_cron …)의 두 값뿐입니다.
--   · 첫 번째 값: Edge Functions → Secrets 에 넣은 BIZ_SYNC_SECRET 과 같은 문자열
--   · 두 번째 값: Project Settings → API 의 anon public 키(공개 키라 비밀 아님)
-- 그다음 Run. 맨 아래 표에 biz-sync 한 줄이 보이면 끝. 다시 실행해도 안전합니다(기존 예약을 지우고 새로 겁니다).
-- ============================================================
drop table if exists fx_cron; create temp table fx_cron (secret text, anon text);
insert into fx_cron values ('여기에_BIZ_SYNC_SECRET_값', '여기에_anon_public_키');   -- ← 이 두 값만 바꾸세요

-- 확장 켜기 (Database → Extensions 에서 안 켰어도 여기서 켜집니다)
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

do $$
declare v_secret text := (select secret from fx_cron); v_anon text := (select anon from fx_cron);
begin
  if v_secret like '여기에_%' or v_anon like '여기에_%' or coalesce(v_secret,'') = '' or coalesce(v_anon,'') = '' then
    raise exception '맨 위 insert 줄의 두 값(BIZ_SYNC_SECRET, anon public 키)을 실제 값으로 바꾼 뒤 다시 실행하세요';
  end if;
  -- 비밀값은 vault 에 보관 (cron 이 꺼내 씀)
  if exists (select 1 from vault.secrets where name = 'biz_sync_secret') then
    perform vault.update_secret((select id from vault.secrets where name = 'biz_sync_secret'), v_secret);
  else
    perform vault.create_secret(v_secret, 'biz_sync_secret');
  end if;
  -- 기존 예약 지우고 다시 걸기
  perform cron.unschedule(jobid) from cron.job where jobname = 'biz-sync';
  perform cron.schedule('biz-sync', '*/10 * * * *', format($cmd$
    select net.http_post(
      url     := 'https://gndktayoicegyqyllybk.supabase.co/functions/v1/biz-sync',
      headers := jsonb_build_object('Content-Type','application/json',
                                    'Authorization','Bearer %s',
                                    'x-sync-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'biz_sync_secret')),
      body    := '{"source":"cron"}'::jsonb)
  $cmd$, v_anon));
end $$;

select jobid, jobname, schedule, active from cron.job where jobname = 'biz-sync';
