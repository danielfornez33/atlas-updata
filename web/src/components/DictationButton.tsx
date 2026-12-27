import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: { transcript?: string };
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognizerCtor = new () => SpeechRecognitionLike;

function recognizerCtor(): SpeechRecognizerCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognizerCtor;
    webkitSpeechRecognition?: SpeechRecognizerCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function DictationButton({
  onText,
  label = 'Dictar',
  className = '',
}: {
  onText: (text: string) => void;
  label?: string;
  className?: string;
}) {
  const Ctor = recognizerCtor();
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  if (!Ctor) return null;

  const toggle = () => {
    if (listening) {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'es-VE';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (event) => {
        let text = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (result.isFinal) text += result[0]?.transcript ?? '';
        }
        if (text.trim()) onTextRef.current(text.trim());
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  return (
    <button
      type="button"
      className={`btn btn-xs btn-ghost ${className}`}
      onClick={toggle}
      title={listening ? 'Detener dictado' : 'Dictar texto por voz'}
    >
      {listening ? <Square className="h-3 w-3 text-rose-400" /> : <Mic className="h-3 w-3" />}
      {listening ? 'Detener' : label}
    </button>
  );
}
