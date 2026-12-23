import React, { useState, useEffect } from 'react';
import { 
  Users, 
  ShieldCheck, 
  GraduationCap, 
  UserCheck, 
  Lock, 
  Unlock, 
  Search, 
  AlertTriangle, 
  CheckCircle2, 
  Filter, 
  Upload, 
  UserPlus, 
  KeyRound, 
  Trash2, 
  Edit2, 
  X, 
  Check,
  CheckSquare,
  Square,
  UserX,
  FolderInput
} from 'lucide-react';
import { UserProfile, UserRole } from '../../types';
import { 
  getAllUsers, 
  updateUserRole, 
  toggleUserStatus, 
  createUserProfile, 
  updateUserProfile, 
  deleteUserProfile, 
  resetUserPassword, 
  logSystemAction,
  bulkDeleteUsers,
  bulkUpdateUserClass,
  bulkToggleUserStatus,
  syncOfficial358Students,
  getRosterSyncMeta,
  type StudentRosterSyncResult
} from '../../services/db';
import { OFFICIAL_CLASS_LIST, OFFICIAL_STUDENT_COUNT } from '../../data/students2026Roster';
import { useAuth } from '../../context/AuthContext';
import { BulkUserUploadModal } from './BulkUserUploadModal';

export const UserManager: React.FC = () => {
  const { user } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showBulkUpload, setShowBulkUpload] = useState<boolean>(false);

  // Multi-select bulk state
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState<boolean>(false);
  const [showBulkClassModal, setShowBulkClassModal] = useState<boolean>(false);
  const [bulkClassInput, setBulkClassInput] = useState<string>('6A');
  const [isBulkBusy, setIsBulkBusy] = useState<boolean>(false);
  const [isSyncingRoster, setIsSyncingRoster] = useState<boolean>(false);
  const [rosterSyncResult, setRosterSyncResult] = useState<StudentRosterSyncResult | null>(() => getRosterSyncMeta());
  const [showSyncConfirm, setShowSyncConfirm] = useState<boolean>(false);

  // Modals state
  const [showAddEditModal, setShowAddEditModal] = useState<boolean>(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [formData, setFormData] = useState({
    username: '',
    displayName: '',
    email: '',
    password: '123456',
    role: 'student' as UserRole,
    className: '10A1'
  });

  const [resetPasswordModalUser, setResetPasswordModalUser] = useState<UserProfile | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState<string>('123456');

  const [deleteModalUser, setDeleteModalUser] = useState<UserProfile | null>(null);

  const fetchUsers = async () => {
    setIsLoading(true);
    try {
      const list = await getAllUsers();
      setUsers(list);
    } catch (err) {
      console.error('Lỗi khi tải danh sách người dùng:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const showSuccessMsg = (msg: string) => {
    setActionSuccess(msg);
    setTimeout(() => setActionSuccess(null), 3500);
  };

  const showErrorMsg = (msg: string) => {
    setActionError(msg);
    setTimeout(() => setActionError(null), 4000);
  };

  // Open add new user modal
  const handleOpenAddUser = () => {
    setEditingUser(null);
    setFormData({
      username: '',
      displayName: '',
      email: '',
      password: '123456',
      role: 'student',
      className: '10A1'
    });
    setShowAddEditModal(true);
  };

  // Open edit user modal
  const handleOpenEditUser = (u: UserProfile) => {
    setEditingUser(u);
    setFormData({
      username: u.username || u.id,
      displayName: u.displayName || '',
      email: u.email || '',
      password: u.password || '123456',
      role: u.role,
      className: u.className || '10A1'
    });
    setShowAddEditModal(true);
  };

  // Save add/edit
  const handleSaveUserForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.username.trim() || !formData.displayName.trim()) {
      showErrorMsg('Vui lòng nhập đầy đủ tên đăng nhập và họ tên.');
      return;
    }

    try {
      if (editingUser) {
        // Update existing
        await updateUserProfile(editingUser.id, {
          username: formData.username.trim(),
          displayName: formData.displayName.trim(),
          email: formData.email.trim(),
          role: formData.role,
          className: formData.className,
          classIds: [formData.className],
          password: formData.password
        });
        showSuccessMsg(`Đã cập nhật thông tin tài khoản "${formData.displayName}".`);
      } else {
        // Create new
        await createUserProfile({
          username: formData.username.trim(),
          displayName: formData.displayName.trim(),
          email: formData.email.trim() || `${formData.username.trim()}@edutest.edu.vn`,
          password: formData.password || '123456',
          role: formData.role,
          className: formData.className,
          classIds: [formData.className]
        });
        showSuccessMsg(`Đã thêm thành công tài khoản mới: "${formData.displayName}" (Mật khẩu: ${formData.password}).`);
      }
      setShowAddEditModal(false);
      fetchUsers();
    } catch (err: any) {
      showErrorMsg('Có lỗi xảy ra: ' + (err?.message || 'Không thể lưu tài khoản'));
    }
  };

  // Handle reset password
  const handleConfirmResetPassword = async () => {
    if (!resetPasswordModalUser) return;
    try {
      await resetUserPassword(resetPasswordModalUser.id, newPasswordInput);
      showSuccessMsg(`Đã đặt lại mật khẩu cho tài khoản "${resetPasswordModalUser.displayName || resetPasswordModalUser.email}" thành: "${newPasswordInput}".`);
      setResetPasswordModalUser(null);
      fetchUsers();
    } catch (err: any) {
      showErrorMsg('Lỗi đặt lại mật khẩu: ' + err?.message);
    }
  };

  // Handle delete user
  const handleConfirmDelete = async () => {
    if (!deleteModalUser) return;
    try {
      await deleteUserProfile(deleteModalUser.id);
      showSuccessMsg(`Đã xóa tài khoản "${deleteModalUser.displayName || deleteModalUser.email}".`);
      setDeleteModalUser(null);
      fetchUsers();
    } catch (err: any) {
      showErrorMsg('Lỗi khi xóa tài khoản: ' + err?.message);
    }
  };

  const handleRoleChange = async (targetUser: UserProfile, newRole: UserRole) => {
    try {
      await updateUserRole(targetUser.id, newRole);
      showSuccessMsg(`Đã cập nhật vai trò của ${targetUser.displayName || targetUser.email} thành "${newRole}".`);
      fetchUsers();
    } catch (err) {
      console.error('Lỗi cập nhật vai trò:', err);
    }
  };

  const handleToggleStatus = async (targetUser: UserProfile) => {
    const nextStatus = targetUser.status === 'active' ? 'disabled' : 'active';
    try {
      await toggleUserStatus(targetUser.id, nextStatus);
      showSuccessMsg(`Đã ${nextStatus === 'active' ? 'kích hoạt lại' : 'khóa tạm thời'} tài khoản ${targetUser.displayName || targetUser.email}.`);
      fetchUsers();
    } catch (err) {
      console.error('Lỗi cập nhật trạng thái tài khoản:', err);
    }
  };

  const handleSyncOfficial358Roster = async () => {
    setShowSyncConfirm(false);
    setIsSyncingRoster(true);
    try {
      const res = await syncOfficial358Students({ force: true });
      setRosterSyncResult(res);
      showSuccessMsg(
        `Đã xóa ${res.deletedFirestoreOldStudents + res.deletedLocalOldStudents > 0 ? `${Math.max(res.deletedFirestoreOldStudents, res.deletedLocalOldStudents)} HS cũ` : 'HS cũ'} và đồng bộ chính xác ${res.createdStudents} học sinh (0 trùng SBD). Đã bảo toàn ${res.preservedStaffCount} tài khoản Admin/GV.`
      );
      await fetchUsers();
    } catch (err: any) {
      showErrorMsg('Lỗi khi đồng bộ danh sách 358 HS: ' + (err?.message || 'Không xác định'));
    } finally {
      setIsSyncingRoster(false);
    }
  };

  const filteredUsers = users.filter(u => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch = !q ||
                          (u.displayName || '').toLowerCase().includes(q) ||
                          (u.username || '').toLowerCase().includes(q) ||
                          (u.email || '').toLowerCase().includes(q) ||
                          (u.sbd || '').toLowerCase().includes(q) ||
                          (u.studentCode || '').toLowerCase().includes(q) ||
                          (u.className || '').toLowerCase().includes(q) ||
                          (u.plickersLabel || '').toLowerCase().includes(q);
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  // Bulk selection calculations
  const selectableUsers = filteredUsers.filter(u => u.id !== user?.uid);
  const isAllSelected = selectableUsers.length > 0 && selectableUsers.every(u => selectedUserIds.includes(u.id));

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedUserIds([]);
    } else {
      setSelectedUserIds(selectableUsers.map(u => u.id));
    }
  };

  const handleToggleSelectUser = (userId: string) => {
    setSelectedUserIds(prev => 
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedUserIds.length === 0) return;
    setIsBulkBusy(true);
    try {
      const count = await bulkDeleteUsers(selectedUserIds);
      showSuccessMsg(`Đã xóa thành công ${count} tài khoản.`);
      setSelectedUserIds([]);
      setShowBulkDeleteModal(false);
      fetchUsers();
    } catch (err: any) {
      showErrorMsg('Lỗi khi xóa hàng loạt: ' + (err?.message || 'Không thể xóa'));
    } finally {
      setIsBulkBusy(false);
    }
  };

  const handleConfirmBulkUpdateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedUserIds.length === 0) return;
    const targetClass = bulkClassInput.trim();
    if (!targetClass) {
      showErrorMsg('Vui lòng nhập tên lớp.');
      return;
    }
    setIsBulkBusy(true);
    try {
      const count = await bulkUpdateUserClass(selectedUserIds, targetClass);
      showSuccessMsg(`Đã phân ${count} tài khoản vào lớp "${targetClass}".`);
      setSelectedUserIds([]);
      setShowBulkClassModal(false);
      fetchUsers();
    } catch (err: any) {
      showErrorMsg('Lỗi khi phân lớp hàng loạt: ' + (err?.message || 'Không thể phân lớp'));
    } finally {
      setIsBulkBusy(false);
    }
  };

  const handleBulkToggleStatus = async (status: 'active' | 'disabled') => {
    if (selectedUserIds.length === 0) return;
    setIsBulkBusy(true);
    try {
      const count = await bulkToggleUserStatus(selectedUserIds, status);
      showSuccessMsg(`Đã ${status === 'active' ? 'mở khóa' : 'khóa'} ${count} tài khoản.`);
      setSelectedUserIds([]);
      fetchUsers();
    } catch (err: any) {
      showErrorMsg('Lỗi khi thay đổi trạng thái: ' + (err?.message || 'Thất bại'));
    } finally {
      setIsBulkBusy(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      
      {/* Header */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 leading-tight">
            Quản trị Tài khoản Người dùng & Phân quyền
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Thêm mới, chỉnh sửa thông tin, đặt lại mật khẩu, phân quyền giáo viên và học sinh
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-center flex-wrap">
          <button
            onClick={handleOpenAddUser}
            className="text-xs font-bold px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <UserPlus className="w-4 h-4" />
            <span>Thêm tài khoản mới</span>
          </button>

          <button
            onClick={() => setShowBulkUpload(true)}
            className="text-xs font-bold px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl transition-colors cursor-pointer flex items-center gap-2"
          >
            <Upload className="w-4 h-4" />
            <span>Nhập Excel/CSV</span>
          </button>

          <button
            onClick={() => setShowSyncConfirm(true)}
            disabled={isSyncingRoster}
            className="text-xs font-bold px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
            title="Xóa toàn bộ tài khoản học sinh cũ và đồng bộ lại 358 học sinh chuẩn 2026-2027 (giữ nguyên Admin/GV/Đề thi)"
          >
            <Users className="w-4 h-4" />
            <span>{isSyncingRoster ? 'Đang đồng bộ 358 HS...' : `Đồng bộ ${OFFICIAL_STUDENT_COUNT} HS (2026-2027)`}</span>
          </button>

          <button
            onClick={fetchUsers}
            className="text-xs font-semibold px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors cursor-pointer"
          >
            Làm mới
          </button>
        </div>
      </div>

      {showSyncConfirm && (
        <div className="p-4 bg-amber-50 border border-amber-300 rounded-2xl text-xs text-amber-950 space-y-2.5 animate-in fade-in">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">Xác nhận reset danh sách học sinh sang 358 HS chính thức (2026-2027)?</p>
              <p className="text-amber-800">
                Thao tác này sẽ <strong>xóa toàn bộ tài khoản học sinh cũ</strong>, tạo mới đúng <strong>358 học sinh</strong> (SBD 6101–9327, 11 lớp 6A–9C) và đồng bộ sang Plickers &amp; OMR. <strong>Tất cả Admin, Giáo viên, Đề thi và Cấu hình đều được giữ nguyên.</strong>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={() => setShowSyncConfirm(false)}
              className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleSyncOfficial358Roster}
              className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
            >
              Đồng bộ ngay 358 HS
            </button>
          </div>
        </div>
      )}

      {rosterSyncResult && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-[11px] text-slate-700 flex flex-col gap-1.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="font-bold text-slate-900 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Nguồn chuẩn 2026-2027: {rosterSyncResult.verification.totalStudents} học sinh · {rosterSyncResult.verification.uniqueSbdCount} SBD duy nhất · {rosterSyncResult.verification.duplicateSbds.length} trùng lặp
            </span>
            <span className={`font-semibold px-2 py-0.5 rounded-md ${rosterSyncResult.firestoreSynced ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
              {rosterSyncResult.firestoreSynced ? 'Đã đồng bộ Firestore' : 'Đã đồng bộ cục bộ'}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {OFFICIAL_CLASS_LIST.map((cls) => (
              <span key={cls.id} className="px-2 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">
                {cls.name}: <strong>{rosterSyncResult.verification.classCounts[cls.name] ?? 0}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2 animate-in fade-in">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Filter and Search */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3 w-full sm:w-auto flex-wrap">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Tìm theo SBD, tên, mã HS, lớp, email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 bg-white"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded-xl px-3 py-2 bg-white font-medium text-slate-700"
          >
            <option value="all">Tất cả vai trò</option>
            <option value="admin">Quản trị viên (Admin)</option>
            <option value="teacher">Giáo viên (Teacher)</option>
            <option value="student">Học sinh (Student)</option>
          </select>
        </div>

        <span className="text-xs text-slate-500">
          Tổng số: <strong>{filteredUsers.length}</strong> tài khoản
        </span>
      </div>

      {/* Bulk Action Toolbar */}
      {selectedUserIds.length > 0 && (
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-3.5 sm:p-4 rounded-2xl shadow-lg border border-indigo-700/50 flex flex-col sm:flex-row items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-lg bg-emerald-500 text-slate-950 font-black text-xs flex items-center justify-center">
              {selectedUserIds.length}
            </span>
            <span className="text-xs font-bold text-slate-200">
              Đã chọn <strong className="text-emerald-400 font-extrabold">{selectedUserIds.length}</strong> tài khoản
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowBulkClassModal(true)}
              disabled={isBulkBusy}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Phân lớp cho các tài khoản đã chọn"
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span>Phân vào lớp</span>
            </button>

            <button
              type="button"
              onClick={() => handleBulkToggleStatus('disabled')}
              disabled={isBulkBusy}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Khóa tạm thời các tài khoản đã chọn"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Khóa</span>
            </button>

            <button
              type="button"
              onClick={() => handleBulkToggleStatus('active')}
              disabled={isBulkBusy}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Mở khóa các tài khoản đã chọn"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Mở khóa</span>
            </button>

            <button
              type="button"
              onClick={() => setShowBulkDeleteModal(true)}
              disabled={isBulkBusy}
              className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Xóa nhanh nhiều tài khoản đã chọn cùng lúc"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Xóa ({selectedUserIds.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedUserIds([])}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-semibold transition-all cursor-pointer"
            >
              Bỏ chọn
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-3 px-3 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={handleToggleSelectAll}
                    className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                    title={isAllSelected ? "Bỏ chọn tất cả" : "Chọn tất cả tài khoản"}
                  />
                </th>
                <th className="py-3 px-4">Tên người dùng</th>
                <th className="py-3 px-4">Tên đăng nhập / Email</th>
                <th className="py-3 px-4">Lớp</th>
                <th className="py-3 px-4">Vai trò</th>
                <th className="py-3 px-4 text-center">Trạng thái</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length > 0 ? (
                filteredUsers.map((u) => {
                  const isSelf = u.id === user?.uid;
                  const isDisabled = u.status === 'disabled';
                  const isSelected = selectedUserIds.includes(u.id);

                  return (
                    <tr 
                      key={u.id} 
                      className={`transition-colors ${isSelected ? 'bg-indigo-50/50 hover:bg-indigo-50/80' : 'hover:bg-slate-50/70'}`}
                    >
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          disabled={isSelf}
                          checked={isSelected}
                          onChange={() => handleToggleSelectUser(u.id)}
                          className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:opacity-20"
                          title={isSelf ? "Không thể chọn tài khoản của chính bạn" : `Chọn ${u.displayName || u.username}`}
                        />
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        <div className="flex items-center gap-2.5">
                          {u.photoURL ? (
                            <img src={u.photoURL} alt="" className="w-7 h-7 rounded-full object-cover border" />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-[10px]">
                              {(u.displayName || u.email || 'U')[0].toUpperCase()}
                            </div>
                          )}
                          <div>
                            <span className="block font-bold" title={u.plickersLabel || u.displayName}>
                              {u.displayName || 'Người dùng'}
                              {u.sbd && (
                                <span className="ml-1.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  SBD {u.sbd}
                                </span>
                              )}
                            </span>
                            {u.password && (
                              <span className="text-[10px] text-slate-400 font-mono">
                                Pass: •••••• ({u.password}){u.studentCode ? ` · Mã HS: ${u.studentCode}` : ''}
                              </span>
                            )}
                          </div>
                          {isSelf && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-bold">
                              Bạn
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        <span className="font-mono font-semibold text-slate-900 block">{u.username || u.id}</span>
                        <span className="text-[11px] text-slate-400">{u.plickersLabel || u.email}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-700 font-semibold">
                        {u.className || u.classIds?.[0] || '--'}
                        {u.stt ? <span className="block text-[10px] font-normal text-slate-400">STT {u.stt}</span> : null}
                      </td>
                      <td className="py-3 px-4">
                        {u.role === 'admin' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            <ShieldCheck className="w-3 h-3" /> Quản trị viên
                          </span>
                        )}
                        {u.role === 'teacher' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            <GraduationCap className="w-3 h-3" /> Giáo viên
                          </span>
                        )}
                        {u.role === 'student' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <UserCheck className="w-3 h-3" /> Học sinh
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          isDisabled ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {isDisabled ? 'Bị khóa' : 'Hoạt động'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Edit info */}
                          <button
                            onClick={() => handleOpenEditUser(u)}
                            className="p-1.5 rounded-lg text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                            title="Chỉnh sửa thông tin tài khoản"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>

                          {/* Reset Password */}
                          <button
                            onClick={() => {
                              setResetPasswordModalUser(u);
                              setNewPasswordInput('123456');
                            }}
                            className="p-1.5 rounded-lg text-slate-600 hover:text-amber-600 hover:bg-amber-50 transition-colors cursor-pointer"
                            title="Đặt lại mật khẩu"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>

                          {/* Toggle status */}
                          <button
                            disabled={isSelf}
                            onClick={() => handleToggleStatus(u)}
                            className={`p-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-30 ${
                              isDisabled 
                                ? 'text-emerald-700 hover:bg-emerald-50' 
                                : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                            }`}
                            title={isDisabled ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
                          >
                            {isDisabled ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                          </button>

                          {/* Delete account */}
                          <button
                            disabled={isSelf}
                            onClick={() => setDeleteModalUser(u)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-20"
                            title="Xóa tài khoản"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Không tìm thấy tài khoản nào phù hợp với điều kiện tìm kiếm.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL 1: ADD / EDIT USER */}
      {showAddEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 text-base">
                {editingUser ? `Chỉnh sửa: ${editingUser.displayName}` : 'Thêm tài khoản người dùng mới'}
              </h3>
              <button 
                onClick={() => setShowAddEditModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveUserForm} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Tên đăng nhập (Username): <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: hocsinh02, nguyenvana..."
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 bg-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Họ và tên hiển thị: <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Nguyễn Văn An"
                  value={formData.displayName}
                  onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 bg-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Email liên kết (tùy chọn):
                </label>
                <input
                  type="email"
                  placeholder="Ví dụ: an.nguyen@thpt.edu.vn"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 bg-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Mật khẩu:
                </label>
                <input
                  type="text"
                  required
                  placeholder="Mặc định: 123456"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 bg-white font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Vai trò:
                  </label>
                  <select
                    value={formData.role}
                    onChange={(e) => setFormData({ ...formData, role: e.target.value as UserRole })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 bg-white font-medium"
                  >
                    <option value="student">Học sinh</option>
                    <option value="teacher">Giáo viên</option>
                    <option value="admin">Quản trị viên</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Lớp học:
                  </label>
                  <input
                    type="text"
                    placeholder="Ví dụ: 10A1, 6A2..."
                    value={formData.className}
                    onChange={(e) => setFormData({ ...formData, className: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 bg-white"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddEditModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs"
                >
                  {editingUser ? 'Cập nhật tài khoản' : 'Tạo tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: RESET PASSWORD */}
      {resetPasswordModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-sm w-full p-6 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Đặt lại mật khẩu
                </h3>
                <p className="text-[11px] text-slate-500">
                  Tài khoản: {resetPasswordModalUser.displayName || resetPasswordModalUser.username}
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block font-semibold text-slate-700">
                Nhập mật khẩu mới:
              </label>
              <input
                type="text"
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                placeholder="123456"
                className="w-full p-2.5 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-amber-500 bg-white"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setNewPasswordInput('123456')}
                  className="text-[11px] text-indigo-600 underline font-semibold"
                >
                  Đặt về mặc định: 123456
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setResetPasswordModalUser(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmResetPassword}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-xs"
              >
                Xác nhận đổi mật khẩu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: DELETE CONFIRMATION */}
      {deleteModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-sm w-full p-6 space-y-4 animate-in zoom-in-95">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-bold text-slate-900 text-base">
                Xác nhận xóa tài khoản?
              </h3>
              <p className="text-xs text-slate-500">
                Bạn có chắc chắn muốn xóa tài khoản <strong>{deleteModalUser.displayName || deleteModalUser.username}</strong> ({deleteModalUser.email})? Thao tác này không thể hoàn tác.
              </p>
            </div>

            <div className="pt-2 flex items-center justify-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setDeleteModalUser(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-xs cursor-pointer"
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: BULK DELETE CONFIRMATION */}
      {showBulkDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-sm w-full p-6 space-y-4 animate-in zoom-in-95">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-bold text-slate-900 text-base">
                Xóa nhanh {selectedUserIds.length} tài khoản?
              </h3>
              <p className="text-xs text-slate-500">
                Bạn có chắc chắn muốn xóa đồng thời <strong className="text-rose-600">{selectedUserIds.length} tài khoản</strong> đã chọn? Thao tác này sẽ xóa vĩnh viễn trên cơ sở dữ liệu chung và không thể hoàn tác.
              </p>
            </div>

            <div className="pt-2 flex items-center justify-center gap-3 text-xs">
              <button
                type="button"
                disabled={isBulkBusy}
                onClick={() => setShowBulkDeleteModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer disabled:opacity-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isBulkBusy}
                onClick={handleConfirmBulkDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-xs cursor-pointer disabled:opacity-50"
              >
                {isBulkBusy ? 'Đang xóa...' : `Xác nhận xóa (${selectedUserIds.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: BULK CLASS ASSIGNMENT */}
      {showBulkClassModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-sm w-full p-6 space-y-4 animate-in zoom-in-95">
            <div className="w-12 h-12 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto">
              <FolderInput className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-bold text-slate-900 text-base">
                Phân lớp cho {selectedUserIds.length} tài khoản
              </h3>
              <p className="text-xs text-slate-500">
                Gán đồng thời tất cả các tài khoản đã chọn vào lớp học cụ thể bên dưới:
              </p>
            </div>

            <form onSubmit={handleConfirmBulkUpdateClass} className="space-y-3 pt-1 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Chọn hoặc nhập tên lớp:
                </label>
                <div className="flex gap-2">
                  <select
                    value={bulkClassInput}
                    onChange={(e) => setBulkClassInput(e.target.value)}
                    className="p-2 border border-slate-300 rounded-xl bg-white text-xs font-semibold"
                  >
                    <option value="10A1">10A1</option>
                    <option value="10A2">10A2</option>
                    <option value="10A3">10A3</option>
                    <option value="11A1">11A1</option>
                    <option value="11A2">11A2</option>
                    <option value="12A1">12A1</option>
                    <option value="12A2">12A2</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={bulkClassInput}
                    onChange={(e) => setBulkClassInput(e.target.value)}
                    placeholder="Hoặc nhập tên lớp khác..."
                    className="flex-1 p-2 border border-slate-300 rounded-xl bg-white text-xs"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isBulkBusy}
                  onClick={() => setShowBulkClassModal(false)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isBulkBusy}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isBulkBusy ? 'Đang lưu...' : 'Lưu phân lớp'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Upload Modal */}
      {showBulkUpload && (
        <BulkUserUploadModal
          isOpen={showBulkUpload}
          onClose={() => {
            setShowBulkUpload(false);
            fetchUsers();
          }}
          onSuccess={fetchUsers}
        />
      )}

    </div>
  );
};
