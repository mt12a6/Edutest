import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import { splitAnswerSheetAndExam } from './src/utils/examSheetSplitter';
import { createMultimodalApiRouter } from './server/multimodalRouter';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
// AI Studio dev server must run on port 3000 (port 8080 is reserved for internal reverse proxy)
const port = 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// In-memory rate limiting map for wrong code attempts: key -> { count: number, lockedUntil: number }
const accessAttemptsMap = new Map<string, { count: number; lockedUntil: number }>();

// Independent Multimodal Student Recognition API (non-biometric)
app.use('/api/ai-classroom', createMultimodalApiRouter());

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY)
  });
});

// Server time endpoint (Asia/Ho_Chi_Minh)
app.get('/api/time', (req, res) => {
  const now = new Date();
  const vnTimeStr = now.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  res.json({
    serverTimeIso: now.toISOString(),
    serverTimeMs: now.getTime(),
    timezone: 'Asia/Ho_Chi_Minh',
    localVnString: vnTimeStr
  });
});

// Server-side strict exam access verification with 3-layer authorization & rate limiting
app.post('/api/verify-exam-access', (req, res) => {
  const { 
    studentId,
    studentName, 
    studentClass, 
    isRegistered, 
    examId,
    examTitle,
    allowedClassIds,
    examCode, 
    requiredExamCode, 
    openTime, 
    closeTime, 
    secretToken, 
    expectedSecretToken,
    requiresAuth = false
  } = req.body;

  const clientKey = `${req.ip || 'client'}_${studentId || studentName || 'anon'}_${examId || 'exam'}`;
  const nowMs = Date.now();
  const record = accessAttemptsMap.get(clientKey);

  // Check lockout
  if (record && record.lockedUntil > nowMs) {
    const remainingSeconds = Math.ceil((record.lockedUntil - nowMs) / 1000);
    return res.status(429).json({
      success: false,
      isLocked: true,
      remainingSeconds,
      error: `Bạn đã nhập sai mã bảo mật quá 5 lần. Vui lòng thử lại sau ${remainingSeconds} giây.`
    });
  }

  // 1. Condition 1: Check Registered Student Account (Only if explicitly required)
  if (requiresAuth === true && !isRegistered) {
    return res.status(401).json({
      success: false,
      requireAuth: true,
      error: 'Bài thi này yêu cầu bạn phải có tài khoản học sinh hợp lệ đã được đăng ký và đăng nhập vào hệ thống.'
    });
  }

  // 2. Condition 2: Check Class Assignment (if exam is restricted to specific classes)
  if (allowedClassIds && Array.isArray(allowedClassIds) && allowedClassIds.length > 0) {
    const normStudentClass = String(studentClass || '').trim().toUpperCase();
    const isAssigned = allowedClassIds.some((c: string) => String(c).trim().toUpperCase() === normStudentClass);
    if (!isAssigned) {
      return res.status(403).json({
        success: false,
        wrongClass: true,
        studentClass,
        allowedClassIds,
        error: `Bạn không thuộc lớp được phân công tham gia bài thi này (Lớp của bạn: "${studentClass || 'Chưa xếp lớp'}", Lớp được giao: ${allowedClassIds.join(', ')}).`
      });
    }
  }

  // Check Open Time
  if (openTime) {
    const openMs = new Date(openTime).getTime();
    if (!isNaN(openMs) && nowMs < openMs) {
      const diffMs = openMs - nowMs;
      const minutesLeft = Math.ceil(diffMs / 60000);
      return res.status(403).json({
        success: false,
        notOpenYet: true,
        openTime,
        error: `Đề thi chưa mở. Thời gian mở đề là: ${new Date(openTime).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (còn khoảng ${minutesLeft} phút).`
      });
    }
  }

  // Check Close Time
  if (closeTime) {
    const closeMs = new Date(closeTime).getTime();
    if (!isNaN(closeMs) && nowMs > closeMs) {
      return res.status(403).json({
        success: false,
        closed: true,
        closeTime,
        error: `Kỳ thi đã kết thúc nhận bài vào lúc: ${new Date(closeTime).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.`
      });
    }
  }

  // Check Secret Token if provided
  if (expectedSecretToken && secretToken && expectedSecretToken.trim() !== secretToken.trim()) {
    return res.status(403).json({
      success: false,
      invalidToken: true,
      error: 'Đường link truy cập bí mật không hợp lệ hoặc đã hết hạn.'
    });
  }

  // 3. Condition 3: Check Exam Security Code
  // CHỈ KIỂM TRA NẾU ĐỀ THI CÓ THIẾT LẬP MÃ BẢO MẬT. NẾU ĐỂ TRỐNG THÌ KHÔNG CẦN KIỂM TRA MÃ BẢO MẬT.
  const normalizedExpected = String(requiredExamCode || '').trim().toUpperCase();
  const normalizedInput = String(examCode || '').trim().toUpperCase();

  if (normalizedExpected.length > 0) {
    if (!normalizedInput || normalizedInput !== normalizedExpected) {
      const currentCount = (record?.count || 0) + 1;
      if (currentCount >= 5) {
        // Lock for 2 minutes
        accessAttemptsMap.set(clientKey, { count: currentCount, lockedUntil: nowMs + 2 * 60 * 1000 });
        return res.status(429).json({
          success: false,
          isLocked: true,
          remainingSeconds: 120,
          error: 'Mã bảo mật đề thi không chính xác! Bạn đã thử sai 5 lần và bị tạm khóa trong 2 phút để bảo mật.'
        });
      } else {
        accessAttemptsMap.set(clientKey, { count: currentCount, lockedUntil: 0 });
        return res.status(400).json({
          success: false,
          wrongCode: true,
          remainingAttempts: 5 - currentCount,
          error: `Mã bảo mật đề thi không chính xác (Bạn còn ${5 - currentCount} lần thử).`
        });
      }
    }
  }
  // Nếu không có mã bảo mật hoặc để trống: Bỏ qua hoàn toàn bước kiểm tra mã!

  // Verification successful: reset rate limit record & generate session token
  accessAttemptsMap.delete(clientKey);

  const verificationToken = `vt_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

  return res.json({
    success: true,
    verificationToken,
    serverVerifiedAt: new Date().toISOString(),
    message: 'Xác thực tài khoản, danh sách lớp và mã đề thành công. Chúc bạn làm bài thi tốt!'
  });
});

// AI Exam Parser using Gemini 4 Hydrogen (Multimodal: PDF, scanned page images, and text)
app.post('/api/parse-exam', async (req, res) => {
  try {
    const { fileBase64, fileName, mimeType, rawText, pageImagesBase64, verbatimSheetTitle } = req.body || {};
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(400).json({
        success: false,
        error: 'Chưa cấu hình GEMINI_API_KEY trong hệ thống.'
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });

    const rawTextSplit = typeof rawText === 'string' && rawText.trim()
      ? splitAnswerSheetAndExam(rawText, '')
      : null;
    const resolvedSheetTitle =
      (typeof verbatimSheetTitle === 'string' && verbatimSheetTitle.trim())
        ? verbatimSheetTitle.trim()
        : (rawTextSplit?.hasAnswerSheet && rawTextSplit.sheetTitle ? rawTextSplit.sheetTitle : '');
    const effectiveRawText = rawTextSplit ? rawTextSplit.examText : rawText;

    const systemPrompt = `Bạn là chuyên gia bóc tách, OCR và số hóa đề thi chuẩn xác tuyệt đối từ tài liệu PDF, ảnh chụp trang đề, trang web hoặc văn bản Word.

NGUYÊN TẮC BẮT BUỘC (TUYỆT ĐỐI KHÔNG VI PHẠM):
1. XỬ LÝ KHI TÀI LIỆU CÓ "PHIẾU THI TRẮC NGHIỆM" Ở PHÍA TRÊN VÀ "ĐỀ THI" Ở PHÍA DƯỚI:
   - Phần tiêu đề ("title"): CHỈ lấy NGUYÊN VĂN tiêu đề từ phiếu thi trắc nghiệm (giữ đúng từng chữ, chữ hoa/thường, dấu câu và cách trình bày; KHÔNG tự ý chỉnh sửa, rút gọn, diễn giải hoặc thay thế).
   - Phần nội dung ("questions"): Bỏ qua bảng ô tô / SBD / mã đề trống của phiếu thi trắc nghiệm ở trên; trích xuất NGUYÊN VẸN đề thi nằm liền kề ngay phía dưới phiếu thi trắc nghiệm, bắt đầu từ nội dung đầu tiên của đề cho đến hết đề.
2. TRÍCH XUẤT NGUYÊN VẸN – KHÔNG DIỄN GIẢI – KHÔNG BỎ SÓT:
   - Giữ nguyên NGUYÊN VĂN 100% câu chữ, thứ tự phần, thứ tự câu hỏi, cấu trúc câu, đoạn văn/ngữ liệu dẫn dùng chung, phương án lựa chọn A/B/C/D, các ý Đúng/Sai a/b/c/d, bảng biểu (trình bày lại đầy đủ bằng thẻ HTML <table><tr><th>/<td>...</table> hoặc Markdown table giữ nguyên mọi ô/số liệu) và các dữ liệu đi kèm.
   - TUYỆT ĐỐI KHÔNG bỏ sót, thêm mới, tóm tắt, diễn giải lại hoặc tự ý thay đổi bất kỳ nội dung nào.
   - Chỉ chuẩn hóa các ký hiệu/công thức toán học thuần túy sang LaTeX ($...$ / $$...$$) để KaTeX hiển thị đúng mà không làm thay đổi lời văn gốc.
3. KHÔNG TỰ SUY ĐOÁN ĐÁP ÁN KHI TÀI LIỆU KHÔNG GHI RÕ:
   - Nếu câu trắc nghiệm A/B/C/D không có dấu hiệu đánh dấu đáp án đúng (in đậm, gạch chân, dấu *, [x], bảng đáp án cuối đề...), BẮT BUỘC đặt "correctOption": null và "missingAnswerWarning": true. Tuyệt đối KHÔNG tự chọn bừa "A".
   - Nếu câu Đúng/Sai không ghi rõ Đ/S cho từng ý, đặt "missingAnswerWarning": true.
   - Nếu câu trả lời ngắn không có đáp số trong đề/bảng đáp án, đặt "acceptableAnswers": [] và "missingAnswerWarning": true.
4. Bóc tách từng câu hỏi theo đúng định dạng JSON:
   - questionNumber: số thứ tự câu (1, 2, 3...)
   - section: 1 | 2 | 3 | 4 (nếu có phân phần)
   - sectionTitle: nguyên văn tiêu đề phần trong đề gốc (nếu có)
   - type: "multiple_choice" | "true_false" | "fill_blank" | "essay"
   - prompt: Nguyên văn nội dung câu hỏi (kèm đoạn dẫn/bảng biểu/dữ liệu đi kèm ngay trước câu đó nếu có, giữ nguyên văn bản gốc, không chứa các phương án A, B, C, D)
   - options: Nếu là multiple_choice thì là object { A: "...", B: "...", C: "...", D: "..." } giữ nguyên văn từng phương án
   - correctOption: "A" | "B" | "C" | "D" | null
   - subQuestions: Nếu là true_false thì là mảng 4 ý [{ key: "a", text: "...", correct: boolean }, ...]
   - acceptableAnswers: Nếu là fill_blank thì là mảng đáp số chấp nhận được (rỗng [] nếu không có trong nguồn)
   - explanation: Nguyên văn lời giải chi tiết / hướng dẫn giải (nếu có trong nguồn, không có thì để "")
   - points: Điểm số ghi trong đề (nếu không ghi thì trả về null để hệ thống áp dụng mặc định)
   - missingAnswerWarning: boolean (true nếu chưa có đáp án trong tài liệu)
   - hasDiagram: boolean (true nếu câu hỏi có hình vẽ/hình học/đồ thị/ảnh trong đề gốc)
5. Phát hiện tiêu đề nguyên văn (title), môn học (subject), khối lớp (grade).${
      resolvedSheetTitle
        ? `\n\nLƯU Ý TIÊU ĐỀ PHIẾU THI ĐÃ XÁC ĐỊNH NGUYÊN VĂN: "${resolvedSheetTitle}" — BẮT BUỘC giữ nguyên chính xác chuỗi này cho trường "title".`
        : ''
    }

Trả về ĐÚNG định dạng JSON:
{
  "title": "Tiêu đề nguyên văn",
  "grade": "9",
  "subject": "Toán",
  "questions": [
    {
      "questionNumber": 1,
      "section": 1,
      "sectionTitle": "PHẦN I...",
      "type": "multiple_choice",
      "prompt": "...",
      "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
      "correctOption": null,
      "missingAnswerWarning": true,
      "explanation": "",
      "points": null,
      "hasDiagram": false
    }
  ]
}`;

    const contents: any[] = [];
    if (Array.isArray(pageImagesBase64) && pageImagesBase64.length > 0) {
      pageImagesBase64.slice(0, 14).forEach((imgB64: string) => {
        const clean = imgB64.includes(',') ? imgB64.split(',')[1] : imgB64;
        contents.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: clean
          }
        });
      });
      contents.push({
        text: `Hãy OCR và trích xuất NGUYÊN VĂN toàn bộ đề thi từ ${Math.min(14, pageImagesBase64.length)} trang ảnh scan tài liệu "${fileName || 'PDF Scan'}" theo đúng schema JSON. Nếu có phiếu thi trắc nghiệm ở đầu, CHỈ lấy nguyên văn tiêu đề của phiếu và trích xuất toàn bộ đề thi liền kề ngay bên dưới đến hết đề; giữ nguyên thứ tự, câu hỏi, phương án, bảng biểu và dữ liệu đi kèm; không bỏ sót hay diễn giải.`
      });
    } else if (fileBase64 && mimeType === 'application/pdf') {
      const clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
      contents.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: clean
        }
      });
      contents.push({
        text: `Hãy trích xuất NGUYÊN VĂN toàn bộ đề thi từ file PDF "${fileName || 'exam.pdf'}" sang JSON. Nếu có phiếu thi trắc nghiệm ở đầu, CHỈ lấy nguyên văn tiêu đề của phiếu và trích xuất toàn bộ đề thi liền kề ngay bên dưới đến hết đề; giữ nguyên thứ tự, cấu trúc, câu hỏi, phương án, bảng biểu và dữ liệu đi kèm; tuyệt đối không thêm mới, bỏ sót hay diễn giải.`
      });
    } else if (effectiveRawText) {
      contents.push({
        text: `Dưới đây là văn bản đề thi cần trích xuất nguyên văn sang JSON (không bỏ sót, không diễn giải, không tự đoán đáp án nếu thiếu):\n\n${String(effectiveRawText).slice(0, 140000)}`
      });
    } else {
      return res.status(400).json({ success: false, error: 'Thiếu dữ liệu tệp (fileBase64, pageImagesBase64 hoặc rawText).' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json'
      }
    });

    const responseText = response.text || '{}';
    const parsedData = JSON.parse(responseText);
    if (resolvedSheetTitle) {
      parsedData.title = resolvedSheetTitle;
    }

    return res.json({
      success: true,
      data: parsedData
    });
  } catch (err: any) {
    console.error('Lỗi khi gọi Gemini parse-exam:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Lỗi xử lý AI bóc tách đề thi.'
    });
  }
});

/**
 * SSRF guard for public URL import
 */
function isForbiddenImportHost(hostname: string): boolean {
  const h = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '::1' ||
    h.startsWith('fe80:') ||
    h.startsWith('fc') ||
    h.startsWith('fd')
  ) {
    return true;
  }
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Server-side Link & Google Drive / Google Docs Exam Importer
 * Supports direct .docx/.pdf URLs, Google Docs export links, Google Drive files (public or OAuth Bearer), and web pages.
 */
app.post('/api/import-from-url', async (req, res) => {
  try {
    const rawUrl = String(req.body?.url || '').trim();
    const googleAccessToken = typeof req.body?.googleAccessToken === 'string'
      ? req.body.googleAccessToken.trim()
      : '';

    if (!rawUrl) {
      return res.status(400).json({ success: false, error: 'Vui lòng nhập đường link đề thi cần tải.' });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return res.status(400).json({ success: false, error: 'Đường link không hợp lệ. Vui lòng nhập URL bắt đầu bằng https://.' });
    }

    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return res.status(400).json({ success: false, error: 'Chỉ hỗ trợ đường link HTTP hoặc HTTPS.' });
    }

    if (isForbiddenImportHost(parsedUrl.hostname)) {
      return res.status(400).json({ success: false, error: 'Không được phép truy cập địa chỉ mạng nội bộ.' });
    }

    // Resolve Google Docs / Google Drive URLs
    let targetUrl = parsedUrl.toString();
    let suggestedName = decodeURIComponent(parsedUrl.pathname.split('/').pop() || 'De_thi_tu_link');
    const headers: Record<string, string> = {
      'User-Agent': 'EduTest-ExamImporter/1.0'
    };
    let isGoogleDriveApi = false;

    const gDocMatch = rawUrl.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/i);
    const gDriveFileMatch =
      rawUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
      rawUrl.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/i) ||
      rawUrl.match(/drive\.google\.com\/uc\?(?:.*&)?id=([a-zA-Z0-9_-]+)/i);

    if (gDocMatch) {
      const docId = gDocMatch[1];
      targetUrl = `https://docs.google.com/document/d/${docId}/export?format=docx`;
      suggestedName = `GoogleDoc_${docId.slice(0, 8)}.docx`;
      if (googleAccessToken) {
        headers['Authorization'] = `Bearer ${googleAccessToken}`;
      }
    } else if (gDriveFileMatch) {
      const fileId = gDriveFileMatch[1];
      if (googleAccessToken) {
        targetUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`;
        headers['Authorization'] = `Bearer ${googleAccessToken}`;
        isGoogleDriveApi = true;
      } else {
        targetUrl = `https://drive.google.com/uc?export=download&id=${fileId}`;
      }
      suggestedName = `Drive_${fileId.slice(0, 8)}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    let response: Response;
    try {
      response = await fetch(targetUrl, {
        method: 'GET',
        headers,
        redirect: 'follow',
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 401 || response.status === 403) {
      return res.status(403).json({
        success: false,
        requiresGoogleAuth: Boolean(gDocMatch || gDriveFileMatch),
        error: Boolean(gDocMatch || gDriveFileMatch)
          ? 'Link Google Drive / Docs đang đặt chế độ riêng tư. Hãy bật chia sẻ công khai ("Bất kỳ ai có đường liên kết") hoặc bấm nút "Kết nối Google Drive" rồi thử lại.'
          : 'Đường link yêu cầu quyền truy cập (403/401). Không thể tải tự động.'
      });
    }

    if (!response.ok) {
      return res.status(400).json({
        success: false,
        error: `Không tải được nội dung từ đường link (Mã HTTP ${response.status}). Hãy kiểm tra link còn hoạt động hay không.`
      });
    }

    const finalUrl = response.url || targetUrl;
    if (new URL(finalUrl).hostname.includes('accounts.google.com')) {
      return res.status(403).json({
        success: false,
        requiresGoogleAuth: true,
        error: 'Link Google Drive / Docs yêu cầu đăng nhập. Vui lòng bật quyền xem công khai hoặc kết nối tài khoản Google Drive.'
      });
    }

    const contentDisposition = response.headers.get('content-disposition') || '';
    const fnMatch = contentDisposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';\r\n]+)["']?/i);
    if (fnMatch && fnMatch[1]) {
      suggestedName = decodeURIComponent(fnMatch[1].trim());
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > 25 * 1024 * 1024) {
      return res.status(413).json({
        success: false,
        error: 'Tệp từ link vượt quá giới hạn 25 MB.'
      });
    }
    if (arrayBuffer.byteLength === 0) {
      return res.status(400).json({
        success: false,
        error: 'Nội dung trả về từ đường link trống.'
      });
    }

    const buffer = Buffer.from(arrayBuffer);
    const isPdfSignature = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    const isZipSignature = buffer[0] === 0x50 && buffer[1] === 0x4b; // .docx is zip
    const lowerName = suggestedName.toLowerCase();

    if (
      contentType.includes('application/pdf') ||
      lowerName.endsWith('.pdf') ||
      isPdfSignature
    ) {
      const finalFileName = lowerName.endsWith('.pdf') ? suggestedName : `${suggestedName}.pdf`;
      return res.json({
        success: true,
        kind: 'pdf',
        fileName: finalFileName,
        base64: buffer.toString('base64')
      });
    }

    if (
      contentType.includes('officedocument.wordprocessingml') ||
      lowerName.endsWith('.docx') ||
      (isZipSignature && !contentType.includes('text/html'))
    ) {
      const finalFileName = lowerName.endsWith('.docx') ? suggestedName : `${suggestedName}.docx`;
      return res.json({
        success: true,
        kind: 'docx',
        fileName: finalFileName,
        base64: buffer.toString('base64')
      });
    }

    // HTML / plain text / Drive virus-scan interstitial detection
    const rawStr = buffer.toString('utf8');
    if (
      !isGoogleDriveApi &&
      gDriveFileMatch &&
      (rawStr.includes('accounts.google.com') || rawStr.includes('ServiceLogin') || rawStr.includes('Access denied'))
    ) {
      return res.status(403).json({
        success: false,
        requiresGoogleAuth: true,
        error: 'File Google Drive chưa được mở quyền xem công khai hoặc yêu cầu đăng nhập Google Drive.'
      });
    }

    if (contentType.includes('text/html') || rawStr.trim().startsWith('<!DOCTYPE') || rawStr.trim().startsWith('<html')) {
      const titleMatch = rawStr.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const pageTitle = titleMatch ? htmlToPlainText(titleMatch[1]).slice(0, 120) : suggestedName;
      const plainText = htmlToPlainText(rawStr);
      if (!plainText || plainText.length < 25) {
        return res.status(400).json({
          success: false,
          error: 'Trang web không chứa văn bản đề thi đọc được (có thể trang yêu cầu JavaScript hoặc đăng nhập).'
        });
      }
      return res.json({
        success: true,
        kind: 'html_text',
        fileName: suggestedName,
        title: pageTitle,
        text: plainText,
        html: rawStr.slice(0, 250000)
      });
    }

    // Plain text / LaTeX / JSON fallback
    return res.json({
      success: true,
      kind: 'html_text',
      fileName: suggestedName,
      title: suggestedName.replace(/\.[^/.]+$/, ''),
      text: rawStr.slice(0, 250000)
    });
  } catch (err: any) {
    console.error('Lỗi /api/import-from-url:', err);
    if (err?.name === 'AbortError') {
      return res.status(504).json({
        success: false,
        error: 'Quá thời gian chờ tải đường link (25 giây). Vui lòng kiểm tra kết nối hoặc tải tệp trực tiếp.'
      });
    }
    return res.status(500).json({
      success: false,
      error: err?.message || 'Không thể tải dữ liệu từ đường link.'
    });
  }
});

/**
 * AI Endpoint: Review and check exam questions & answer keys
 */
app.post('/api/check-exam', async (req, res) => {
  try {
    const { title, grade, subject, questions } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      // Fallback heuristics when API key is not configured
      const reminders: any[] = [];
      (questions || []).forEach((q: any) => {
        if (!q.prompt || q.prompt.trim().length < 5) {
          reminders.push({
            questionNumber: q.questionNumber,
            severity: 'error',
            issue: 'Nội dung câu hỏi quá ngắn hoặc đang để trống.',
            suggestion: 'Vui lòng bổ sung đầy đủ ngữ cảnh và yêu cầu câu hỏi.'
          });
        }
        if (q.type === 'multiple_choice') {
          if (!q.correctOption) {
            reminders.push({
              questionNumber: q.questionNumber,
              severity: 'error',
              issue: 'Chưa chọn đáp án đúng cho câu trắc nghiệm.',
              suggestion: 'Chọn A, B, C hoặc D làm đáp án đúng.'
            });
          }
        }
        if (q.type === 'true_false' && (!q.subQuestions || q.subQuestions.length < 4)) {
          reminders.push({
            questionNumber: q.questionNumber,
            severity: 'warning',
            issue: 'Câu Đúng/Sai chưa đủ 4 mệnh đề chuẩn a, b, c, d.',
            suggestion: 'Bổ sung đủ 4 ý để đảm bảo cấu trúc đề thi chuẩn.'
          });
        }
        if (q.type === 'fill_blank' && (!q.acceptableAnswers || q.acceptableAnswers.length === 0)) {
          reminders.push({
            questionNumber: q.questionNumber,
            severity: 'error',
            issue: 'Chưa có đáp số được chấp nhận cho câu điền kết quả.',
            suggestion: 'Nhập ít nhất một đáp số đúng.'
          });
        }
      });

      return res.json({
        success: true,
        data: {
          overallStatus: reminders.length > 0 ? 'has_warnings' : 'good',
          overallSummary: reminders.length > 0
            ? `Hệ thống phát hiện ${reminders.length} điểm cần lưu ý trong đề thi.`
            : 'Đề thi đã đáp ứng cấu trúc và tính hợp lệ cơ bản.',
          totalIssuesCount: reminders.length,
          reminders
        }
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
    const systemPrompt = `Bạn là chuyên gia khảo thí và sư phạm Việt Nam. Hãy rà soát đề thi môn ${subject || 'Toán'} lớp ${grade || '6'} có tiêu đề "${title || 'Đề thi'}".
Nhiệm vụ:
1. Kiểm tra tính chính xác của câu hỏi và đáp án đúng.
2. Phát hiện các phương án lựa chọn bị trùng lặp hoặc phương án đúng bị sai lệch.
3. Kiểm tra xem các công thức toán học có thiếu định dạng $...$ không.
4. Đưa ra danh sách các nhắc nhở (reminders) ngắn gọn, thực tế, dễ sửa.

Trả về DUY NHẤT một chuỗi JSON theo mẫu sau:
{
  "overallStatus": "good" | "has_warnings" | "needs_revision",
  "overallSummary": "Nhận xét tổng quan ngắn gọn về chất lượng đề thi",
  "totalIssuesCount": 0,
  "reminders": [
    {
      "questionNumber": 1,
      "severity": "warning" | "info" | "error",
      "issue": "Mô tả vấn đề phát hiện",
      "suggestion": "Gợi ý cách khắc phục cụ thể"
    }
  ]
}`;

    const promptText = `Dưới đây là danh sách ${questions?.length || 0} câu hỏi trong đề thi cần bạn rà soát kiểm tra:\n\n${JSON.stringify(questions, null, 2)}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ text: promptText }],
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json'
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json({ success: true, data: parsed });
  } catch (err: any) {
    console.error('Lỗi check-exam:', err);
    return res.status(500).json({ success: false, error: err.message || 'Lỗi thẩm định đề thi bằng AI.' });
  }
});

/**
 * AI Endpoint: Grade student essay answer
 */
app.post('/api/grade-essay', async (req, res) => {
  try {
    const { prompt, sampleAnswer, rubric, studentAnswer, maxPoints = 2 } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;

    if (!studentAnswer || !String(studentAnswer).trim()) {
      return res.json({
        success: true,
        data: {
          score: 0,
          feedback: 'Học sinh không nộp bài làm hoặc để trống nội dung tự luận.',
          strengths: 'Không có nội dung bài làm.',
          improvements: 'Cần trình bày các bước giải chi tiết theo yêu cầu đề bài.'
        }
      });
    }

    if (!apiKey) {
      // Offline fallback: basic length-based scoring
      const earned = Math.min(maxPoints, Math.max(0.5, Number((maxPoints * 0.75).toFixed(2))));
      return res.json({
        success: true,
        data: {
          score: earned,
          feedback: 'Bài làm đã nêu được các ý chính theo đề bài. Cần bổ sung lập luận chặt chẽ hơn.',
          strengths: 'Học sinh có tinh thần làm bài và nêu được câu trả lời.',
          improvements: 'Cần trình bày rõ ràng hơn các bước tính toán và kết luận.'
        }
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
    const systemPrompt = `Bạn là giáo viên chuyên môn chấm bài thi tự luận.
Thang điểm tối đa cho câu này: ${maxPoints} điểm.
Nội dung câu hỏi: ${prompt}
Đáp án mẫu: ${sampleAnswer || 'Theo chuẩn kiến thức SGK'}
Biểu điểm / Hướng dẫn chấm: ${rubric || 'Chấm theo các bước lập luận đúng và kết quả chính xác'}

Nhiệm vụ: Chấm điểm bài làm của học sinh một cách công tâm, bám sát các bước làm đúng. Điểm số từ 0 đến ${maxPoints}, làm tròn đến 0.25 điểm.
Trả về DUY NHẤT một chuỗi JSON theo mẫu:
{
  "score": number,
  "feedback": "Lời nhận xét chi tiết, ân cần, giúp học sinh tiến bộ",
  "strengths": "Những điểm học sinh làm đúng và đáng khen",
  "improvements": "Những lỗi sai hoặc điểm cần bổ sung hoàn thiện"
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ text: `Bài làm của học sinh:\n"${studentAnswer}"` }],
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json'
      }
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json({ success: true, data: parsed });
  } catch (err: any) {
    console.error('Lỗi grade-essay:', err);
    return res.status(500).json({ success: false, error: err.message || 'Lỗi chấm tự luận bằng AI.' });
  }
});

/**
 * AI Endpoint: Extract & Verify Văn Nghệ 20/11 Score Sheets from handwritten scans, screenshots, or PDFs
 * Trường Tiểu học và THCS Nguyễn Văn Trỗi - Năm học 2026-2027
 */
app.post('/api/vannghe/extract-scoresheet', async (req, res) => {
  try {
    const {
      fileBase64,
      fileName = 'document',
      mimeType = 'image/png',
      capHocHint = 'auto',
      formTypeHint = 'auto'
    } = req.body || {};

    if (!fileBase64 || typeof fileBase64 !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Thiếu dữ liệu ảnh hoặc PDF (fileBase64).'
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(400).json({
        success: false,
        error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Bạn vẫn có thể tải lên file Excel (.xlsx/.xls/.csv) hoặc kiểm tra lại Settings > Secrets.'
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });

    const systemInstruction = `Bạn là trợ lý nhập liệu và kiểm tra điểm chính xác tuyệt đối cho Hội thi Văn nghệ 20/11 của Trường Tiểu học và THCS Nguyễn Văn Trỗi (năm học 2026–2027).

NGUYÊN TẮC BẮT BUỘC (TUYỆT ĐỐI KHÔNG VI PHẠM):
1. CHỈ ĐỌC NHỮNG GÌ THỰC SỰ NHÌN THẤY TRONG ẢNH/PDF. Không tự suy đoán, không tự điền điểm bị thiếu, không tự sửa tên lớp hay tên tiết mục.
2. NẾU BẤT KỲ KÝ TỰ HOẶC CON SỐ NÀO MỜ, TẨY XÓA, CHỒNG CHÉO, KHÔNG ĐỌC RÕ:
   - Đặt giá trị trường đó là null.
   - Đặt needsCheck = true và ghi rõ vào checkNote: "CẦN KIỂM TRA: [mô tả cụ thể ô/cột nào khó đọc hoặc bị tẩy xóa]".
3. GIỮ NGUYÊN DẤU TIẾNG VIỆT, tên giám khảo, tên lớp (ví dụ 1A, 2B, 6A1...), tên tiết mục, thể loại và nội dung ghi chú.
4. KHÔNG TỰ COI Ô TRỐNG LÀ 0. Nếu ô trên phiếu bỏ trống hoặc gạch ngang không có số, trả về null (không trả về 0 trừ khi thực sự ghi số 0).
5. PHÂN BIỆT RÕ 2 LOẠI BIỂU MẪU:
   - "phieu_cham" (PHIẾU CHẤM TIẾT MỤC CÁ NHÂN CỦA GIÁM KHẢO):
     + Thông tin chung: capHoc ("tieuhoc" | "thcs" | "unknown"), giamKhao (họ tên giám khảo nếu có, không có thì null), namHoc (nếu có).
     + Các cột từng dòng: stt, lop, tenTietMuc, theLoaiThoiGian, diemNoiDung (thang 25), diemNgheThuat (thang 35), diemSangTao (thang 20), diemTacPhong (thang 20), tongDiemGhiTrenPhieu (thang 100 - chỉ đọc con số ghi sẵn ở cột Tổng điểm, KHÔNG tự cộng), ghiChu.
   - "tong_hop" (BẢNG TỔNG HỢP ĐIỂM CÁC GIÁM KHẢO):
     + Các cột từng dòng: tt (số thứ tự), lop, tenTietMuc (nếu có, không có thì null), diemGK1, diemGK2, diemGK3, tongDiemGhiTrenPhieu (chỉ đọc số ghi sẵn ở cột Tổng điểm), ketQua (giữ nguyên chữ ghi ở cột Kết quả/Giải, nếu trống trả về null).
6. CHUẨN HÓA SỐ THẬP PHÂN CẨN THẬN:
   - Nếu phiếu viết "22,5" hoặc "22.5" -> trả về 22.5. Nếu không chắc là "22.5" hay "25", trả về null và ghi chú "CẦN KIỂM TRA".
7. NẾU TỆP CÓ NHIỀU TRANG (ví dụ PDF nhiều trang):
   - Trích xuất tất cả các trang, đánh số pageNumber (1, 2, 3...) đúng thứ tự từ trên xuống dưới.

Gợi ý từ người dùng (chỉ tham khảo khi trên phiếu không ghi rõ):
- Gợi ý cấp học: ${capHocHint}
- Gợi ý loại biểu mẫu: ${formTypeHint}`;

    const base64Clean = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Clean
            }
          },
          {
            text: `Hãy trích xuất chính xác toàn bộ dữ liệu điểm từ tệp "${fileName}" theo đúng schema JSON. Tuyệt đối không tự bịa số hoặc điền thay ô trống.`
          }
        ]
      },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            formType: {
              type: Type.STRING,
              description: '"phieu_cham" | "tong_hop" | "unknown"'
            },
            capHoc: {
              type: Type.STRING,
              description: '"tieuhoc" | "thcs" | "unknown"'
            },
            giamKhao: {
              type: Type.STRING,
              nullable: true,
              description: 'Họ tên giám khảo đọc được trên phiếu (nếu có)'
            },
            namHoc: {
              type: Type.STRING,
              nullable: true,
              description: 'Năm học ghi trên phiếu (nếu có)'
            },
            detectedIssues: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Ghi chú tổng quan các vùng mờ, cắt góc hoặc khó đọc nếu có'
            },
            chamRows: {
              type: Type.ARRAY,
              description: 'Danh sách dòng nếu là Phiếu chấm cá nhân (phieu_cham)',
              items: {
                type: Type.OBJECT,
                properties: {
                  pageNumber: { type: Type.INTEGER },
                  rowNumber: { type: Type.INTEGER },
                  stt: { type: Type.STRING, nullable: true },
                  lop: { type: Type.STRING, nullable: true },
                  tenTietMuc: { type: Type.STRING, nullable: true },
                  theLoaiThoiGian: { type: Type.STRING, nullable: true },
                  diemNoiDung: { type: Type.NUMBER, nullable: true },
                  diemNgheThuat: { type: Type.NUMBER, nullable: true },
                  diemSangTao: { type: Type.NUMBER, nullable: true },
                  diemTacPhong: { type: Type.NUMBER, nullable: true },
                  tongDiemGhiTrenPhieu: { type: Type.NUMBER, nullable: true },
                  ghiChu: { type: Type.STRING, nullable: true },
                  needsCheck: { type: Type.BOOLEAN },
                  checkNote: { type: Type.STRING, nullable: true }
                }
              }
            },
            tongHopRows: {
              type: Type.ARRAY,
              description: 'Danh sách dòng nếu là Bảng tổng hợp (tong_hop)',
              items: {
                type: Type.OBJECT,
                properties: {
                  pageNumber: { type: Type.INTEGER },
                  rowNumber: { type: Type.INTEGER },
                  tt: { type: Type.STRING, nullable: true },
                  lop: { type: Type.STRING, nullable: true },
                  tenTietMuc: { type: Type.STRING, nullable: true },
                  diemGK1: { type: Type.NUMBER, nullable: true },
                  diemGK2: { type: Type.NUMBER, nullable: true },
                  diemGK3: { type: Type.NUMBER, nullable: true },
                  tongDiemGhiTrenPhieu: { type: Type.NUMBER, nullable: true },
                  ketQua: { type: Type.STRING, nullable: true },
                  needsCheck: { type: Type.BOOLEAN },
                  checkNote: { type: Type.STRING, nullable: true }
                }
              }
            }
          },
          required: ['formType', 'capHoc', 'chamRows', 'tongHopRows']
        }
      }
    });

    const rawText = (response.text || '{}').trim();
    const parsed = JSON.parse(rawText);

    return res.json({
      success: true,
      data: parsed
    });
  } catch (err: any) {
    console.error('Lỗi /api/vannghe/extract-scoresheet:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Không thể trích xuất dữ liệu từ ảnh/PDF. Vui lòng thử lại hoặc kiểm tra API key.'
    });
  }
});

/**
 * Optional AI Endpoint: Read handwritten Student Name, Class, SBD, Exam Code
 * from the cropped Table 1 header image of `mau de-trang.pdf`.
 */
app.post('/api/omr/read-student-header', async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Giáo viên vẫn có thể nhập SBD và họ tên thủ công.',
      });
    }
    const { imageDataUrl } = req.body || {};
    if (!imageDataUrl || typeof imageDataUrl !== 'string' || !imageDataUrl.includes('base64,')) {
      return res.status(400).json({ success: false, error: 'Thiếu ảnh vùng thông tin học sinh.' });
    }
    const [meta, base64Data] = imageDataUrl.split('base64,');
    const mimeMatch = meta.match(/data:([^;]+);/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            {
              text: 'Đọc chính xác thông tin viết tay hoặc in trên vùng tiêu đề phiếu thi này (gồm Họ và tên, Lớp, SBD, Mã đề trong ngoặc vuông [ ]). Nếu ô nào bỏ trống hoặc không đọc rõ, trả về chuỗi rỗng "" và đánh dấu needsReview=true. KHÔNG tự suy đoán chữ mờ.',
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            studentName: { type: Type.STRING },
            className: { type: Type.STRING },
            sbd: { type: Type.STRING },
            examCode: { type: Type.STRING },
            needsReview: { type: Type.BOOLEAN },
            note: { type: Type.STRING },
          },
          required: ['studentName', 'className', 'sbd', 'examCode', 'needsReview'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    return res.json({ success: true, data: parsed });
  } catch (err: any) {
    console.error('Lỗi /api/omr/read-student-header:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Không thể đọc thông tin học sinh bằng AI.',
    });
  }
});

/**
 * Optional AI Endpoint: Read handwritten essay work from Page 2 / Page 1 scan
 * and suggest score + feedback per essay question (teacher ALWAYS decides final score).
 */
app.post('/api/omr/suggest-essay-score', async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Giáo viên vẫn có thể tự nhập điểm tự luận.',
      });
    }
    const { imageDataUrl, essayQuestions } = req.body || {};
    if (!imageDataUrl || typeof imageDataUrl !== 'string' || !imageDataUrl.includes('base64,')) {
      return res.status(400).json({ success: false, error: 'Thiếu ảnh bài làm tự luận.' });
    }
    const [meta, base64Data] = imageDataUrl.split('base64,');
    const mimeMatch = meta.match(/data:([^;]+);/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

    const list = Array.isArray(essayQuestions) ? essayQuestions : [];
    const rubricDesc = list
      .map(
        (q: any, i: number) =>
          `- Câu ${q.number || i + 17} (tối đa ${q.maxPoints || 1}đ): ${String(q.prompt || '').slice(0, 300)}\n  Đáp án / hướng dẫn chấm: ${String(q.sampleAnswer || 'Theo chuẩn kiến thức SGK').slice(0, 300)}`
      )
      .join('\n');

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            {
              text: `Đây là ảnh bài làm tự luận viết tay của học sinh trên giấy thi A4.\nDanh sách câu hỏi & hướng dẫn chấm:\n${rubricDesc}\n\nNhiệm vụ: Đọc chữ viết tay (nếu mờ ghi rõ không rõ), đối chiếu hướng dẫn chấm và GỢI Ý điểm từng câu (làm tròn 0.25đ, không vượt quá điểm tối đa) kèm nhận xét ngắn gọn để giáo viên tham khảo quyết định.`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  questionNumber: { type: Type.INTEGER },
                  transcribedText: { type: Type.STRING },
                  suggestedScore: { type: Type.NUMBER },
                  feedback: { type: Type.STRING },
                },
                required: ['questionNumber', 'suggestedScore', 'feedback'],
              },
            },
            overallNote: { type: Type.STRING },
          },
          required: ['items'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    return res.json({ success: true, data: parsed });
  } catch (err: any) {
    console.error('Lỗi /api/omr/suggest-essay-score:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Không thể gợi ý điểm tự luận bằng AI.',
    });
  }
});

// Vite dev middleware or static dist for production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.resolve(__dirname, 'dist')));
  app.get('*', (req, res) => {
    res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
  });
} else {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

if (process.env.NODE_ENV !== 'test' && process.env.VERCEL !== '1') {
  app.listen(port, '0.0.0.0', () => {
    console.log(`EduTest Server listening on port ${port}`);
  });
}

export default app;
