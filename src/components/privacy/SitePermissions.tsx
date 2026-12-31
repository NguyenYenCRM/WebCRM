import { useEffect, useState } from 'react';
import type { SiteSetting } from '../../../shared/privacy';
import { SettingRow } from './SettingRow';

export function SitePermissions() {
  const [list, setList] = useState<SiteSetting[] | null>(null);
  useEffect(() => void window.webcrm.permissions.list().then(setList), []);
  if (!list) return null;
  const sites = [...Map.groupBy(list, (s) => s.origin)];
  return (
    <div className="py-3">
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Những lựa chọn bạn đã lưu. Website chưa có ở đây sẽ phải hỏi trước. Chọn "Hỏi" để quên lựa chọn cũ.
      </p>
      {sites.length === 0 && <p className="mt-6 mb-4 text-center text-sm text-slate-600 dark:text-slate-400">Chưa có website nào được cấp hoặc bị chặn quyền.</p>}
      {sites.map(([origin, settings]) => (
        <section key={origin} className="mt-4">
          <h3 className="truncate text-sm font-semibold">{origin.replace(/^https:\/\//, '')}</h3>
          <ul>
            {settings.map((s) => (
              <SettingRow
                key={s.permission}
                setting={s}
                onChange={(decision) => {
                  setList(list.map((x) => (x === s ? { ...s, decision } : x)));
                  void window.webcrm.permissions.set(s.origin, s.permission, decision);
                }}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
