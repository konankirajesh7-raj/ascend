'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/**
 * Speech to text. The browser's own recognition first (Chrome, Edge, Safari):
 * free, instant, and the words appear while you speak. Where there is none
 * (Firefox, Brave), a short recording is sent to /api/capture/transcribe.
 */

type Status = 'idle' | 'listening' | 'recording' | 'transcribing';

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionConstructor = new () => Recognition;

const MAX_RECORDING_MS = 60_000;

const noSubscription = () => () => undefined;

function recognitionClass(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in the browser’s site settings and try again.',
  'service-not-allowed': 'Microphone access is blocked. Allow it in the browser’s site settings and try again.',
  'no-speech': 'No speech was heard. Tap the mic and try again.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech recognition needs a connection. Check your internet and try again.',
};

/**
 * Android Chrome repeats itself in continuous mode: each final result holds
 * everything said so far ("buy", "buy milk", "buy milk tomorrow"). Keep the
 * longest version of a run instead of gluing them together.
 */
export function joinFinals(finals: string[]): string {
  const kept: string[] = [];
  for (const raw of finals) {
    const text = raw.trim();
    if (!text) continue;
    const last = kept.at(-1);
    if (last && text.toLowerCase().startsWith(last.toLowerCase())) kept[kept.length - 1] = text;
    else if (!last || !last.toLowerCase().startsWith(text.toLowerCase())) kept.push(text);
  }
  return kept.join(' ');
}

export function useSpeechInput(options: {
  language: 'en' | 'te';
  /** Called as words arrive (browser recognition only). */
  onInterim: (text: string) => void;
  /** Called once with everything said, when listening ends. */
  onDone: (text: string) => void;
  onError: (message: string) => void;
}) {
  const [status, setStatus] = useState<Status>('idle');
  const recognition = useRef<Recognition | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stopTimer = useRef<number | null>(null);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  // False on the server and during hydration, so the mic button never causes a mismatch.
  const supported = useSyncExternalStore(
    noSubscription,
    () => Boolean(recognitionClass()) || 'MediaRecorder' in window,
    () => false,
  );

  const listen = useCallback(() => {
    const Klass = recognitionClass();
    if (!Klass) return false;
    const rec = new Klass();
    rec.lang = latest.current.language === 'te' ? 'te-IN' : 'en-IN';
    rec.interimResults = true;
    rec.continuous = true;
    let heard = '';
    let failed = false;
    rec.onresult = (event) => {
      const finals: string[] = [];
      let interim = '';
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finals.push(result[0].transcript);
        else interim += result[0].transcript;
      }
      heard = joinFinals(finals);
      latest.current.onInterim(`${heard} ${interim}`.trim());
    };
    rec.onerror = (event) => {
      if (event.error === 'aborted') return;
      failed = true;
      latest.current.onError(ERRORS[event.error] ?? 'Speech recognition stopped. Try again, or type instead.');
    };
    rec.onend = () => {
      recognition.current = null;
      setStatus('idle');
      if (!failed && heard.trim()) latest.current.onDone(heard.trim());
    };
    recognition.current = rec;
    rec.start();
    setStatus('listening');
    return true;
  }, []);

  const record = useCallback(async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      latest.current.onError(ERRORS['not-allowed']);
      return;
    }
    const chunks: Blob[] = [];
    const media = new MediaRecorder(stream);
    media.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    media.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop());
      if (stopTimer.current) window.clearTimeout(stopTimer.current);
      recorder.current = null;
      const blob = new Blob(chunks, { type: media.mimeType || 'audio/webm' });
      if (blob.size < 1000) {
        setStatus('idle');
        latest.current.onError(ERRORS['no-speech']);
        return;
      }
      setStatus('transcribing');
      try {
        const form = new FormData();
        form.append('audio', blob, 'voice');
        form.append('language', latest.current.language);
        const response = await fetch('/api/capture/transcribe', { method: 'POST', body: form });
        const payload = (await response.json().catch(() => ({}))) as { text?: string; error?: string };
        if (!response.ok || !payload.text) throw new Error(payload.error ?? 'The recording could not be understood.');
        latest.current.onDone(payload.text);
      } catch (error) {
        latest.current.onError(error instanceof Error ? error.message : 'The recording could not be understood.');
      } finally {
        setStatus('idle');
      }
    };
    recorder.current = media;
    media.start();
    setStatus('recording');
    stopTimer.current = window.setTimeout(() => media.state === 'recording' && media.stop(), MAX_RECORDING_MS);
  }, []);

  const start = useCallback(() => {
    if (status !== 'idle') return;
    if (!listen()) void record();
  }, [listen, record, status]);

  /** Stops listening; what was said so far is still used. */
  const stop = useCallback(() => {
    recognition.current?.stop();
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  /** Stops and throws away what was said. */
  const cancel = useCallback(() => {
    if (recognition.current) {
      recognition.current.onend = () => setStatus('idle');
      recognition.current.abort();
      recognition.current = null;
    }
    const media = recorder.current;
    if (media?.state === 'recording') {
      if (stopTimer.current) window.clearTimeout(stopTimer.current);
      media.onstop = () => {
        media.stream.getTracks().forEach((track) => track.stop());
        recorder.current = null;
        setStatus('idle');
      };
      media.stop();
    }
  }, []);

  useEffect(() => () => cancel(), [cancel]);

  return { status, supported, start, stop, cancel };
}
