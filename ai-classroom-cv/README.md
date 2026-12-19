# AI Classroom CV Companion (Python + OpenCV + MediaPipe)

Dịch vụ chạy **cục bộ trên máy tính giáo viên** để nhận diện cử chỉ bàn tay bằng camera ngoài (USB/Webcam phòng học) và gửi kết quả ẩn danh về giao diện **EduTest PRO → AI Classroom (Cử chỉ)** qua WebSocket (`ws://localhost:8765`).

> **Cam kết bảo mật:** Toàn bộ khung hình chỉ xử lý trong RAM trên máy giáo viên. Không nhận diện khuôn mặt, không ghi hình, không lưu ảnh bàn tay hay gửi video lên máy chủ.

## 1. Quy ước cử chỉ
- **1 ngón giơ lên** → `A`
- **2 ngón giơ lên** → `B`
- **3 ngón giơ lên** → `C`
- **4 ngón giơ lên** → `D`
- `0` hoặc `5` ngón, tay quá xa, úp/quay ngang, độ tin cậy thấp → **tự động loại bỏ**.

## 2. Cài đặt (Python 3.9–3.12)
```bash
cd ai-classroom-cv
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS / Linux:
source .venv/bin/activate

pip install -r requirements.txt
```

## 3. Khởi chạy
```bash
python ws_server.py --camera 0 --port 8765
```
Tùy chọn:
- `--camera 1`: chọn webcam ngoài khác.
- `--consensus 5`: số khung hình ổn định liên tiếp trước khi phát sự kiện.
- `--no-preview`: chạy ẩn cửa sổ xem trước OpenCV.

## 4. Kết nối với EduTest PRO
1. Mở EduTest PRO → **AI Classroom (Cử chỉ)**.
2. Chọn lớp, đề thi và mở phiên học.
3. Trong khung **Máy quét cử chỉ**, chuyển sang chế độ **Python CV Service (ws://localhost:8765)** và nhấn **Kết nối**.
4. Nhấn `Q` trên cửa sổ OpenCV (hoặc `Ctrl+C` trong terminal) để dừng dịch vụ.
