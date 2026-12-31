-- WebCRM: nơi lưu dấu trang đồng bộ trên Supabase.
-- Dán toàn bộ file vào SQL Editor của dự án rồi bấm Run. Chạy lại nhiều lần cũng không mất dữ liệu.
-- File này không chứa khóa nào.

begin;

create table if not exists public.webcrm_bookmarks (
  user_id    uuid    not null references auth.users (id) on delete cascade,
  id         uuid    not null,
  kind       text    not null check (kind in ('folder', 'bookmark')),
  parent     text    not null check (parent in ('bar', 'other') or parent ~ '^[0-9a-f-]{36}$'),
  title      text    not null check (length(title) <= 2000),
  url        text    not null check (length(url) <= 32768),
  icon       text    check (length(icon) <= 32768),
  rank       text    not null check (rank ~ '^[0-9A-Za-z]+$' and length(rank) <= 1000),
  created_at bigint  not null,
  edited_at  bigint  not null,
  deleted    boolean not null,
  seq        bigint  not null,
  primary key (user_id, id),
  check (kind = 'folder' or deleted or url ~* '^(https?|file|ftp):')
);
create index if not exists webcrm_bookmarks_changes on public.webcrm_bookmarks (user_id, seq, id);

-- Mỗi tài khoản một bộ đếm. Dòng này cũng là ổ khóa: hai máy cùng ghi thì lần lượt từng máy một.
create table if not exists public.webcrm_clocks (
  user_id uuid   primary key references auth.users (id) on delete cascade,
  seq     bigint not null
);

alter table public.webcrm_bookmarks enable row level security;
alter table public.webcrm_clocks enable row level security;

-- Tài khoản chỉ đọc được dòng của mình, và chỉ ghi qua hàm webcrm_push bên dưới.
revoke all on public.webcrm_bookmarks, public.webcrm_clocks from public, anon, authenticated;
grant select on public.webcrm_bookmarks to authenticated;
drop policy if exists "chỉ đọc dấu trang của mình" on public.webcrm_bookmarks;
create policy "chỉ đọc dấu trang của mình" on public.webcrm_bookmarks
  for select to authenticated using ((select auth.uid()) = user_id);

-- Mã tài khoản luôn lấy từ phiên đăng nhập, không bao giờ từ dữ liệu gửi lên.
-- Mục có seq không còn khớp nghĩa là máy khác vừa ghi: bỏ qua và báo lại để máy gửi gộp rồi gửi lại.
create or replace function public.webcrm_push(items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me        uuid := auth.uid();
  next_seq  bigint;
  item      jsonb;
  conflicts jsonb := '[]'::jsonb;
begin
  if me is null then
    raise exception 'Chưa đăng nhập' using errcode = '42501';
  end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 500 then
    raise exception 'Dữ liệu không hợp lệ' using errcode = '22023';
  end if;

  insert into public.webcrm_clocks as c (user_id, seq) values (me, 1)
    on conflict (user_id) do update set seq = c.seq + 1
    returning c.seq into next_seq;

  for item in select value from jsonb_array_elements(items) loop
    if (item ->> 'seq')::bigint = 0 then
      insert into public.webcrm_bookmarks (user_id, id, kind, parent, title, url, icon, rank, created_at, edited_at, deleted, seq)
      values (me, (item ->> 'id')::uuid, item ->> 'kind', item ->> 'parent', item ->> 'title', item ->> 'url', item ->> 'icon',
              item ->> 'rank', (item ->> 'created_at')::bigint, (item ->> 'edited_at')::bigint, (item ->> 'deleted')::boolean, next_seq)
      on conflict do nothing;
    else
      update public.webcrm_bookmarks b set
        parent = item ->> 'parent', title = item ->> 'title', url = item ->> 'url',
        icon = case when (item ->> 'deleted')::boolean then null else coalesce(item ->> 'icon', b.icon) end,
        rank = item ->> 'rank', edited_at = (item ->> 'edited_at')::bigint, deleted = (item ->> 'deleted')::boolean, seq = next_seq
      where b.user_id = me and b.id = (item ->> 'id')::uuid and b.seq = (item ->> 'seq')::bigint;
    end if;
    if not found then
      conflicts := conflicts || jsonb_build_array(item ->> 'id');
    end if;
  end loop;

  -- Giới hạn cho mỗi tài khoản, để một người không làm đầy máy chủ của mọi người.
  if (select count(*) > 20000 or coalesce(sum(length(url) + length(title) + coalesce(length(icon), 0)), 0) > 50000000
      from public.webcrm_bookmarks where user_id = me) then
    raise exception 'Tài khoản đã đầy' using errcode = '54000';
  end if;

  return jsonb_build_object('seq', next_seq, 'conflicts', conflicts);
end;
$$;
revoke execute on function public.webcrm_push(jsonb) from public, anon;
grant execute on function public.webcrm_push(jsonb) to authenticated;

commit;
