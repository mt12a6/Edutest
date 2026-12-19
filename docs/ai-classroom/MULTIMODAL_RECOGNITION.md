# Multimodal Student Recognition (AI Classroom v2)

Tài liệu kỹ thuật và hướng dẫn cài đặt mô-đun **Multimodal Student Recognition** — mở rộng độc lập trên nền tảng EduTest PRO và AI Classroom v1 (bảo toàn 100% tính năng, giao diện, dữ liệu và phân quyền cũ).

---

## 1. Khảo sát & Danh sách file thay đổi

**Chỉ sửa tối thiểu 2 file hiện có:**
1. `server.ts` — gắn router độc lập `/api/ai-classroom` (không sửa bất kỳ route cũ nào).
2. `src/components/ai-classroom/AIClassroomHub.tsx` — bổ sung 2 tab con **Đa phương thức** và **Dataset & Riêng tư** (giữ nguyên toàn bộ 3 tab cũ).

**Bổ sung `.env.example`:** biến tùy chọn `AI_CLASSROOM_ENCRYPTION_KEY=` phục vụ mã hóa AES-256-GCM cho gói sao lưu.

**Các module mới độc lập:**
- Types & Schema v2: `src/types/multimodal.ts`
- Multimodal Fusion Engine (TS): `src/services/multimodalFusionEngine.ts`
- Database Migration v1 → v2: `src/services/multimodalMigration.ts`
- Dataset, Retention Policy & Excel Export: `src/services/multimodalDatasetService.ts`
- API Client: `src/services/multimodalApiClient.ts`
- Backend API Router: `server/multimodalRouter.ts`
- UI Đa phương thức & Dataset: `src/components/ai-classroom/multimodal/`
- Python Multimodal CV: `ai-classroom-cv/face_detector.py`, `multimodal_fusion.py`, `multimodal_ws_server.py`
- Bộ dữ liệu cử chỉ ẩn danh: `datasets/ai-classroom-gestures/v1.0.0/`
- Bộ kiểm thử: `tests/multimodalRecognition.test.ts`

---

## 2. Nguyên tắc bảo mật & quyền riêng tư

- **Face Detection không sinh trắc học:** chỉ xuất khung chữ nhật (bounding box) vị trí khuôn mặt và chỉ số chất lượng ảnh (độ sáng, độ nét, độ lóa). **Không tạo mẫu/vector sinh trắc học khuôn mặt**, **không tự suy luận danh tính học sinh từ khuôn mặt**.
- **Định danh học sinh (Student Identity):** chỉ dựa trên `student_code`, mã QR không sinh trắc học (`EDUAIC-...`) và sơ đồ chỗ ngồi (`seat_id` / ROI).
- **Xử lý mơ hồ an toàn:** học sinh ngồi gần nhau, nhiều bàn tay cùng xuất hiện cạnh 1 người, chưa xác thực QR/chỗ ngồi, độ tin cậy thấp hoặc chất lượng ảnh kém → tự động đưa vào **Hàng đợi chờ giáo viên xác nhận**.
- **Chỉ công bố khi giáo viên xác nhận:** đáp án luôn có `published: false` cho đến khi giáo viên nhấn **Xác nhận & Công bố**.
- **Không lưu video lớp học mặc định** (`store_classroom_video: false`, `store_face_biometrics: false` bị khóa cứng ở cả giao diện, dịch vụ dữ liệu và API).

---

## 3. API Endpoints (`/api/ai-classroom/*`)

| Endpoint | Method | Chức năng |
| --- | --- | --- |
| `/status` | `GET` | Trạng thái mô hình, phiên bản dataset và cờ riêng tư |
| `/model-versions` | `GET` | Danh sách phiên bản mô hình (`mm-fusion-v2.0.0`, legacy `v1`) |
| `/datasets` | `GET` | Danh sách phiên bản và mẫu cử chỉ 21 điểm ẩn danh |
| `/datasets/gesture-samples` | `POST` | Thêm mẫu 21 tọa độ tay (chặn mọi trường ảnh/video/sinh trắc học) |
| `/retention-policy` | `GET`/`PUT` | Đọc/cập nhật thời hạn lưu trữ (khóa tắt video & sinh trắc) |
| `/fuse` | `POST` | Chạy Fusion Engine phía máy chủ |
| `/encryption/seal` / `unseal` | `POST` | Mã hóa / giải mã AES-256-GCM cho gói sao lưu |

Các route ghi dữ liệu yêu cầu quyền `teacher` hoặc `admin` (`x-edutest-role`).

---

## 4. Database Migration v1 → v2

Toàn bộ dữ liệu mới lưu trong collection `examAssignments` với tiền tố riêng `aic_mm_*` (không đụng đến dữ liệu EduTest hay `aic_*` v1):
- `aic_mm_student_meta_*` — Student metadata
- `aic_mm_gesture_sample_*` — Gesture dataset (21 landmarks)
- `aic_mm_cam_session_*` — Camera session metadata
- `aic_mm_answer_*` — Multimodal answer recording
- `aic_mm_review_*` — Hàng đợi chờ giáo viên xác nhận
- `aic_mm_retention_policy_*` — Chính sách lưu trữ & xóa dữ liệu

Migration chạy **idempotent** từ tab **Dataset & Riêng tư → Migration v1 → v2** (bỏ qua bản ghi đã có, không xóa dữ liệu cũ).

---

## 5. Cài đặt Python Multimodal CV Companion

```bash
cd ai-classroom-cv
pip install -r requirements.txt
python multimodal_ws_server.py --camera 0 --port 8766
```
Sau đó mở **EduTest PRO → AI Classroom → Đa phương thức → Python CV (8766)**.

---

## 6. Kiểm thử

```bash
npx tsx tests/multimodalRecognition.test.ts
npx tsx tests/aiClassroomEngine.test.ts
python3 -m py_compile ai-classroom-cv/face_detector.py ai-classroom-cv/multimodal_fusion.py ai-classroom-cv/multimodal_ws_server.py
```
Đã kiểm thử đầy đủ cả 8 kịch bản bắt buộc: một học sinh, nhiều học sinh đồng thời, ngồi gần nhau, nhiều bàn tay, chưa xác định danh tính, không xác định được đáp án, mất kết nối camera, thay đổi đáp án & khóa câu hỏi, kèm xác nhận công bố của giáo viên và toàn vẹn dataset.
