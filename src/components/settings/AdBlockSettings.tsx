import { useEffect, useState } from 'react';
import type { AdBlockInfo } from '../../../shared/adblock';
import { Card, Toggle } from './Controls';
import { SiteList } from './SafetySettings';

export function AdBlockSettings() {
  const [info, setInfo] = useState<AdBlockInfo | null>(null);
  useEffect(() => void window.webcrm.adblock.info().then(setInfo), []);
  const problem = info && (info.problem ?? (info.version ? null : 'Không đọc được bộ lọc quảng cáo. Hãy cài lại WebCRM.'));
  return (
    <>
      {problem && <p role="alert" className="mb-5 rounded-xl bg-amber-500/15 px-4 py-3 text-sm">Chặn quảng cáo đang không chạy: {problem}</p>}
      <Card>
        <Toggle name="ads.block" label="Chặn quảng cáo" note="Chặn quảng cáo trên trang, trong video YouTube và cửa sổ quảng cáo bật ra khi bấm. Trang đang mở cần tải lại để áp dụng." />
      </Card>
      <Card title="Trang không chặn quảng cáo" note="Thêm vào đây khi một trang hiện sai hoặc đòi tắt chặn quảng cáo, hoặc khi bạn muốn ủng hộ trang đó."><SiteList name="ads.allowed" label="Tên trang không chặn quảng cáo" /></Card>
      <p className="px-1 text-xs text-slate-600 dark:text-slate-400">
        WebCRM lọc ngay trên máy, không gửi địa chỉ bạn mở đi đâu.
        {info?.version && ` Bộ lọc ngày ${new Date(`${info.version}Z`).toLocaleDateString('vi-VN')}, tự cập nhật.`} Nguồn: EasyList (The EasyList authors, easylist.to, giấy phép CC BY-SA 3.0) và hostsVN (giấy phép MIT).
      </p>
    </>
  );
}
