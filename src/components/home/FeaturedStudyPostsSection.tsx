import React from 'react';
import {
  FileText,
  Download,
  ExternalLink,
  Flame,
  FolderOpen,
  Laptop,
  Sparkles,
} from 'lucide-react';

export interface FeaturedStudyPost {
  id: string;
  title: string;
  gradeLabel: string;
  subjectLabel: string;
  description: string;
  fileName: string;
  driveFileId: string;
  downloadUrl: string;
  viewUrl: string;
  accentBarClass: string;
  gradeBadgeClass: string;
  buttonClass: string;
}

export const CK1_TIN_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1Lmq9BC42Xy0nJKXKO5iiYMmItp4O5udu';

export const FEATURED_CK1_TIN_POSTS: FeaturedStudyPost[] = [
  {
    id: 'de-cuong-ck1-tin-9',
    title: 'Đề cương CK1 Tin 9',
    gradeLabel: 'Khối 9',
    subjectLabel: 'Tin học',
    description: 'Tài liệu ôn tập kiểm tra Cuối kỳ 1 môn Tin học lớp 9.',
    fileName: 'De_Cuong_On_Tap_HK1_Tin_9_HS.docx',
    driveFileId: '1jQQFi2VIPmbXHmZ1PYfhBygugyVtEEKE',
    downloadUrl:
      'https://drive.google.com/uc?export=download&id=1jQQFi2VIPmbXHmZ1PYfhBygugyVtEEKE',
    viewUrl:
      'https://drive.google.com/file/d/1jQQFi2VIPmbXHmZ1PYfhBygugyVtEEKE/view?usp=drive_web',
    accentBarClass: 'bg-indigo-600',
    gradeBadgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    buttonClass: 'bg-indigo-600 hover:bg-indigo-700',
  },
  {
    id: 'de-cuong-ck1-tin-8',
    title: 'Đề cương CK1 Tin 8',
    gradeLabel: 'Khối 8',
    subjectLabel: 'Tin học',
    description: 'Tài liệu ôn tập kiểm tra Cuối kỳ 1 môn Tin học lớp 8.',
    fileName: 'De_Cuong_On_Tap_HK1_Tin_8_HS.docx',
    driveFileId: '1qccGg62odQHOCYlAYCRDcPOzF2RINuva',
    downloadUrl:
      'https://drive.google.com/uc?export=download&id=1qccGg62odQHOCYlAYCRDcPOzF2RINuva',
    viewUrl:
      'https://drive.google.com/file/d/1qccGg62odQHOCYlAYCRDcPOzF2RINuva/view?usp=drive_web',
    accentBarClass: 'bg-blue-600',
    gradeBadgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    buttonClass: 'bg-blue-600 hover:bg-blue-700',
  },
  {
    id: 'de-cuong-ck1-tin-7',
    title: 'Đề cương CK1 Tin 7',
    gradeLabel: 'Khối 7',
    subjectLabel: 'Tin học',
    description: 'Tài liệu ôn tập kiểm tra Cuối kỳ 1 môn Tin học lớp 7.',
    fileName: 'De_Cuong_On_Tap_HK1_Tin_7_HS.docx',
    driveFileId: '1PYwq-uqhDxQifxqxBc9LSsUaE_QJ1bEc',
    downloadUrl:
      'https://drive.google.com/uc?export=download&id=1PYwq-uqhDxQifxqxBc9LSsUaE_QJ1bEc',
    viewUrl:
      'https://drive.google.com/file/d/1PYwq-uqhDxQifxqxBc9LSsUaE_QJ1bEc/view?usp=drive_web',
    accentBarClass: 'bg-teal-600',
    gradeBadgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
    buttonClass: 'bg-teal-600 hover:bg-teal-700',
  },
  {
    id: 'de-cuong-ck1-tin-6',
    title: 'Đề cương CK1 Tin 6',
    gradeLabel: 'Khối 6',
    subjectLabel: 'Tin học',
    description: 'Tài liệu ôn tập kiểm tra Cuối kỳ 1 môn Tin học lớp 6.',
    fileName: 'De_Cuong_On_Tap_HK1_Tin_6_HS.docx',
    driveFileId: '10yTcks6bpIm-c1mhdZJIOwQeAx5tBMJU',
    downloadUrl:
      'https://drive.google.com/uc?export=download&id=10yTcks6bpIm-c1mhdZJIOwQeAx5tBMJU',
    viewUrl:
      'https://drive.google.com/file/d/10yTcks6bpIm-c1mhdZJIOwQeAx5tBMJU/view?usp=drive_web',
    accentBarClass: 'bg-emerald-600',
    gradeBadgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    buttonClass: 'bg-emerald-600 hover:bg-emerald-700',
  },
];

export const FeaturedStudyPostsSection: React.FC = () => {
  return (
    <section
      aria-label="Bài viết tài liệu mới nổi bật"
      className="relative overflow-hidden rounded-2xl border-2 border-amber-300/90 bg-gradient-to-br from-amber-50/90 via-white to-teal-50/60 p-4 sm:p-5 shadow-sm space-y-3.5"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                TÀI LIỆU MỚI — ĐỀ CƯƠNG ÔN TẬP CK1 TIN HỌC
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-black uppercase tracking-wide bg-rose-600 text-white shadow-2xs">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-80" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
                </span>
                <Flame className="w-3 h-3 fill-amber-200 text-amber-200" />
                <span>MỚI</span>
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Bấm trực tiếp vào bài viết từng khối để tải ngay đề cương ôn tập Cuối kỳ 1 (.docx).
            </p>
          </div>
        </div>

        <a
          href={CK1_TIN_DRIVE_FOLDER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-white hover:bg-amber-50 border border-amber-300 transition-colors shadow-2xs shrink-0"
        >
          <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
          <span>Thư mục Google Drive</span>
          <ExternalLink className="w-3 h-3 text-slate-400" />
        </a>
      </div>

      {/* 4 Featured Study Material Post Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {FEATURED_CK1_TIN_POSTS.map((post) => (
          <article
            key={post.id}
            className="group relative flex flex-col justify-between bg-white rounded-xl border-2 border-amber-200/80 hover:border-teal-500 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden"
          >
            {/* Top accent bar */}
            <div className={`h-1.5 w-full ${post.accentBarClass}`} />

            <a
              href={post.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              download={post.fileName}
              className="flex-1 p-3.5 pb-2.5 block focus:outline-none"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${post.gradeBadgeClass}`}
                >
                  <Laptop className="w-3 h-3" />
                  <span>{post.gradeLabel}</span>
                </span>

                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-rose-50 text-rose-600 border border-rose-200">
                  MỚI
                </span>
              </div>

              <h3 className="text-base font-black text-slate-900 group-hover:text-teal-700 transition-colors leading-snug">
                {post.title}
              </h3>

              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                {post.description}
              </p>

              <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-2 py-1">
                <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="truncate" title={post.fileName}>
                  {post.fileName}
                </span>
              </div>
            </a>

            {/* Action footer */}
            <div className="px-3.5 pb-3.5 pt-1 flex items-center gap-1.5">
              <a
                href={post.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={post.fileName}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-white shadow-xs transition-all active:scale-95 ${post.buttonClass}`}
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Tải về ngay</span>
              </a>
              <a
                href={post.viewUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Xem trực tiếp trên Google Drive"
                aria-label={`Xem ${post.title} trên Google Drive`}
                className="px-2.5 py-2 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors inline-flex items-center justify-center shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
};
