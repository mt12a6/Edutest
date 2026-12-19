# AI Classroom — Hệ thống nhận diện cử chỉ bàn tay tích hợp EduTest PRO

Tài liệu kỹ thuật và hướng dẫn sử dụng mô-đun **AI Classroom** (giữ nguyên 100% giao diện, dữ liệu, phân quyền và các chức năng hiện có của EduTest PRO).

---

## 1. Kiến trúc tổng thể (Dual CV Architecture)

1. **Chế độ Trình duyệt (Browser MediaPipe)** — `@mediapipe/tasks-vision`:
   - Chạy trực tiếp trên trình duyệt của giáo viên bằng WASM/WebGL.
   - Hoạt động ngay trên AI Studio & Vercel, không cần cài đặt thêm.
   - Tích hợp quét mã QR không sinh trắc học (`EDUAIC-...`) bằng `jsqr` và ánh xạ vùng ROI chỗ ngồi.
2. **Chế độ Dịch vụ Python nội bộ (`ai-classroom-cv/`)** — OpenCV + MediaPipe + WebSocket (`ws://localhost:8765`):
   - Dành cho máy tính phòng học gắn webcam USB ngoài.
   - Chỉ truyền sự kiện ẩn danh (`fingerCount`, `confidence`, `studentCode`) về trình duyệt qua WebSocket cục bộ.

**Quy ước đáp án:**
- `1 ngón` → **A** · `2 ngón` → **B** · `3 ngón` → **C** · `4 ngón` → **D**
- Từ chối `0` ngón (nắm tay), `5` ngón (mở bàn tay), tay quá xa/nhỏ, tay không giơ thẳng đứng, hoặc độ tin cậy thấp.

---

## 2. Cấu trúc mô-đun mới (không sửa cấu trúc lõi cũ)

| Thành phần | Đường dẫn |
| --- | --- |
| Schema & Types v1 | `src/types/aiClassroom.ts` |
| Phân loại cử chỉ & bộ lọc đa khung | `src/utils/handGestureClassifier.ts` |
| AI Answer Engine (state machine) | `src/services/aiAnswerEngine.ts` |
| Firestore/Local Persistence (`aic_*`) | `src/services/aiClassroomService.ts` |
| EduTest Connector & Excel | `src/services/edutestConnector.ts` |
| Giao diện giáo viên (3 tab) | `src/components/ai-classroom/*` |
| Python CV Companion Service | `ai-classroom-cv/` |
| Kiểm thử đơn vị | `tests/aiClassroomEngine.test.ts` |

Các chỉnh sửa duy nhất trên file cũ:
- `src/types/index.ts`: thêm trường tùy chọn (`seatLabel?`, `seatRow?`, `seatCol?`, `qrToken?`) vào `PlickersStudent`.
- `src/components/layout/Sidebar.tsx`, `src/components/layout/Navbar.tsx`: thêm mục menu **AI Classroom (Cử chỉ)** trong khu vực Giáo viên/Admin.
- `src/App.tsx`: đăng ký route `/ai-classroom` → `<AIClassroomHub />`.

---

## 3. Lưu trữ dữ liệu & Rollback

Để tương thích hoàn toàn với Firestore rules hiện hành mà **không đụng đến dữ liệu cũ**, toàn bộ bản ghi AI Classroom lưu trong collection `examAssignments` với tiền tố độc lập `aic_*` và trường `kind`:
- `aic_seat_*` (`kind: 'aic_seat_position'`) — Sơ đồ chỗ ngồi & mã QR.
- `aic_sess_*` (`kind: 'aic_response_session'`) — Phiên kiểm tra cử chỉ.
- `aic_ans_*` (`kind: 'aic_student_answer'`) — Đáp án cuối cùng kèm lịch sử `history[]`.
- `aic_evt_*` (`kind: 'aic_gesture_event'`) — Sự kiện nhận diện (không chứa ảnh/video).
- `aic_log_*` (`kind: 'aic_integration_log'`) — Nhật ký đồng bộ EduTest, Excel, sao lưu/khôi phục.

**Sao lưu & Rollback:**
Trong tab **Nhật ký & Sao lưu** của AI Classroom, giáo viên có thể tải bản sao lưu JSON (`schemaVersion: 1`) và khôi phục lại trạng thái trước đó bất cứ lúc nào.

---

## 4. Đồng bộ EduTest PRO & Excel

- Sử dụng trực tiếp dịch vụ nội bộ `src/services/db.ts` (không giả lập API ngoài).
- **Không tự động đồng bộ điểm chính thức**: giáo viên phải nhấn **Xác nhận & Đồng bộ EduTest** sau khi kiểm tra kết quả.
- Hỗ trợ nhập/xuất danh sách chỗ ngồi bằng file Excel/CSV (`.xlsx`, `.csv`) và xuất báo cáo phiên học.

---

## 5. Cam kết bảo mật & Quyền riêng tư

- Không sử dụng nhận diện khuôn mặt.
- Không quay video, không lưu ảnh bàn tay hay hình ảnh học sinh lên máy chủ.
- Định danh học sinh chỉ dựa trên `studentCode`, mã QR không sinh trắc học (`EDUAIC-...`) và sơ đồ chỗ ngồi.
- Chỉ tài khoản Giáo viên / Quản trị viên (`activeRole === 'teacher' || activeRole === 'admin'`) mới truy cập được **AI Classroom**.

---

## 6. Kiểm thử

```bash
npx tsx tests/aiClassroomEngine.test.ts
```
Bao phủ: phân loại 1–4 ngón, từ chối 0/5 ngón, tay nhỏ/ngược, bộ lọc đa khung, ánh xạ ROI, chống trùng lặp, đổi đáp án khi đang mở, khóa sau khi chốt/hoàn tất, ghi đè thủ công và tính độ chính xác.
