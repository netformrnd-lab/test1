-- ============================================================
-- 경영지원팀 연동 10분 자동 실행 (pg_cron) — 한 번만 실행
-- 이게 없으면 콘솔에서 '지금 보내기'/'지금 동기화'를 눌러야만 경영지원팀으로 올라가고 발행·입금이 반영됩니다.
--
-- 준비 ① Database → Extensions 에서 pg_cron, pg_net 두 개를 켭니다(Enable).
--      ② 아래 두 군데를 바꿉니다.
--         · 여기에_BIZ_SYNC_SECRET_값 → Edge Functions → Secrets 에 넣은 BIZ_SYNC_SECRET 과 같은 문자열
--         · 여기에_anon_public_키   → Project Settings → API 의 anon public 키(공개 키라 비밀 아님)
--      ③ Run. 맨 아래 표에 biz-sync 한 줄이 보이면 끝.
-- 다시 실행해도 안전합니다(기존 예약을 지우고 새로 겁니다).
-- ============================================================
do $$ begin
  if exists (select 1 from vault.secrets where name = 'biz_sync_secret') then
    perform vault.update_secret((select id from vault.secrets where name = 'biz_sync_secret'), '여기에_BIZ_SYNC_SECRET_값');
  else
    perform vault.create_secret('여기에_BIZ_SYNC_SECRET_값', 'biz_sync_secret');
  end if;
end $$;

select cron.unschedule(jobid) from cron.job where jobname = 'biz-sync';

select cron.schedule('biz-sync', '*/10 * * * *', $$
  select net.http_post(
    url     := 'https://gndktayoicegyqyllybk.supabase.co/functions/v1/biz-sync',
    headers := jsonb_build_object('Content-Type','application/json',
                                  'Authorization','Bearer 여기에_anon_public_키',
                                  'x-sync-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'biz_sync_secret')),
    body    := '{"source":"cron"}'::jsonb)
$$);

select jobid, jobname, schedule, active from cron.job where jobname = 'biz-sync';
