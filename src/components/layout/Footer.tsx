import React from 'react';

export const Footer: React.FC = () => {
  return (
    <footer className="mt-auto border-t border-slate-200 dark:border-slate-800/80 bg-white/80 dark:bg-[#0b0f19]/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2.5 text-center sm:text-left">
            <span className="font-semibold text-slate-700 dark:text-slate-300 tracking-tight whitespace-nowrap">
              EduTest PRO · v2026.4
            </span>
            <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
              |
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Nền tảng kiểm tra &amp; đánh giá năng lực học sinh thông minh.
            </span>
          </div>

          <p className="text-slate-500 dark:text-slate-400 text-center sm:text-right whitespace-nowrap">
            © 2026 EduTest PRO. Developed &amp; Managed by Mr Truong.
          </p>
        </div>
      </div>
    </footer>
  );
};
