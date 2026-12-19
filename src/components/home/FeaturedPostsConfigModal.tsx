import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Edit2,
  Trash2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Save,
  Sparkles,
  RotateCcw,
  Link2,
  FolderOpen,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  FeaturedPostsConfig,
  FeaturedStudyPost,
  FeaturedPostColorTheme,
  COLOR_THEME_STYLES,
  DEFAULT_FEATURED_POSTS,
  buildDriveUrls,
  saveFeaturedPostsConfig,
  CK1_TIN_DRIVE_FOLDER_URL,
} from '../../services/featuredPostsService';

interface FeaturedPostsConfigModalProps {
  isOpen: boolean;
  config: FeaturedPostsConfig;
  initialOpenAdd?: boolean;
  onClose: () => void;
  onSaved: (next: FeaturedPostsConfig) => void;
}

const COLOR_KEYS: FeaturedPostColorTheme[] = [
  'indigo',
  'blue',
  'teal',
  'emerald',
  'amber',
  'rose',
];

const EMPTY_POST_DRAFT = {
  title: '',
  gradeLabel: 'Khối 9',
  subjectLabel: 'Tin học',
  description: '',
  fileName: '',
  rawLink: '',
  colorTheme: 'blue' as FeaturedPostColorTheme,
  isNew: true,
  isVisible: true,
};

export const FeaturedPostsConfigModal: React.FC<FeaturedPostsConfigModalProps> = ({
  isOpen,
  config,
  initialOpenAdd = false,
  onClose,
  onSaved,
}) => {
  const [draftConfig, setDraftConfig] = useState<FeaturedPostsConfig>(config);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [showPostForm, setShowPostForm] = useState<boolean>(initialOpenAdd);
  const [postDraft, setPostDraft] = useState(EMPTY_POST_DRAFT);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraftConfig({
        ...config,
        posts: [...config.posts].sort((a, b) => a.order - b.order),
      });
      setEditingPostId(null);
      setPostDraft(EMPTY_POST_DRAFT);
      setShowPostForm(initialOpenAdd);
      setDeleteConfirmId(null);
      setFormError(null);
      setNotice(null);
    }
  }, [isOpen, config, initialOpenAdd]);

  if (!isOpen) return null;

  const openAddForm = () => {
    setEditingPostId(null);
    setPostDraft(EMPTY_POST_DRAFT);
    setFormError(null);
    setShowPostForm(true);
  };

  const openEditForm = (post: FeaturedStudyPost) => {
    setEditingPostId(post.id);
    setPostDraft({
      title: post.title,
      gradeLabel: post.gradeLabel,
      subjectLabel: post.subjectLabel,
      description: post.description,
      fileName: post.fileName,
      rawLink: post.viewUrl || post.downloadUrl || '',
      colorTheme: post.colorTheme,
      isNew: post.isNew,
      isVisible: post.isVisible,
    });
    setFormError(null);
    setShowPostForm(true);
  };

  const handleApplyPostForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!postDraft.title.trim()) {
      setFormError('Vui lòng nhập tiêu đề tài liệu.');
      return;
    }
    if (!postDraft.rawLink.trim()) {
      setFormError('Vui lòng dán liên kết Google Drive hoặc URL tải tệp.');
      return;
    }

    const { driveFileId, downloadUrl, viewUrl } = buildDriveUrls(postDraft.rawLink);
    const cleanFileName =
      postDraft.fileName.trim() ||
      `${postDraft.title.trim().replace(/\s+/g, '_')}.docx`;

    if (editingPostId) {
      setDraftConfig((prev) => ({
        ...prev,
        posts: prev.posts.map((p) =>
          p.id === editingPostId
            ? {
                ...p,
                title: postDraft.title.trim(),
                gradeLabel: postDraft.gradeLabel.trim() || 'Chung',
                subjectLabel: postDraft.subjectLabel.trim() || 'Tin học',
                description: postDraft.description.trim(),
                fileName: cleanFileName,
                driveFileId,
                downloadUrl,
                viewUrl,
                colorTheme: postDraft.colorTheme,
                isNew: postDraft.isNew,
                isVisible: postDraft.isVisible,
              }
            : p
        ),
      }));
      setNotice('Đã cập nhật bài viết trong danh sách nháp. Nhấn "Lưu thay đổi" để áp dụng.');
    } else {
      const newPost: FeaturedStudyPost = {
        id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: postDraft.title.trim(),
        gradeLabel: postDraft.gradeLabel.trim() || 'Chung',
        subjectLabel: postDraft.subjectLabel.trim() || 'Tin học',
        description: postDraft.description.trim(),
        fileName: cleanFileName,
        driveFileId,
        downloadUrl,
        viewUrl,
        colorTheme: postDraft.colorTheme,
        isNew: postDraft.isNew,
        isVisible: postDraft.isVisible,
        order: draftConfig.posts.length,
      };
      setDraftConfig((prev) => ({
        ...prev,
        posts: [...prev.posts, newPost],
      }));
      setNotice('Đã thêm bài viết mới vào danh sách nháp. Nhấn "Lưu thay đổi" để áp dụng.');
    }

    setShowPostForm(false);
    setEditingPostId(null);
    setPostDraft(EMPTY_POST_DRAFT);
  };

  const handleTogglePostVisible = (id: string) => {
    setDraftConfig((prev) => ({
      ...prev,
      posts: prev.posts.map((p) =>
        p.id === id ? { ...p, isVisible: !p.isVisible } : p
      ),
    }));
  };

  const handleTogglePostNew = (id: string) => {
    setDraftConfig((prev) => ({
      ...prev,
      posts: prev.posts.map((p) => (p.id === id ? { ...p, isNew: !p.isNew } : p)),
    }));
  };

  const handleMovePost = (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= draftConfig.posts.length) return;
    setDraftConfig((prev) => {
      const list = [...prev.posts];
      const temp = list[idx];
      list[idx] = list[targetIdx];
      list[targetIdx] = temp;
      return {
        ...prev,
        posts: list.map((item, i) => ({ ...item, order: i })),
      };
    });
  };

  const handleConfirmDelete = (id: string) => {
    setDraftConfig((prev) => ({
      ...prev,
      posts: prev.posts
        .filter((p) => p.id !== id)
        .map((item, i) => ({ ...item, order: i })),
    }));
    setDeleteConfirmId(null);
  };

  const handleRestoreDefaults = () => {
    setDraftConfig({
      sectionEnabled: true,
      sectionTitle: 'TÀI LIỆU MỚI — ĐỀ CƯƠNG ÔN TẬP CK1 TIN HỌC',
      sectionSubtitle:
        'Bấm trực tiếp vào bài viết từng khối để tải ngay đề cương ôn tập Cuối kỳ 1 (.docx).',
      folderUrl: CK1_TIN_DRIVE_FOLDER_URL,
      posts: DEFAULT_FEATURED_POSTS.map((p, idx) => ({ ...p, order: idx })),
      updatedAt: new Date().toISOString(),
    });
    setNotice('Đã khôi phục 4 đề cương mặc định. Nhấn "Lưu thay đổi" để áp dụng.');
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const saved = await saveFeaturedPostsConfig(draftConfig);
      onSaved(saved);
      onClose();
    } catch (err) {
      console.error('Lỗi lưu cấu hình tài liệu mới:', err);
      setFormError('Không thể lưu cấu hình. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-amber-500 to-orange-500 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black truncate">
                Tùy chỉnh Tài liệu mới — Đề cương ôn tập
              </h3>
              <p className="text-xs text-amber-50 truncate">
                Thêm, sửa, xóa, sắp xếp và bật/tắt hiển thị từng tài liệu hoặc cả khu vực.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition-colors cursor-pointer shrink-0"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {notice && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{notice}</span>
            </div>
          )}

          {formError && !showPostForm && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{formError}</span>
            </div>
          )}

          {/* Section Settings */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-black text-slate-900">
                  Hiển thị khu vực Tài liệu mới trên trang chủ
                </p>
                <p className="text-xs text-slate-500">
                  Khi tắt, học sinh sẽ không thấy khu vực này (giáo viên vẫn có thể bật lại).
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    sectionEnabled: !prev.sectionEnabled,
                  }))
                }
                className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  draftConfig.sectionEnabled
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                }`}
              >
                {draftConfig.sectionEnabled ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>Đang hiện</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Đang ẩn</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tiêu đề khu vực
                </label>
                <input
                  type="text"
                  value={draftConfig.sectionTitle}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      sectionTitle: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  <span className="inline-flex items-center gap-1">
                    <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                    Liên kết thư mục chung (tùy chọn)
                  </span>
                </label>
                <input
                  type="url"
                  value={draftConfig.folderUrl}
                  onChange={(e) =>
                    setDraftConfig((prev) => ({
                      ...prev,
                      folderUrl: e.target.value,
                    }))
                  }
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Mô tả ngắn dưới tiêu đề
              </label>
              <input
                type="text"
                value={draftConfig.sectionSubtitle}
                onChange={(e) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    sectionSubtitle: e.target.value,
                  }))
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          {/* Add / Edit Post Sub-Form */}
          {showPostForm && (
            <form
              onSubmit={handleApplyPostForm}
              className="p-4 rounded-2xl bg-amber-50/70 border-2 border-amber-300 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-black text-slate-900">
                  {editingPostId ? 'Chỉnh sửa bài viết tài liệu' : 'Thêm bài viết tài liệu mới'}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowPostForm(false);
                    setEditingPostId(null);
                    setFormError(null);
                  }}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Đóng biểu mẫu
                </button>
              </div>

              {formError && (
                <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tiêu đề bài viết *
                  </label>
                  <input
                    type="text"
                    value={postDraft.title}
                    onChange={(e) =>
                      setPostDraft((d) => ({ ...d, title: e.target.value }))
                    }
                    placeholder="VD: Đề cương CK1 Tin 9"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nhãn khối / lớp
                  </label>
                  <input
                    type="text"
                    value={postDraft.gradeLabel}
                    onChange={(e) =>
                      setPostDraft((d) => ({ ...d, gradeLabel: e.target.value }))
                    }
                    placeholder="VD: Khối 9"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tên tệp hiển thị
                  </label>
                  <input
                    type="text"
                    value={postDraft.fileName}
                    onChange={(e) =>
                      setPostDraft((d) => ({ ...d, fileName: e.target.value }))
                    }
                    placeholder="VD: De_Cuong_Tin_9.docx"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Môn học
                  </label>
                  <input
                    type="text"
                    value={postDraft.subjectLabel}
                    onChange={(e) =>
                      setPostDraft((d) => ({ ...d, subjectLabel: e.target.value }))
                    }
                    placeholder="VD: Tin học"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  <span className="inline-flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5 text-blue-600" />
                    Liên kết Google Drive hoặc đường dẫn tải tệp *
                  </span>
                </label>
                <input
                  type="text"
                  value={postDraft.rawLink}
                  onChange={(e) =>
                    setPostDraft((d) => ({ ...d, rawLink: e.target.value }))
                  }
                  placeholder="Dán link Google Drive (/file/d/.../view) hoặc URL trực tiếp..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-amber-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Hệ thống tự động tạo nút tải về trực tiếp và nút xem trước khi dán link Google Drive.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mô tả ngắn
                </label>
                <input
                  type="text"
                  value={postDraft.description}
                  onChange={(e) =>
                    setPostDraft((d) => ({ ...d, description: e.target.value }))
                  }
                  placeholder="VD: Tài liệu ôn tập kiểm tra Cuối kỳ 1 môn Tin học lớp 9."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-slate-700 mr-1">Màu thẻ:</span>
                  {COLOR_KEYS.map((colorKey) => (
                    <button
                      key={colorKey}
                      type="button"
                      onClick={() =>
                        setPostDraft((d) => ({ ...d, colorTheme: colorKey }))
                      }
                      title={COLOR_THEME_STYLES[colorKey].label}
                      className={`w-6 h-6 rounded-full ${COLOR_THEME_STYLES[colorKey].swatch} cursor-pointer transition-transform ${
                        postDraft.colorTheme === colorKey
                          ? 'ring-2 ring-offset-2 ring-slate-900 scale-110'
                          : 'opacity-70 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-4 text-xs font-semibold text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={postDraft.isNew}
                      onChange={(e) =>
                        setPostDraft((d) => ({ ...d, isNew: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-rose-600"
                    />
                    <span>Gắn nhãn MỚI</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={postDraft.isVisible}
                      onChange={(e) =>
                        setPostDraft((d) => ({ ...d, isVisible: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>Hiển thị ngay</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-amber-200">
                <button
                  type="button"
                  onClick={() => {
                    setShowPostForm(false);
                    setEditingPostId(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{editingPostId ? 'Cập nhật bài viết' : 'Thêm vào danh sách'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Posts List Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-black text-slate-900">
              Danh sách bài viết ({draftConfig.posts.length})
            </h4>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRestoreDefaults}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Khôi phục 4 đề cương gốc</span>
              </button>
              <button
                type="button"
                onClick={openAddForm}
                className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm tài liệu mới</span>
              </button>
            </div>
          </div>

          {/* Posts List */}
          <div className="space-y-2">
            {draftConfig.posts.length === 0 ? (
              <div className="p-6 text-center rounded-2xl border border-dashed border-slate-300 text-slate-500 text-xs">
                Chưa có bài viết tài liệu nào. Nhấn &ldquo;Thêm tài liệu mới&rdquo; hoặc khôi phục 4 đề cương gốc.
              </div>
            ) : (
              draftConfig.posts.map((post, idx) => {
                const theme = COLOR_THEME_STYLES[post.colorTheme] || COLOR_THEME_STYLES.blue;
                return (
                  <div
                    key={post.id}
                    className={`p-3 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      post.isVisible
                        ? 'bg-white border-slate-200'
                        : 'bg-slate-50 border-dashed border-slate-300 opacity-75'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-2.5 h-11 rounded-full shrink-0 mt-0.5 ${theme.accentBarClass}`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-black text-slate-900 truncate">
                            {post.title}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${theme.gradeBadgeClass}`}
                          >
                            {post.gradeLabel}
                          </span>
                          {post.isNew && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-rose-50 text-rose-600 border border-rose-200">
                              MỚI
                            </span>
                          )}
                          {!post.isVisible && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700">
                              ĐANG ẨN
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {post.fileName}
                          {post.description ? ` — ${post.description}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => handleMovePost(idx, -1)}
                        disabled={idx === 0}
                        title="Di chuyển lên"
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMovePost(idx, 1)}
                        disabled={idx === draftConfig.posts.length - 1}
                        title="Di chuyển xuống"
                        className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTogglePostNew(post.id)}
                        title={post.isNew ? 'Gỡ nhãn MỚI' : 'Gắn nhãn MỚI'}
                        className={`px-2 py-1.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                          post.isNew
                            ? 'bg-rose-50 text-rose-600 border-rose-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        MỚI
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTogglePostVisible(post.id)}
                        title={post.isVisible ? 'Ẩn bài viết' : 'Hiện bài viết'}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          post.isVisible
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'border-slate-300 bg-slate-200 text-slate-700 hover:bg-slate-300'
                        }`}
                      >
                        {post.isVisible ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditForm(post)}
                        title="Chỉnh sửa"
                        className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>

                      {deleteConfirmId === post.id ? (
                        <div className="flex items-center gap-1 ml-1">
                          <button
                            type="button"
                            onClick={() => handleConfirmDelete(post.id)}
                            className="px-2 py-1.5 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Xóa
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(null)}
                            className="px-2 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(post.id)}
                          title="Xóa bài viết"
                          className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 shadow-xs disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
