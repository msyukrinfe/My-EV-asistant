import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  InteractionWebRTCConnection,
  InteractionWebRTCTransport,
  InteractionWebSocketConnection,
  ServerEvent,
} from '@google/genai';
import {
  ApiClientError,
  createLiveSessionApi,
  endLiveSessionApi,
  executeLiveRagToolApi,
  fetchLiveStatusApi,
} from '../services/apiClient';
import { appendChatTurn, createConversation } from '../services/firestoreService';
import type {
  EvoLiveState,
  LiveQuotaSnapshot,
  LiveTranscriptTurn,
  LiveTransportMode,
  ManualCitation,
  VehicleProfile,
} from '../types';

interface UseEvoLiveVoiceOptions {
  uid: string;
  isOnline: boolean;
  activeVehicle: VehicleProfile | null;
  onLiveUsageChange?: (usage: LiveQuotaSnapshot) => void;
  onConversationSaved?: (conversationId: string) => void;
}

interface TranscriptStreamBuffer {
  turnId: string;
  role: 'user' | 'assistant';
  committedText: string;
  interimText: string;
  persisted: boolean;
}

const PCM_INPUT_RATE = 16000;
const PCM_OUTPUT_RATE = 24000;

function downsampleToInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === PCM_INPUT_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / PCM_INPUT_RATE;
  const newLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count += 1;
    }
    const sample = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToFloat32Pcm16(b64: string): Float32Array {
  const binary = atob(b64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(byteLen / 2);
  const out = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

function computeAnalyserRms(analyser: AnalyserNode | null, buf: Uint8Array<ArrayBuffer>): number {
  if (!analyser) return 0;
  analyser.getByteTimeDomainData(buf);
  let sumSq = 0;
  for (let i = 0; i < buf.length; i++) {
    const centered = (buf[i] - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = Math.sqrt(sumSq / buf.length);
  return Math.min(1, rms * 3.2);
}

export function useEvoLiveVoice({
  uid,
  isOnline,
  activeVehicle,
  onLiveUsageChange,
  onConversationSaved,
}: UseEvoLiveVoiceOptions) {
  const [liveState, setLiveState] = useState<EvoLiveState>('disconnected');
  const [transportMode, setTransportMode] = useState<LiveTransportMode>('none');
  const [isMuted, setIsMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [maxSessionSeconds, setMaxSessionSeconds] = useState(300);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [quotaBlocked, setQuotaBlocked] = useState(false);
  const [liveUsage, setLiveUsage] = useState<LiveQuotaSnapshot | null>(null);
  const [liveModel, setLiveModel] = useState<string>('gemini-live-duplex-1');
  const [transcripts, setTranscripts] = useState<LiveTranscriptTurn[]>([]);
  const [activeCitations, setActiveCitations] = useState<ManualCitation[]>([]);
  const [micLevel, setMicLevel] = useState(0);
  const [speakerLevel, setSpeakerLevel] = useState(0);
  const [isToolSearching, setIsToolSearching] = useState(false);

  const isSupportedBrowser =
    typeof window !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    Boolean(window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) &&
    typeof RTCPeerConnection !== 'undefined';

  // Mutable refs for live teardown and real-time event loop
  const activeInteractionIdRef = useRef<string | null>(null);
  const connRef = useRef<InteractionWebRTCConnection | InteractionWebSocketConnection | null>(null);
  const webrtcTransportRef = useRef<InteractionWebRTCTransport | null>(null);
  const audioElemRef = useRef<HTMLAudioElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const speakerAnalyserRef = useRef<AnalyserNode | null>(null);
  const remoteStreamAttachedRef = useRef<MediaStream | null>(null);
  const workletNodeRef = useRef<AudioNode | null>(null);
  const activePlaybackSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlayTimeRef = useRef<number>(0);

  const isMutedRef = useRef(false);
  const stoppingRef = useRef(false);
  const startingRef = useRef(false);
  const startGenerationRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const maxTimeoutRef = useRef<number | null>(null);

  const conversationIdRef = useRef<string | null>(null);
  const persistedTurnCountRef = useRef<number>(0);
  const transcriptStreamsRef = useRef<Map<string, TranscriptStreamBuffer>>(new Map());
  const pendingCitationsRef = useRef<ManualCitation[]>([]);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const refreshLiveStatus = useCallback(async () => {
    if (!isOnline || !uid) return;
    try {
      const status = await fetchLiveStatusApi();
      setLiveModel(status.liveModel);
      setLiveUsage(status.liveUsage);
      setMaxSessionSeconds(status.liveUsage.maxSessionSeconds);
      setQuotaBlocked(status.liveUsage.quotaExhaustedToday);
      onLiveUsageChange?.(status.liveUsage);
    } catch {
      // Ignore silent status probe error
    }
  }, [isOnline, onLiveUsageChange, uid]);

  useEffect(() => {
    void refreshLiveStatus();
  }, [refreshLiveStatus]);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activePlaybackSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped buffer source
      }
    }
    activePlaybackSourcesRef.current.clear();
    if (audioCtxRef.current) {
      nextPlayTimeRef.current = audioCtxRef.current.currentTime;
    } else {
      nextPlayTimeRef.current = 0;
    }
  }, []);

  const persistTurnToFirestore = useCallback(
    (role: 'user' | 'assistant', content: string, sources?: ManualCitation[]) => {
      const cleaned = content.trim();
      if (!cleaned || !uid) return;

      saveQueueRef.current = saveQueueRef.current
        .then(async () => {
          let convId = conversationIdRef.current;
          if (!convId) {
            const title = `EVO Live Voice · ${cleaned.slice(0, 34)}${cleaned.length > 34 ? '...' : ''}`;
            const created = await createConversation(uid, title, activeVehicle?.id);
            convId = created.id;
            conversationIdRef.current = convId;
            persistedTurnCountRef.current = 0;
          }
          persistedTurnCountRef.current += 1;
          await appendChatTurn(
            uid,
            convId,
            {
              role,
              content: cleaned,
              sources: sources && sources.length > 0 ? sources : undefined,
            },
            persistedTurnCountRef.current
          );
          onConversationSaved?.(convId);
        })
        .catch(() => {
          // Do not interrupt active audio session on transient history save error
        });
    },
    [activeVehicle?.id, onConversationSaved, uid]
  );

  const cleanupResources = useCallback(
    async (options?: { notifyServer?: boolean; keepalive?: boolean; targetState?: EvoLiveState }) => {
      if (stoppingRef.current) return;
      stoppingRef.current = true;
      startGenerationRef.current += 1;
      const interactionId = activeInteractionIdRef.current;
      activeInteractionIdRef.current = null;
      const conn = connRef.current;
      connRef.current = null;

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (durationTimerRef.current !== null) {
        window.clearInterval(durationTimerRef.current);
        durationTimerRef.current = null;
      }
      if (maxTimeoutRef.current !== null) {
        window.clearTimeout(maxTimeoutRef.current);
        maxTimeoutRef.current = null;
      }

      stopPlaybackQueue();

      if (workletNodeRef.current) {
        try {
          workletNodeRef.current.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        workletNodeRef.current = null;
      }

      if (webrtcTransportRef.current) {
        try {
          webrtcTransportRef.current.setAudioEnabled(false);
        } catch {
          // Ignore
        }
        webrtcTransportRef.current = null;
      }

      if (audioElemRef.current) {
        try {
          audioElemRef.current.pause();
          audioElemRef.current.srcObject = null;
          audioElemRef.current.remove();
        } catch {
          // Ignore
        }
        audioElemRef.current = null;
      }

      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) {
          try {
            track.stop();
          } catch {
            // Ignore
          }
        }
        mediaStreamRef.current = null;
      }

      remoteStreamAttachedRef.current = null;
      micAnalyserRef.current = null;
      speakerAnalyserRef.current = null;

      if (audioCtxRef.current) {
        try {
          await audioCtxRef.current.close();
        } catch {
          // Ignore
        }
        audioCtxRef.current = null;
      }

      // Stop local media immediately; never wait indefinitely for Gemini.
      if (conn) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([conn.complete(), new Promise<void>(resolve => {
            timer = setTimeout(resolve, 1000);
          })]);
        } catch {
          // best effort; server will also cancel
        } finally {
          if (timer) clearTimeout(timer);
          try { conn.detach(); } catch { /* ignore */ }
        }
      }

      if (options?.notifyServer && interactionId) {
        const updated = await endLiveSessionApi(interactionId, {
          keepalive: options?.keepalive,
        });
        if (updated) {
          setLiveUsage(updated);
          onLiveUsageChange?.(updated);
        }
      }

      setMicLevel(0);
      setSpeakerLevel(0);
      setIsToolSearching(false);
      setTransportMode('none');
      setIsMuted(false);
      isMutedRef.current = false;

      if (options?.targetState) {
        setLiveState(options.targetState);
      }
      stoppingRef.current = false;
    },
    [onLiveUsageChange, stopPlaybackQueue]
  );

  const startMeterLoop = useCallback(() => {
    const micBuf = new Uint8Array(new ArrayBuffer(128));
    const spkBuf = new Uint8Array(new ArrayBuffer(128));

    const tick = () => {
      // Attach remote WebRTC stream to speaker analyser as soon as track arrives
      if (
        webrtcTransportRef.current &&
        webrtcTransportRef.current.remoteMediaStream &&
        webrtcTransportRef.current.remoteMediaStream !== remoteStreamAttachedRef.current &&
        audioCtxRef.current
      ) {
        const remoteStream = webrtcTransportRef.current.remoteMediaStream;
        if (remoteStream.getAudioTracks().length > 0) {
          try {
            const remoteSource = audioCtxRef.current.createMediaStreamSource(remoteStream);
            const spkAnalyser = audioCtxRef.current.createAnalyser();
            spkAnalyser.fftSize = 256;
            spkAnalyser.smoothingTimeConstant = 0.72;
            remoteSource.connect(spkAnalyser);
            speakerAnalyserRef.current = spkAnalyser;
            remoteStreamAttachedRef.current = remoteStream;
          } catch {
            // Some browsers restrict MediaStreamAudioSource on remote WebRTC tracks
          }
        }
      }

      const nextMic = isMutedRef.current
        ? 0
        : computeAnalyserRms(micAnalyserRef.current, micBuf);
      const nextSpk = computeAnalyserRms(speakerAnalyserRef.current, spkBuf);

      setMicLevel(nextMic);
      setSpeakerLevel(nextSpk);
      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, []);

  const attachWebSocketAudioPipeline = useCallback(
    async (
      audioCtx: AudioContext,
      micSource: MediaStreamAudioSourceNode,
      wsConn: InteractionWebSocketConnection
    ) => {
      // Wire speaker output chain for 24kHz PCM chunks
      const speakerAnalyser = audioCtx.createAnalyser();
      speakerAnalyser.fftSize = 256;
      speakerAnalyser.smoothingTimeConstant = 0.72;
      speakerAnalyser.connect(audioCtx.destination);
      speakerAnalyserRef.current = speakerAnalyser;
      nextPlayTimeRef.current = audioCtx.currentTime;

      const handlePcmFrame = (floatFrame: Float32Array) => {
        if (isMutedRef.current || !connRef.current) return;
        const int16 = downsampleToInt16(floatFrame, audioCtx.sampleRate);
        const b64 = int16ToBase64(int16);
        try {
          wsConn.send({
            event_type: 'input.audio.append',
            data: b64,
          });
        } catch {
          // Ignore send if connection is closing
        }
      };

      // Prefer modern AudioWorkletNode, fall back cleanly to ScriptProcessorNode
      if ('audioWorklet' in audioCtx) {
        try {
          const workletCode = `
            class EvoMicCaptureProcessor extends AudioWorkletProcessor {
              constructor() {
                super();
                this._buf = [];
                this._target = 1024;
              }
              process(inputs) {
                const input = inputs[0]?.[0];
                if (!input) return true;
                for (let i = 0; i < input.length; i++) {
                  this._buf.push(input[i]);
                }
                if (this._buf.length >= this._target) {
                  const slice = new Float32Array(this._buf.splice(0, this._target));
                  this.port.postMessage(slice, [slice.buffer]);
                }
                return true;
              }
            }
            registerProcessor('evo-mic-capture', EvoMicCaptureProcessor);
          `;
          const blob = new Blob([workletCode], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          await audioCtx.audioWorklet.addModule(blobUrl);
          URL.revokeObjectURL(blobUrl);

          const workletNode = new AudioWorkletNode(audioCtx, 'evo-mic-capture');
          workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => {
            if (ev.data) handlePcmFrame(ev.data);
          };
          const silentGain = audioCtx.createGain();
          silentGain.gain.value = 0;
          micSource.connect(workletNode);
          workletNode.connect(silentGain);
          silentGain.connect(audioCtx.destination);
          workletNodeRef.current = workletNode;
          return;
        } catch {
          // Fall through to ScriptProcessorNode if Blob AudioWorklet is disallowed
        }
      }

      const processor = audioCtx.createScriptProcessor(2048, 1, 1);
      processor.onaudioprocess = (ev) => {
        const inputData = ev.inputBuffer.getChannelData(0);
        handlePcmFrame(new Float32Array(inputData));
      };
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      micSource.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);
      workletNodeRef.current = processor;
    },
    []
  );

  const upsertTranscriptTurn = useCallback(
    (streamId: string, buffer: TranscriptStreamBuffer, interim: boolean, sources?: ManualCitation[]) => {
      const fullText = `${buffer.committedText}${buffer.interimText}`.trim();
      if (!fullText) return;

      setTranscripts((prev) => {
        const idx = prev.findIndex((t) => t.id === buffer.turnId);
        const nextItem: LiveTranscriptTurn = {
          id: buffer.turnId,
          role: buffer.role,
          text: fullText,
          interim,
          sources: sources ?? (idx >= 0 ? prev[idx].sources : undefined),
          timestamp: idx >= 0 ? prev[idx].timestamp : Date.now(),
        };
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = nextItem;
          return copy;
        }
        return [...prev, nextItem];
      });
    },
    []
  );

  const runEventLoop = useCallback(
    async (
      conn: InteractionWebRTCConnection | InteractionWebSocketConnection,
      interactionId: string,
      mode: 'webrtc' | 'websocket'
    ) => {
      try {
        for await (const event of conn.receive() as AsyncIterable<ServerEvent>) {
          if (activeInteractionIdRef.current !== interactionId) break;

          switch (event.event_type) {
            case 'interaction.connected': {
              setLiveState(isMutedRef.current ? 'muted' : 'listening');
              break;
            }

            case 'interaction.status_update': {
              if (event.status === 'in_progress') {
                setLiveState((prev) => (prev === 'speaking' ? 'speaking' : 'thinking'));
              } else if (event.status === 'idle') {
                setLiveState(isMutedRef.current ? 'muted' : 'listening');
              } else if (event.status === 'completed' || event.status === 'cancelled') {
                await cleanupResources({
                  notifyServer: true,
                  targetState: 'disconnected',
                });
                return;
              } else if (event.status === 'failed' || event.status === 'budget_exceeded') {
                const isBudget = event.status === 'budget_exceeded';
                setErrorCode(isBudget ? 'LIVE_QUOTA_EXCEEDED' : 'LIVE_SESSION_FAILED');
                setErrorMessage(
                  isBudget
                    ? 'เซสชัน EVO Live Voice ถึงขีดจำกัดการใช้งาน Free Tier แล้ว'
                    : 'เซสชัน EVO Live Voice ยุติการทำงานชั่วคราว'
                );
                if (isBudget) setQuotaBlocked(true);
                await cleanupResources({
                  notifyServer: true,
                  targetState: 'error',
                });
                return;
              }
              break;
            }

            case 'output.transcript.start': {
              const tid = event.transcript_id || `tr_${Date.now()}`;
              const role: 'user' | 'assistant' = event.source === 'user' ? 'user' : 'assistant';
              transcriptStreamsRef.current.set(tid, {
                turnId: `${tid}_${Date.now()}`,
                role,
                committedText: '',
                interimText: '',
                persisted: false,
              });
              break;
            }

            case 'output.transcript.delta': {
              const tid = event.transcript_id || 'default';
              let buf = transcriptStreamsRef.current.get(tid);
              if (!buf) {
                buf = {
                  turnId: `${tid}_${Date.now()}`,
                  role: 'assistant',
                  committedText: '',
                  interimText: '',
                  persisted: false,
                };
                transcriptStreamsRef.current.set(tid, buf);
              }
              const deltaText = event.text ?? '';
              if (event.transcription_type === 'interim') {
                if (deltaText === '') {
                  buf.interimText = '';
                } else {
                  buf.interimText += deltaText;
                }
              } else {
                buf.committedText += deltaText;
                buf.interimText = '';
              }
              const attachedSources =
                buf.role === 'assistant' && pendingCitationsRef.current.length > 0
                  ? [...pendingCitationsRef.current]
                  : undefined;
              upsertTranscriptTurn(tid, buf, true, attachedSources);
              break;
            }

            case 'output.transcript.stop': {
              const tid = event.transcript_id || 'default';
              const buf = transcriptStreamsRef.current.get(tid);
              if (buf) {
                const finalSources =
                  buf.role === 'assistant' && pendingCitationsRef.current.length > 0
                    ? [...pendingCitationsRef.current]
                    : undefined;
                if (buf.role === 'assistant' && finalSources) {
                  pendingCitationsRef.current = [];
                }
                upsertTranscriptTurn(tid, buf, false, finalSources);
                const finalText = `${buf.committedText}${buf.interimText}`.trim();
                if (finalText && !buf.persisted) {
                  buf.persisted = true;
                  persistTurnToFirestore(buf.role, finalText, finalSources);
                }
              }
              break;
            }

            case 'output.audio.start': {
              setLiveState('speaking');
              break;
            }

            case 'output.audio.append': {
              if (mode === 'websocket' && event.data && audioCtxRef.current) {
                const floatSamples = base64ToFloat32Pcm16(event.data);
                if (floatSamples.length > 0) {
                  const ctx = audioCtxRef.current;
                  const buffer = ctx.createBuffer(1, floatSamples.length, PCM_OUTPUT_RATE);
                  buffer.getChannelData(0).set(floatSamples);

                  const src = ctx.createBufferSource();
                  src.buffer = buffer;
                  src.connect(speakerAnalyserRef.current || ctx.destination);

                  const startTime = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current);
                  src.start(startTime);
                  nextPlayTimeRef.current = startTime + buffer.duration;

                  activePlaybackSourcesRef.current.add(src);
                  src.onended = () => {
                    activePlaybackSourcesRef.current.delete(src);
                    if (
                      activePlaybackSourcesRef.current.size === 0 &&
                      activeInteractionIdRef.current === interactionId
                    ) {
                      setLiveState(isMutedRef.current ? 'muted' : 'listening');
                    }
                  };
                }
              }
              break;
            }

            case 'output.audio.stop': {
              if (mode === 'webrtc' || activePlaybackSourcesRef.current.size === 0) {
                setLiveState(isMutedRef.current ? 'muted' : 'listening');
              }
              break;
            }

            case 'output.interrupted': {
              // Immediately stop EVO audio on barge-in interruption
              stopPlaybackQueue();
              if (audioElemRef.current && mode === 'webrtc') {
                // Keep WebRTC stream connected; ensure no stale buffered audio
                audioElemRef.current.currentTime = 0;
              }
              setLiveState(isMutedRef.current ? 'muted' : 'listening');
              break;
            }

            case 'function_call': {
              if (event.name === 'search_vehicle_manual' && event.call_id) {
                setIsToolSearching(true);
                setLiveState('thinking');
                const queryArg =
                  typeof event.arguments?.query === 'string'
                    ? event.arguments.query
                    : '';

                try {
                  const rag = await executeLiveRagToolApi({
                    interactionId,
                    query: queryArg || 'คู่มือรถยนต์ไฟฟ้า',
                    vehicleModel: activeVehicle?.model,
                    vehicleBrand: activeVehicle?.brand,
                  });

                  if (rag.citations.length > 0) {
                    pendingCitationsRef.current = rag.citations;
                    setActiveCitations(rag.citations);
                  }

                  conn.send({
                    event_type: 'function_result',
                    call_id: event.call_id,
                    name: event.name,
                    is_error: false,
                    result: {
                      found: rag.found,
                      searchedDocuments: rag.searchedDocuments,
                      message: rag.message,
                      excerpts: rag.chunks.map((c) => ({
                        documentName: c.documentName,
                        sectionTitle: c.sectionTitle,
                        pageNumber: c.pageNumber,
                        vehicleModel: c.vehicleModel,
                        content: c.content,
                      })),
                    },
                  });
                } catch (toolErr) {
                  conn.send({
                    event_type: 'function_result',
                    call_id: event.call_id,
                    name: event.name,
                    is_error: true,
                    result: {
                      found: false,
                      message:
                        toolErr instanceof Error
                          ? toolErr.message
                          : 'ไม่สามารถค้นหาคู่มือรถได้ชั่วคราว',
                    },
                  });
                } finally {
                  setIsToolSearching(false);
                }
              }
              break;
            }

            case 'error': {
              const rawMsg = event.error?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ Live Voice';
              const lower = rawMsg.toLowerCase();
              const isQuota =
                lower.includes('429') ||
                lower.includes('quota') ||
                lower.includes('rate') ||
                lower.includes('resource_exhausted');
              setErrorCode(isQuota ? 'LIVE_QUOTA_EXCEEDED' : 'LIVE_STREAM_ERROR');
              setErrorMessage(
                isQuota
                  ? 'โควตา Gemini Live Free Tier เต็มหรือถูกจำกัดชั่วคราว กรุณาสลับไปใช้โหมดเสียงหรือแชทเดิมครับ'
                  : 'Gemini แจ้งข้อผิดพลาดระหว่างการสนทนา กรุณาลองใหม่หรือตรวจสอบโควตาและสถานะบริการ'
              );
              if (isQuota) setQuotaBlocked(true);
              await cleanupResources({
                notifyServer: true,
                targetState: 'error',
              });
              return;
            }

            case 'interaction.completed':
            case 'interaction.cancelled': {
              await cleanupResources({
                notifyServer: true,
                targetState: 'disconnected',
              });
              return;
            }
          }
        }

        if (activeInteractionIdRef.current === interactionId) {
          await cleanupResources({
            notifyServer: true,
            targetState: 'disconnected',
          });
        }
      } catch (loopErr) {
        if (activeInteractionIdRef.current !== interactionId) return;
        const msg = 'การเชื่อมต่อเสียงแบบ Real-time ขาดหาย กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่';
        setErrorCode('LIVE_CONNECTION_LOST');
        setErrorMessage(msg);
        await cleanupResources({
          notifyServer: true,
          targetState: 'error',
        });
      }
    },
    [
      activeVehicle?.brand,
      activeVehicle?.model,
      cleanupResources,
      persistTurnToFirestore,
      stopPlaybackQueue,
      upsertTranscriptTurn,
    ]
  );

  const startSession = useCallback(async () => {
    if (startingRef.current || stoppingRef.current || liveState === 'connecting' || activeInteractionIdRef.current) return;

    if (!isOnline) {
      setErrorCode('OFFLINE');
      setErrorMessage('ขณะนี้คุณกำลังออฟไลน์ EVO Live Voice จำเป็นต้องเชื่อมต่ออินเทอร์เน็ต');
      setLiveState('error');
      return;
    }

    if (!isSupportedBrowser) {
      setErrorCode('UNSUPPORTED_BROWSER');
      setErrorMessage('เบราว์เซอร์หรืออุปกรณ์นี้ไม่รองรับไมโครโฟนหรือการสตรีมเสียงแบบ Real-time');
      setLiveState('error');
      return;
    }

    if (quotaBlocked) {
      setErrorCode('LIVE_QUOTA_EXCEEDED');
      setErrorMessage(
        'ใช้งาน EVO Live Voice ครบโควตา Free Tier สำหรับวันนี้แล้ว กรุณาใช้โหมดเสียง/แชทเดิมชั่วคราว'
      );
      setLiveState('error');
      return;
    }

    setErrorMessage(null);
    setErrorCode(null);
    setElapsedSeconds(0);
    setTranscripts([]);
    setActiveCitations([]);
    pendingCitationsRef.current = [];
    transcriptStreamsRef.current.clear();
    conversationIdRef.current = null;
    persistedTurnCountRef.current = 0;
    setIsMuted(false);
    isMutedRef.current = false;
    setLiveState('connecting');

    startingRef.current = true;
    const generation = ++startGenerationRef.current;
    const isCurrent = () => generation === startGenerationRef.current;
    let localStream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;

    try {
      // 1. Capture microphone with AEC / Noise Suppression / AGC
      try {
        localStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
      } catch (micErr) {
        const name = micErr instanceof DOMException ? micErr.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          throw new ApiClientError(
            403,
            'MIC_PERMISSION_DENIED',
            'ไม่ได้รับอนุญาตให้เข้าถึงไมโครโฟน กรุณาอนุญาตการใช้ไมโครโฟนในเบราว์เซอร์แล้วลองใหม่'
          );
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          throw new ApiClientError(
            404,
            'MIC_NOT_FOUND',
            'ไม่พบอุปกรณ์ไมโครโฟนบนอุปกรณ์นี้ สามารถสลับไปใช้โหมดพิมพ์แชทแทนได้ครับ'
          );
        }
        throw new ApiClientError(
          500,
          'MIC_INIT_FAILED',
          'ไม่สามารถเปิดใช้งานไมโครโฟนได้ กรุณาตรวจสอบอุปกรณ์แล้วลองใหม่'
        );
      }

      if (!isCurrent()) { localStream.getTracks().forEach(track => track.stop()); return; }
      mediaStreamRef.current = localStream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      if (!isCurrent()) return;

      const micSource = audioCtx.createMediaStreamSource(localStream);
      const micAnalyser = audioCtx.createAnalyser();
      micAnalyser.fftSize = 256;
      micAnalyser.smoothingTimeConstant = 0.72;
      micSource.connect(micAnalyser);
      micAnalyserRef.current = micAnalyser;

      // 2. Request server-minted Ephemeral Token & enforce Free Tier quota
      const bootstrap = await createLiveSessionApi(activeVehicle);
      if (!isCurrent()) { await endLiveSessionApi(bootstrap.interactionId); return; }
      activeInteractionIdRef.current = bootstrap.interactionId;
      setLiveModel(bootstrap.model);
      setMaxSessionSeconds(bootstrap.maxSessionSeconds);
      setLiveUsage(bootstrap.liveUsage);
      onLiveUsageChange?.(bootstrap.liveUsage);

      // 3. Connect client SDK strictly with the ephemeral authToken (never permanent API key)
      const { GoogleGenAI, InteractionWebRTCTransport: WebRTCTransportClass } = await import('@google/genai');
      const clientAi = new GoogleGenAI({
        apiKey: bootstrap.authToken,
        apiVersion: 'v1beta',
      });

      if (!isCurrent()) return;
      // WebRTC is the supported path on modern mobile browsers. Do not retry
      // automatically on another transport after an upstream failure.
      const connectedMode = 'webrtc' as const;
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      audioEl.style.display = 'none';
      document.body.appendChild(audioEl);
      audioElemRef.current = audioEl;
      const transport = new WebRTCTransportClass({
        mediaStream: localStream,
        audioElement: audioEl,
      });
      webrtcTransportRef.current = transport;
      const activeConnection = await clientAi.interactions.connect(
        bootstrap.interactionId, { transport, api_version: 'v1beta' }
      );
      if (!isCurrent()) {
        try { activeConnection.detach(); } catch { /* already closed */ }
        return;
      }

      connRef.current = activeConnection;
      setTransportMode(connectedMode);
      setLiveState('listening');
      startMeterLoop();

      // 4. Start elapsed timer & enforce hard session duration ceiling
      durationTimerRef.current = window.setInterval(() => {
        setElapsedSeconds((sec) => sec + 1);
      }, 1000);

      maxTimeoutRef.current = window.setTimeout(() => {
        setErrorCode('LIVE_MAX_DURATION');
        setErrorMessage(
          `สิ้นสุดเซสชันอัตโนมัติเมื่อครบ ${Math.round(bootstrap.maxSessionSeconds / 60)} นาที เพื่อประหยัดโควตา Free Tier`
        );
        void cleanupResources({ notifyServer: true, targetState: 'disconnected' });
      }, Math.max(0, bootstrap.expiresAtMs - Date.now()));

      // 5. Run live receive loop (non-blocking relative to startSession return)
      void runEventLoop(activeConnection, bootstrap.interactionId, connectedMode);
    } catch (err) {
      if (!isCurrent()) return;
      if (err instanceof ApiClientError) {
        if (err.liveUsage) {
          setLiveUsage(err.liveUsage);
          setQuotaBlocked(err.liveUsage.quotaExhaustedToday);
          onLiveUsageChange?.(err.liveUsage);
        }
        if (err.status === 429) {
          setQuotaBlocked(true);
        }
        setErrorCode(err.code);
        setErrorMessage(err.message);
      } else {
        setErrorCode('LIVE_START_FAILED');
        setErrorMessage('ไม่สามารถเชื่อมต่อ EVO Live Voice ผ่าน WebRTC ได้ กรุณาตรวจสอบอินเทอร์เน็ต โควตา และโมเดล Live หรือใช้โหมดแชทปกติ');
      }
      await cleanupResources({
        notifyServer: Boolean(activeInteractionIdRef.current),
        targetState: 'error',
      });
    } finally {
      startingRef.current = false;
    }
  }, [
    activeVehicle,
    cleanupResources,
    isOnline,
    isSupportedBrowser,
    liveState,
    onLiveUsageChange,
    quotaBlocked,
    runEventLoop,
    startMeterLoop,
  ]);

  const toggleMute = useCallback(() => {
    if (!activeInteractionIdRef.current) return;
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);

    if (webrtcTransportRef.current) {
      webrtcTransportRef.current.setAudioEnabled(!nextMuted);
    } else if (connRef.current && nextMuted) {
      try {
        connRef.current.send({ event_type: 'input.audio.stop' });
      } catch {
        // Ignore
      }
    }

    setLiveState((prev) => {
      if (prev === 'speaking') return 'speaking';
      return nextMuted ? 'muted' : 'listening';
    });
  }, []);

  const endSession = useCallback(async () => {
    await cleanupResources({
      notifyServer: true,
      targetState: 'disconnected',
    });
  }, [cleanupResources]);

  const resetStaleSession = useCallback(async () => {
    const updated = await endLiveSessionApi('');
    if (!updated) {
      setErrorCode('LIVE_RESET_FAILED');
      setErrorMessage('ไม่สามารถปิดเซสชันก่อนหน้าได้ กรุณารอสักครู่แล้วตรวจสอบใหม่');
      setLiveState('error');
      return;
    }
    setLiveUsage(updated);
    onLiveUsageChange?.(updated);
    setErrorMessage(null);
    setErrorCode(null);
    setLiveState('disconnected');
  }, [onLiveUsageChange]);

  // Ensure mic & Gemini Live session always tear down on unmount or page leave
  useEffect(() => {
    const handlePageHide = () => {
      if (activeInteractionIdRef.current || startingRef.current || mediaStreamRef.current) {
        void cleanupResources({ notifyServer: true, keepalive: true });
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      if (activeInteractionIdRef.current || startingRef.current || mediaStreamRef.current) {
        void cleanupResources({ notifyServer: true, keepalive: true });
      }
    };
  }, [cleanupResources]);

  return {
    liveState,
    transportMode,
    isMuted,
    elapsedSeconds,
    maxSessionSeconds,
    errorMessage,
    errorCode,
    quotaBlocked,
    liveUsage,
    liveModel,
    transcripts,
    activeCitations,
    micLevel,
    speakerLevel,
    isToolSearching,
    isSupportedBrowser,
    startSession,
    toggleMute,
    endSession,
    resetStaleSession,
    refreshLiveStatus,
  };
}
