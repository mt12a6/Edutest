import React, { useState, useRef, useEffect } from 'react';
import { 
  Clock, 
  BookOpen, 
  Calculator, 
  Laptop, 
  Atom, 
  FlaskConical, 
  Languages, 
  Play, 
  MoreVertical, 
  QrCode, 
  Edit3, 
  Trash2, 
  Pin, 
  Copy,
  Check,
  Share2
} from 'lucide-react';
import { Exam, ExamDisplayMode } from '../../types';
import { getDynamicRouteUrl, copyToClipboard } from '../../utils/slugUtils';

export type ExamCardAccentTheme = 'indigo' | 'blue' | 'teal' | 'emerald' | 'amber' | 'rose';

const FEATURED_ACCENT_STYLES: Record<
  ExamCardAccentTheme,
  {
    accentBar: string;
    gradeBadge: string;
    button: string;
  }
> = {
  indigo: {
    accentBar: 'bg-indigo-600 dark:bg-indigo-500',
    gradeBadge: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-400/35',
    button: 'bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500',
  },
  blue: {
    accentBar: 'bg-blue-600 dark:bg-blue-500',
    gradeBadge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/20 dark:text-blue-200 dark:border-blue-400/35',
    button: 'bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500',
  },
  teal: {
    accentBar: 'bg-teal-600 dark:bg-teal-500',
    gradeBadge: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/20 dark:text-teal-200 dark:border-teal-400/35',
    button: 'bg-teal-600 hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500',
  },
  emerald: {
    accentBar: 'bg-emerald-600 dark:bg-emerald-500',
    gradeBadge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/35',
    button: 'bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500',
  },
  amber: {
    accentBar: 'bg-amber-500 dark:bg-amber-400',
    gradeBadge: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-400/35',
    button: 'bg-amber-500 hover:bg-amber-600 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950',
  },
  rose: {
    accentBar: 'bg-rose-600 dark:bg-rose-500',
    gradeBadge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/35',
    button: 'bg-rose-600 hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500',
  },
};

interface ExamCardProps {
  exam: Exam;
  displayMode: ExamDisplayMode;
  variant?: 'default' | 'featured';
  accentTheme?: ExamCardAccentTheme;
  isPinned?: boolean;
  canManage: boolean;
  canPin: boolean;
  isLoadingThis: boolean;
  onTakeExam: (exam: Exam) => void;
  onShareExam: (exam: Exam) => void;
  onTogglePin?: (exam: Exam, e?: React.MouseEvent) => void;
  onEditExam?: (exam: Exam) => void;
  onDeleteExam?: (exam: Exam) => void;
}

// Helper to pick appropriate subject icon
export const getSubjectIcon = (subjectName?: string) => {
  const s = (subjectName || '').toLowerCase();
  if (s.includes('toán')) return <Calculator className="w-4 h-4 text-teal-600 dark:text-teal-300" />;
  if (s.includes('tin') || s.includes('tin học')) return <Laptop className="w-4 h-4 text-blue-600 dark:text-blue-300" />;
  if (s.includes('lí') || s.includes('vật lý') || s.includes('vật lí')) return <Atom className="w-4 h-4 text-indigo-600 dark:text-indigo-300" />;
  if (s.includes('hóa') || s.includes('hóa học')) return <FlaskConical className="w-4 h-4 text-purple-600 dark:text-purple-300" />;
  if (s.includes('anh') || s.includes('ngoại ngữ')) return <Languages className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />;
  return <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-300" />;
};

export const ExamCard: React.FC<ExamCardProps> = ({
  exam,
  displayMode,
  variant = 'default',
  accentTheme = 'teal',
  isPinned = false,
  canManage,
  canPin,
  isLoadingThis,
  onTakeExam,
  onShareExam,
  onTogglePin,
  onEditExam,
  onDeleteExam
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const handleCopyLink = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const url = getDynamicRouteUrl('bai-thi', exam.slug || exam.id);
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  // Close dropdown menu on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [menuOpen]);

  // Check if exam is expired
  const isExpired = exam.closeTime ? new Date(exam.closeTime).getTime() < Date.now() : false;

  // Primary action button label
  const primaryButtonLabel = isLoadingThis
    ? 'Đang mở...'
    : isExpired
    ? 'Hết hạn'
    : exam.isSecure
    ? 'Vào thi'
    : 'Vào thi ngay';

  // Secondary actions 3-dot menu dropdown
  const renderDropdownMenu = () => {
    return (
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen(prev => !prev);
          }}
          className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          title="Tùy chọn khác"
          aria-label="Tùy chọn khác"
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-[#1a2438] rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 py-1.5 z-30 animate-in fade-in zoom-in-95 duration-100 text-xs">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                onShareExam(exam);
              }}
              className="w-full px-3 py-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Chia sẻ &amp; Mã QR</span>
            </button>

            {canPin && onTogglePin && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  onTogglePin(exam, e);
                }}
                className="w-full px-3 py-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
              >
                <Pin className={`w-3.5 h-3.5 ${isPinned ? 'text-amber-500 fill-amber-500' : 'text-slate-500 dark:text-slate-400'}`} />
                <span>{isPinned ? 'Bỏ ghim đề này' : 'Ghim đề lên đầu'}</span>
              </button>
            )}

            {canManage && onEditExam && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  onEditExam(exam);
                }}
                className="w-full px-3 py-2 text-left font-medium text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 flex items-center gap-2 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Chỉnh sửa đề thi</span>
              </button>
            )}

            {canManage && onDeleteExam && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  onDeleteExam(exam);
                }}
                className="w-full px-3 py-2 text-left font-medium text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 flex items-center gap-2 border-t border-slate-100 dark:border-slate-700/80 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa đề thi</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  // =========================================================================
  // FEATURED COLUMN VARIANT (Đồng bộ phong cách với TÀI LIỆU MỚI — CK1 TIN HỌC)
  // =========================================================================
  if (variant === 'featured') {
    const theme = FEATURED_ACCENT_STYLES[accentTheme] || FEATURED_ACCENT_STYLES.teal;
    return (
      <article className="group relative flex flex-col justify-between bg-white dark:bg-[#111827] rounded-xl border-2 border-amber-200/80 dark:border-slate-700/90 hover:border-teal-500 dark:hover:border-teal-400 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden">
        {/* Top colored accent bar */}
        <div className={`h-1.5 w-full ${theme.accentBar}`} />

        <div className="flex-1 p-3.5 pb-2.5 space-y-2.5">
          {/* Top badge row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${theme.gradeBadge}`}>
                {getSubjectIcon(exam.subjectName)}
                <span>Khối {exam.grade || '?'}</span>
              </span>
              {exam.isSecure && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/35">
                  Bảo mật
                </span>
              )}
              {!exam.isPublished && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-400/35">
                  Nháp
                </span>
              )}
            </div>
            <div className="shrink-0">
              {renderDropdownMenu()}
            </div>
          </div>

          {/* Exam Title */}
          <h3
            onClick={() => onTakeExam(exam)}
            className="text-sm sm:text-[15px] font-black text-slate-900 dark:text-slate-50 group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors leading-snug break-words [overflow-wrap:anywhere] cursor-pointer"
            title={exam.title}
          >
            {exam.title}
          </h3>

          {/* Soft metadata chip matching FeaturedStudyPostsSection file chip */}
          <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{exam.durationMinutes} phút</span>
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
            <span className="inline-flex items-center gap-1">
              <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{exam.questionCount || 0} câu</span>
            </span>
            {exam.classIds && exam.classIds.length > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                <span className="truncate max-w-[140px]">
                  Lớp: {exam.classIds.join(', ')}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Action footer matching FeaturedStudyPostsSection */}
        <div className="px-3.5 pb-3.5 pt-1 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onTakeExam(exam)}
            disabled={isLoadingThis || isExpired}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-white shadow-xs transition-all active:scale-95 cursor-pointer disabled:opacity-50 ${
              isExpired
                ? 'bg-slate-300 dark:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-not-allowed'
                : theme.button
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current shrink-0" />
            <span>{primaryButtonLabel}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyLink}
            title={`Sao chép liên kết: ${getDynamicRouteUrl('bai-thi', exam.slug || exam.id)}`}
            aria-label="Sao chép liên kết bài thi"
            className="px-2.5 py-2 rounded-lg text-xs font-bold text-slate-700 hover:text-teal-700 bg-slate-100 hover:bg-teal-50 border border-slate-200 dark:text-slate-200 dark:hover:text-teal-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-600 transition-colors inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onShareExam(exam);
            }}
            title="Mở mã QR chia sẻ đề thi"
            aria-label="Mở mã QR chia sẻ đề thi"
            className="px-2.5 py-2 rounded-lg text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 dark:text-slate-200 dark:hover:text-white dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-600 transition-colors inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>
    );
  }

  // =========================================================================
  // MODE 1: SINGLE LINE (DANH SÁCH MỘT DÒNG - MẶC ĐỊNH)
  // =========================================================================
  if (displayMode === 'list') {
    return (
      <div className="group relative bg-white dark:bg-[#111827] hover:bg-amber-50/40 dark:hover:bg-[#1a2438] rounded-xl border border-slate-200/90 dark:border-slate-700/80 hover:border-teal-400 dark:hover:border-teal-500/60 transition-all p-3 sm:px-4 sm:py-3 shadow-2xs hover:shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Left: Icon + Title + Quiet Metadata */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {/* Subject Icon Box */}
          <div className="w-10 h-10 rounded-xl bg-amber-50/60 dark:bg-slate-800/90 border border-amber-200/70 dark:border-slate-700 flex items-center justify-center shrink-0 group-hover:border-teal-300 dark:group-hover:border-teal-500/50 group-hover:bg-teal-50/70 dark:group-hover:bg-teal-500/15 transition-colors">
            {getSubjectIcon(exam.subjectName)}
          </div>

          {/* Exam Title & Quiet metadata */}
          <div className="min-w-0 flex-1">
            <div className="flex items-start sm:items-center gap-1.5 flex-wrap">
              <h3 
                onClick={() => onTakeExam(exam)}
                className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-50 break-words [overflow-wrap:anywhere] leading-snug hover:text-teal-700 dark:hover:text-teal-300 cursor-pointer transition-colors flex-1 min-w-[200px]"
                title={exam.title}
              >
                {exam.title}
              </h3>
              {isPinned && (
                <span className="text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/20 border border-amber-200 dark:border-amber-400/35 px-1.5 py-0.5 rounded inline-flex items-center gap-1 shrink-0">
                  <Pin className="w-2.5 h-2.5 fill-current" />
                  Nổi bật
                </span>
              )}
              {exam.isSecure && (
                <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-500/20 border border-rose-200 dark:border-rose-400/35 px-1.5 py-0.5 rounded shrink-0">
                  Bảo mật
                </span>
              )}
              {!exam.isPublished && (
                <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/20 border border-amber-200 dark:border-amber-400/35 px-1.5 py-0.5 rounded shrink-0">
                  Nháp
                </span>
              )}
            </div>

            {/* Quiet metadata with dot separators */}
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 mt-0.5 flex-wrap">
              <span className="font-semibold text-slate-700 dark:text-slate-200">{exam.subjectName || 'Chung'}</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span>Khối {exam.grade || '?'}</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-400 dark:text-slate-400" />
                <span>{exam.durationMinutes} phút</span>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span className="flex items-center gap-1">
                <BookOpen className="w-3 h-3 text-slate-400 dark:text-slate-400" />
                <span>{exam.questionCount || 0} câu</span>
              </span>
              {exam.classIds && exam.classIds.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                    Lớp: {exam.classIds.join(', ')}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <button 
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 dark:text-teal-200 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200/70 dark:border-teal-500/35 px-1.5 py-0.5 rounded-md cursor-pointer transition-colors"
                title={`Sao chép liên kết bài thi: ${getDynamicRouteUrl('bai-thi', exam.slug || exam.id)}`}
              >
                {copiedLink ? <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-300" /> : <Copy className="w-2.5 h-2.5 text-teal-600 dark:text-teal-300" />}
                <span>{copiedLink ? 'Đã chép link' : 'Sao chép link'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Action Buttons */}
        <div className="flex items-center gap-2 justify-end shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => onShareExam(exam)}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-300 hover:bg-teal-50 dark:hover:bg-slate-800 transition-colors cursor-pointer hidden md:flex items-center justify-center"
            title="Chia sẻ & Mã QR"
          >
            <QrCode className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onTakeExam(exam)}
            disabled={isLoadingThis || isExpired}
            className={`px-4 py-2 min-h-[36px] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 shadow-2xs ${
              isExpired
                ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                : 'bg-teal-600 hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500 text-white'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{primaryButtonLabel}</span>
          </button>

          {renderDropdownMenu()}
        </div>
      </div>
    );
  }

  // =========================================================================
  // MODE 2: TABLE ROW (DẠNG BẢNG)
  // =========================================================================
  if (displayMode === 'table') {
    return (
      <tr className="hover:bg-amber-50/40 dark:hover:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 transition-colors">
        {/* Tên đề thi */}
        <td className="py-3 px-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50/60 dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 flex items-center justify-center shrink-0">
              {getSubjectIcon(exam.subjectName)}
            </div>
            <div className="min-w-0 max-w-sm sm:max-w-md">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span 
                  onClick={() => onTakeExam(exam)}
                  className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-50 hover:text-teal-700 dark:hover:text-teal-300 cursor-pointer break-words [overflow-wrap:anywhere] leading-snug"
                  title={exam.title}
                >
                  {exam.title}
                </span>
                {isPinned && (
                  <span className="text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/20 border border-amber-200 dark:border-amber-400/35 px-1.5 py-0.5 rounded inline-flex items-center gap-0.5 shrink-0">
                    <Pin className="w-2.5 h-2.5 fill-current" />
                    Nổi bật
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <button 
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 dark:text-teal-200 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200/70 dark:border-teal-500/35 px-1.5 py-0.5 rounded-md cursor-pointer transition-colors"
                  title={`Sao chép liên kết bài thi: ${getDynamicRouteUrl('bai-thi', exam.slug || exam.id)}`}
                >
                  {copiedLink ? <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-300" /> : <Copy className="w-2.5 h-2.5 text-teal-600 dark:text-teal-300" />}
                  <span>{copiedLink ? 'Đã chép link' : 'Sao chép link'}</span>
                </button>
                {exam.classIds && exam.classIds.length > 0 && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    · Lớp: {exam.classIds.join(', ')}
                  </span>
                )}
              </div>
            </div>
          </div>
        </td>

        {/* Môn */}
        <td className="py-3 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
          {exam.subjectName || 'Chung'}
        </td>

        {/* Khối */}
        <td className="py-3 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
          Khối {exam.grade || '?'}
        </td>

        {/* Thời gian */}
        <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
          {exam.durationMinutes} phút
        </td>

        {/* Số câu */}
        <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
          {exam.questionCount || 0} câu
        </td>

        {/* Trạng thái */}
        <td className="py-3 px-3 whitespace-nowrap">
          {isExpired ? (
            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
              Hết hạn
            </span>
          ) : exam.isSecure ? (
            <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-500/20 border border-rose-200 dark:border-rose-400/35 px-2 py-0.5 rounded">
              Bảo mật
            </span>
          ) : !exam.isPublished ? (
            <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/20 border border-amber-200 dark:border-amber-400/35 px-2 py-0.5 rounded">
              Bản nháp
            </span>
          ) : (
            <span className="text-[10px] font-semibold text-teal-700 dark:text-teal-200 bg-teal-50 dark:bg-teal-500/20 border border-teal-200 dark:border-teal-400/35 px-2 py-0.5 rounded">
              Sẵn sàng
            </span>
          )}
        </td>

        {/* Thao tác */}
        <td className="py-3 px-3.5 text-right whitespace-nowrap">
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => onTakeExam(exam)}
              disabled={isLoadingThis || isExpired}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                isExpired
                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                  : 'bg-teal-600 hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500 text-white shadow-2xs'
              }`}
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{primaryButtonLabel}</span>
            </button>
            {renderDropdownMenu()}
          </div>
        </td>
      </tr>
    );
  }

  // =========================================================================
  // MODE 3: GRID CARDS (DẠNG THẺ LƯỚI GỌN)
  // =========================================================================
  return (
    <div className="group bg-white dark:bg-[#111827] hover:bg-amber-50/35 dark:hover:bg-[#1a2438] rounded-2xl border border-slate-200/90 dark:border-slate-700/80 hover:border-teal-400 dark:hover:border-teal-500/60 p-4 shadow-2xs hover:shadow-xs transition-all flex flex-col justify-between space-y-3">
      {/* Top Header: Subject + Status Badge + 3-dot Menu */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-50/60 dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 flex items-center justify-center shrink-0">
            {getSubjectIcon(exam.subjectName)}
          </div>
          <div className="min-w-0">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100 block leading-tight truncate">
              {exam.subjectName || 'Chung'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Khối {exam.grade || '?'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isPinned && (
            <span className="text-[10px] font-bold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/20 border border-amber-200 dark:border-amber-400/35 px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
              <Pin className="w-2.5 h-2.5 fill-current" />
              Nổi bật
            </span>
          )}
          {exam.isSecure && (
            <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-200 bg-rose-50 dark:bg-rose-500/20 border border-rose-200 dark:border-rose-400/35 px-1.5 py-0.5 rounded">
              Bảo mật
            </span>
          )}
          {!exam.isPublished && (
            <span className="text-[10px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/20 border border-amber-200 dark:border-amber-400/35 px-1.5 py-0.5 rounded">
              Nháp
            </span>
          )}
          {renderDropdownMenu()}
        </div>
      </div>

      {/* Main Title */}
      <h3 
        onClick={() => onTakeExam(exam)}
        className="font-bold text-sm text-slate-900 dark:text-slate-50 group-hover:text-teal-700 dark:group-hover:text-teal-300 cursor-pointer break-words [overflow-wrap:anywhere] leading-snug transition-colors"
        title={exam.title}
      >
        {exam.title}
      </h3>

      {/* Clean Link Action & QR Code Trigger */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          onClick={handleCopyLink}
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-700 dark:text-teal-200 bg-teal-50 dark:bg-teal-500/15 hover:bg-teal-100 dark:hover:bg-teal-500/25 border border-teal-200/80 dark:border-teal-500/35 px-2 py-1 rounded-lg transition-all cursor-pointer shadow-2xs"
          title={`Sao chép liên kết bài thi: ${getDynamicRouteUrl('bai-thi', exam.slug || exam.id)}`}
        >
          {copiedLink ? <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-300" /> : <Copy className="w-3 h-3 text-teal-600 dark:text-teal-300" />}
          <span>{copiedLink ? 'Đã sao chép' : 'Sao chép link'}</span>
        </button>

        {onShareExam && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onShareExam(exam);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:text-teal-700 dark:hover:text-teal-300 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 px-2 py-1 rounded-lg transition-all cursor-pointer"
            title="Mở mã QR chia sẻ đề thi"
          >
            <Share2 className="w-3 h-3 text-slate-500 dark:text-slate-400" />
            <span>Mã QR</span>
          </button>
        )}
      </div>

      {/* Metadata Row */}
      <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300 pt-1">
        <span className="flex items-center gap-1">
          <Clock className="w-3.5 h-3.5 text-slate-400" />
          <span>{exam.durationMinutes} phút</span>
        </span>
        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
        <span className="flex items-center gap-1">
          <BookOpen className="w-3.5 h-3.5 text-slate-400" />
          <span>{exam.questionCount || 0} câu</span>
        </span>
      </div>

      {/* Bottom Footer: Class Target & Main Take Exam Button */}
      <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[130px]">
          {exam.classIds?.length ? `Lớp: ${exam.classIds.join(', ')}` : 'Công khai'}
        </span>

        <button
          type="button"
          onClick={() => onTakeExam(exam)}
          disabled={isLoadingThis || isExpired}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 shadow-2xs ${
            isExpired
              ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
              : 'bg-teal-600 hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500 text-white'
          }`}
        >
          <Play className="w-3 h-3 fill-current" />
          <span>{primaryButtonLabel}</span>
        </button>
      </div>
    </div>
  );
};
