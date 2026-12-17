import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileText,
  FileUp,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Trash2,
  Plus,
} from 'lucide-react';
import {
  appendManualVerifiedText,
  deleteManualDocumentWithChildren,
  getFileFingerprint,
  loadLocalCheckpoint,
  processLargePdfAndImport,
} from '../lib/pdfProcessor';
import { ConfirmDialog } from './ConfirmDialog';
import type { ManualDocument, PdfImportCheckpoint } from '../types';

interface KnowledgeBaseViewProps {
  uid: string;
  documents: ManualDocument[];
  loading: boolean;
  defaultVehicleModel?: string;
  defaultVehicleVariant?: string;
  onRefreshDocuments: () => Promise<void>;
  onNotify: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

export const KnowledgeBaseView: React.FC<KnowledgeBaseViewProps> = ({
  uid,
  documents,
  loading,
  defaultVehicleModel = '',
  defaultVehicleVariant = '',
  onRefreshDocuments,
  onNotify,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [documentName, setDocumentName] = useState('');
  const [vehicleModel, setVehicleModel] = useState(defaultVehicleModel);
  const [vehicleVariant, setVehicleVariant] = useState(defaultVehicleVariant);
  const [manualVersion, setManualVersion] = useState('v1.0');
  const [foundCheckpoint, setFoundCheckpoint] =
    useState<PdfImportCheckpoint | null>(null);

  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{
    processedPages: number;
    totalPages: number;
    totalChunks: number;
    failedPages: number[];
    percent: number;
    phase: 'extracting' | 'indexing' | 'done';
  } | null>(null);
  const [importError, setImportError] = useState('');

  const [manualTextTarget, setManualTextTarget] =
    useState<ManualDocument | null>(null);
  const [manualPageNumber, setManualPageNumber] = useState('1');
  const [manualSectionTitle, setManualSectionTitle] = useState('');
  const [manualPageText, setManualPageText] = useState('');
  const [savingManualText, setSavingManualText] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ManualDocument | null>(null);
  const [deleting, setDeleting] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setImportError('กรุณาเลือกไฟล์ PDF (.pdf) เท่านั้น');
      return;
    }

    setImportError('');
    setSelectedFile(file);
    setDocumentName(file.name.replace(/\.pdf$/i, ''));

    const fp = getFileFingerprint(file);
    const ckpt = loadLocalCheckpoint(fp);
    if (ckpt && ckpt.lastProcessedPage < ckpt.totalPages) {
      setFoundCheckpoint(ckpt);
      setDocumentName(ckpt.documentName);
      setVehicleModel(ckpt.vehicleModel);
      setVehicleVariant(ckpt.vehicleVariant);
      setManualVersion(ckpt.manualVersion);
    } else {
      setFoundCheckpoint(null);
    }
  };

  const startImport = async (useResume: boolean) => {
    if (!selectedFile) return;
    if (!documentName.trim()) {
      setImportError('กรุณาระบุชื่อเอกสารคู่มือ');
      return;
    }

    setImportError('');
    setImporting(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await processLargePdfAndImport({
        uid,
        file: selectedFile,
        documentName: documentName.trim(),
        vehicleModel: vehicleModel.trim(),
        vehicleVariant: vehicleVariant.trim(),
        manualVersion: manualVersion.trim() || 'v1.0',
        resumeCheckpoint: useResume ? foundCheckpoint : null,
        abortSignal: controller.signal,
        onProgress: (info) => setProgress(info),
      });

      await onRefreshDocuments();

      if (result.status === 'ready') {
        onNotify(
          `นำเข้าคู่มือ "${documentName}" สำเร็จ (${result.totalPages} หน้า, ${result.totalChunks} ส่วนข้อมูล)`,
          'success'
        );
        setSelectedFile(null);
        setFoundCheckpoint(null);
      } else if (result.status === 'partial') {
        onNotify(
          `นำเข้าคู่มือบางส่วนสำเร็จ แต่พบ ${result.failedPages.length} หน้าที่ไม่สามารถแยกข้อความได้`,
          'info'
        );
        setSelectedFile(null);
        setFoundCheckpoint(null);
      } else {
        setImportError(
          'ไฟล์ PDF นี้ไม่สามารถแยกข้อความได้ (อาจเป็นไฟล์ภาพสแกนทั้งเล่ม) กรุณาตรวจสอบไฟล์หรือเพิ่มข้อความด้วยตนเองในรายการเอกสาร'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'IMPORT_ABORTED') {
        onNotify('หยุดการนำเข้าชั่วคราวแล้ว และบันทึกจุดค้างไว้เรียบร้อย', 'info');
        await onRefreshDocuments();
      } else {
        setImportError(
          msg || 'เกิดข้อผิดพลาดระหว่างอ่านไฟล์ PDF กรุณาลองใหม่อีกครั้ง (สามารถทำต่อจากจุดเดิมได้)'
        );
      }
    } finally {
      setImporting(false);
      abortControllerRef.current = null;
    }
  };

  const handleSaveManualText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTextTarget) return;
    const pageNum = Math.max(1, parseInt(manualPageNumber, 10) || 1);
    if (!manualPageText.trim()) return;

    setSavingManualText(true);
    try {
      await appendManualVerifiedText({
        uid,
        documentId: manualTextTarget.id,
        documentName: manualTextTarget.documentName,
        vehicleModel: manualTextTarget.vehicleModel || '',
        vehicleVariant: manualTextTarget.vehicleVariant || '',
        manualVersion: manualTextTarget.manualVersion || '',
        pageNumber: pageNum,
        sectionTitle: manualSectionTitle.trim(),
        text: manualPageText.trim(),
        currentTotalChunks: manualTextTarget.totalChunks || 0,
      });
      await onRefreshDocuments();
      setManualTextTarget(null);
      setManualPageText('');
      setManualSectionTitle('');
      onNotify('เพิ่มข้อความคู่มือที่ตรวจสอบแล้วเรียบร้อย', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อความคู่มือได้',
        'error'
      );
    } finally {
      setSavingManualText(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteManualDocumentWithChildren(uid, deleteTarget.id);
      await onRefreshDocuments();
      onNotify(`ลบเอกสาร "${deleteTarget.documentName}" เรียบร้อย`, 'success');
      setDeleteTarget(null);
    } catch {
      onNotify('ไม่สามารถลบเอกสารได้ กรุณาลองใหม่อีกครั้ง', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const triggerNewVersionImport = (docItem: ManualDocument) => {
    setDocumentName(docItem.documentName);
    setVehicleModel(docItem.vehicleModel || '');
    setVehicleVariant(docItem.vehicleVariant || '');
    setManualVersion('v2.0');
    fileInputRef.current?.click();
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-5 pb-24 lg:pb-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="font-display text-xl font-bold text-[#F1F6FF] sm:text-2xl">
            Knowledge Base (คู่มือรถ EV)
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[#F1F6FF]/70 sm:text-sm">
            นำเข้าคู่มือรถยนต์ไฟฟ้าไฟล์ PDF จากเครื่องของคุณ (รองรับไฟล์ขนาดใหญ่เกิน 50 MB) ระบบจะประมวลผลทีละหน้าในเบราว์เซอร์โดยไม่อัปโหลดไฟล์ PDF ดิบขึ้นคลาวด์ และจัดเก็บเฉพาะข้อความพร้อมเลขหน้าเพื่อใช้อ้างอิง
          </p>
        </div>

        {/* Local Large PDF Import Card */}
        <section className="rounded-2xl border border-[#00E5FF]/25 bg-[#050B28]/90 p-5 sm:p-6">
          <div className="flex items-center gap-2.5 text-base font-semibold text-[#F1F6FF]">
            <FileUp className="h-5 w-5 text-[#00E5FF]" />
            <h2>นำเข้าไฟล์คู่มือ PDF</h2>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="mt-4">
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[76px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#00E5FF]/40 bg-[#020617]/70 p-4 text-center transition-colors hover:border-[#00E5FF] hover:bg-[#0B2474]/25 disabled:opacity-50"
            >
              <FileText className="h-6 w-6 text-[#00E5FF]" />
              <span className="text-sm font-medium text-[#F1F6FF]">
                {selectedFile
                  ? `${selectedFile.name} (${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB)`
                  : 'คลิกเพื่อเลือกไฟล์คู่มือ PDF จากเครื่องของคุณ (รองรับ > 50 MB)'}
              </span>
              <span className="text-xs text-[#F1F6FF]/55">
                แยกข้อความทีละหน้า รักษาเลขหน้าจริง และใช้หน่วยความจำต่ำ
              </span>
            </button>
          </div>

          {selectedFile && (
            <div className="mt-4 space-y-4">
              {foundCheckpoint && (
                <div className="rounded-xl border border-[#00E5FF]/40 bg-[#0B2474]/40 p-3.5 text-xs text-[#F1F6FF]">
                  <p className="font-semibold text-[#00E5FF]">
                    พบจุดบันทึกค้าง (Checkpoint) สำหรับไฟล์นี้
                  </p>
                  <p className="mt-1 text-[#F1F6FF]/80">
                    ประมวลผลไปแล้ว <span className="font-mono-tech">{foundCheckpoint.lastProcessedPage}/{foundCheckpoint.totalPages}</span> หน้า
                    ({foundCheckpoint.totalChunks} ส่วนข้อมูล)
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => startImport(true)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#00E5FF] px-3 py-1.5 font-semibold text-[#020617]"
                    >
                      <PlayCircle className="h-4 w-4" />
                      <span>ดำเนินการต่อจากหน้า {foundCheckpoint.lastProcessedPage + 1}</span>
                    </button>
                    <button
                      type="button"
                      disabled={importing}
                      onClick={() => {
                        setFoundCheckpoint(null);
                      }}
                      className="inline-flex min-h-[38px] items-center rounded-lg border border-[#F1F6FF]/20 px-3 py-1.5 text-[#F1F6FF]/85"
                    >
                      เริ่มใหม่ตั้งแต่หน้า 1
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[#F1F6FF]/75">
                    ชื่อเอกสาร *
                  </label>
                  <input
                    type="text"
                    value={documentName}
                    onChange={(e) => setDocumentName(e.target.value)}
                    disabled={importing}
                    className="min-h-[42px] w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617]/80 px-3 text-sm text-[#F1F6FF]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#F1F6FF]/75">
                    รุ่นรถ (เช่น BYD Atto 3)
                  </label>
                  <input
                    type="text"
                    value={vehicleModel}
                    onChange={(e) => setVehicleModel(e.target.value)}
                    disabled={importing}
                    className="min-h-[42px] w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617]/80 px-3 text-sm text-[#F1F6FF]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#F1F6FF]/75">
                    รุ่นย่อย
                  </label>
                  <input
                    type="text"
                    value={vehicleVariant}
                    onChange={(e) => setVehicleVariant(e.target.value)}
                    disabled={importing}
                    className="min-h-[42px] w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617]/80 px-3 text-sm text-[#F1F6FF]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[#F1F6FF]/75">
                    เวอร์ชันคู่มือ
                  </label>
                  <input
                    type="text"
                    value={manualVersion}
                    onChange={(e) => setManualVersion(e.target.value)}
                    disabled={importing}
                    className="min-h-[42px] w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617]/80 px-3 text-sm text-[#F1F6FF]"
                  />
                </div>
              </div>

              {!importing && !foundCheckpoint && (
                <button
                  type="button"
                  onClick={() => startImport(false)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#020617]"
                >
                  <FileUp className="h-4 w-4" />
                  <span>เริ่มประมวลผลและนำเข้าคู่มือ</span>
                </button>
              )}
            </div>
          )}

          {/* Real Progress Indicator */}
          {importing && progress && (
            <div className="mt-5 rounded-xl border border-[#00E5FF]/30 bg-[#020617]/80 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-[#F1F6FF]">
                <span>
                  {progress.phase === 'indexing'
                    ? 'กำลังสร้างดัชนีคำค้นเพื่อการสืบค้นที่รวดเร็ว...'
                    : `กำลังแยกข้อความหน้า ${progress.processedPages} จาก ${progress.totalPages}`}
                </span>
                <span className="font-mono-tech text-[#00E5FF]">{progress.percent}%</span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#0B2474]/50">
                <div
                  className="h-full bg-[#00E5FF] transition-all duration-200"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#F1F6FF]/65">
                <span className="font-mono-tech">
                  บันทึกแล้ว {progress.totalChunks} ส่วนข้อมูล
                  {progress.failedPages.length > 0
                    ? ` · หน้าไม่พบข้อความ ${progress.failedPages.length} หน้า`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={() => abortControllerRef.current?.abort()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 px-3 py-1 text-xs text-[#F59E0B]"
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  <span>หยุดชั่วคราว</span>
                </button>
              </div>
            </div>
          )}

          {importError && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3.5 text-xs text-[#F1F6FF]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>{importError}</span>
            </div>
          )}
        </section>

        {/* Manual Verified Text Entry Modal/Card for Scanned Pages */}
        {manualTextTarget && (
          <form
            onSubmit={handleSaveManualText}
            className="rounded-2xl border border-[#00E5FF]/35 bg-[#050B28]/95 p-5"
          >
            <h3 className="text-sm font-semibold text-[#00E5FF]">
              เพิ่มข้อความคู่มือที่ตรวจสอบแล้ว: {manualTextTarget.documentName}
            </h3>
            <p className="mt-1 text-xs text-[#F1F6FF]/70">
              ใช้สำหรับหน้าที่เป็นภาพสแกนหรือข้อความที่ PDF.js แยกไม่ได้ เพื่อให้อ้างอิงเลขหน้าได้อย่างถูกต้อง
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[#F1F6FF]/75">เลขหน้าจริง *</label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={manualPageNumber}
                  onChange={(e) => setManualPageNumber(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617] px-3 text-sm text-[#F1F6FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#F1F6FF]/75">หัวข้อในหน้า</label>
                <input
                  type="text"
                  value={manualSectionTitle}
                  onChange={(e) => setManualSectionTitle(e.target.value)}
                  placeholder="เช่น ไฟเตือนระบบแบตเตอรี่"
                  className="min-h-[42px] w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617] px-3 text-sm text-[#F1F6FF]"
                />
              </div>
            </div>
            <div className="mt-3">
              <label className="mb-1 block text-xs text-[#F1F6FF]/75">ข้อความเนื้อหาคู่มือ *</label>
              <textarea
                rows={4}
                required
                value={manualPageText}
                onChange={(e) => setManualPageText(e.target.value)}
                placeholder="วางหรือพิมพ์ข้อความที่ตรวจสอบจากคู่มือจริง..."
                className="w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617] p-3 text-sm text-[#F1F6FF]"
              />
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualTextTarget(null)}
                className="min-h-[40px] rounded-xl border border-[#F1F6FF]/15 px-4 text-xs text-[#F1F6FF]/80"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={savingManualText}
                className="min-h-[40px] rounded-xl bg-[#00E5FF] px-4 text-xs font-semibold text-[#020617]"
              >
                {savingManualText ? 'กำลังบันทึก...' : 'บันทึกข้อความคู่มือ'}
              </button>
            </div>
          </form>
        )}

        {/* Imported Manuals List */}
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-[#F1F6FF]">
            เอกสารคู่มือในระบบ ({documents.length})
          </h2>

          {loading ? (
            <div className="py-8 text-center text-sm text-[#F1F6FF]/60">
              กำลังโหลดรายการเอกสาร...
            </div>
          ) : documents.length === 0 ? (
            <div className="rounded-2xl border border-[#F1F6FF]/12 bg-[#050B28]/60 p-6 text-center text-sm text-[#F1F6FF]/65">
              <BookOpen className="mx-auto mb-2 h-6 w-6 text-[#00E5FF]/70" />
              ยังไม่มีคู่มือรถยนต์ใน Knowledge Base คุณสามารถเลือกไฟล์ PDF ด้านบนเพื่อนำเข้าได้ทันที
            </div>
          ) : (
            documents.map((docItem) => {
              const isReady = docItem.status === 'ready';
              const isPartial = docItem.status === 'partial';
              const statusColor = isReady
                ? 'text-[#22C55E]'
                : isPartial
                ? 'text-[#F59E0B]'
                : docItem.status === 'processing'
                ? 'text-[#00E5FF]'
                : 'text-[#EF4444]';

              const statusText = isReady
                ? 'พร้อมใช้งาน'
                : isPartial
                ? 'พร้อมใช้งานบางส่วน'
                : docItem.status === 'processing'
                ? 'กำลังประมวลผล / ค้างอยู่'
                : 'ยังไม่พร้อมใช้งาน (อ่านข้อความไม่สำเร็จ)';

              return (
                <article
                  key={docItem.id}
                  className="rounded-2xl border border-[#00E5FF]/20 bg-[#050B28]/80 p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        {isReady ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
                        ) : (
                          <AlertTriangle className={`h-4 w-4 shrink-0 ${statusColor}`} />
                        )}
                        <span className={`font-medium ${statusColor}`}>{statusText}</span>
                        <span aria-hidden="true" className="text-[#F1F6FF]/40">·</span>
                        <span className="text-[#F1F6FF]/65">
                          เวอร์ชัน {docItem.manualVersion || 'ไม่ระบุ'}
                        </span>
                      </div>

                      <h3 className="mt-1.5 truncate text-base font-semibold text-[#F1F6FF]">
                        {docItem.documentName}
                      </h3>

                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#F1F6FF]/70">
                        <span>
                          รุ่นรถ: {docItem.vehicleModel || 'ไม่ระบุ'}
                          {docItem.vehicleVariant ? ` (${docItem.vehicleVariant})` : ''}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tech">
                          {docItem.processedPages}/{docItem.totalPages} หน้า
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tech">
                          {docItem.totalChunks} ส่วนข้อมูล
                        </span>
                      </div>

                      {docItem.errorMessage && (
                        <p className="mt-2 text-xs text-[#F59E0B]">
                          {docItem.errorMessage}
                          {docItem.failedPages && docItem.failedPages.length > 0
                            ? ` (ตัวอย่างหน้า: ${docItem.failedPages.slice(0, 10).join(', ')})`
                            : ''}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setManualTextTarget(docItem)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#00E5FF]/30 px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>เพิ่มข้อความเอง</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerNewVersionImport(docItem)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#F1F6FF]/15 px-3 py-1.5 text-xs font-medium text-[#F1F6FF]/85 hover:border-[#00E5FF]/40"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>นำเข้าเวอร์ชันใหม่</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(docItem)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#EF4444]/30 px-3 py-1.5 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>ลบ</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </section>

        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="ยืนยันการลบคู่มือออกจากฐานความรู้"
          description={`คุณต้องการลบเอกสาร "${deleteTarget?.documentName || ''}" พร้อมข้อมูลดัชนีทั้งหมดที่แยกไว้ใช่หรือไม่?`}
          confirmLabel="ลบเอกสาร"
          danger
          busy={deleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </div>
    </div>
  );
};
