# Infinity Memories

> *"Bạn có thể chết, nhưng ký ức của bạn sẽ tồn tại mãi mãi."*

Nền tảng **AI Persona & Digital Immortality** cho phép người dùng tạo hồ sơ bản thể số, lưu trữ toàn bộ ký ức, kinh nghiệm, triết lý sống, mối quan hệ và giọng nói — để người thân và thế hệ mai sau có thể trò chuyện, lắng nghe như đang tương tác với người thật.

## Kiến trúc & Điểm nổi bật

- **Single Binary Go + Embedded React SPA**: Backend Go (`chi/v5`, `modernc.org/sqlite`, 100% Pure Go — **không cần CGO**) nhúng trực tiếp bản build React/Vite qua `//go:embed all:dist`.
- **4-Layer Cognitive Memory Engine (Claude API + Voyage AI)**:
  1. **Soul DNA + Memory Map**: Cố định trong `System` block với **Claude Prompt Caching** (`cache_control: ephemeral`) giảm ~90% chi phí token.
  2. **Hybrid Long-Term Memory**: **Voyage AI** embeddings (`voyage-multilingual-2`) chạy Cosine Similarity trong Go RAM (< 1 ms) kết hợp **SQLite FTS5 BM25** + trọng số cảm xúc/tầm quan trọng + lọc cứng theo `privacy_scope` (`public`, `friends`, `family`, `private`).
  3. **Relational & Working Memory**: Nhận diện vai vế người trò chuyện + tự động tóm tắt hội thoại dài.
  4. **Agentic Deep Recall**: Claude Tool Use (`recall_deep_memory`) kết hợp hiệu ứng **Synaptic Recall** trực tiếp trên giao diện.
- **Tương tác Giọng nói (Voice)**: Ưu tiên **ElevenLabs Voice Cloning / TTS** (`eleven_multilingual_v2`), tự động chuyển mượt sang **Web Speech API** (miễn phí trên trình duyệt) cho cả thu âm (STT) và đọc tiếng Việt (TTS).
- **Thanh toán CKB Testnet & SUSD Testnet (xUDT)**:
  - Kết nối ví JoyID / MetaMask qua `@ckb-ccc/connector-react`.
  - Xác minh giao dịch CKB & SUSD (`uint128 LE`, 8 decimals) trực tiếp từ `https://testnet.ckbapp.dev/` với cơ chế chống replay.
  - **On-Chain Soul Anchor**: Khắc `"INFM" || sha256(memory_vault)` lên CKB Testnet L1 và xác minh độc lập trên trình duyệt bằng CCC.
- **Admin Command Center (`/admin`)**: Quản lý động gói tài khoản (`Echo`, `Chronicle`, `Immortal`), phân quyền RBAC, theo dõi Claude Prompt Cache Hit Rate, sổ cái thanh toán & số dư ví Treasury CKB/SUSD trực tiếp từ RPC.

## Khởi chạy nhanh

### 1. Cấu hình biến môi trường
```bash
cp .env.example .env
# Điền ANTHROPIC_API_KEY, VOYAGE_API_KEY, ELEVENLABS_API_KEY (tùy chọn) và IM_CKB_TREASURY_ADDRESS
```
*(Nếu chưa điền API key, hệ thống vẫn chạy đầy đủ ở chế độ Demo Simulator + SQLite FTS5 + Web Speech API để bạn trải nghiệm ngay!)*

### 2. Tạo ví CKB Testnet cho Anchor / Treasury (tùy chọn)
```bash
cd backend
go run ./cmd/ckbtool keygen -key ../data/anchor.key
go run ./cmd/ckbtool balance -key ../data/anchor.key
```
- Faucet CKB Testnet: https://faucet.nervos.org/
- Faucet SUSD Testnet: https://susd.truthixify.dev/

### 3. Build 1 Binary duy nhất (Frontend SPA + Go Backend)
```bash
cd frontend && npm install && npm run build
cd ../backend && go build -o ../bin/infinity-memories ./cmd/server
../bin/infinity-memories
```
Mở trình duyệt tại `http://localhost:8080`.
- Tài khoản Admin mặc định (đổi trong `.env`): `admin@infinitymemories.ai` / `Admin@Infinity2026!`
- Bản thể mẫu công khai có sẵn: **Ông Năm Minh — Ký ức Sài Gòn** (mã gia đình thử nghiệm: `GIADINH2026`).
