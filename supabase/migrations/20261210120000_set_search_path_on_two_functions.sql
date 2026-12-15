-- Records a change applied directly to the hosted database on 2026-12-10
-- (bowlax/lifeos-work#130) so a rebuilt database keeps it.
alter function public.custom_access_token_hook(jsonb) set search_path = '';
alter function public.owner_surface_grants_on_gym_insert() set search_path = public;
