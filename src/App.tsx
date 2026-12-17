import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  auth,
  ensureFirestoreOnline,
  isFirestoreOfflineError,
  testFirestoreConnection,
} from './lib/firebase';
import { retrieveRelevantManualChunks } from './lib/ragRetriever';
import type { CompressedImageResult } from './lib/imageCompressor';
import {
  ApiClientError,
  askEvoApi,
  fetchServerHealth,
  fetchServerUsage,
} from './services/apiClient';
import {
  DEFAULT_PREFERENCES,
  appendChatTurn,
  clearAllConversations,
  createConversation,
  deleteConversationWithMessages,
  ensureUserProfile,
  exportConversationsBundle,
  getUserPreferences,
  listConversations,
  listManualDocuments,
  listMessages,
  listVehicles,
  mirrorDailyUsageCount,
  removeVehicle,
  renameConversation,
  saveUserPreferences,
  saveVehicle,
} from './services/firestoreService';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useVoiceAssistant } from './hooks/useVoiceAssistant';
import { useEvoLiveVoice } from './hooks/useEvoLiveVoice';
import { AuthGate } from './components/AuthGate';
import { ChatView } from './components/ChatView';
import { CommandBackground } from './components/CommandBackground';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EvoLiveVoiceView } from './components/EvoLiveVoiceView';
import { HistoryView } from './components/HistoryView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { MyCarView } from './components/MyCarView';
import { NavigationShell } from './components/NavigationShell';
import { SettingsView } from './components/SettingsView';
import { ToastProvider, useToast } from './components/ToastProvider';
import type {
  ChatMessage,
  Conversation,
  EvoState,
  LiveQuotaSnapshot,
  ManualCitation,
  ManualDocument,
  NavTab,
  ServerHealth,
  UsageSnapshot,
  UserPreferences,
  VehicleProfile,
} from './types';

function MainApp() {
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authErrorMessage, setAuthErrorMessage] = useState('');
  const [serverHealth, setServerHealth] = useState<ServerHealth | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('chat');
  const [preferences, setPreferences] =
    useState<Omit<UserPreferences, 'ownerId'>>(DEFAULT_PREFERENCES);
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);
  const [liveUsage, setLiveUsage] = useState<LiveQuotaSnapshot | null>(null);
  const [isLiveVoiceOpen, setIsLiveVoiceOpen] = useState(false);

  const [vehicles, setVehicles] = useState<VehicleProfile[]>([]);
  const [loadingVehicles, setLoadingVehicles] = useState(false);

  const [documents, setDocuments] = useState<ManualDocument[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [convCursor, setConvCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreConvs, setHasMoreConvs] = useState(false);
  const [loadingMoreConvs, setLoadingMoreConvs] = useState(false);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    null
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [draftText, setDraftText] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [lastError, setLastError] = useState<{
    message: string;
    retryable: boolean;
  } | null>(null);
  const lastSubmissionRef = useRef<{
    text: string;
    image?: CompressedImageResult | null;
  } | null>(null);

  const voice = useVoiceAssistant({
    speechRate: preferences.speechRate,
    preferredVoiceName: preferences.voiceName,
    onTranscriptUpdate: useCallback((transcript: string) => {
      setDraftText(transcript);
    }, []),
    onVoiceError: useCallback(
      (msg: string) => {
        showToast(msg, 'error');
      },
      [showToast]
    ),
  });

  const activeVehicle = useMemo(() => {
    if (vehicles.length === 0) return null;
    return vehicles.find((v) => v.isPrimary) || vehicles[0];
  }, [vehicles]);

  // Initial server health check and Firestore connection probe
  useEffect(() => {
    testFirestoreConnection().catch(() => {});
    fetchServerHealth()
      .then((h) => setServerHealth(h))
      .catch(() => {});
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshDocuments = useCallback(async () => {
    if (!user) return;
    setLoadingDocs(true);
    try {
      const list = await listManualDocuments(user.uid);
      setDocuments(list);
    } finally {
      setLoadingDocs(false);
    }
  }, [user]);

  const refreshVehicles = useCallback(async () => {
    if (!user) return;
    setLoadingVehicles(true);
    try {
      const list = await listVehicles(user.uid);
      setVehicles(list);
    } finally {
      setLoadingVehicles(false);
    }
  }, [user]);

  const refreshConversations = useCallback(async () => {
    if (!user) return;
    setLoadingConvs(true);
    try {
      const res = await listConversations(user.uid, 25, null);
      setConversations(res.items);
      setConvCursor(res.lastDoc);
      setHasMoreConvs(res.hasMore);
    } finally {
      setLoadingConvs(false);
    }
  }, [user]);

  const handleLiveConversationSaved = useCallback(
    (savedConvId: string) => {
      void refreshConversations();
      if (user && activeConversationId === savedConvId) {
        void listMessages(user.uid, savedConvId, 80)
          .then((msgs) => setMessages(msgs))
          .catch(() => {});
      }
    },
    [activeConversationId, refreshConversations, user]
  );

  const liveVoice = useEvoLiveVoice({
    uid: user?.uid || '',
    isOnline,
    activeVehicle,
    onLiveUsageChange: setLiveUsage,
    onConversationSaved: handleLiveConversationSaved,
  });

  const handleOpenLiveVoice = useCallback(() => {
    voice.stopSpeaking();
    voice.stopListening();
    void liveVoice.refreshLiveStatus();
    setIsLiveVoiceOpen(true);
  }, [liveVoice, voice]);

  // Hydrate owner workspace once signed in
  useEffect(() => {
    if (!authReady || !user) return;

    let cancelled = false;

    const bootstrap = async () => {
      try {
        // Verify owner allowlist on server via /api/usage
        try {
          const usageData = await fetchServerUsage();
          if (!cancelled && usageData) {
            setUsage(usageData);
          }
        } catch (err) {
          if (err instanceof ApiClientError && err.code === 'FORBIDDEN_OWNER_ONLY') {
            setAuthErrorMessage(err.message);
            await signOut(auth);
            return;
          }
        }

        await ensureFirestoreOnline();
        await ensureUserProfile(user);
        if (cancelled) return;

        const [prefs, cars, docs, convs] = await Promise.all([
          getUserPreferences(user.uid),
          listVehicles(user.uid),
          listManualDocuments(user.uid),
          listConversations(user.uid, 25, null),
        ]);

        if (cancelled) return;
        setPreferences({
          autoReadResponse: prefs.autoReadResponse,
          speechRate: prefs.speechRate,
          voiceName: prefs.voiceName,
          backgroundAnimation: prefs.backgroundAnimation,
          evoAnimation: prefs.evoAnimation,
        });
        setVehicles(cars);
        setDocuments(docs);
        setConversations(convs.items);
        setConvCursor(convs.lastDoc);
        setHasMoreConvs(convs.hasMore);
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          console.warn('Firestore client is offline during bootstrap.');
          if (!cancelled) {
            showToast('กำลังเชื่อมต่อ Cloud Firestore อีกครั้ง หากยังไม่โหลดกรุณารีเฟรชหน้าเว็บ', 'error');
          }
        } else {
          console.error('Bootstrap error:', err);
        }
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Load messages when active conversation changes
  const openConversation = useCallback(
    async (convId: string) => {
      if (!user) return;
      setActiveConversationId(convId);
      setActiveTab('chat');
      setLastError(null);
      setLoadingMessages(true);
      try {
        const msgs = await listMessages(user.uid, convId, 80);
        setMessages(msgs);
      } catch {
        showToast('ไม่สามารถโหลดข้อความในบทสนทนานี้ได้', 'error');
      } finally {
        setLoadingMessages(false);
      }
    },
    [showToast, user]
  );

  const handleNewChat = useCallback(() => {
    voice.stopSpeaking();
    setActiveConversationId(null);
    setMessages([]);
    setLastError(null);
    setDraftText('');
    setActiveTab('chat');
  }, [voice]);

  const handleSendMessage = useCallback(
    async (rawText: string, image?: CompressedImageResult | null) => {
      if (!user || isThinking) return;
      const question =
        rawText.trim() ||
        (image ? 'ช่วยวิเคราะห์รูปภาพหน้าปัดหรือไฟแจ้งเตือนนี้ให้หน่อยครับ' : '');
      if (!question) return;

      lastSubmissionRef.current = { text: rawText, image };
      setLastError(null);
      setDraftText('');
      setIsThinking(true);

      let convId = activeConversationId;
      let currentCount = messages.length;

      try {
        if (!convId) {
          const title = question.slice(0, 48) + (question.length > 48 ? '...' : '');
          const created = await createConversation(
            user.uid,
            title,
            activeVehicle?.id
          );
          convId = created.id;
          currentCount = 0;
          setActiveConversationId(convId);
          setConversations((prev) => [created, ...prev]);
        }

        // Append user message optimistically + persist to Firestore (without image binary!)
        const savedUserMsg = await appendChatTurn(
          user.uid,
          convId,
          {
            role: 'user',
            content: question,
            hasImage: Boolean(image),
            imageNote: image ? 'แนบรูปภาพให้ AI วิเคราะห์ (ไม่บันทึกรูปลงฐานข้อมูล)' : undefined,
          },
          currentCount + 1
        );
        currentCount += 1;
        setMessages((prev) => [...prev, savedUserMsg]);

        // Retrieve relevant chunks from Knowledge Base (cost-bounded)
        const ragResult = await retrieveRelevantManualChunks({
          uid: user.uid,
          question,
          activeVehicle,
          maxChunks: 5,
        });

        // Build verified citations ONLY from actual retrieved chunks
        const uniqueCitations = new Map<string, ManualCitation>();
        for (const ch of ragResult.chunks) {
          const key = `${ch.documentName}__${ch.pageNumber}`;
          if (!uniqueCitations.has(key)) {
            uniqueCitations.set(key, {
              documentName: ch.documentName,
              sectionTitle: ch.sectionTitle,
              pageNumber: ch.pageNumber,
            });
          }
        }
        const verifiedSources = Array.from(uniqueCitations.values()).slice(0, 6);

        const recentHistory = messages.slice(-6).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const aiResp = await askEvoApi({
          requestId:
            typeof crypto !== 'undefined' && 'randomUUID' in crypto
              ? crypto.randomUUID()
              : `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          question,
          vehicle: activeVehicle,
          chunks: ragResult.chunks,
          history: recentHistory,
          image: image
            ? { mimeType: image.mimeType, base64Data: image.base64Data }
            : undefined,
        });

        setUsage(aiResp.usage);
        void mirrorDailyUsageCount(
          user.uid,
          aiResp.usage.dateId,
          aiResp.usage.dailyUsed
        );

        const savedAssistantMsg = await appendChatTurn(
          user.uid,
          convId,
          {
            role: 'assistant',
            content: aiResp.reply,
            sources: verifiedSources.length > 0 ? verifiedSources : undefined,
          },
          currentCount + 1
        );

        setMessages((prev) => [...prev, savedAssistantMsg]);
        void refreshConversations();

        if (preferences.autoReadResponse && voice.supportsVoiceOutput) {
          voice.speakText(aiResp.reply, savedAssistantMsg.id);
        }
      } catch (err) {
        if (err instanceof ApiClientError) {
          if (err.usage) setUsage(err.usage);
          const retryable = err.status === 429 || err.status >= 500;
          setLastError({ message: err.message, retryable });
        } else {
          setLastError({
            message:
              err instanceof Error
                ? err.message
                : 'เกิดข้อผิดพลาดในการติดต่อ EVO กรุณาลองใหม่อีกครั้ง',
            retryable: true,
          });
        }
      } finally {
        setIsThinking(false);
        // Drop image memory reference after request finishes
        lastSubmissionRef.current = { text: rawText, image: null };
      }
    },
    [
      activeConversationId,
      activeVehicle,
      isThinking,
      messages,
      preferences.autoReadResponse,
      refreshConversations,
      user,
      voice,
    ]
  );

  const handleRetryLast = useCallback(() => {
    const last = lastSubmissionRef.current;
    if (!last) return;
    void handleSendMessage(last.text, null);
  }, [handleSendMessage]);

  const handleCopyMessage = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast('คัดลอกคำตอบของ EVO แล้ว', 'success');
      } catch {
        showToast('ไม่สามารถคัดลอกข้อความได้', 'error');
      }
    },
    [showToast]
  );

  const handleSaveVehicle = useCallback(
    async (
      data: Omit<VehicleProfile, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & {
        id?: string;
      }
    ) => {
      if (!user) return;
      await saveVehicle(user.uid, data);
      await refreshVehicles();
      showToast('บันทึกข้อมูลรถยนต์เรียบร้อย', 'success');
    },
    [refreshVehicles, showToast, user]
  );

  const handleDeleteVehicle = useCallback(
    async (vehicleId: string) => {
      if (!user) return;
      await removeVehicle(user.uid, vehicleId);
      await refreshVehicles();
      showToast('ลบข้อมูลรถยนต์แล้ว', 'success');
    },
    [refreshVehicles, showToast, user]
  );

  const handleSetPrimaryVehicle = useCallback(
    async (vehicle: VehicleProfile) => {
      if (!user) return;
      for (const v of vehicles) {
        if (v.id === vehicle.id && !v.isPrimary) {
          await saveVehicle(user.uid, { ...v, isPrimary: true });
        } else if (v.id !== vehicle.id && v.isPrimary) {
          await saveVehicle(user.uid, { ...v, isPrimary: false });
        }
      }
      await refreshVehicles();
      showToast(`ตั้ง ${vehicle.brand} ${vehicle.model} เป็นรถหลักแล้ว`, 'success');
    },
    [refreshVehicles, showToast, user, vehicles]
  );

  const handleRenameConversation = useCallback(
    async (convId: string, newTitle: string) => {
      if (!user) return;
      await renameConversation(user.uid, convId, newTitle);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: newTitle } : c))
      );
      showToast('เปลี่ยนชื่อบทสนทนาแล้ว', 'success');
    },
    [showToast, user]
  );

  const handleDeleteConversation = useCallback(
    async (convId: string) => {
      if (!user) return;
      await deleteConversationWithMessages(user.uid, convId);
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConversationId === convId) {
        setActiveConversationId(null);
        setMessages([]);
      }
      showToast('ลบบทสนทนาเรียบร้อย', 'success');
    },
    [activeConversationId, showToast, user]
  );

  const handleLoadMoreConversations = useCallback(async () => {
    if (!user || !convCursor || loadingMoreConvs) return;
    setLoadingMoreConvs(true);
    try {
      const res = await listConversations(user.uid, 25, convCursor);
      setConversations((prev) => [...prev, ...res.items]);
      setConvCursor(res.lastDoc);
      setHasMoreConvs(res.hasMore);
    } finally {
      setLoadingMoreConvs(false);
    }
  }, [convCursor, loadingMoreConvs, user]);

  const handleExportHistory = useCallback(
    async (format: 'json' | 'txt') => {
      if (!user) return;
      try {
        const bundle = await exportConversationsBundle(user.uid);
        let content = '';
        let mime = 'application/json';
        let ext = 'json';

        if (format === 'json') {
          content = JSON.stringify(bundle, null, 2);
        } else {
          mime = 'text/plain;charset=utf-8';
          ext = 'txt';
          content = bundle.conversations
            .map((conv) => {
              const header = `=== ${conv.title} ===`;
              const body = conv.messages
                .map(
                  (m) =>
                    `[${m.role === 'user' ? 'ผู้ใช้' : 'EVO'}]\n${m.content}\n`
                )
                .join('\n');
              return `${header}\n\n${body}`;
            })
            .join('\n----------------------------------------\n\n');
        }

        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `my-ev-assistant-history-${new Date()
          .toISOString()
          .slice(0, 10)}.${ext}`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('ส่งออกประวัติการสนทนาเรียบร้อย', 'success');
      } catch {
        showToast('ไม่สามารถส่งออกประวัติได้', 'error');
      }
    },
    [showToast, user]
  );

  const handleClearAllHistory = useCallback(async () => {
    if (!user) return;
    await clearAllConversations(user.uid);
    setConversations([]);
    setActiveConversationId(null);
    setMessages([]);
    setHasMoreConvs(false);
    showToast('ล้างประวัติการสนทนาทั้งหมดเรียบร้อย', 'success');
  }, [showToast, user]);

  const handleUpdatePreferences = useCallback(
    async (next: Omit<UserPreferences, 'ownerId'>) => {
      setPreferences(next);
      if (!user) return;
      await saveUserPreferences(user.uid, next);
      showToast('บันทึกการตั้งค่าแล้ว', 'success');
    },
    [showToast, user]
  );

  const handleSignOut = useCallback(async () => {
    voice.stopSpeaking();
    await liveVoice.endSession();
    setIsLiveVoiceOpen(false);
    await signOut(auth);
    setConversations([]);
    setMessages([]);
    setVehicles([]);
    setDocuments([]);
    setActiveConversationId(null);
  }, [liveVoice, voice]);

  const evoState: EvoState = useMemo(() => {
    if (isThinking) return 'thinking';
    if (voice.isListening) return 'listening';
    if (voice.isSpeaking) return 'responding';
    if (!isOnline) return 'offline';
    return 'standby';
  }, [isOnline, isThinking, voice.isListening, voice.isSpeaking]);

  if (!authReady) {
    return (
      <div className="relative min-h-screen bg-[#020617] text-[#F1F6FF]">
        <CommandBackground animated={true} />
        <div className="relative z-10 flex min-h-screen items-center justify-center p-6">
          <div className="text-center">
            <img
              src="/icon-192.png"
              alt="My EV Assistant"
              className="mx-auto h-16 w-16 rounded-2xl border border-[#00E5FF]/30"
            />
            <p className="mt-4 text-sm text-[#00E5FF]">กำลังเตรียมระบบ EVO...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative min-h-screen bg-[#020617] text-[#F1F6FF]">
        <CommandBackground animated={true} />
        <AuthGate
          serverHealth={serverHealth}
          authErrorMessage={authErrorMessage}
        />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#020617] text-[#F1F6FF]">
      <CommandBackground animated={preferences.backgroundAnimation} />

      <NavigationShell activeTab={activeTab} onSelectTab={setActiveTab}>
        {activeTab === 'chat' && (
          <ChatView
            messages={messages}
            loadingMessages={loadingMessages}
            evoState={evoState}
            evoAnimationEnabled={preferences.evoAnimation}
            isOnline={isOnline}
            isSpeakingAudio={voice.isSpeaking}
            speakingMessageId={voice.speakingMessageId}
            isListening={voice.isListening}
            supportsVoiceInput={voice.supportsVoiceInput}
            supportsVoiceOutput={voice.supportsVoiceOutput}
            activeVehicle={activeVehicle}
            serverHealth={serverHealth}
            usage={usage}
            lastError={lastError}
            draftText={draftText}
            onDraftTextChange={setDraftText}
            onSendMessage={handleSendMessage}
            onRetryLast={handleRetryLast}
            onNewChat={handleNewChat}
            onOpenHistory={() => setActiveTab('history')}
            onOpenSettings={() => setActiveTab('settings')}
            onStartVoice={voice.startListening}
            onStopVoice={voice.stopListening}
            onSpeakMessage={voice.speakText}
            onStopSpeaking={voice.stopSpeaking}
            onCopyMessage={handleCopyMessage}
            onNotifyError={(msg) => showToast(msg, 'error')}
            onOpenLiveVoice={handleOpenLiveVoice}
          />
        )}

        {activeTab === 'car' && (
          <MyCarView
            vehicles={vehicles}
            loading={loadingVehicles}
            onSaveVehicle={handleSaveVehicle}
            onDeleteVehicle={handleDeleteVehicle}
            onSetPrimaryVehicle={handleSetPrimaryVehicle}
          />
        )}

        {activeTab === 'knowledge' && (
          <KnowledgeBaseView
            uid={user.uid}
            documents={documents}
            loading={loadingDocs}
            defaultVehicleModel={
              activeVehicle ? `${activeVehicle.brand} ${activeVehicle.model}` : ''
            }
            defaultVehicleVariant={activeVehicle?.variant || ''}
            onRefreshDocuments={refreshDocuments}
            onNotify={showToast}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            conversations={conversations}
            activeConversationId={activeConversationId}
            loading={loadingConvs}
            hasMore={hasMoreConvs}
            loadingMore={loadingMoreConvs}
            onSelectConversation={openConversation}
            onRenameConversation={handleRenameConversation}
            onDeleteConversation={handleDeleteConversation}
            onLoadMore={handleLoadMoreConversations}
            onExportHistory={handleExportHistory}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            userEmail={user.email || ''}
            userDisplayName={user.displayName || ''}
            serverHealth={serverHealth}
            usage={usage}
            liveUsage={liveUsage}
            isOnline={isOnline}
            preferences={preferences}
            availableVoices={voice.availableVoices}
            supportsVoiceOutput={voice.supportsVoiceOutput}
            onUpdatePreferences={handleUpdatePreferences}
            onSignOut={handleSignOut}
            onExportHistory={handleExportHistory}
            onClearAllHistory={handleClearAllHistory}
            onNavigateKnowledgeBase={() => setActiveTab('knowledge')}
          />
        )}
      </NavigationShell>

      {isLiveVoiceOpen && (
        <EvoLiveVoiceView
          liveState={liveVoice.liveState}
          transportMode={liveVoice.transportMode}
          isMuted={liveVoice.isMuted}
          elapsedSeconds={liveVoice.elapsedSeconds}
          maxSessionSeconds={liveVoice.maxSessionSeconds}
          errorMessage={liveVoice.errorMessage}
          errorCode={liveVoice.errorCode}
          quotaBlocked={liveVoice.quotaBlocked}
          liveUsage={liveVoice.liveUsage}
          liveModel={liveVoice.liveModel}
          transcripts={liveVoice.transcripts}
          activeCitations={liveVoice.activeCitations}
          micLevel={liveVoice.micLevel}
          speakerLevel={liveVoice.speakerLevel}
          isToolSearching={liveVoice.isToolSearching}
          isSupportedBrowser={liveVoice.isSupportedBrowser}
          isOnline={isOnline}
          evoAnimationEnabled={preferences.evoAnimation}
          activeVehicle={activeVehicle}
          onStartSession={liveVoice.startSession}
          onToggleMute={liveVoice.toggleMute}
          onEndSession={liveVoice.endSession}
          onResetStaleSession={liveVoice.resetStaleSession}
          onExitToClassicMode={() => setIsLiveVoiceOpen(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <MainApp />
      </ToastProvider>
    </ErrorBoundary>
  );
}
