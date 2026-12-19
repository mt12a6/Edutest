import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { 
  Home, 
  FileText, 
  FileUp, 
  BarChart3, 
  Users, 
  Layers, 
  History, 
  HelpCircle,
  Clock,
  Shield,
  Award,
  Sparkles,
  BookOpen,
  Radio,
  Camera,
  Presentation,
  QrCode,
  CheckCircle2,
  Music,
  MonitorPlay
} from 'lucide-react';
import { getCauHinhVanNghe, getLocalVanNgheConfig } from '../../services/vanngheService';


interface SidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  onOpenWordUpload?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, onTabChange, onOpenWordUpload }) => {
  const { user, profile, activeRole } = useAuth();
  const [vanNgheConfig, setVanNgheConfig] = React.useState(() => getLocalVanNgheConfig());
  const vanNgheEnabled = vanNgheConfig.isEnabled !== false;
  const vanNgheMenuLabel = vanNgheConfig.menuLabel || 'Chấm Thi Văn Nghệ 20/11';
  const vanNgheBadgeLabel = vanNgheConfig.badgeLabel || '20/11';

  React.useEffect(() => {
    let mounted = true;
    getCauHinhVanNghe()
      .then((cfg) => {
        if (mounted) setVanNgheConfig(cfg);
      })
      .catch(() => {});

    const handleConfigUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail && typeof detail === 'object') {
        setVanNgheConfig(detail);
      } else {
        setVanNgheConfig(getLocalVanNgheConfig());
      }
    };
    window.addEventListener('edutest:vannghe_config_updated', handleConfigUpdate);
    return () => {
      mounted = false;
      window.removeEventListener('edutest:vannghe_config_updated', handleConfigUpdate);
    };
  }, []);

  const isTeacher = activeRole === 'teacher' || activeRole === 'admin';
  const isAdmin = activeRole === 'admin';

  const navItemClass = (tab: string) => `
    flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer
    ${currentTab === tab 
      ? 'bg-slate-900 text-white shadow-sm font-semibold' 
      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'}
  `;

  return (
    <aside className="w-64 shrink-0 hidden md:block">
      <div className="sticky top-20 space-y-5">
        {/* Navigation Groups */}
        <div className="space-y-1">
          <div className="px-3.5 mb-2 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Điều hướng chung
          </div>
          <button 
            onClick={() => onTabChange('home')}
            className={navItemClass('home')}
          >
            <Home className="w-4 h-4 text-emerald-500" />
            <span>Trang chủ</span>
          </button>
        </div>

        {/* Teacher Navigation (Strictly visible only for Teachers and Admins) */}
        {isTeacher && (
          <div className="space-y-1 pt-2 border-t border-slate-200">
            <div className="px-3.5 mb-2 text-[11px] font-bold text-indigo-600 uppercase tracking-wider flex items-center justify-between">
              <span>Khu vực Giáo viên</span>
            </div>
            
            <button 
              onClick={() => onTabChange('teacher-exams')}
              className={navItemClass('teacher-exams')}
            >
              <FileText className="w-4 h-4 text-indigo-500" />
              <span>Quản lý Đề thi</span>
            </button>

            <button 
              onClick={() => onTabChange('teacher-submissions')}
              className={navItemClass('teacher-submissions')}
            >
              <Users className="w-4 h-4 text-indigo-500" />
              <span>Bài làm Học sinh</span>
            </button>

            <button 
              onClick={() => onTabChange('teacher-live')}
              className={navItemClass('teacher-live')}
            >
              <div className="relative">
                <Radio className="w-4 h-4 text-indigo-500" />
                <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-rose-500 animate-ping" />
              </div>
              <span className="flex-1 flex items-center justify-between">
                <span>Giám sát Trực tiếp</span>
                <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded bg-rose-100 text-rose-700">LIVE</span>
              </span>
            </button>

            <button 
              onClick={() => {
                if (onOpenWordUpload) {
                  onOpenWordUpload();
                } else {
                  onTabChange('upload-word');
                }
              }}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80 transition-colors cursor-pointer border border-emerald-200/60"
            >
              <span className="flex items-center gap-2.5">
                <FileUp className="w-4 h-4 text-emerald-600" />
                <span>Nhập đề từ Word</span>
              </span>
              <span className="text-[10px] bg-emerald-600 text-white px-1.5 py-0.5 rounded font-bold">
                .docx
              </span>
            </button>

            <button 
              onClick={() => onTabChange('teacher-results')}
              className={navItemClass('teacher-results')}
            >
              <BarChart3 className="w-4 h-4 text-indigo-500" />
              <span>Thống kê (Khối, Lớp, Môn)</span>
            </button>

            <button 
              onClick={() => onTabChange('omr-grading')}
              className={navItemClass('omr-grading')}
            >
              <Camera className="w-4 h-4 text-emerald-500" />
              <span className="flex-1 flex items-center justify-between">
                <span>Phiếu &amp; Chấm OMR</span>
                <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">A4</span>
              </span>
            </button>
          </div>
        )}

        {/* Plickers Assessment Navigation (Teachers & Admins) */}
        {isTeacher && (
          <div className="space-y-1 pt-2 border-t border-slate-200">
            <div className="px-3.5 mb-2 text-[11px] font-bold text-amber-600 uppercase tracking-wider flex items-center justify-between">
              <span>Khảo thí Thẻ Plickers</span>
              <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">QR 4D</span>
            </div>

            <button 
              onClick={() => onTabChange('plickers-online')}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer border ${
                currentTab === 'plickers-online'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-blue-50 text-blue-800 hover:bg-blue-100 border-blue-200'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <MonitorPlay className={`w-4 h-4 ${currentTab === 'plickers-online' ? 'text-white' : 'text-blue-600'}`} />
                <span>Plickers Online</span>
              </span>
              <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
                currentTab === 'plickers-online' ? 'bg-white/20 text-white' : 'bg-blue-600 text-white'
              }`}>PC</span>
            </button>

            <button 
              onClick={() => onTabChange('plickers-live')}
              className={navItemClass('plickers-live')}
            >
              <Camera className="w-4 h-4 text-amber-500" />
              <span>Quét Thẻ Camera</span>
            </button>

            <button 
              onClick={() => onTabChange('plickers-test')}
              className={navItemClass('plickers-test')}
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span>Kiểm Tra Camera &amp; Thẻ</span>
            </button>

            <button 
              onClick={() => onTabChange('plickers-present')}
              className={navItemClass('plickers-present')}
            >
              <Presentation className="w-4 h-4 text-amber-500" />
              <span>Trình Chiếu Máy Chiếu</span>
            </button>

            <button 
              onClick={() => onTabChange('admin-students')}
              className={navItemClass('admin-students')}
            >
              <Users className="w-4 h-4 text-amber-500" />
              <span>Học sinh & Gán Thẻ ID</span>
            </button>

            <button 
              onClick={() => onTabChange('plickers-cards')}
              className={navItemClass('plickers-cards')}
            >
              <QrCode className="w-4 h-4 text-amber-500" />
              <span>In Thẻ QR 4 Chiều (1-100)</span>
            </button>
          </div>
        )}

        {/* Van Nghe 20/11 Scoring Module */}
        {(vanNgheEnabled || isTeacher) && (
          <div className="space-y-1 pt-2 border-t border-slate-200">
            <div className="px-3.5 mb-2 text-[11px] font-bold text-rose-600 uppercase tracking-wider flex items-center justify-between">
              <span>Hội Thi Văn Nghệ</span>
              <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
                vanNgheEnabled ? 'bg-rose-100 text-rose-700' : 'bg-slate-200 text-slate-700'
              }`}>
                {vanNgheEnabled ? vanNgheBadgeLabel : 'ĐANG ẨN'}
              </span>
            </div>

            <button 
              onClick={() => onTabChange('vannghe-scoring')}
              className={navItemClass('vannghe-scoring')}
            >
              <Music className="w-4 h-4 text-rose-500 shrink-0" />
              <span className="truncate">{vanNgheMenuLabel}</span>
            </button>
          </div>
        )}

        {/* Student / Candidate Navigation */}
        <div className="space-y-1 pt-2 border-t border-slate-200">
          <div className="px-3.5 mb-2 text-[11px] font-bold text-emerald-600 uppercase tracking-wider">
            {isTeacher ? 'Góc nhìn Thí sinh' : 'Các lớp đang thi & Lịch sử'}
          </div>

          <button 
            onClick={() => onTabChange('plickers-online')}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer border ${
              currentTab === 'plickers-online'
                ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                : 'bg-blue-50 text-blue-800 hover:bg-blue-100 border-blue-200'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <MonitorPlay className={`w-4 h-4 ${currentTab === 'plickers-online' ? 'text-white' : 'text-blue-600'}`} />
              <span>Plickers Online</span>
            </span>
            <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
              currentTab === 'plickers-online' ? 'bg-white/20 text-white' : 'bg-blue-600 text-white'
            }`}>LIVE</span>
          </button>

          <button 
            onClick={() => onTabChange('student-exams')}
            className={navItemClass('student-exams')}
          >
            <Clock className="w-4 h-4 text-emerald-500" />
            <span>Các lớp đang thi</span>
          </button>

          <button 
            onClick={() => onTabChange('student-history')}
            className={navItemClass('student-history')}
          >
            <Award className="w-4 h-4 text-emerald-500" />
            <span>Kết quả & Lịch sử làm bài</span>
          </button>
        </div>


        {/* Admin Navigation (Only visible for admin) */}
        {isAdmin && (
          <div className="space-y-1 pt-2 border-t border-slate-200">
            <div className="px-3.5 mb-2 text-[11px] font-bold text-rose-600 uppercase tracking-wider flex items-center justify-between">
              <span>Khu vực Quản trị</span>
            </div>

            {/* Live Exam Monitor - Strictly Admin Only */}
            <button 
              onClick={() => onTabChange('teacher-live')}
              className={navItemClass('teacher-live')}
            >
              <div className="relative">
                <Radio className="w-4 h-4 text-rose-500" />
                <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-rose-500 animate-ping" />
              </div>
              <span className="flex-1 flex items-center justify-between">
                <span>Giám sát thi (Admin)</span>
                <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded bg-rose-100 text-rose-700">LIVE</span>
              </span>
            </button>

            <button 
              onClick={() => onTabChange('admin-users')}
              className={navItemClass('admin-users')}
            >
              <Users className="w-4 h-4 text-rose-500" />
              <span>Người dùng & Học sinh</span>
            </button>

            <button 
              onClick={() => onTabChange('admin-classes')}
              className={navItemClass('admin-classes')}
            >
              <Layers className="w-4 h-4 text-rose-500" />
              <span>Lớp học & Môn học</span>
            </button>

            <button 
              onClick={() => onTabChange('admin-logs')}
              className={navItemClass('admin-logs')}
            >
              <Shield className="w-4 h-4 text-rose-500" />
              <span>Nhật ký bảo mật</span>
            </button>

          </div>
        )}

        {/* Quick Help Card (Only for teachers/admins) */}
        {isTeacher && (
          <div className="pt-2">
            <div className="bg-gradient-to-br from-slate-900 to-teal-950 text-white p-4 rounded-2xl shadow-sm text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>Hỗ trợ chuyển đổi Word</span>
              </div>
              <p className="text-slate-300 text-[11px] leading-relaxed">
                Tải tệp .docx chuẩn định dạng "Câu 1: ... A. ... B. ... C. ... D." để hệ thống nhận diện tức thì.
              </p>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
