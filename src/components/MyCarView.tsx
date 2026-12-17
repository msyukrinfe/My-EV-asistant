import React, { useState } from 'react';
import { Car, Check, Edit3, Plus, Trash2, PhoneCall } from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import type { VehicleProfile } from '../types';

interface MyCarViewProps {
  vehicles: VehicleProfile[];
  loading: boolean;
  onSaveVehicle: (
    data: Omit<VehicleProfile, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    }
  ) => Promise<void>;
  onDeleteVehicle: (vehicleId: string) => Promise<void>;
  onSetPrimaryVehicle: (vehicle: VehicleProfile) => Promise<void>;
}

const EMPTY_FORM = {
  nickname: '',
  brand: '',
  model: '',
  variant: '',
  modelYear: '',
  color: '',
  deliveryDate: '',
  batteryCapacityKwh: '',
  batteryType: '',
  acChargePowerKw: '',
  dcChargePowerKw: '',
  standardRangeKm: '',
  latestOdometerKm: '',
  warrantyInfo: '',
  serviceCenterPhone: '',
  emergencyPhone: '',
  notes: '',
  isPrimary: true,
};

function displayOrUnspecified(val?: string, suffix = ''): string {
  const clean = (val || '').trim();
  if (!clean) return 'ยังไม่ได้ระบุ';
  return suffix ? `${clean} ${suffix}` : clean;
}

export const MyCarView: React.FC<MyCarViewProps> = ({
  vehicles,
  loading,
  onSaveVehicle,
  onDeleteVehicle,
  onSetPrimaryVehicle,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<VehicleProfile | null>(null);
  const [deleting, setDeleting] = useState(false);

  const startAdd = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, isPrimary: vehicles.length === 0 });
    setFormError('');
    setShowForm(true);
  };

  const startEdit = (v: VehicleProfile) => {
    setEditingId(v.id);
    setForm({
      nickname: v.nickname || '',
      brand: v.brand || '',
      model: v.model || '',
      variant: v.variant || '',
      modelYear: v.modelYear || '',
      color: v.color || '',
      deliveryDate: v.deliveryDate || '',
      batteryCapacityKwh: v.batteryCapacityKwh || '',
      batteryType: v.batteryType || '',
      acChargePowerKw: v.acChargePowerKw || '',
      dcChargePowerKw: v.dcChargePowerKw || '',
      standardRangeKm: v.standardRangeKm || '',
      latestOdometerKm: v.latestOdometerKm || '',
      warrantyInfo: v.warrantyInfo || '',
      serviceCenterPhone: v.serviceCenterPhone || '',
      emergencyPhone: v.emergencyPhone || '',
      notes: v.notes || '',
      isPrimary: Boolean(v.isPrimary),
    });
    setFormError('');
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.brand.trim() || !form.model.trim()) {
      setFormError('กรุณาระบุยี่ห้อและรุ่นรถอย่างน้อย 2 ช่องนี้');
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      await onSaveVehicle({
        id: editingId || undefined,
        ...form,
      });
      setShowForm(false);
      setEditingId(null);
    } catch {
      setFormError('ไม่สามารถบันทึกข้อมูลรถยนต์ได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteVehicle(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-5 pb-24 lg:pb-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-[#F1F6FF] sm:text-2xl">
              My Car Profile
            </h1>
            <p className="mt-1 text-xs text-[#F1F6FF]/65 sm:text-sm">
              ข้อมูลรถยนต์ไฟฟ้าส่วนตัวสำหรับให้ EVO อ้างอิงในการตอบคำถาม (ไม่ส่งเบอร์โทรหรือข้อมูลส่วนบุคคลให้ AI)
            </p>
          </div>

          {!showForm && (
            <button
              type="button"
              onClick={startAdd}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#020617] transition-colors hover:bg-[#00E5FF]/90"
            >
              <Plus className="h-4 w-4" />
              <span>เพิ่มรถยนต์</span>
            </button>
          )}
        </div>

        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-[#00E5FF]/30 bg-[#050B28]/90 p-5 shadow-xl sm:p-6"
          >
            <h2 className="text-base font-semibold text-[#F1F6FF]">
              {editingId ? 'แก้ไขข้อมูลรถยนต์' : 'เพิ่มข้อมูลรถยนต์คันใหม่'}
            </h2>

            {formError && (
              <p className="mt-3 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#EF4444]">
                {formError}
              </p>
            )}

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <InputField
                label="ชื่อเล่นรถ"
                value={form.nickname}
                onChange={(v) => setForm({ ...form, nickname: v })}
                placeholder="เช่น รถคู่ใจ"
              />
              <InputField
                label="ยี่ห้อ *"
                value={form.brand}
                onChange={(v) => setForm({ ...form, brand: v })}
                placeholder="เช่น BYD, MG, Deepal, Tesla"
                required
              />
              <InputField
                label="รุ่น *"
                value={form.model}
                onChange={(v) => setForm({ ...form, model: v })}
                placeholder="เช่น Atto 3, Dolphin, Model Y"
                required
              />
              <InputField
                label="รุ่นย่อย"
                value={form.variant}
                onChange={(v) => setForm({ ...form, variant: v })}
                placeholder="เช่น Extended Range"
              />
              <InputField
                label="Model Year"
                value={form.modelYear}
                onChange={(v) => setForm({ ...form, modelYear: v })}
                placeholder="เช่น 2025"
              />
              <InputField
                label="สีรถ"
                value={form.color}
                onChange={(v) => setForm({ ...form, color: v })}
                placeholder="เช่น ขาวมุก"
              />
              <InputField
                label="วันที่รับรถ"
                type="date"
                value={form.deliveryDate}
                onChange={(v) => setForm({ ...form, deliveryDate: v })}
              />
              <InputField
                label="ขนาดแบตเตอรี่ (kWh)"
                value={form.batteryCapacityKwh}
                onChange={(v) => setForm({ ...form, batteryCapacityKwh: v })}
                placeholder="เช่น 60.48"
              />
              <InputField
                label="ประเภทแบตเตอรี่"
                value={form.batteryType}
                onChange={(v) => setForm({ ...form, batteryType: v })}
                placeholder="เช่น LFP, NMC"
              />
              <InputField
                label="กำลังชาร์จ AC สูงสุด (kW)"
                value={form.acChargePowerKw}
                onChange={(v) => setForm({ ...form, acChargePowerKw: v })}
                placeholder="เช่น 7 หรือ 11"
              />
              <InputField
                label="กำลังชาร์จ DC สูงสุด (kW)"
                value={form.dcChargePowerKw}
                onChange={(v) => setForm({ ...form, dcChargePowerKw: v })}
                placeholder="เช่น 88"
              />
              <InputField
                label="ระยะทางมาตรฐาน (กม.)"
                value={form.standardRangeKm}
                onChange={(v) => setForm({ ...form, standardRangeKm: v })}
                placeholder="เช่น 480 (NEDC)"
              />
              <InputField
                label="เลขไมล์ที่บันทึกล่าสุด (กม.)"
                value={form.latestOdometerKm}
                onChange={(v) => setForm({ ...form, latestOdometerKm: v })}
                placeholder="เช่น 12500"
              />
              <InputField
                label="เบอร์ศูนย์บริการ"
                value={form.serviceCenterPhone}
                onChange={(v) => setForm({ ...form, serviceCenterPhone: v })}
                placeholder="เช่น 02-xxx-xxxx"
              />
              <InputField
                label="เบอร์ช่วยเหลือฉุกเฉิน"
                value={form.emergencyPhone}
                onChange={(v) => setForm({ ...form, emergencyPhone: v })}
                placeholder="เช่น 1xxx หรือเบอร์รถยก"
              />
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#F1F6FF]/80">
                  ข้อมูลการรับประกัน
                </label>
                <textarea
                  rows={2}
                  value={form.warrantyInfo}
                  onChange={(e) => setForm({ ...form, warrantyInfo: e.target.value })}
                  placeholder="เช่น รับประกันตัวรถ 6 ปี / แบตเตอรี่ 8 ปี"
                  className="w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617]/80 px-3.5 py-2.5 text-sm text-[#F1F6FF] placeholder:text-[#F1F6FF]/35 focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#F1F6FF]/80">
                  หมายเหตุเพิ่มเติม
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="บันทึกส่วนตัวเกี่ยวกับการดูแลรถ"
                  className="w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617]/80 px-3.5 py-2.5 text-sm text-[#F1F6FF] placeholder:text-[#F1F6FF]/35 focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-sm text-[#F1F6FF]/90">
                <input
                  type="checkbox"
                  checked={form.isPrimary}
                  onChange={(e) => setForm({ ...form, isPrimary: e.target.checked })}
                  className="h-4 w-4 accent-[#00E5FF]"
                />
                <span>ตั้งเป็นรถหลักสำหรับให้ EVO ใช้ตอบคำถาม</span>
              </label>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                }}
                className="min-h-[44px] rounded-xl border border-[#F1F6FF]/15 px-4 py-2 text-sm text-[#F1F6FF]/85 hover:bg-[#F1F6FF]/5"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] rounded-xl bg-[#00E5FF] px-5 py-2 text-sm font-semibold text-[#020617] disabled:opacity-50"
              >
                {saving ? 'กำลังบันทึก...' : 'บันทึกข้อมูลรถ'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="py-12 text-center text-sm text-[#F1F6FF]/60">
            กำลังโหลดข้อมูลรถยนต์...
          </div>
        ) : vehicles.length === 0 && !showForm ? (
          <div className="rounded-2xl border border-[#00E5FF]/20 bg-[#050B28]/70 p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0B2474]/60 text-[#00E5FF]">
              <Car className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-[#F1F6FF]">
              ยังไม่มีข้อมูลรถยนต์ส่วนตัว
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#F1F6FF]/70 sm:text-sm">
              เพิ่มข้อมูลรุ่นรถ ขนาดแบตเตอรี่ และกำลังชาร์จของรถคุณเพื่อให้ EVO
              ช่วยตอบคำถามได้ตรงกับรถของคุณมากยิ่งขึ้น
            </p>
            <button
              type="button"
              onClick={startAdd}
              className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#00E5FF] px-5 py-2.5 text-sm font-semibold text-[#020617]"
            >
              <Plus className="h-4 w-4" />
              <span>เพิ่มข้อมูลรถคันแรก</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {vehicles.map((v) => (
              <article
                key={v.id}
                className="rounded-2xl border border-[#00E5FF]/20 bg-[#050B28]/80 p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#00E5FF]">
                      <span>{v.isPrimary ? 'รถหลักที่ใช้งานอยู่' : 'รถที่บันทึกไว้'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Model Year: {displayOrUnspecified(v.modelYear)}</span>
                    </div>
                    <h3 className="font-display mt-1 text-lg font-bold text-[#F1F6FF]">
                      {v.brand} {v.model}
                      {v.variant ? ` ${v.variant}` : ''}
                    </h3>
                    <p className="text-xs text-[#F1F6FF]/65">
                      ชื่อเล่นรถ: {displayOrUnspecified(v.nickname)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!v.isPrimary && (
                      <button
                        type="button"
                        onClick={() => onSetPrimaryVehicle(v)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#00E5FF]/30 px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>ตั้งเป็นรถหลัก</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEdit(v)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#F1F6FF]/15 px-3 py-1.5 text-xs font-medium text-[#F1F6FF]/85 hover:border-[#00E5FF]/40"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>แก้ไข</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(v)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#EF4444]/30 px-3 py-1.5 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>ลบ</span>
                    </button>
                  </div>
                </div>

                <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-[#F1F6FF]/10 pt-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <SpecItem label="สีรถ" value={displayOrUnspecified(v.color)} />
                  <SpecItem label="วันที่รับรถ" value={displayOrUnspecified(v.deliveryDate)} />
                  <SpecItem
                    label="ขนาดแบตเตอรี่"
                    value={displayOrUnspecified(v.batteryCapacityKwh, 'kWh')}
                  />
                  <SpecItem label="ประเภทแบตเตอรี่" value={displayOrUnspecified(v.batteryType)} />
                  <SpecItem
                    label="กำลังชาร์จ AC"
                    value={displayOrUnspecified(v.acChargePowerKw, 'kW')}
                  />
                  <SpecItem
                    label="กำลังชาร์จ DC"
                    value={displayOrUnspecified(v.dcChargePowerKw, 'kW')}
                  />
                  <SpecItem
                    label="ระยะทางมาตรฐาน"
                    value={displayOrUnspecified(v.standardRangeKm, 'กม.')}
                  />
                  <SpecItem
                    label="เลขไมล์ล่าสุด"
                    value={displayOrUnspecified(v.latestOdometerKm, 'กม.')}
                  />
                  <SpecItem label="การรับประกัน" value={displayOrUnspecified(v.warrantyInfo)} />
                  <SpecItem
                    label="เบอร์ศูนย์บริการ"
                    value={displayOrUnspecified(v.serviceCenterPhone)}
                  />
                  <SpecItem
                    label="เบอร์ช่วยเหลือฉุกเฉิน"
                    value={displayOrUnspecified(v.emergencyPhone)}
                  />
                  <SpecItem label="หมายเหตุ" value={displayOrUnspecified(v.notes)} />
                </dl>

                {(v.serviceCenterPhone || v.emergencyPhone) && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-[#F1F6FF]/10 pt-3">
                    {v.serviceCenterPhone && (
                      <a
                        href={`tel:${v.serviceCenterPhone}`}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#00E5FF]/25 bg-[#0B2474]/30 px-3 py-1.5 text-xs font-medium text-[#F1F6FF]"
                      >
                        <PhoneCall className="h-3.5 w-3.5 text-[#00E5FF]" />
                        <span>โทรศูนย์บริการ ({v.serviceCenterPhone})</span>
                      </a>
                    )}
                    {v.emergencyPhone && (
                      <a
                        href={`tel:${v.emergencyPhone}`}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-1.5 text-xs font-medium text-[#F1F6FF]"
                      >
                        <PhoneCall className="h-3.5 w-3.5 text-[#EF4444]" />
                        <span>โทรฉุกเฉิน ({v.emergencyPhone})</span>
                      </a>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}

        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="ยืนยันการลบข้อมูลรถยนต์"
          description={`คุณต้องการลบข้อมูลรถ ${deleteTarget?.brand || ''} ${deleteTarget?.model || ''} ใช่หรือไม่? การดำเนินการนี้ไม่สามารถย้อนกลับได้`}
          confirmLabel="ลบข้อมูลรถ"
          danger
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </div>
    </div>
  );
};

const InputField: React.FC<{
  label: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  type?: string;
  required?: boolean;
}> = ({ label, value, onChange, placeholder, type = 'text', required }) => (
  <div>
    <label className="mb-1.5 block text-xs font-medium text-[#F1F6FF]/80">
      {label}
    </label>
    <input
      type={type}
      required={required}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="min-h-[44px] w-full rounded-xl border border-[#00E5FF]/20 bg-[#020617]/80 px-3.5 py-2 text-sm text-[#F1F6FF] placeholder:text-[#F1F6FF]/35 focus:border-[#00E5FF] focus:outline-none"
    />
  </div>
);

const SpecItem: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div>
    <dt className="text-[#F1F6FF]/55">{label}</dt>
    <dd className="mt-0.5 font-medium text-[#F1F6FF]">{value}</dd>
  </div>
);
