# Hướng dẫn Triển khai Infinity Memories trên Ubuntu Server

Quy trình triển khai được thiết kế theo mô hình **1 binary Go duy nhất (đã nhúng sẵn React SPA, không cần CGO, không cần cài Node/Go trên VPS)**, chạy dưới dịch vụ `systemd` có hardening bảo mật và hỗ trợ **rollback tức thì**, **kiểm tra migration + health check tự động**.

---

## 1. Chuẩn bị file cấu hình Production

Sao chép mẫu cấu hình và điền thông số thật (file `deploy/infinity-memories.env` đã nằm trong `.gitignore`):

```powershell
Copy-Item deploy\infinity-memories.env.example deploy\infinity-memories.env
```

Cần điền các biến quan trọng:
- `IM_JWT_SECRET`: chuỗi ngẫu nhiên ≥ 32 ký tự (`openssl rand -hex 32`)
- `IM_ADMIN_EMAIL`, `IM_ADMIN_PASSWORD`: tài khoản quản trị mặc định
- `IM_CORS_ORIGINS`: domain HTTPS của bạn (vd `https://memories.your-domain.com`)
- `ANTHROPIC_API_KEY`, `VOYAGE_API_KEY`, `ELEVENLABS_API_KEY` *(tùy chọn)*
- `IM_CKB_TREASURY_ADDRESS`: địa chỉ ví `ckt1...` nhận thanh toán CKB & SUSD Testnet

---

## 2A. Cách mặc định: tải file build vào thư mục dự án rồi chạy `install.sh`

Script chạy **ngay trong thư mục dự án** trên server (thư mục cha của `deploy/`, ví dụ `/srv/infinity-memories`):

```
/srv/infinity-memories/
├── .env                                  ← cấu hình (đặt ở root dự án)
├── bin/
│   ├── infinity-memories-linux-amd64     ← file build từ Windows (.\build.ps1)
│   └── ckbtool-linux-amd64               ← (tùy chọn)
├── deploy/install.sh
├── data/                                 ← SQLite DB + anchor.key (tự tạo)
└── infinity-memories(.prev)              ← bản đang chạy + bản trước (script tự quản lý)
```

1. Trên Windows build ra `bin\`: `.\build.ps1` (máy chủ ARM64 thì dùng `.\build.ps1 -Arch arm64`).
2. Tải `bin/*-linux-*` lên `<dự án>/bin/` và `.env` lên `<dự án>/.env` (WinSCP, `scp`…). Ví dụ:
   ```powershell
   scp bin\infinity-memories-linux-amd64 bin\ckbtool-linux-amd64 ubuntu@<IP>:/srv/infinity-memories/bin/
   scp .env ubuntu@<IP>:/srv/infinity-memories/.env
   ```
3. Trên server:
   ```bash
   cd /srv/infinity-memories && sudo bash deploy/install.sh
   ```

Script tự chọn file `bin/infinity-memories-linux-<amd64|arm64>` theo kiến trúc máy. Trước khi thay bản đang chạy, script kiểm tra migration DB. Sau khi khởi động, nếu health check không đạt thì script **tự rollback**. Bản đang chạy được chép ra `<dự án>/infinity-memories`, nên lần sau tải đè `bin/` vẫn an toàn khi dịch vụ đang chạy. Mỗi lần cập nhật chỉ cần tải file mới vào `bin/` rồi chạy lại lệnh ở bước 3.

- Đường dẫn tương đối trong `.env` (ví dụ `IM_DB_PATH=data/infinity_memories.db`) được tự đổi thành đường dẫn tuyệt đối trong thư mục dự án.
- Nếu dự án nằm trong `/home/<user>` và `www-data` không vào được thư mục đó, dịch vụ sẽ chạy bằng user của bạn. Muốn chỉ định user khác thì dùng `--user`.
- Muốn build từ mã nguồn ngay trên server thì dùng `sudo bash deploy/install.sh --build`.
- `deploy/backup.sh` mặc định đọc `.env` ở root dự án.

## 2B. Triển khai từ máy Windows lên Ubuntu bằng 1 lệnh (`deploy.ps1`)

> **Ưu điểm:** Build React SPA + chạy `go test` + cross-compile Linux `amd64`/`arm64` ngay trên Windows rồi đẩy thẳng qua SSH/SCP lên Ubuntu. **VPS Ubuntu không cần cài Go hay Node.js.**

### Lần đầu cài đặt (kèm gửi `.env` lên máy chủ)
```powershell
.\deploy.ps1 `
  -Server ubuntu@<IP_SERVER> `
  -AppDir /srv/infinity-memories `
  -EnvFile .\deploy\infinity-memories.env `
  -Bind 127.0.0.1 `
  -Port 8080
```

### Các lần cập nhật code sau (giữ nguyên `.env` trên server)
```powershell
.\deploy.ps1 -Server ubuntu@<IP_SERVER> -AppDir /srv/infinity-memories
```

### Tùy chọn hữu ích
```powershell
# Dùng SSH key riêng và cổng SSH khác 22
.\deploy.ps1 -Server ubuntu@<IP_SERVER> -SshPort 2222 -IdentityFile C:\Users\you\.ssh\id_ed25519 -AppDir /srv/infinity-memories

# Build cho VPS ARM64 (Oracle Cloud / AWS Graviton)
.\deploy.ps1 -Server ubuntu@<IP_SERVER> -AppDir /srv/infinity-memories -Arch arm64

# Xem trạng thái + health check từ xa
.\deploy.ps1 -Server ubuntu@<IP_SERVER> -AppDir /srv/infinity-memories -Status

# Rollback ngay lập tức về bản trước (infinity-memories.prev)
.\deploy.ps1 -Server ubuntu@<IP_SERVER> -AppDir /srv/infinity-memories -Rollback
```

### Cách 2 — Build trực tiếp trên Ubuntu Server (nếu máy chủ đã cài Node 20+ và Go 1.26+)
```bash
git clone <repo-url> /srv/infinity-memories
cd /srv/infinity-memories
sudo bash deploy/install.sh --build --env /path/to/infinity-memories.env --bind 127.0.0.1 --port 8080
```
Hoặc kích hoạt từ Windows:
```powershell
.\deploy.ps1 -Server ubuntu@<IP_SERVER> -AppDir /srv/infinity-memories -BuildOnServer -GitPull
```

---

## 3. Cấu hình Nginx + HTTPS (Let's Encrypt) trên Ubuntu

Dịch vụ Go mặc định lắng nghe tại `127.0.0.1:8080`. Cấu hình Nginx với **tắt buffering cho đường dẫn SSE chat** để Claude trả chữ mượt từng ký tự:

```bash
sudo apt-get update && sudo apt-get install -y nginx certbot python3-certbot-nginx sqlite3

sudo cp /srv/infinity-memories/deploy/nginx.conf /etc/nginx/sites-available/infinity-memories
sudo sed -i 's/memories.your-domain.com/DOMAIN_CUA_BAN/g' /etc/nginx/sites-available/infinity-memories
sudo ln -sf /etc/nginx/sites-available/infinity-memories /etc/nginx/sites-enabled/infinity-memories

sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d DOMAIN_CUA_BAN
```

Mở tường lửa (UFW):
```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

---

### 3B. Dùng Apache (aaPanel / BT Panel)

File mẫu: [`deploy/apache.conf`](apache.conf). Trong aaPanel vào **Website → (tên miền) → Config**, thay toàn bộ nội dung bằng file này rồi Save. Không bật thêm "Reverse proxy" trong giao diện cho site này, vì sẽ bị trùng với `ProxyPass` trong file.

- Backend chỉ nên nghe ở localhost: `sudo bash deploy/install.sh --bind 127.0.0.1 --port 8080`.
- Trong `.env` đặt `IM_CORS_ORIGINS=https://<tên-miền>`.
- `DocumentRoot` của site **không** được trỏ vào thư mục dự án, vì ở đó có `.env` chứa API key.
- Chat SSE dùng `flushpackets=on` và tắt nén. Nếu câu trả lời không chạy từng chữ mà hiện ra một lần ở cuối, kiểm tra xem module nén hoặc cache của panel có đang áp dụng cho `/api/sessions/*/chat` không.
- Kiểm tra cấu hình: `/www/server/apache/bin/apachectl -t && /etc/init.d/httpd reload`.

## 4. Tạo ví CKB Testnet cho On-Chain Soul Anchor (tùy chọn)

Trên Ubuntu Server, dùng tiện ích `ckbtool` đã được cài sẵn trong `/srv/infinity-memories/ckbtool`:

```bash
# Tạo khóa ví anchor (quyền 0600, thuộc user chạy dịch vụ www-data)
sudo -u www-data /srv/infinity-memories/ckbtool keygen -key /srv/infinity-memories/data/anchor.key

# Xem địa chỉ ví & nạp CKB Testnet từ https://faucet.nervos.org/ (và SUSD từ https://susd.truthixify.dev/)
sudo -u www-data /srv/infinity-memories/ckbtool balance -key /srv/infinity-memories/data/anchor.key

# Khởi động lại dịch vụ để nạp khóa anchor
sudo systemctl restart infinity-memories
```

---

## 5. Sao lưu tự động (SQLite WAL Hot Backup)

Cài đặt cron chạy hàng ngày lúc 2h30 sáng (sử dụng `sqlite3 .backup` an toàn ngay cả khi đang có người trò chuyện):

```bash
sudo crontab -e
```
Thêm dòng:
```cron
30 2 * * * /srv/infinity-memories/deploy/backup.sh >> /var/log/infinity-memories-backup.log 2>&1
```

---

## 6. Lệnh Vận hành & Kiểm tra sự cố

```bash
# Xem trạng thái + health check JSON
sudo bash /srv/infinity-memories/deploy/install.sh --status

# Xem log realtime từ systemd journald
sudo journalctl -u infinity-memories -f

# Khởi động lại dịch vụ sau khi sửa .env thủ công
sudo systemctl restart infinity-memories

# Quay về phiên bản trước nếu bản mới có lỗi
sudo bash /srv/infinity-memories/deploy/install.sh --rollback
```
