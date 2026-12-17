import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult: ((event: {
    resultIndex: number;
    results: ArrayLike<{
      isFinal: boolean;
      0: { transcript: string };
    }>;
  }) => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function useVoiceAssistant(options: {
  speechRate: number;
  preferredVoiceName?: string;
  onTranscriptUpdate: (text: string) => void;
  onVoiceError: (message: string) => void;
}) {
  const { speechRate, preferredVoiceName, onTranscriptUpdate, onVoiceError } = options;

  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const supportsVoiceInput = Boolean(getSpeechRecognitionCtor());
  const supportsVoiceOutput =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    if (!supportsVoiceOutput) return;

    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        setAvailableVoices(voices);
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, [supportsVoiceOutput]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
      }
      if (supportsVoiceOutput) {
        window.speechSynthesis.cancel();
      }
    };
  }, [supportsVoiceOutput]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onVoiceError(
        'เบราว์เซอร์นี้ไม่รองรับการรับคำสั่งเสียง (Web Speech API) กรุณาพิมพ์ข้อความแทน'
      );
      return;
    }

    if (supportsVoiceOutput && window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      setSpeakingMessageId(null);
    }

    try {
      const recognition = new Ctor();
      recognition.lang = 'th-TH';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i++) {
          transcript += event.results[i][0]?.transcript || '';
        }
        onTranscriptUpdate(transcript.trim());
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        const errCode = event?.error || '';
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          onVoiceError('กรุณาอนุญาตสิทธิ์การใช้ไมโครโฟนในเบราว์เซอร์ก่อนใช้งานคำสั่งเสียง');
        } else if (errCode === 'network') {
          onVoiceError('ระบบรับเสียงต้องการการเชื่อมต่ออินเทอร์เน็ตของเบราว์เซอร์');
        } else if (errCode !== 'aborted' && errCode !== 'no-speech') {
          onVoiceError('ไม่สามารถรับเสียงได้ในขณะนี้ กรุณาลองใหม่หรือพิมพ์ข้อความ');
        }
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      onVoiceError('ไม่สามารถเปิดไมโครโฟนได้ในขณะนี้');
    }
  }, [onTranscriptUpdate, onVoiceError, supportsVoiceOutput]);

  const stopSpeaking = useCallback(() => {
    if (!supportsVoiceOutput) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
    setSpeakingMessageId(null);
  }, [supportsVoiceOutput]);

  const speakText = useCallback(
    (rawText: string, messageId?: string) => {
      if (!supportsVoiceOutput) {
        onVoiceError('อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง');
        return;
      }

      // Clean markdown characters for clearer natural Thai speech
      const cleanText = rawText
        .replace(/[#*_`>|]/g, ' ')
        .replace(/\[(.*?)\]\(.*?\)/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();

      if (!cleanText) return;

      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = 'th-TH';
      utterance.rate = Math.min(2.0, Math.max(0.5, speechRate || 1.0));

      const chosenVoice =
        availableVoices.find((v) => v.name === preferredVoiceName) ||
        availableVoices.find((v) => v.lang.toLowerCase().startsWith('th')) ||
        null;

      if (chosenVoice) {
        utterance.voice = chosenVoice;
      }

      utterance.onstart = () => {
        setIsSpeaking(true);
        setSpeakingMessageId(messageId || null);
      };
      utterance.onend = () => {
        setIsSpeaking(false);
        setSpeakingMessageId(null);
      };
      utterance.onerror = () => {
        setIsSpeaking(false);
        setSpeakingMessageId(null);
      };

      window.speechSynthesis.speak(utterance);
    },
    [availableVoices, onVoiceError, preferredVoiceName, speechRate, supportsVoiceOutput]
  );

  return {
    supportsVoiceInput,
    supportsVoiceOutput,
    isListening,
    isSpeaking,
    speakingMessageId,
    availableVoices,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
  };
}
