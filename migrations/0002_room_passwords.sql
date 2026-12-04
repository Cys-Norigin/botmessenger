alter table grokbot_groups
  add column if not exists password_hash text;
