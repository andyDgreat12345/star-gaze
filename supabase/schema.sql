-- Star Gaze server-mediated PostgreSQL schema. Apply only to the separate
-- StarGaze project. Website identities are text scopes authenticated by the
-- signed backend bridge. Browser roles have no direct access to these tables.
begin;
create schema if not exists sg_internal;
revoke all on schema sg_internal from public,anon,authenticated;
grant usage on schema sg_internal to service_role;
create table public.sg_datasets (
 id text primary key,owner_id text not null,name text not null,
 source_type text not null check(source_type in ('field_sensor','public_reference')),
 device_id text not null,utc_offset double precision not null check(utc_offset between -12 and 14),
 calibration_id text,created_at timestamptz not null default now(),
 status text not null check(status in ('importing','ready','failed')),
 row_count integer not null default 0,unique_count integer not null default 0,
 mapped_count integer not null default 0,flagged_count integer not null default 0,
 raw_csv text not null,notes text not null default '',unique(id,owner_id)
);
create table public.sg_observations (
 id text primary key,owner_id text not null,device_id text not null,timestamp timestamptz,
 latitude double precision check(latitude between -90 and 90),longitude double precision check(longitude between -180 and 180),
 lux double precision check(lux>=0),temperature double precision,humidity double precision check(humidity between 0 and 100),
 radiance double precision check(radiance>=0),blue_share double precision check(blue_share between 0 and 100),
 altitude double precision,spectrum jsonb not null,hdop double precision,fix_age_ms double precision,satellites integer,
 flags jsonb not null,mapped boolean not null,usable boolean not null,unique(id,owner_id)
);
create table public.sg_dataset_rows (
 dataset_id text not null,owner_id text not null,row_number integer not null,observation_id text not null,
 raw_json jsonb not null,primary key(dataset_id,row_number),
 foreign key(dataset_id,owner_id) references public.sg_datasets(id,owner_id),
 foreign key(observation_id,owner_id) references public.sg_observations(id,owner_id)
);
create table public.sg_analysis_runs (
 id uuid primary key,owner_id text not null,created_at timestamptz not null default now(),
 engine_version text not null,data_version text not null,filters_json jsonb not null,report_json jsonb not null
);
create table public.sg_devices (
 id uuid primary key,owner_id text not null,name text not null,created_at timestamptz not null default now(),
 mounting text not null default 'undocumented',calibration_id text,notes text not null default ''
);
create table sg_internal.request_nonces (nonce uuid primary key,expires_at timestamptz not null);
create index sg_datasets_owner on public.sg_datasets(owner_id);
create index sg_obs_owner_time on public.sg_observations(owner_id,timestamp);
create index sg_obs_location on public.sg_observations(latitude,longitude);
create index sg_rows_owner_obs on public.sg_dataset_rows(owner_id,observation_id);
create index sg_runs_owner_time on public.sg_analysis_runs(owner_id,created_at desc);
create index sg_devices_owner on public.sg_devices(owner_id);
create index sg_nonce_expiry on sg_internal.request_nonces(expires_at);
alter table public.sg_datasets enable row level security;
alter table public.sg_observations enable row level security;
alter table public.sg_dataset_rows enable row level security;
alter table public.sg_analysis_runs enable row level security;
alter table public.sg_devices enable row level security;
alter table sg_internal.request_nonces enable row level security;
revoke all on public.sg_datasets,public.sg_observations,public.sg_dataset_rows,public.sg_analysis_runs,public.sg_devices from public,anon,authenticated;
grant select,insert,update,delete on public.sg_datasets,public.sg_observations,public.sg_dataset_rows,public.sg_analysis_runs,public.sg_devices,sg_internal.request_nonces to service_role;

create function public.sg_consume_nonce(p_nonce uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 delete from sg_internal.request_nonces where expires_at<now();
 insert into sg_internal.request_nonces(nonce,expires_at) values(p_nonce,now()+interval '180 seconds') on conflict do nothing;
 get diagnostics n=row_count;
 return n=1;
end $$;

create function public.sg_snapshot(p_owner text) returns jsonb
language sql stable security invoker set search_path='' as $$
select jsonb_build_object(
 'datasets',coalesce((select jsonb_agg(to_jsonb(d)-'raw_csv' order by created_at desc) from public.sg_datasets d where d.owner_id in (p_owner,'stargaze-reference')),'[]'::jsonb),
 'observations',coalesce((select jsonb_agg(to_jsonb(o) order by o.timestamp) from (
   select o.*,jsonb_agg(distinct d.id) as dataset_ids from public.sg_observations o
   join public.sg_dataset_rows r on r.observation_id=o.id and r.owner_id=o.owner_id
   join public.sg_datasets d on d.id=r.dataset_id and d.owner_id=r.owner_id
   where o.owner_id in (p_owner,'stargaze-reference') and d.status='ready' group by o.id order by o.timestamp
 ) o),'[]'::jsonb),
 'runs',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
   select * from public.sg_analysis_runs where owner_id=p_owner order by created_at desc limit 10
 )r),'[]'::jsonb)
);
$$;

create function public.sg_commit_import(p_owner text,p_dataset jsonb,p_rows jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare n integer; ds text; old_status text;
begin
 if p_owner is null or length(p_owner)=0 or length(p_owner)>200 then raise exception 'Invalid owner scope.';end if;
 if jsonb_typeof(p_rows)<>'array' then raise exception 'Rows must be an array.';end if;
 n=jsonb_array_length(p_rows);ds=p_dataset->>'id';
 if n<1 or n>5000 then raise exception 'Import requires 1 to 5,000 rows.';end if;
 if ds !~ '^[0-9a-f]{64}$' or ds is null then raise exception 'Invalid dataset identifier.';end if;
 if octet_length(p_dataset->>'raw_csv')>1500000 then raise exception 'CSV is too large.';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_owner,0));
 select status into old_status from public.sg_datasets where id=ds and owner_id=p_owner;
 if old_status='ready' then return jsonb_build_object('id',ds,'alreadyImported',true);end if;
 if coalesce((select sum(row_count) from public.sg_datasets where owner_id=p_owner and id<>ds),0)+n>12000 then raise exception 'The pilot stores up to 12,000 source rows per lab.';end if;
 insert into public.sg_datasets(id,owner_id,name,source_type,device_id,utc_offset,calibration_id,status,raw_csv,notes)
 values(ds,p_owner,p_dataset->>'name',p_dataset->>'source_type',p_dataset->>'device_id',(p_dataset->>'utc_offset')::double precision,p_dataset->>'calibration_id','importing',p_dataset->>'raw_csv',coalesce(p_dataset->>'notes',''))
 on conflict(id) do update set status='importing' where sg_datasets.owner_id=p_owner;
 insert into public.sg_observations(id,owner_id,device_id,timestamp,latitude,longitude,lux,temperature,humidity,radiance,blue_share,altitude,spectrum,hdop,fix_age_ms,satellites,flags,mapped,usable)
 select id,p_owner,device_id,timestamp,latitude,longitude,lux,temperature,humidity,radiance,blue_share,altitude,spectrum,hdop,fix_age_ms,satellites,flags,mapped,usable
 from jsonb_populate_recordset(null::public.sg_observations,p_rows)
 on conflict(id) do nothing;
 if (select count(*) from public.sg_observations where owner_id=p_owner)>10000 then raise exception 'The pilot stores up to 10,000 unique observations per lab.';end if;
 insert into public.sg_dataset_rows(dataset_id,owner_id,row_number,observation_id,raw_json)
 select ds,p_owner,(ordinality+1)::integer,value->>'id',value->'raw' from jsonb_array_elements(p_rows) with ordinality
 on conflict(dataset_id,row_number) do nothing;
 update public.sg_datasets set status='ready',row_count=n,
 unique_count=(select count(distinct value->>'id') from jsonb_array_elements(p_rows)),
 mapped_count=(select count(*) from jsonb_array_elements(p_rows) where (value->>'mapped')::boolean),
 flagged_count=(select count(*) from jsonb_array_elements(p_rows) where (value->'flags')-'calibration_undocumented'<>'[]'::jsonb)
 where id=ds and owner_id=p_owner;
 return jsonb_build_object('id',ds,'alreadyImported',false,'rows',n,'unique',(select unique_count from public.sg_datasets where id=ds and owner_id=p_owner),'mapped',(select mapped_count from public.sg_datasets where id=ds and owner_id=p_owner));
end $$;

create function public.sg_raw_dataset(p_owner text,p_id text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('name',name,'raw_csv',raw_csv) from public.sg_datasets where id=p_id and owner_id in (p_owner,'stargaze-reference');
$$;
create function public.sg_save_run(p_owner text,p_run jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 insert into public.sg_analysis_runs(id,owner_id,engine_version,data_version,filters_json,report_json)
 values((p_run->>'id')::uuid,p_owner,p_run->>'engine_version',p_run->>'data_version',p_run->'filters',p_run->'report')
 on conflict(id) do nothing;
 return jsonb_build_object('id',p_run->>'id','data_version',p_run->>'data_version');
end $$;
create function public.sg_register_device(p_owner text,p_device jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 insert into public.sg_devices(id,owner_id,name,mounting,notes) values((p_device->>'id')::uuid,p_owner,p_device->>'name',coalesce(p_device->>'mounting','undocumented'),'Registration only. Network acquisition is not connected.');
 return jsonb_build_object('id',p_device->>'id','name',p_device->>'name');
end $$;
revoke all on function public.sg_consume_nonce(uuid),public.sg_snapshot(text),public.sg_commit_import(text,jsonb,jsonb),public.sg_raw_dataset(text,text),public.sg_save_run(text,jsonb),public.sg_register_device(text,jsonb) from public,anon,authenticated;
grant execute on function public.sg_consume_nonce(uuid),public.sg_snapshot(text),public.sg_commit_import(text,jsonb,jsonb),public.sg_raw_dataset(text,text),public.sg_save_run(text,jsonb),public.sg_register_device(text,jsonb) to service_role;
commit;
