import { useEffect, useState } from 'react';
import type { LibraryTopic } from '../../shared/library';

/** Đọc dữ liệu qua IPC và tự đọc lại khi main báo chủ đề đó đã đổi. `load` và danh sách chủ đề phải ổn định. */
export function useLibrary<T>(topic: LibraryTopic | readonly LibraryTopic[], load: () => Promise<T>): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let latest = 0;
    const refresh = (): void => {
      const id = ++latest;
      void load().then((value) => {
        if (id === latest) setData(value);
      });
    };
    refresh();
    const stop = window.webcrm.onLibraryChanged((changed) => {
      if (topic === changed || topic.includes(changed)) refresh();
    });
    return () => {
      latest = -1;
      stop();
    };
  }, [topic, load]);
  return data;
}
