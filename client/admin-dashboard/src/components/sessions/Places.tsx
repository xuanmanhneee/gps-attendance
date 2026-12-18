import { useEffect, useState } from 'react';
import type { AttendancePlace } from '@gps-attendance/shared';
import { httpClient } from '../../api/http';
import { toast } from 'react-toastify';
import { useLocale } from '../../hooks/useLocale';

const path = '/v2/attendance-sessions/places';
const blank = { name: '', address: '', notes: '', active: true };
export function Places({
  latitude,
  longitude,
  radius,
  apply,
}: {
  latitude: number;
  longitude: number;
  radius: number;
  apply: (place: AttendancePlace) => void;
}) {
  const vi = useLocale().locale === 'vi';
  const [items, setItems] = useState<AttendancePlace[]>([]);
  const [id, select] = useState(0);
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void httpClient
      .getFresh<AttendancePlace[]>(path)
      .then(setItems, () =>
        toast.error(vi ? 'Không tải được địa điểm' : 'Unable to load places'),
      );
  }, [vi]);
  async function save() {
    setSaving(true);
    try {
      const original = items.find((row) => row.id === id);
      const body =
        original && !original.active
          ? {
              ...form,
              latitude: original.latitude,
              longitude: original.longitude,
              radius: original.radius,
            }
          : { ...form, latitude, longitude, radius };
      const item = id
        ? await httpClient.patch<AttendancePlace>(path + '/' + id, body)
        : await httpClient.post<AttendancePlace>(path, body);
      setItems((old) => [...old.filter((row) => row.id !== item.id), item]);
      select(item.id);
      toast.success(vi ? 'Đã lưu địa điểm' : 'Place saved');
    } catch {
      toast.error(
        vi
          ? 'Kiểm tra tên, tọa độ và bán kính'
          : 'Check name, coordinates and radius',
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-2 rounded-xl border border-line p-3 text-sm">
      <select
        disabled={saving}
        className="w-full bg-surface p-2"
        value={id}
        onChange={(event) => {
          const item = items.find(
            (row) => row.id === Number(event.target.value),
          );
          select(item?.id ?? 0);
          if (!item) {
            setForm(blank);
            return;
          }
          const { name, address, notes, active } = item;
          setForm({ name, address, notes, active });
          if (active) apply(item);
        }}
      >
        <option value="0">
          {vi ? 'Chọn địa điểm hoặc dùng bản đồ' : 'Choose a place or use map'}
        </option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name} {item.active ? item.address : '(×)'}
          </option>
        ))}
      </select>
      <details>
        <summary>
          {vi
            ? 'Quản lý địa điểm theo tọa độ và bán kính bên dưới'
            : 'Manage places using coordinates and radius below'}
        </summary>
        {(['name', 'address', 'notes'] as const).map((key, i) => (
          <label className="block my-2" key={key}>
            {
              (vi
                ? ['Tên', 'Địa chỉ', 'Ghi chú']
                : ['Name', 'Address', 'Notes'])[i]
            }{' '}
            <input
              className="w-full rounded border border-line bg-surface p-2"
              value={form[key]}
              onChange={(event) =>
                setForm({ ...form, [key]: event.target.value })
              }
            />
          </label>
        ))}
        <label>
          <input
            type="checkbox"
            checked={form.active}
            onChange={(event) =>
              setForm({ ...form, active: event.target.checked })
            }
          />{' '}
          {vi ? 'Đang sử dụng' : 'Active'}
        </label>
        <button
          type="button"
          disabled={saving || !form.name.trim()}
          className="ml-4 font-bold text-accent-strong"
          onClick={save}
        >
          {vi ? 'Lưu địa điểm' : 'Save place'}
        </button>
      </details>
    </div>
  );
}
