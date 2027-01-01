import { useCallback, useEffect, useRef, useState } from 'react';

const VIETNAMESE = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi;

/** Ngôn ngữ thật của bài: nhiều trang tiếng Việt khai lang="en". */
export function speechLang(text: string, declared: string): string {
  return (text.match(VIETNAMESE)?.length ?? 0) > text.length / 50 ? 'vi' : declared.slice(0, 2).toLowerCase() || 'en';
}

/** Giọng đọc cắt câu dài khoảng 15 giây, nên đọc từng câu một. */
export function sentences(text: string): string[] {
  return (text.match(/[^.!?…;:]+[.!?…;:]*["”’)\]]*\s*/g) ?? [text]).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

export type SpeechState = 'stopped' | 'playing' | 'paused';

/** Đọc to bằng giọng có sẵn của hệ điều hành; không gửi bài viết đi đâu. `parts`: chữ của từng khối, rỗng thì bỏ qua. */
export function useReadAloud(parts: string[], lang: string, rate: number) {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [state, setState] = useState<SpeechState>('stopped');
  const [current, setCurrent] = useState(-1);
  /** Tăng lên mỗi lần dừng, để sự kiện của câu cũ không đọc tiếp. */
  const turn = useRef(0);
  const place = useRef({ part: 0, sentence: 0 });

  useEffect(() => {
    const pick = (): void => {
      // Giọng trên máy trước: giọng mạng của Chromium cần khóa dịch vụ mà WebCRM không có.
      const fitting = speechSynthesis.getVoices().filter((v) => v.lang.slice(0, 2).toLowerCase() === lang && v.localService);
      const found = fitting.find((v) => v.default) ?? fitting[0] ?? null;
      // macOS báo danh sách giọng nhiều lần, mỗi lần là các đối tượng mới; cùng một giọng mà đổi đối tượng thì câu đang đọc bị đọc lại.
      setVoice((old) => (old && old.voiceURI === found?.voiceURI ? old : found));
    };
    pick();
    speechSynthesis.addEventListener('voiceschanged', pick);
    return () => speechSynthesis.removeEventListener('voiceschanged', pick);
  }, [lang]);

  const halt = useCallback((): void => {
    turn.current++;
    speechSynthesis.cancel();
  }, []);

  const run = useCallback((part: number, sentence: number): void => {
    const mine = ++turn.current;
    const next = (p: number, s: number): void => {
      if (mine !== turn.current) return;
      while (p < parts.length && !sentences(parts[p]!)[s]) { p++; s = 0; }
      if (p >= parts.length) {
        place.current = { part: 0, sentence: 0 };
        setCurrent(-1);
        return setState('stopped');
      }
      place.current = { part: p, sentence: s };
      setCurrent(p);
      const speech = new SpeechSynthesisUtterance(sentences(parts[p]!)[s]);
      speech.voice = voice;
      speech.lang = voice?.lang ?? lang;
      speech.rate = rate;
      speech.onend = () => next(p, s + 1);
      speech.onerror = () => {
        if (mine === turn.current) setState('paused');
      };
      speechSynthesis.speak(speech);
    };
    setState('playing');
    next(part, sentence);
  }, [parts, voice, lang, rate]);

  const play = useCallback((from?: number): void => {
    halt();
    run(from ?? place.current.part, from === undefined ? place.current.sentence : 0);
  }, [halt, run]);
  const pause = useCallback((): void => {
    halt();
    setState('paused');
  }, [halt]);
  const stop = useCallback((): void => {
    halt();
    place.current = { part: 0, sentence: 0 };
    setCurrent(-1);
    setState('stopped');
  }, [halt]);

  // Đổi tốc độ khi đang đọc: đọc lại câu hiện tại với tốc độ mới.
  const playing = useRef(false);
  playing.current = state === 'playing';
  useEffect(() => {
    if (playing.current) play();
  }, [rate, play]);
  useEffect(() => halt, [halt]);

  return { available: voice !== null, state, current, play, pause, stop };
}
