import React from 'react';
import { X } from 'lucide-react';
import { Exam, SchoolClass } from '../../types';
import { OMRModuleManager } from '../omr/OMRModuleManager';

interface OMRScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  exam: Exam;
  classes: SchoolClass[];
  initialTab?: 'scan' | 'batch' | 'manual' | 'print' | 'keys' | 'results' | 'maudetrang';
  onGradedSuccess?: () => void;
}

export const OMRScannerModal: React.FC<OMRScannerModalProps> = ({
  isOpen,
  onClose,
  exam,
  classes,
  initialTab = 'scan',
  onGradedSuccess,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-slate-50 rounded-2xl shadow-2xl border border-slate-200 max-w-6xl w-full max-h-[94vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div>
            <h3 className="font-bold text-sm sm:text-base">
              Phiếu &amp; Chấm Thi OMR Camera — {exam.title}
            </h3>
            <p className="text-xs text-slate-300">
              {exam.subjectName} · Khối {exam.grade}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-xl cursor-pointer"
            aria-label="Đóng cửa sổ chấm OMR"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <OMRModuleManager
            key={`${exam.id}-${initialTab}`}
            exams={[exam]}
            classes={classes}
            initialExam={exam}
            initialSubTab={initialTab}
            onGradedSuccess={onGradedSuccess}
          />
        </div>
      </div>
    </div>
  );
};
