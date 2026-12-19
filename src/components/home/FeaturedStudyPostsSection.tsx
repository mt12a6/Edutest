import React, { useEffect, useState } from 'react';
import {
  FileText,
  Download,
  ExternalLink,
  Flame,
  FolderOpen,
  Laptop,
  Sparkles,
  Settings2,
  Plus,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  FeaturedPostsConfig,
  COLOR_THEME_STYLES,
  DEFAULT_FEATURED_POSTS_CONFIG,
  getFeaturedPostsConfig,
  getLocalFeaturedPostsConfig,
  saveFeaturedPostsConfig,
  subscribeFeaturedPostsEvent,
} from '../../services/featuredPostsService';
import { FeaturedPostsConfigModal } from './FeaturedPostsConfigModal';

export interface FeaturedStudyPostsSectionProps {
  canManage?: boolean;
}

export const FeaturedStudyPostsSection: React.FC<FeaturedStudyPostsSectionProps> = ({
  canManage = false,
}) => {
  const [config, setConfig] = useState<FeaturedPostsConfig>(() =>
    getLocalFeaturedPostsConfig()
  );
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [openAddOnLaunch, setOpenAddOnLaunch] = useState(false);

  useEffect(() => {
    let mounted = true;
    getFeaturedPostsConfig()
      .then((cfg) => {
        if (mounted) setConfig(cfg);
      })
      .catch(() => {});

    const unsub = subscribeFeaturedPostsEvent((next) => {
      if (mounted) setConfig(next);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const visiblePosts = config.posts.filter((p) => p.isVisible);
  const displayPosts = canManage ? config.posts : visiblePosts;

  const handleQuickToggleSection = async () => {
    const next = await saveFeaturedPostsConfig({
      ...config,
      sectionEnabled: !config.sectionEnabled,
    });
    setConfig(next);
  };

  // Hidden completely for students/guests when disabled or empty
  if (!config.sectionEnabled && !canManage) return null;
  if (visiblePosts.length === 0 && !canManage) return null;

  // Compact restore bar for teachers/admins when entire section is hidden
  if (!config.sectionEnabled && canManage) {
    return (
      <>
        <div className="rounded-2xl border border-dashed border-amber-300 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
            <EyeOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Khu vực &ldquo;{config.sectionTitle || DEFAULT_FEATURED_POSTS_CONFIG.sectionTitle}&rdquo; đang bị ẩn với học sinh.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleQuickToggleSection}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Hiện lại mục này</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenAddOnLaunch(false);
                setShowConfigModal(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-600 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Quản lý</span>
            </button>
          </div>
        </div>

        <FeaturedPostsConfigModal
          isOpen={showConfigModal}
          config={config}
          initialOpenAdd={openAddOnLaunch}
          onClose={() => setShowConfigModal(false)}
          onSaved={setConfig}
        />
      </>
    );
  }

  return (
    <>
      <section
        aria-label="Bài viết tài liệu mới nổi bật"
        className="relative overflow-hidden rounded-2xl border-2 border-amber-300/90 dark:border-amber-500/35 bg-gradient-to-br from-amber-50/90 via-white to-teal-50/60 dark:from-[#1b2234] dark:via-[#151e30] dark:to-[#11262c] p-4 sm:p-5 shadow-sm space-y-3.5"
      >
        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-50 tracking-tight">
                  {config.sectionTitle}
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
              {config.sectionSubtitle && (
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {config.sectionSubtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setOpenAddOnLaunch(true);
                    setShowConfigModal(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 transition-colors shadow-2xs cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Thêm</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenAddOnLaunch(false);
                    setShowConfigModal(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 dark:text-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-600 transition-colors shadow-2xs cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Chỉnh sửa</span>
                </button>
                <button
                  type="button"
                  onClick={handleQuickToggleSection}
                  title="Ẩn toàn bộ khu vực tài liệu mới với học sinh"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-white hover:bg-amber-50 border border-amber-300 dark:text-amber-200 dark:bg-slate-800 dark:hover:bg-amber-500/15 dark:border-amber-500/40 transition-colors shadow-2xs cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Ẩn mục</span>
                </button>
              </>
            )}

            {config.folderUrl && (
              <a
                href={config.folderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 bg-white hover:bg-amber-50 border border-amber-300 dark:text-amber-200 dark:bg-slate-800/90 dark:hover:bg-amber-500/15 dark:border-amber-500/40 transition-colors shadow-2xs shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Thư mục Google Drive</span>
                <ExternalLink className="w-3 h-3 text-slate-400 dark:text-amber-300/70" />
              </a>
            )}
          </div>
        </div>

        {/* Post Cards */}
        {displayPosts.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-amber-300 dark:border-amber-500/40 bg-white/70 dark:bg-slate-900/60 text-xs text-slate-600 dark:text-slate-300 space-y-2">
            <p className="font-semibold">Chưa có bài viết tài liệu nào.</p>
            <button
              type="button"
              onClick={() => {
                setOpenAddOnLaunch(true);
                setShowConfigModal(true);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm tài liệu đầu tiên</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {displayPosts.map((post) => {
              const theme =
                COLOR_THEME_STYLES[post.colorTheme] || COLOR_THEME_STYLES.blue;
              return (
                <article
                  key={post.id}
                  className={`group relative flex flex-col justify-between bg-white dark:bg-[#111827] rounded-xl border-2 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden ${
                    post.isVisible
                      ? 'border-amber-200/80 dark:border-slate-700/90 hover:border-teal-500 dark:hover:border-teal-400'
                      : 'border-dashed border-slate-300 dark:border-slate-600 opacity-65'
                  }`}
                >
                  {/* Top accent bar */}
                  <div className={`h-1.5 w-full ${theme.accentBarClass}`} />

                  <a
                    href={post.downloadUrl || post.viewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={post.fileName}
                    className="flex-1 p-3.5 pb-2.5 block focus:outline-none"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${theme.gradeBadgeClass}`}
                      >
                        <Laptop className="w-3 h-3" />
                        <span>{post.gradeLabel}</span>
                      </span>

                      <div className="flex items-center gap-1">
                        {!post.isVisible && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-black bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                            ĐANG ẨN
                          </span>
                        )}
                        {post.isNew && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-rose-50 text-rose-600 border border-rose-200 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/35">
                            MỚI
                          </span>
                        )}
                      </div>
                    </div>

                    <h3 className="text-base font-black text-slate-900 dark:text-slate-50 group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors leading-snug">
                      {post.title}
                    </h3>

                    {post.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                        {post.description}
                      </p>
                    )}

                    <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 rounded-lg px-2 py-1">
                      <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="truncate" title={post.fileName}>
                        {post.fileName}
                      </span>
                    </div>
                  </a>

                  {/* Action footer */}
                  <div className="px-3.5 pb-3.5 pt-1 flex items-center gap-1.5">
                    <a
                      href={post.downloadUrl || post.viewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={post.fileName}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-white shadow-xs transition-all active:scale-95 ${theme.buttonClass}`}
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Tải về ngay</span>
                    </a>
                    <a
                      href={post.viewUrl || post.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Xem trực tiếp trên Google Drive"
                      aria-label={`Xem ${post.title} trên Google Drive`}
                      className="px-2.5 py-2 rounded-lg text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 dark:text-slate-200 dark:hover:text-white dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-600 transition-colors inline-flex items-center justify-center shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {canManage && (
        <FeaturedPostsConfigModal
          isOpen={showConfigModal}
          config={config}
          initialOpenAdd={openAddOnLaunch}
          onClose={() => setShowConfigModal(false)}
          onSaved={setConfig}
        />
      )}
    </>
  );
};
