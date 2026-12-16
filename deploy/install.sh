#!/usr/bin/env bash
# =============================================================================
#  Infinity Memories — cài đặt / nâng cấp trên Ubuntu 20.04 / 22.04 / 24.04
# =============================================================================
#  Mặc định chạy NGAY TRONG THƯ MỤC DỰ ÁN (thư mục cha của deploy/), ví dụ /srv/infinity-memories:
#
#    <DỰ_ÁN>/.env                              cấu hình dịch vụ (bạn tự đặt; script đặt quyền 0640)
#    <DỰ_ÁN>/bin/infinity-memories-linux-amd64 file build từ Windows (.\build.ps1) bạn tải lên
#    <DỰ_ÁN>/bin/ckbtool-linux-amd64           tiện ích ví CKB (tùy chọn)
#    <DỰ_ÁN>/infinity-memories                 bản ĐANG CHẠY (script chép từ bin/, nên tải đè bin/ an toàn)
#    <DỰ_ÁN>/infinity-memories.prev            bản trước đó (rollback tức thì)
#    <DỰ_ÁN>/data/                             SQLite WAL DB + anchor.key (quyền 0750)
#
#  Chỉ cài dịch vụ systemd "infinity-memories". KHÔNG tự sửa Nginx / SSL / firewall.
#  Chạy bằng sudo. Idempotent: chạy lại bất kỳ lúc nào để nâng cấp.
#
#  Cách dùng thường ngày (tải file build vào bin/, .env ở root dự án):
#    cd /srv/infinity-memories && sudo bash deploy/install.sh
#
#  Build từ mã nguồn ngay trên Ubuntu (cần Node + Go):
#    cd /srv/infinity-memories && git pull && sudo bash deploy/install.sh --build
#
#  Quay lại bản trước / xem trạng thái:
#    sudo bash deploy/install.sh --rollback
#    sudo bash deploy/install.sh --status
# =============================================================================
set -Eeuo pipefail

APP=infinity-memories
SERVICE=infinity-memories
SCRIPT_DIR=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)

APP_DIR=""
RUN_USER=""
DEPLOY_USER=""
SHARE_GROUP=www-data
GROUP_WRITE=0
BINARY=""
CKBTOOL_BIN=""
SRC_ENV=""
PORT=""
BIND=""; BIND_SET=0
DATA_DIR_ARG=""
FORCE_BUILD=0
ACTION=install
HEALTH_TIMEOUT=45

# ----------------------------------------------------------------------------- tiện ích
if [[ -t 1 ]]; then C_B=$'\e[1m'; C_G=$'\e[32m'; C_Y=$'\e[33m'; C_R=$'\e[31m'; C_0=$'\e[0m'; else C_B=; C_G=; C_Y=; C_R=; C_0=; fi
step() { echo; echo "${C_B}==> $*${C_0}"; }
ok()   { echo "  ${C_G}✓${C_0} $*"; }
warn() { echo "  ${C_Y}!${C_0} $*"; }
die()  { echo "${C_R}LỖI:${C_0} $*" >&2; exit 1; }
trap 'echo "${C_R}Dừng do lỗi ở dòng $LINENO.${C_0}" >&2' ERR

usage() {
  sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'
  cat <<EOF

Tham số:
  --app-dir DIR           Thư mục ứng dụng trên máy chủ (mặc định: thư mục cha của deploy/)
  --binary FILE           File chạy Linux (ELF) build sẵn (mặc định: <APP_DIR>/bin/infinity-memories-linux-<arch>)
  --ckbtool FILE          File ckbtool Linux build sẵn (mặc định: <APP_DIR>/bin/ckbtool-linux-<arch> nếu có)
  --build                 Bỏ qua bin/, build từ mã nguồn (cần Node + Go trên máy chủ)
  --env FILE              Chép file cấu hình này vào <APP_DIR>/.env (mặc định dùng sẵn <APP_DIR>/.env)
  --port N                Cổng HTTP lắng nghe (IM_ADDR; mặc định giữ trong .env hoặc 8080)
  --bind ADDR             Địa chỉ lắng nghe: 127.0.0.1 | IP LAN | 0.0.0.0
  --data-dir DIR          Thư mục chứa SQLite DB & anchor.key (mặc định: <APP_DIR>/data)
  --deploy-user NAME      User sở hữu mã nguồn (mặc định: user gọi sudo)
  --group NAME            Nhóm dùng chung quyền (mặc định: www-data)
  --user NAME             User chạy dịch vụ systemd (mặc định: www-data; nếu www-data không vào được
                          thư mục dự án, ví dụ dự án nằm trong /home, thì dùng user deploy)
  --group-write           Cho nhóm quyền GHI mã nguồn (mặc định chỉ ĐỌC)
  --rollback              Quay về bản trước ($APP.prev)
  --status                Xem trạng thái dịch vụ + health check
  -h, --help              Trợ giúp
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --app-dir) APP_DIR=${2:?}; shift 2 ;;
    --binary) BINARY=${2:?}; shift 2 ;;
    --ckbtool) CKBTOOL_BIN=${2:?}; shift 2 ;;
    --build) FORCE_BUILD=1; shift ;;
    --env) SRC_ENV=${2:?}; shift 2 ;;
    --port) PORT=${2:?}; shift 2 ;;
    --bind) BIND=${2-}; BIND_SET=1; shift 2 ;;
    --data-dir) DATA_DIR_ARG=${2:?}; shift 2 ;;
    --user) RUN_USER=${2:?}; shift 2 ;;
    --deploy-user) DEPLOY_USER=${2:?}; shift 2 ;;
    --group) SHARE_GROUP=${2:?}; shift 2 ;;
    --group-write) GROUP_WRITE=1; shift ;;
    --rollback) ACTION=rollback; shift ;;
    --status) ACTION=status; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Tham số không hợp lệ: $1 (xem --help)" ;;
  esac
done

[[ $EUID -eq 0 ]] || die "Cần chạy bằng root: sudo bash $0 ..."

# ----------------------------------------------------------------------------- xác định APP_DIR
looks_like_app_dir() { [[ -f $1/.env || -d $1/bin || -f $1/backend/go.mod ]]; }
if [[ -z $APP_DIR ]]; then
  # 1) Thư mục cha của deploy/ (script nằm trong <dự án>/deploy/) — trường hợp mặc định
  if [[ $(basename "$SCRIPT_DIR") == deploy ]] && looks_like_app_dir "$SCRIPT_DIR/.."; then
    APP_DIR=$(cd "$SCRIPT_DIR/.." && pwd)
  # 2) Thư mục đang đứng (cd <dự án> && sudo bash .../install.sh)
  elif looks_like_app_dir "$PWD"; then
    APP_DIR=$PWD
  # 3) Dịch vụ đã cài trước đó
  elif [[ -f /etc/systemd/system/$SERVICE.service ]]; then
    APP_DIR=$(sed -n 's/^WorkingDirectory=//p' "/etc/systemd/system/$SERVICE.service" | head -n1)
  fi
fi
[[ -n $APP_DIR ]] || die "Không xác định được thư mục dự án (cần có .env hoặc bin/ ở thư mục gốc) — dùng --app-dir <đường dẫn dự án>"
mkdir -p "$APP_DIR"
APP_DIR=$(cd "$APP_DIR" && pwd)

case "$(uname -m)" in
  x86_64|amd64) ARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) ARCH=$(uname -m) ;;
esac
UPLOAD_BIN=$APP_DIR/bin/$APP-linux-$ARCH
UPLOAD_CKBTOOL=$APP_DIR/bin/ckbtool-linux-$ARCH
if ((FORCE_BUILD)); then
  [[ -z $BINARY ]] || die "Không dùng --build cùng --binary"
elif [[ -z $BINARY && -f $UPLOAD_BIN ]]; then
  BINARY=$UPLOAD_BIN
fi
if [[ -z $CKBTOOL_BIN && -f $UPLOAD_CKBTOOL ]] && ! ((FORCE_BUILD)); then CKBTOOL_BIN=$UPLOAD_CKBTOOL; fi

BIN=$APP_DIR/$APP
PREV_BIN=$APP_DIR/$APP.prev
NEW_BIN=$APP_DIR/$APP.new
ENV_FILE=$APP_DIR/.env
UNIT_FILE=/etc/systemd/system/$SERVICE.service

env_get() { [[ -f "$1" ]] && grep -E "^[[:space:]]*$2=" "$1" | tail -n1 | tr -d '\r' | cut -d= -f2- | sed -E 's/^[[:space:]]*//; s/[[:space:]]+#.*$//; s/[[:space:]]+$//; s/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/' || true; }
env_set() {
  local file=$1 key=$2 val=$3 tmp
  tmp=$(mktemp)
  awk -v k="$key" -v v="$val" 'BEGIN{done=0} $0 ~ "^[[:space:]]*"k"=" {print k"="v; done=1; next} {print} END{if(!done) print k"="v}' "$file" >"$tmp"
  cat "$tmp" >"$file"
  rm -f "$tmp"
}
addr_port() { local a=${1:-}; a=${a##*:}; echo "${a:-$2}"; }
addr_host() { local a=${1:-}; if [[ $a == *:* ]]; then a=${a%:*}; else a=""; fi; a=${a#[}; a=${a%]}; echo "$a"; }
health_host() {
  local b; b=$(addr_host "$(env_get "$ENV_FILE" IM_ADDR)")
  case "$b" in ""|0.0.0.0|"::") echo 127.0.0.1 ;; *:*) echo "[$b]" ;; *) echo "$b" ;; esac
}
health_url() {
  echo "http://$(health_host):$(addr_port "$(env_get "$ENV_FILE" IM_ADDR)" 8080)/api/health"
}
health() { curl -fsS -m 3 "$(health_url)" >/dev/null 2>&1; }
wait_healthy() {
  local i
  for ((i = 0; i < HEALTH_TIMEOUT; i++)); do
    if health; then return 0; fi
    if ! systemctl is-active --quiet "$SERVICE" && ((i > 5)); then return 1; fi
    sleep 1
  done
  return 1
}
bin_version() {
  if [[ -f $1 ]]; then
    local v; v=$("$1" -version 2>/dev/null || echo "")
    echo "${v:+$v · }$(date -r "$1" '+%Y-%m-%d %H:%M:%S') · $(sha256sum "$1" | cut -c1-12)"
  else
    echo "không có"
  fi
}

# ----------------------------------------------------------------------------- --status
if [[ $ACTION == status ]]; then
  echo "Thư mục app  : $APP_DIR"
  echo "Bản hiện tại : $(bin_version "$BIN")"
  echo "Bản trong bin: $(bin_version "$UPLOAD_BIN")"
  echo "Bản trước    : $(bin_version "$PREV_BIN")"
  echo "Lắng nghe    : $(env_get "$ENV_FILE" IM_ADDR)"
  echo "SQLite DB    : $(env_get "$ENV_FILE" IM_DB_PATH)"
  echo "CKB RPC      : $(env_get "$ENV_FILE" IM_CKB_RPC)"
  systemctl --no-pager status "$SERVICE" | head -n 14 || true
  if health; then
    ok "Health check $(health_url) OK"
    curl -fsS -m 3 "$(health_url)" && echo
  else
    warn "Health check $(health_url) KHÔNG đạt"
  fi
  exit 0
fi

# ----------------------------------------------------------------------------- --rollback
if [[ $ACTION == rollback ]]; then
  step "Quay về bản trước"
  [[ -f $PREV_BIN ]] || die "Không có $PREV_BIN để rollback"
  mv -f "$BIN" "$APP_DIR/$APP.rollback-tmp"
  mv -f "$PREV_BIN" "$BIN"
  mv -f "$APP_DIR/$APP.rollback-tmp" "$PREV_BIN"
  systemctl restart "$SERVICE"
  if wait_healthy; then
    ok "Đã quay về bản trước ($(bin_version "$BIN")); bản lỗi giữ ở $APP.prev"
  else
    mv -f "$BIN" "$APP_DIR/$APP.rollback-tmp"; mv -f "$PREV_BIN" "$BIN"; mv -f "$APP_DIR/$APP.rollback-tmp" "$PREV_BIN"
    systemctl restart "$SERVICE"
    die "Bản trước không khởi động được, đã hoàn tác về bản hiện tại"
  fi
  exit 0
fi

# ----------------------------------------------------------------------------- kiểm tra môi trường
step "Kiểm tra môi trường"
. /etc/os-release 2>/dev/null || true
[[ ${ID:-} == ubuntu ]] || warn "Script tối ưu cho Ubuntu (đang chạy: ${PRETTY_NAME:-không rõ})"
ok "${PRETTY_NAME:-Linux} · $(uname -m) · thư mục $APP_DIR"
command -v systemctl >/dev/null || die "Cần systemd"
command -v curl >/dev/null || { apt-get update -qq && apt-get install -y -qq curl >/dev/null; }
if [[ ! -f $ENV_FILE && -z $SRC_ENV ]]; then
  die "Chưa có $ENV_FILE — hãy đặt file .env ở thư mục gốc dự án (hoặc truyền --env <file>)"
fi
if [[ -z $BINARY ]] && ! ((FORCE_BUILD)) && [[ ! -f $APP_DIR/backend/go.mod ]]; then
  die "Không thấy $UPLOAD_BIN — hãy tải file build (.\\build.ps1) vào $APP_DIR/bin/ (hoặc dùng --binary / --build)"
fi
if [[ -n $BINARY ]]; then ok "File chạy: $BINARY"; else ok "Không có file trong bin/ — sẽ build từ mã nguồn"; fi
[[ -z $SRC_ENV || -f $SRC_ENV ]] || die "Không thấy file cấu hình $SRC_ENV"
if [[ -n $PORT ]] && ! [[ $PORT =~ ^[0-9]+$ && $PORT -ge 1024 && $PORT -le 65535 ]]; then
  die "Cổng --port phải trong khoảng 1024–65535: $PORT"
fi

# ----------------------------------------------------------------------------- user & quyền thư mục
step "User, nhóm & quyền thư mục"
if ! getent group "$SHARE_GROUP" >/dev/null; then groupadd --system "$SHARE_GROUP"; ok "Tạo nhóm $SHARE_GROUP"; fi

if [[ -z $DEPLOY_USER ]]; then
  DEPLOY_USER=${SUDO_USER:-}
  if [[ -z $DEPLOY_USER || $DEPLOY_USER == root ]]; then DEPLOY_USER=$(stat -c %U "$APP_DIR"); fi
fi
id "$DEPLOY_USER" >/dev/null 2>&1 || die "Không tồn tại user deploy '$DEPLOY_USER' (dùng --deploy-user)"
[[ $DEPLOY_USER != root ]] || warn "User deploy là root — khuyến nghị dùng tài khoản thường (--deploy-user)"
if ! id -nG "$DEPLOY_USER" | tr ' ' '\n' | grep -qx "$SHARE_GROUP"; then
  usermod -aG "$SHARE_GROUP" "$DEPLOY_USER"
  ok "Đã thêm $DEPLOY_USER vào nhóm $SHARE_GROUP"
fi

RUN_USER_SET=1
[[ -n $RUN_USER ]] || { RUN_USER=www-data; RUN_USER_SET=0; }
if ! id "$RUN_USER" >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin -g "$SHARE_GROUP" "$RUN_USER"
  ok "Tạo user hệ thống $RUN_USER"
fi
if ! id -nG "$RUN_USER" | tr ' ' '\n' | grep -qx "$SHARE_GROUP"; then
  usermod -aG "$SHARE_GROUP" "$RUN_USER"
fi
RUN_GROUP=$SHARE_GROUP

if ((GROUP_WRITE)); then DIR_MODE=2770; FILE_MODE=u+rw,g+rw,o-rwx; else DIR_MODE=2750; FILE_MODE=u+rw,g+r,g-w,o-rwx; fi
# Bỏ qua data/ để không làm gián đoạn quyền ghi DB của dịch vụ đang chạy (data/ được xử lý riêng bên dưới)
find "$APP_DIR" -path "$APP_DIR/data" -prune -o -exec chown -h "$DEPLOY_USER:$SHARE_GROUP" {} +
find "$APP_DIR" -maxdepth 2 -path "$APP_DIR/data" -prune -o -type d -exec chmod "$DIR_MODE" {} +
find "$APP_DIR" -maxdepth 2 -path "$APP_DIR/data" -prune -o -type f -exec chmod "$FILE_MODE" {} +
if [[ -d $APP_DIR/bin ]]; then chmod u+x,g+x "$APP_DIR"/bin/*-linux-* 2>/dev/null || true; fi
if [[ -d $APP_DIR/deploy ]]; then chmod +x "$APP_DIR"/deploy/*.sh 2>/dev/null || true; fi

if ! runuser -u "$RUN_USER" -- test -r "$APP_DIR" -a -x "$APP_DIR"; then
  if ((RUN_USER_SET == 0)) && [[ $DEPLOY_USER != root ]]; then
    warn "$RUN_USER không vào được $APP_DIR (thư mục cha bị khóa, ví dụ /home/$DEPLOY_USER) — dịch vụ sẽ chạy bằng user $DEPLOY_USER"
    RUN_USER=$DEPLOY_USER
  else
    die "User $RUN_USER không vào được $APP_DIR — kiểm tra quyền thư mục cha (khuyến nghị đặt tại /srv/infinity-memories)"
  fi
fi
ok "Mã nguồn: $DEPLOY_USER:$SHARE_GROUP · dịch vụ chạy bằng $RUN_USER:$RUN_GROUP"

# ----------------------------------------------------------------------------- cấu hình .env
step "Cấu hình $ENV_FILE"
if [[ -n $SRC_ENV ]]; then
  if [[ -f $ENV_FILE ]] && [[ $(readlink -f "$SRC_ENV") != "$ENV_FILE" ]]; then
    cp -p "$ENV_FILE" "$ENV_FILE.bak.$(date +%Y%m%d%H%M%S)"
    ok "Đã sao lưu .env cũ"
  fi
  if [[ $(readlink -f "$SRC_ENV") != "$ENV_FILE" ]]; then cp "$SRC_ENV" "$ENV_FILE"; fi
  ok "Đã cập nhật cấu hình từ $SRC_ENV"
fi
sed -i 's/\r$//' "$ENV_FILE"
chown "$DEPLOY_USER:$SHARE_GROUP" "$ENV_FILE"
chmod 0640 "$ENV_FILE"
chmod 0600 "$ENV_FILE".bak.* 2>/dev/null || true

if ((BIND_SET)); then [[ $BIND == "0.0.0.0" ]] && BIND=""; else BIND=$(addr_host "$(env_get "$ENV_FILE" IM_ADDR)"); fi
[[ -n $PORT ]] || PORT=$(addr_port "$(env_get "$ENV_FILE" IM_ADDR)" 8080)
fmt_addr() { if [[ $1 == *:* ]]; then echo "[$1]:$2"; else echo "$1:$2"; fi; }
env_set "$ENV_FILE" IM_ADDR "$(fmt_addr "$BIND" "$PORT")"

# Thư mục dữ liệu (SQLite WAL + anchor.key)
DB_PATH=$(env_get "$ENV_FILE" IM_DB_PATH)
if [[ -n $DATA_DIR_ARG ]]; then
  DATA_DIR=$DATA_DIR_ARG
  env_set "$ENV_FILE" IM_DB_PATH "$DATA_DIR/infinity_memories.db"
  DB_PATH="$DATA_DIR/infinity_memories.db"
elif [[ -n $DB_PATH ]]; then
  if [[ $DB_PATH != /* ]]; then
    DB_PATH="$APP_DIR/$DB_PATH"
    env_set "$ENV_FILE" IM_DB_PATH "$DB_PATH"
  fi
  DATA_DIR=$(dirname "$DB_PATH")
else
  DATA_DIR="$APP_DIR/data"
  DB_PATH="$DATA_DIR/infinity_memories.db"
  env_set "$ENV_FILE" IM_DB_PATH "$DB_PATH"
fi

ANCHOR_KEY=$(env_get "$ENV_FILE" IM_CKB_ANCHOR_KEY_FILE)
if [[ -n $ANCHOR_KEY && $ANCHOR_KEY != /* ]]; then
  env_set "$ENV_FILE" IM_CKB_ANCHOR_KEY_FILE "$APP_DIR/$ANCHOR_KEY"
fi

install -d -m 0750 -o "$RUN_USER" -g "$RUN_GROUP" "$DATA_DIR"
chown -R "$RUN_USER:$RUN_GROUP" "$DATA_DIR"
if [[ -f "$DATA_DIR/anchor.key" ]]; then chmod 0600 "$DATA_DIR/anchor.key"; fi
runuser -u "$RUN_USER" -- test -w "$DATA_DIR" -a -x "$DATA_DIR" || die "User $RUN_USER không ghi được vào $DATA_DIR"
ok "DATA_DIR: $DATA_DIR · DB: $DB_PATH"

jwt=$(env_get "$ENV_FILE" IM_JWT_SECRET)
if [[ -z $jwt || $jwt == change-me* || ${#jwt} -lt 24 ]]; then
  warn "IM_JWT_SECRET đang yếu hoặc mặc định — nên đổi bằng: openssl rand -hex 32"
fi
unset jwt
[[ -n $(env_get "$ENV_FILE" ANTHROPIC_API_KEY) ]] || warn "Chưa đặt ANTHROPIC_API_KEY — server sẽ chạy chế độ Demo Simulator"
[[ -n $(env_get "$ENV_FILE" VOYAGE_API_KEY) ]]    || warn "Chưa đặt VOYAGE_API_KEY — tìm kiếm ký ức sẽ dùng SQLite FTS5"

# ----------------------------------------------------------------------------- chuẩn bị file chạy mới
step "Chuẩn bị file chạy mới"
rm -f "$NEW_BIN"
if [[ -n $BINARY ]]; then
  [[ -f $BINARY ]] || die "Không thấy file binary $BINARY"
  [[ $(head -c4 "$BINARY" | od -An -c | tr -d ' \n') == '177ELF' ]] || die "$BINARY không phải file chạy Linux (ELF). Hãy build với GOOS=linux"
  install -m "$( ((GROUP_WRITE)) && echo 0770 || echo 0750 )" -o "$DEPLOY_USER" -g "$SHARE_GROUP" "$BINARY" "$NEW_BIN"
  ok "Dùng file build sẵn $BINARY"
  if [[ -n $CKBTOOL_BIN && -f $CKBTOOL_BIN ]]; then
    install -m 0750 -o "$DEPLOY_USER" -g "$SHARE_GROUP" "$CKBTOOL_BIN" "$APP_DIR/ckbtool"
    ok "Đã cài đặt $APP_DIR/ckbtool"
  fi
else
  [[ -f $APP_DIR/backend/go.mod ]] || die "Không có file build trong $APP_DIR/bin/ và $APP_DIR/backend/go.mod không tồn tại"
  if [[ -f $APP_DIR/frontend/package.json ]]; then
    NPM=$(command -v npm || true)
    if [[ -n $NPM ]]; then
      ok "Build React SPA trên máy chủ..."
      (cd "$APP_DIR/frontend" && runuser -u "$DEPLOY_USER" -- "$NPM" ci --no-audit --no-fund && runuser -u "$DEPLOY_USER" -- "$NPM" run build)
    else
      warn "Không có npm trên máy chủ — dùng lại frontend đã build sẵn trong backend/web/dist"
    fi
  fi
  GO=$(command -v go || true)
  [[ -n $GO ]] || for g in /usr/local/go/bin/go /usr/lib/go/bin/go /snap/bin/go; do if [[ -x $g ]]; then GO=$g; break; fi; done
  [[ -n $GO ]] || die "Không tìm thấy Go trên máy chủ — cài Go hoặc deploy từ Windows bằng deploy.ps1"
  VERSION=$(cd "$APP_DIR" && runuser -u "$DEPLOY_USER" -- git describe --tags --always --dirty 2>/dev/null || date +%Y.%m.%d-%H%M)
  ok "Build Go ($($GO version | awk '{print $3}'), phiên bản $VERSION, CGO_ENABLED=0)"
  if ! (cd "$APP_DIR/backend" && runuser -u "$DEPLOY_USER" -- env CGO_ENABLED=0 HOME="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)" \
        "$GO" build -trimpath -ldflags "-s -w -X main.version=$VERSION" -o "$NEW_BIN" ./cmd/server); then
    rm -f "$NEW_BIN"; die "Build server thất bại — giữ nguyên bản đang chạy"
  fi
  (cd "$APP_DIR/backend" && runuser -u "$DEPLOY_USER" -- env CGO_ENABLED=0 HOME="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)" \
        "$GO" build -trimpath -ldflags "-s -w" -o "$APP_DIR/ckbtool" ./cmd/ckbtool) || true
  chown "$DEPLOY_USER:$SHARE_GROUP" "$NEW_BIN" "$APP_DIR/ckbtool" 2>/dev/null || true
  chmod "$( ((GROUP_WRITE)) && echo 0770 || echo 0750 )" "$NEW_BIN"
fi
ok "$(du -h "$NEW_BIN" | cut -f1) · sha256 $(sha256sum "$NEW_BIN" | cut -c1-12)"

# Kiểm tra migration & mở SQLite DB thành công TRƯỚC khi thay binary đang chạy
if out=$(cd "$APP_DIR" && runuser -u "$RUN_USER" -- "$NEW_BIN" -env "$ENV_FILE" -migrate 2>&1); then
  ok "Migration SQLite WAL & kiểm tra cấu hình OK"
else
  echo "$out" | tail -n 20 >&2
  rm -f "$NEW_BIN"
  die "Migration / SQLite lỗi — giữ nguyên bản đang chạy"
fi

OLD_PREV=$APP_DIR/$APP.prev.old
HAD_PREV=0; HAD_OLD_PREV=0
if [[ -f $PREV_BIN ]]; then mv -f "$PREV_BIN" "$OLD_PREV"; HAD_OLD_PREV=1; fi
if [[ -f $BIN ]]; then mv -f "$BIN" "$PREV_BIN"; HAD_PREV=1; fi
mv -f "$NEW_BIN" "$BIN"

# ----------------------------------------------------------------------------- dịch vụ systemd (hardened)
step "Cài đặt & khởi động systemd ($SERVICE.service)"
PROTECT_HOME=true
case "$APP_DIR" in /home/*|/root/*|/root) PROTECT_HOME=read-only ;; esac
case "$DATA_DIR" in /home/*|/root/*|/root) PROTECT_HOME=false ;; esac

UNIT_CONTENT=$(cat <<EOF
[Unit]
Description=Infinity Memories - AI Persona & Eternal Memory Platform
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$RUN_USER
Group=$RUN_GROUP
WorkingDirectory=$APP_DIR
ExecStart=$BIN -env $ENV_FILE
Restart=on-failure
RestartSec=3
TimeoutStopSec=30
KillSignal=SIGTERM
LimitNOFILE=65536

# Hardening — chỉ cho phép ghi vào DATA_DIR, log qua journald
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DATA_DIR
ProtectHome=$PROTECT_HOME
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=true
RestrictRealtime=true
RestrictSUIDSGID=true
LockPersonality=true
MemoryDenyWriteExecute=true
SystemCallArchitectures=native
CapabilityBoundingSet=
AmbientCapabilities=
UMask=0027

[Install]
WantedBy=multi-user.target
EOF
)

if [[ ! -f $UNIT_FILE ]] || [[ "$(cat "$UNIT_FILE")" != "$UNIT_CONTENT" ]]; then
  printf '%s\n' "$UNIT_CONTENT" >"$UNIT_FILE"
  systemctl daemon-reload
  ok "Đã cập nhật $UNIT_FILE"
fi
systemctl enable --quiet "$SERVICE"
systemctl restart "$SERVICE"

if wait_healthy; then
  ok "Dịch vụ chạy tốt ($(health_url))"
else
  warn "Bản mới không đạt health check. Log gần nhất:"
  journalctl -u "$SERVICE" -n 30 --no-pager >&2 || true
  if ((HAD_PREV)); then
    mv -f "$BIN" "$APP_DIR/$APP.failed"
    mv -f "$PREV_BIN" "$BIN"
    if ((HAD_OLD_PREV)); then mv -f "$OLD_PREV" "$PREV_BIN"; fi
    systemctl restart "$SERVICE"
    if wait_healthy; then
      warn "Đã tự động rollback về bản trước (bản lỗi giữ tại $APP.failed)"
    else
      warn "Bản trước cũng không khởi động được!"
    fi
  fi
  die "Triển khai thất bại"
fi
rm -f "$APP_DIR/$APP.failed" "$OLD_PREV"

# ----------------------------------------------------------------------------- tóm tắt
H=$( [[ -z $BIND ]] && echo 127.0.0.1 || echo "$BIND" )
step "${C_G}Triển khai Infinity Memories thành công!${C_0}"
cat <<EOF
  Thư mục app   : $APP_DIR
  File chạy     : $BIN  (bản trước: $( ((HAD_PREV)) && echo "$APP.prev" || echo "không có"))
  Cấu hình      : $ENV_FILE
  Dữ liệu DB    : $DB_PATH
  User dịch vụ  : $RUN_USER
  Địa chỉ HTTP  : http://$H:$PORT/   (Health: $(health_url))

  Bước tiếp theo (nếu public ra Internet):
    1. Cấu hình Nginx theo deploy/nginx.conf (nhớ giữ proxy_buffering off cho SSE streaming).
    2. Tạo ví Anchor CKB Testnet (tùy chọn):
       sudo -u $RUN_USER $APP_DIR/ckbtool keygen -key $DATA_DIR/anchor.key

  Lệnh quản trị nhanh:
    sudo systemctl status $SERVICE
    sudo journalctl -u $SERVICE -f
    sudo bash $APP_DIR/deploy/install.sh            # sau khi tải bản build mới vào bin/
    sudo bash $APP_DIR/deploy/install.sh --status
    sudo bash $APP_DIR/deploy/install.sh --rollback
EOF
