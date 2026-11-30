-- Fortylove's app tables and RPCs are accessed through the trusted server.
-- Older Supabase projects may have explicit API-role grants in addition to PUBLIC.
begin;
set local lock_timeout = '3s';

do $$
declare
  grantees text;
  item record;
  columns text;
begin
  select 'PUBLIC' || coalesce(', ' || string_agg(quote_ident(rolname), ', '), '')
  into grantees
  from pg_roles
  where rolname in ('anon', 'authenticated');

  for item in
    select c.oid, c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname in (
      'users', 'events', 'event_documents', 'reservations', 'membership_applications',
      'app_settings', 'audit_logs', 'membership_withdrawals', 'faqs', 'faq_categories',
      'faq_questions', 'chatbot_knowledge', 'chatbot_daily_usage', 'login_rate_limits',
      'app_schema_migrations', 'ops_notification_settings', 'ops_notification_deliveries',
      'chatbot_documents', 'chatbot_document_versions'
    )
  loop
    execute format('revoke all privileges on table public.%I from %s', item.relname, grantees);
    select string_agg(quote_ident(attname), ', ') into columns
    from pg_attribute
    where attrelid = item.oid and attnum > 0 and not attisdropped and attacl is not null;
    if columns is not null then
      execute format(
        'revoke all privileges (%s) on table public.%I from %s', columns, item.relname, grantees
      );
    end if;
  end loop;

  for item in
    select p.proname, pg_get_function_identity_arguments(p.oid) as arguments
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.proname in (
      'consume_chatbot_message', 'check_login_rate_limit', 'record_login_failure',
      'clear_login_rate_limit', 'consume_request_rate_limit', 'reserve_event',
      'archive_and_delete_member', 'cancel_event_reservation', 'update_event_metadata',
      'set_user_role_atomic', 'set_members_role_atomic', 'set_user_role', 'set_member_role',
      'replace_user_password', 'promote_member_grades', 'replace_chatbot_source',
      'chatbot_source_inventory', 'chatbot_semantic_matches', 'reorder_faqs',
      'update_ops_notification_settings', 'claim_ops_delivery', 'finish_ops_delivery',
      'publish_chatbot_document', 'restore_chatbot_document', 'delete_chatbot_document',
      'search_chatbot_knowledge', 'search_chatbot_candidates', 'chatbot_normalize', 'chatbot_dice',
      'chatbot_normalize_keywords', 'chatbot_embedding_norm', 'chatbot_search_vector',
      'chatbot_bigrams', 'chatbot_index_bigrams', 'chatbot_nearest_candidates'
    )
  loop
    execute format(
      'revoke all privileges on function public.%I(%s) from %s', item.proname, item.arguments, grantees
    );
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
