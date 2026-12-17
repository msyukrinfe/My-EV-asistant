import React, { useMemo, useState } from 'react';
import {
  Download,
  Edit2,
  MessageSquare,
  Search,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import type { Conversation } from '../types';

interface HistoryViewProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  loading: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onSelectConversation: (convId: string) => void;
  onRenameConversation: (convId: string, newTitle: string) => Promise<void>;
  onDeleteConversation: (convId: string) => Promise<void>;
  onLoadMore: () => Promise<void>;
  onExportHistory: (format: 'json' | 'txt') => Promise<void>;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  conversations,
  activeConversationId,
  loading,
  hasMore,
  loadingMore,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onLoadMore,
  onExportHistory,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.lastMessagePreview || '').toLowerCase().includes(q)
    );
  }, [conversations, searchTerm]);

  const handleRenameSave = async (convId: string) => {
    if (!renameText.trim()) return;
    await onRenameConversation(convId, renameText.trim());
    setRenamingId(null);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteConversation(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-5 pb-24 lg:pb-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-[#F1F6FF] sm:text-2xl">
              ประวัติการสนทนา
            </h1>
            <p className="mt-1 text-xs text-[#F1F6FF]/65 sm:text-sm">
              เปิดอ่านบทสนทนาเก่า เปลี่ยนชื่อ ค้นหา หรือส่งออกเป็นไฟล์เก็บไว้
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={conversations.length === 0}
              onClick={() => onExportHistory('txt')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#00E5FF]/30 bg-[#050B28] px-3 py-1.5 text-xs font-medium text-[#F1F6FF] hover:border-[#00E5FF] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-[#00E5FF]" />
              <span>ส่งออก TXT</span>
            </button>
            <button
              type="button"
              disabled={conversations.length === 0}
              onClick={() => onExportHistory('json')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#00E5FF]/30 bg-[#050B28] px-3 py-1.5 text-xs font-medium text-[#F1F6FF] hover:border-[#00E5FF] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-[#00E5FF]" />
              <span>ส่งออก JSON</span>
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#F1F6FF]/45" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="ค้นหาจากหัวข้อหรือข้อความล่าสุด..."
            className="min-h-[44px] w-full rounded-xl border border-[#00E5FF]/20 bg-[#050B28]/85 pr-4 pl-10 text-sm text-[#F1F6FF] placeholder:text-[#F1F6FF]/40 focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-[#F1F6FF]/60">
            กำลังโหลดประวัติการสนทนา...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-[#F1F6FF]/12 bg-[#050B28]/70 p-8 text-center text-sm text-[#F1F6FF]/65">
            {searchTerm.trim()
              ? 'ไม่พบประวัติการสนทนาที่ตรงกับคำค้นหา'
              : 'ยังไม่มีประวัติการสนทนาที่บันทึกไว้'}
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((conv) => {
              const isActive = conv.id === activeConversationId;
              const isRenaming = renamingId === conv.id;
              const dateLabel = conv.updatedAtMs
                ? new Date(conv.updatedAtMs).toLocaleString('th-TH', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })
                : 'เพิ่งสร้าง';

              return (
                <div
                  key={conv.id}
                  className={`rounded-2xl border p-4 transition-colors ${
                    isActive
                      ? 'border-[#00E5FF]/55 bg-[#0B2474]/35'
                      : 'border-[#00E5FF]/15 bg-[#050B28]/80 hover:border-[#00E5FF]/35'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            className="min-h-[38px] flex-1 rounded-lg border border-[#00E5FF]/40 bg-[#020617] px-3 text-sm text-[#F1F6FF]"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleRenameSave(conv.id)}
                            aria-label="บันทึกชื่อใหม่"
                            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg bg-[#22C55E] text-[#020617]"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            aria-label="ยกเลิก"
                            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#F1F6FF]/20 text-[#F1F6FF]/75"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectConversation(conv.id)}
                          className="w-full text-left"
                        >
                          <div className="flex items-center gap-2 text-xs text-[#F1F6FF]/55">
                            <span>{dateLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tech">{conv.messageCount} ข้อความ</span>
                          </div>
                          <h3 className="mt-1 truncate text-base font-semibold text-[#F1F6FF]">
                            {conv.title}
                          </h3>
                          {conv.lastMessagePreview && (
                            <p className="mt-1 line-clamp-2 text-xs text-[#F1F6FF]/70">
                              {conv.lastMessagePreview}
                            </p>
                          )}
                        </button>
                      )}
                    </div>

                    {!isRenaming && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectConversation(conv.id)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#00E5FF]/30 px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>เปิดอ่าน</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(conv.id);
                            setRenameText(conv.title);
                          }}
                          aria-label="เปลี่ยนชื่อบทสนทนา"
                          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#F1F6FF]/15 text-[#F1F6FF]/80 hover:border-[#00E5FF]/40"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(conv)}
                          aria-label="ลบบทสนทนา"
                          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#EF4444]/30 text-[#EF4444] hover:bg-[#EF4444]/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {hasMore && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={onLoadMore}
                  className="min-h-[44px] rounded-xl border border-[#00E5FF]/30 bg-[#050B28] px-5 py-2 text-xs font-medium text-[#00E5FF] hover:bg-[#0B2474]/40 disabled:opacity-50"
                >
                  {loadingMore ? 'กำลังโหลดเพิ่มเติม...' : 'โหลดประวัติเพิ่มเติม'}
                </button>
              </div>
            )}
          </div>
        )}

        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="ยืนยันการลบบทสนทนา"
          description={`คุณต้องการลบบทสนทนา "${deleteTarget?.title || ''}" และข้อความทั้งหมดภายในบทสนทนานี้ใช่หรือไม่?`}
          confirmLabel="ลบบทสนทนา"
          danger
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </div>
    </div>
  );
};
