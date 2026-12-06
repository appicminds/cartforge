#!/usr/bin/env bash
# Applies the Fajr brand theme to the store "fajr-abaya" as an UNPUBLISHED DRAFT.
# Run on the server (Hostinger: VPS -> Browser terminal):  bash apply-fajr-theme.sh
# Nothing changes for shoppers until you press Publish in the theme editor.
# To undo before publishing: theme editor -> Discard changes.
set -euo pipefail
HANDLE="${HANDLE:-fajr-abaya}"
cd "${SHOPSYARD_DIR:-/opt/shopsyard}"
psql() { docker compose exec -T postgres psql -U shopsyard -d shopsyard -v ON_ERROR_STOP=1 -At "$@"; }

echo "== Store"
STORE=$(psql -c "select id from stores where handle = '$HANDLE'")
[ -n "$STORE" ] || { echo "No store with handle $HANDLE. Stores on this server:"; psql -c "select handle, name, status from stores order by created_at"; exit 1; }
psql -c "select handle, name, status from stores where id = '$STORE'"
THEME=$(psql -c "select id from themes where store_id = '$STORE' and role = 'live' limit 1")
[ -n "$THEME" ] || { echo "This store has no published theme yet. Open Online store -> Themes once, then run again."; exit 1; }
echo "Live theme: $THEME"

BACKUP="fajr-theme-backup-$(date +%Y%m%d-%H%M%S).json"
psql -c "select json_build_object('id', id, 'data', data, 'live_data', live_data) from themes where id = '$THEME'" > "$BACKUP"
echo "Backup saved: $(pwd)/$BACKUP"

echo "== Writing Fajr draft"
psql <<SQL
update themes
set data = jsonb_set(
      jsonb_set(data::jsonb, '{settings}', coalesce(data::jsonb->'settings', '{}'::jsonb) || \$fajr\${"primary_color": "#30111c", "auto_schemes": false, "sale_color": "#8e6343", "heading_font": "cormorant", "body_font": "montserrat", "base_size": 16, "heading_weight": "500", "heading_case": "normal", "section_spacing": "spacious", "button_radius": 0, "button_style": "solid", "card_image_ratio": "tall", "card_image_fit": "cover", "card_text_align": "center", "card_show_vendor": false, "card_sale_badge": true, "custom_css": "/* Fajr: light serif headlines, tracked small capitals (Brand Guide p.22-23) */\nh1, h2, h3, h4 { font-weight: 400; letter-spacing: 0; }\n.sf-button { text-transform: uppercase; letter-spacing: 0.14em; font-size: 0.8125rem; font-weight: 500; }\n"}\$fajr\$::jsonb),
      '{color_schemes}', \$fajr\$[{"id": "scheme-1", "name": "Ivory", "background": "#fbf3ec", "surface": "#f3e7db", "text": "#30111c", "muted": "#7a5238", "accent": "#30111c", "accent_text": "#fbf3ec", "border": "#e8d8be"}, {"id": "scheme-2", "name": "Sand", "background": "#f3e7db", "surface": "#fbf3ec", "text": "#30111c", "muted": "#7a5238", "accent": "#30111c", "accent_text": "#fbf3ec", "border": "#e8d8be"}, {"id": "scheme-3", "name": "Plum", "background": "#30111c", "surface": "#3a0d2a", "text": "#fbf3ec", "muted": "#dab998", "accent": "#dab998", "accent_text": "#30111c", "border": "#5b3a3c"}, {"id": "scheme-4", "name": "Aubergine", "background": "#3a0d2a", "surface": "#30111c", "text": "#fbf3ec", "muted": "#dab998", "accent": "#dab998", "accent_text": "#30111c", "border": "#5e3448"}, {"id": "scheme-5", "name": "Gold", "background": "#dab998", "surface": "#e8d8be", "text": "#30111c", "muted": "#30111c", "accent": "#30111c", "accent_text": "#fbf3ec", "border": "#8e6343"}]\$fajr\$::jsonb),
    updated_at = now()
where id = '$THEME';
SQL
psql -c "select data->'settings'->>'primary_color', data->'settings'->>'heading_font', data->'settings'->>'body_font', jsonb_array_length(data->'color_schemes') from themes where id = '$THEME'"
echo "Done. Open the admin -> Online store -> Themes -> Customize to preview, then Publish."
