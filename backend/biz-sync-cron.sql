-- ============================================================
-- 경영지원팀 연동 10분 자동 실행 (pg_cron) — 고칠 곳 없이 그대로 Run
-- 이게 없으면 콘솔에서 '지금 보내기'/'지금 동기화'를 눌러야만 경영지원팀으로 올라가고 발행·입금이 반영됩니다.
--  · 비밀값은 DB가 직접 만들어 vault 에 보관하고, 동기화 함수가 DB에 물어 확인합니다(사람이 옮겨 적을 필요 없음).
--  · 아래 sb_publishable_… 는 콘솔 화면에도 들어 있는 공개 키(비밀 아님)입니다.
-- 실행 뒤 맨 아래 표에 biz-sync 한 줄이 보이면 끝. 다시 실행해도 안전합니다(비밀값을 새로 만들고 예약을 다시 겁니다).
-- 함께 할 것: Edge Functions → biz-sync → 설정에서 "Verify JWT(JWT 검증)" 끄기 — 함수가 스스로 관리자 로그인/비밀값을 확인합니다.
-- ============================================================
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- 동기화 함수가 x-sync-secret 을 확인할 때 쓰는 함수 (서비스 키로만 호출 가능)
create or replace function public.biz_sync_check(s text) returns boolean
language sql security definer set search_path = '' as $f$
  select exists (select 1 from vault.decrypted_secrets where name = 'biz_sync_secret' and decrypted_secret = s and coalesce(s,'') <> '')
$f$;
revoke all on function public.biz_sync_check(text) from public, anon, authenticated;
grant execute on function public.biz_sync_check(text) to service_role;

do $$
declare v_secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if exists (select 1 from vault.secrets where name = 'biz_sync_secret') then
    perform vault.update_secret((select id from vault.secrets where name = 'biz_sync_secret'), v_secret);
  else
    perform vault.create_secret(v_secret, 'biz_sync_secret');
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'biz-sync';
  perform cron.schedule('biz-sync', '*/10 * * * *', $cmd$
    select net.http_post(
      url     := 'https://gndktayoicegyqyllybk.supabase.co/functions/v1/biz-sync',
      headers := jsonb_build_object('Content-Type','application/json',
                                    'apikey','sb_publishable_J61d8JvrlkNVRyjmAhFwjQ_wExNoZbE',
                                    'Authorization','Bearer sb_publishable_J61d8JvrlkNVRyjmAhFwjQ_wExNoZbE',
                                    'x-sync-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'biz_sync_secret')),
      body    := '{"source":"cron"}'::jsonb)
  $cmd$);
end $$;

select jobid, jobname, schedule, active from cron.job where jobname = 'biz-sync';
