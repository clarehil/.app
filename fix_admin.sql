-- Run in Supabase -> SQL Editor, in the same project as the URL in supabase.js.
-- Change the email on the two marked lines to your admin email.

-- 1. Create any missing profile rows (accounts made before database.sql was run have none).
insert into public.profiles (id, email, full_name)
select id, email, coalesce(raw_user_meta_data->>'full_name', '')
from auth.users
on conflict (id) do nothing;

-- 2. Make your account an admin.
update public.profiles set role = 'admin'
where id = (select id from auth.users where lower(email) = lower('your-admin@email.com'));  -- change

-- 3. Check: this must return one row with role = admin.
select u.email, p.role
from auth.users u join public.profiles p on p.id = u.id
where lower(u.email) = lower('your-admin@email.com');  -- change
