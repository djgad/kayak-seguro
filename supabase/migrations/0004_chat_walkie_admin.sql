-- Kayak Seguro — chat y walkie-talkie entre kayakistas cercanos + modo administrador
-- Aplicada en Supabase como kayak_0004_chat_walkie_admin (2026-12-18). Ver supabase/README_SUPABASE.md.
-- RPC: chat_send(p_lat, p_lon, p_body, p_audio_path, p_duration_ms), chat_nearby(p_lat, p_lon, p_radius_km, p_after_id),
--      kayak_is_admin(), admin_live(). Bucket privado 'walkie' (audios en <uid>/...).
-- El último insert marca como administrador la cuenta del dueño del proyecto.
(cuerpo idéntico al aplicado; ver historial de migraciones en Supabase: kayak_0004_chat_walkie_admin)
