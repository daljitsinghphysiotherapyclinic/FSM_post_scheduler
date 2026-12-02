select cron.schedule('fsm-instagram-reels', '* * * * *', $worker$
  select net.http_post(
    url := 'https://lnyhicryjfbxjkubttzu.supabase.co/functions/v1/instagram?action=worker',
    headers := jsonb_build_object('x-fsm-worker-key',
      (select decrypted_secret from vault.decrypted_secrets where name='fsm_instagram_worker')),
    timeout_milliseconds := 20000
  ) where exists (
    select 1 from fsm_instagram.jobs
    where state in ('queued','processing','publishing') and run_at<=now()
      and (lease_until is null or lease_until<=now())
  );
$worker$);
