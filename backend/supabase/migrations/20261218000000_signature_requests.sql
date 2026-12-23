-- Signature requests ("envelopes") and Office conversion quotas for PDF Studio Pro.
-- Only the edge functions touch these tables, with the service role key. Row level security is on
-- with no policies, so the public anon and authenticated roles can read or change nothing directly.

create extension if not exists pgcrypto;

create table public.envelopes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  owner_email text not null,
  sender_name text not null default '',
  title text not null check (char_length(title) between 1 and 200),
  message text not null default '' check (char_length(message) <= 2000),
  ordered boolean not null default true,
  status text not null default 'sent'
    check (status in ('sent', 'completed', 'declined', 'voided', 'expired')),
  original_path text not null,
  original_sha256 text not null,
  original_pages integer not null,
  final_path text,
  final_sha256 text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  completed_at timestamptz
);
create index envelopes_owner_idx on public.envelopes (owner_id, created_at desc);

create table public.recipients (
  id uuid primary key default gen_random_uuid(),
  envelope_id uuid not null references public.envelopes (id) on delete cascade,
  order_index integer not null check (order_index >= 0),
  name text not null check (char_length(name) between 1 and 120),
  email text not null check (char_length(email) between 3 and 254),
  token_hash text not null unique,
  status text not null default 'waiting'
    check (status in ('waiting', 'sent', 'viewed', 'signed', 'declined')),
  decline_reason text,
  sent_at timestamptz,
  viewed_at timestamptz,
  signed_at timestamptz,
  reminded_at timestamptz,
  signed_ip text,
  signed_user_agent text,
  unique (envelope_id, order_index)
);
create index recipients_envelope_idx on public.recipients (envelope_id, order_index);

create table public.fields (
  id uuid primary key default gen_random_uuid(),
  envelope_id uuid not null references public.envelopes (id) on delete cascade,
  recipient_id uuid not null references public.recipients (id) on delete cascade,
  kind text not null check (kind in ('signature', 'initials', 'date', 'name', 'text', 'checkbox')),
  page integer not null check (page >= 0),
  -- Position in PDF points from the page's bottom-left corner, as pdf-lib draws.
  x real not null,
  y real not null,
  width real not null check (width > 0),
  height real not null check (height > 0),
  required boolean not null default true,
  label text not null default '',
  value text
);
create index fields_recipient_idx on public.fields (recipient_id);

create table public.events (
  id bigint generated always as identity primary key,
  envelope_id uuid not null references public.envelopes (id) on delete cascade,
  recipient_id uuid references public.recipients (id) on delete cascade,
  kind text not null
    check (kind in ('created', 'sent', 'viewed', 'signed', 'declined', 'reminded', 'completed', 'voided')),
  ip text,
  user_agent text,
  at timestamptz not null default now()
);
create index events_envelope_idx on public.events (envelope_id, at);

create table public.conversions (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  bytes integer not null,
  at timestamptz not null default now()
);
create index conversions_owner_idx on public.conversions (owner_id, at desc);

alter table public.envelopes enable row level security;
alter table public.recipients enable row level security;
alter table public.fields enable row level security;
alter table public.events enable row level security;
alter table public.conversions enable row level security;

revoke all on public.envelopes, public.recipients, public.fields, public.events, public.conversions
  from anon, authenticated;

-- Private bucket for the original and completed PDFs. No storage policies: only the service role
-- reads or writes it, and people download through short-lived signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('envelopes', 'envelopes', false, 26214400, array['application/pdf'])
on conflict (id) do nothing;
