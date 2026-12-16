#!/usr/bin/env bash
# =============================================================================
#  Sao lưu Infinity Memories: SQLite WAL (online hot backup) + anchor.key
#  Chạy định kỳ bằng cron (ví dụ 2h30 sáng mỗi ngày):
#    30 2 * * * /srv/infinity-memories/deploy/backup.sh >> /var/log/infinity-memories-backup.log 2>&1
#
#  Biến môi trường:
#    ENV_FILE      file .env trên server             mặc định <thư mục dự án>/.env
#    BACKUP_DIR    nơi lưu bản backup                mặc định /var/backups/infinity-memories
#    RCLONE_DEST   remote sao lưu ngoài máy (tùy chọn, vd: r2:im-backup)
#    KEEP_DAYS     số ngày giữ bản sao lưu           mặc định 14
# =============================================================================
set -Eeuo pipefail

SCRIPT_DIR=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
ENV_FILE=${ENV_FILE:-$SCRIPT_DIR/../.env}   # mặc định .env ở thư mục gốc dự án
BACKUP_DIR=${BACKUP_DIR:-/var/backups/infinity-memories}
RCLONE_DEST=${RCLONE_DEST:-}
KEEP_DAYS=${KEEP_DAYS:-14}

get() { grep -E "^[[:space:]]*$1=" "$ENV_FILE" | tail -n1 | tr -d '\r' | cut -d= -f2- | sed -E 's/[[:space:]]+#.*$//; s/^"(.*)"$/\1/'; }

DB_PATH=$(get IM_DB_PATH)
ANCHOR_KEY=$(get IM_CKB_ANCHOR_KEY_FILE)
[[ -n $DB_PATH && -f $DB_PATH ]] || { echo "Không tìm thấy SQLite DB: $DB_PATH" >&2; exit 1; }

ts=$(date +%Y%m%d-%H%M%S)
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

OUT_DB="$BACKUP_DIR/infinity-memories-$ts.db"

echo "[$(date '+%F %T')] Bắt đầu sao lưu SQLite -> $OUT_DB"
if command -v sqlite3 >/dev/null 2>&1; then
  # Online consistent backup (an toàn tuyệt đối với WAL mode khi server đang chạy)
  sqlite3 "$DB_PATH" ".backup '$OUT_DB'"
else
  # Fallback khi chưa cài sqlite3 CLI: sao chép kèm file WAL/SHM vào gói tar.gz
  cp -p "$DB_PATH" "$OUT_DB"
  [[ -f "${DB_PATH}-wal" ]] && cp -p "${DB_PATH}-wal" "${OUT_DB}-wal" || true
  [[ -f "${DB_PATH}-shm" ]] && cp -p "${DB_PATH}-shm" "${OUT_DB}-shm" || true
fi

gzip -f "$OUT_DB"
chmod 600 "${OUT_DB}.gz"

# Sao lưu khóa ví Anchor (nếu có) — chỉ lưu 1 bản mới nhất, quyền 0600
if [[ -n $ANCHOR_KEY && -f $ANCHOR_KEY ]]; then
  cp -p "$ANCHOR_KEY" "$BACKUP_DIR/anchor.key.bak"
  chmod 600 "$BACKUP_DIR/anchor.key.bak"
fi

# Dọn bản cũ quá KEEP_DAYS
find "$BACKUP_DIR" -name 'infinity-memories-*.db*' -mtime +"$KEEP_DAYS" -delete

if [[ -n $RCLONE_DEST ]]; then
  echo "[$(date '+%F %T')] Đồng bộ lên $RCLONE_DEST"
  rclone copy "${OUT_DB}.gz" "$RCLONE_DEST/db/"
fi

echo "[$(date '+%F %T')] Hoàn tất sao lưu: ${OUT_DB}.gz ($(du -h "${OUT_DB}.gz" | cut -f1))"
