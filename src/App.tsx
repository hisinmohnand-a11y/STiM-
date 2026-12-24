import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Download,
  FileText,
  Globe,
  ImagePlus,
  Lock,
  Menu,
  Mic,
  Play,
  Plus,
  Search,
  Send,
  Share2,
  X,
} from "lucide-react";
import { AccountAuthModal } from "./components/AccountAuthModal";
import { AppBuilderModal } from "./components/AppBuilderModal";
import { AppShareModal } from "./components/AppShareModal";
import { AvatarCompanionModal } from "./components/AvatarCompanionModal";
import { GameStudioModal } from "./components/GameStudioModal";
import { HomeworkModal } from "./components/HomeworkModal";
import { LiveStiMAiModal } from "./components/LiveStiMAiModal";
import { OfflineIndicator } from "./components/PWAInstallButton";
import { OwnerApprovalAlertModal } from "./components/OwnerApprovalAlertModal";
import { VaultDrawer } from "./components/VaultDrawer";
import { VodafoneCashModal } from "./components/VodafoneCashModal";
import { WebsiteBuilderModal } from "./components/WebsiteBuilderModal";
import { LAUNCH_LOGO_SRC, LaunchSplashScreen } from "./components/LaunchSplashScreen";
import {
  WelcomeGateModal,
  getExistingOwnerToken,
  hasRegisteredBefore,
  loadStoredUserProfile,
  syncServerUserProfileOnce,
  type StoredUserProfile,
} from "./components/WelcomeGateModal";
import { authFetch, authHeaders, type AccountPaymentOrder, type UserAccount } from "./lib/authClient";
import { LANGUAGE_OPTIONS, getUiStrings } from "./lib/i18n";
import {
  clearAllChats,
  clearAllHomework,
  clearMediaByKind,
  deleteAppById,
  deleteChatById,
  deleteHomeworkById,
  deleteMediaItemById,
  getAllApps,
  getAllChats,
  getAllHomework,
  getAllMedia,
  saveAppItem,
  saveChat,
  saveMediaItem,
} from "./lib/vaultDb";
import type {
  AttachedMedia,
  ChatMessage,
  ChatSession,
  LanguageCode,
  SavedAppItem,
  SavedHomeworkItem,
  SavedMediaItem,
} from "./types/stimai";

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function detectAppIntent(
  prompt: string,
  hasActiveApp: boolean,
  hasAttachment: boolean
): "create" | "edit" | null {
  if (hasAttachment) return null;
  const lower = prompt.toLowerCase();
  const wantsCreate =
    /(اعمل|اصنع|صمم|انشئ|أنشئ|برمج|سوي|بناء|ابن|ابني)\s*(لي\s*)?(تطبيق|برنامج|ابليكيشن|أبليكيشن|لعبة|لعبه|آلة\s*حاسبة|اله\s*حاسبه|مؤقت|تطبيق\s*ويب)|^(تطبيق|برنامج|لعبة)\s+|(build|create|make|design|code)\s+(me\s+)?(an?\s+)?(app|game|calculator|timer|tracker|tool)/i.test(
      lower
    );
  if (wantsCreate) return "create";

  if (hasActiveApp) {
    const wantsEdit =
      /(عدل|تعديل|غير|غيّر|ضيف|أضف|اضف|شيل|احذف|امسح|كبر|صغر|لون|ألوان|خلفية|خلفيه|خلي|خليه|طور|صلح|حدث|بدل|حط|زود|نقص|edit|change|add|remove|delete|fix|update|make\s+it|color|theme|button|bigger|smaller)/i.test(
        lower
      );
    if (wantsEdit) return "edit";
  }

  return null;
}

function detectWebsiteIntent(
  prompt: string,
  hasActiveWebsite: boolean,
  hasAttachment: boolean
): "create" | "edit" | null {
  if (hasAttachment) return null;
  const lower = prompt.toLowerCase();
  const wantsCreate =
    /(اعمل|اصنع|صمم|انشئ|أنشئ|برمج|سوي|بناء|ابن|ابني)\s*(لي\s*)?(موقع(\s*ويب|\s*إلكتروني|\s*الكتروني)?|صفحة\s*ويب|ويب\s*سايت|صفحة\s*هبوط|متجر\s*إلكتروني|متجر\s*الكتروني)|^(موقع|موقع\s*ويب|ويب\s*سايت)\s+|(build|create|make|design|code)\s+(me\s+)?(a\s+)?(website|web\s*site|web\s*page|landing\s*page|portfolio\s*site)/i.test(
      lower
    );
  if (wantsCreate) return "create";

  if (hasActiveWebsite) {
    const wantsEdit =
      /(عدل|تعديل|غير|غيّر|ضيف|أضف|اضف|شيل|احذف|امسح|كبر|صغر|لون|ألوان|خلفية|خلفيه|خلي|خليه|طور|صلح|حدث|بدل|حط|زود|نقص|edit|change|add|remove|delete|fix|update|make\s+it|color|theme|button|section|header|footer|bigger|smaller)/i.test(
        lower
      );
    if (wantsEdit) return "edit";
  }

  return null;
}

export default function App() {
  const [language, setLanguage] = useState<LanguageCode>(() => {
    try {
      const saved = localStorage.getItem("stimai_lang");
      if (saved && LANGUAGE_OPTIONS.some((o) => o.code === saved)) {
        return saved as LanguageCode;
      }
    } catch {
      // Ignore storage errors
    }
    return "ar";
  });
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [langQuery, setLangQuery] = useState("");
  const strings = getUiStrings(language);

  const filteredLanguages = useMemo(() => {
    const q = langQuery.trim().toLowerCase();
    if (!q) return LANGUAGE_OPTIONS;
    return LANGUAGE_OPTIONS.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.englishName.toLowerCase().includes(q) ||
        opt.arabicName.toLowerCase().includes(q) ||
        opt.code.toLowerCase().includes(q)
    );
  }, [langQuery]);

  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string>(() => createId("chat"));
  const [activeAppId, setActiveAppId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mediaItems, setMediaItems] = useState<SavedMediaItem[]>([]);
  const [savedApps, setSavedApps] = useState<SavedAppItem[]>([]);
  const [homeworkItems, setHomeworkItems] = useState<SavedHomeworkItem[]>([]);

  const [inputText, setInputText] = useState("");
  const [attached, setAttached] = useState<AttachedMedia | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [statusNote, setStatusNote] = useState("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [companionOpen, setCompanionOpen] = useState(false);
  const [appBuilderOpen, setAppBuilderOpen] = useState(false);
  const [launchAppId, setLaunchAppId] = useState<string | null>(null);
  const [websiteBuilderOpen, setWebsiteBuilderOpen] = useState(false);
  const [launchSiteId, setLaunchSiteId] = useState<string | null>(null);
  const [shareAppItem, setShareAppItem] = useState<SavedAppItem | null>(null);
  const [gameStudioOpen, setGameStudioOpen] = useState(false);
  const [launchGameItem, setLaunchGameItem] = useState<SavedAppItem | null>(null);
  const [homeworkOpen, setHomeworkOpen] = useState(false);
  const [launchHomeworkItem, setLaunchHomeworkItem] = useState<SavedHomeworkItem | null>(null);
  const [paymentsOpen, setPaymentsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [userProfile, setUserProfile] = useState<StoredUserProfile | null>(() =>
    loadStoredUserProfile()
  );
  const [profileChecked, setProfileChecked] = useState<boolean>(() =>
    Boolean(loadStoredUserProfile()) || hasRegisteredBefore()
  );
  const [splashVisible, setSplashVisible] = useState(true);
  const [activePaidServices, setActivePaidServices] = useState<Record<string, number>>({});
  const [ownerPendingRequests, setOwnerPendingRequests] = useState<AccountPaymentOrder[]>([]);
  const [snoozedOwnerIds, setSnoozedOwnerIds] = useState<string[]>([]);
  const [ownerCodeExportAvailable, setOwnerCodeExportAvailable] = useState(false);
  const [expiryTick, setExpiryTick] = useState(() => Date.now());

  const isAllPaidUnlocked = useMemo(() => {
    if (account?.isOwnerVip) return true;
    const now = expiryTick;
    return [
      "characters",
      "app_builder",
      "website_builder",
      "game_builder",
      "pdf_chat",
    ].some((k) => {
      const until = activePaidServices[k];
      return typeof until === "number" && until > now;
    });
  }, [account?.isOwnerVip, activePaidServices, expiryTick]);

  const requirePaidOrOpenModal = useCallback((): boolean => {
    if (isAllPaidUnlocked) return true;
    setPaymentsOpen(true);
    return false;
  }, [isAllPaidUnlocked]);

  // Periodically re-evaluate expiry so expired 30-day plans automatically re-lock
  useEffect(() => {
    const id = window.setInterval(() => setExpiryTick(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Silently restore persisted account session & profile from server during splash
  useEffect(() => {
    let active = true;
    Promise.all([
      authFetch("/api/auth/me").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      syncServerUserProfileOnce().catch(() => null),
    ])
      .then(([meData, prof]) => {
        if (!active) return;
        if (meData?.authenticated && meData.account) {
          const acc = meData.account as UserAccount;
          setAccount(acc);
          setUserProfile({ name: acc.name, phone: acc.phone, registeredAt: acc.createdAt });
          if (meData.activeServices && typeof meData.activeServices === "object") {
            setActivePaidServices(meData.activeServices as Record<string, number>);
            setExpiryTick(Date.now());
          }
        } else if (prof) {
          setUserProfile(prof);
        }
      })
      .finally(() => {
        if (active) setProfileChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Verify active paid / owner VIP entitlements from server + poll so WhatsApp approval unlocks automatically
  useEffect(() => {
    const ownerToken = getExistingOwnerToken();
    if (!ownerToken && !account) return;
    let active = true;
    const fetchStatus = () => {
      const tok = getExistingOwnerToken();
      const url = tok
        ? `/api/payments/status?ownerToken=${encodeURIComponent(tok)}`
        : "/api/payments/status";
      authFetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!active || !data?.activeServices || typeof data.activeServices !== "object") return;
          setActivePaidServices(data.activeServices as Record<string, number>);
          setExpiryTick(Date.now());
        })
        .catch(() => {
          // Keep fail-closed state on transient fetch errors
        });
    };
    fetchStatus();
    const pollId = !isAllPaidUnlocked ? window.setInterval(fetchStatus, 3500) : 0;
    const onFocus = () => fetchStatus();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      if (pollId) window.clearInterval(pollId);
      window.removeEventListener("focus", onFocus);
    };
  }, [userProfile, account, companionOpen, paymentsOpen, isAllPaidUnlocked]);

  // Real-time Owner VIP incoming payment request alerts (SSE stream + 5s polling fallback)
  useEffect(() => {
    if (!account?.isOwnerVip) {
      setOwnerPendingRequests([]);
      setOwnerCodeExportAvailable(false);
      return;
    }
    let active = true;
    let streamController: AbortController | null = null;
    let reconnectTimer = 0;

    authFetch("/api/owner/export-code-status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data && typeof data.available === "boolean") {
          setOwnerCodeExportAvailable(data.available);
        }
      })
      .catch(() => {});

    const applyRequests = (list: unknown) => {
      if (!active || !Array.isArray(list)) return;
      const pending = (list as AccountPaymentOrder[]).filter((r) => r.status === "pending");
      setOwnerPendingRequests(pending);
    };

    const fetchPending = () => {
      authFetch("/api/payments/admin-pending")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.requests) applyRequests(data.requests);
        })
        .catch(() => {});
    };

    const connectStream = async () => {
      if (!active) return;
      streamController?.abort();
      const ctrl = new AbortController();
      streamController = ctrl;
      try {
        const res = await fetch("/api/payments/admin-stream", {
          method: "GET",
          credentials: "include",
          headers: authHeaders(),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error("stream_unavailable");
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (active) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx = buffer.indexOf("\n\n");
          while (idx !== -1) {
            const rawEvent = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            for (const line of rawEvent.split("\n")) {
              if (line.startsWith("data:")) {
                const jsonStr = line.slice(5).trim();
                if (jsonStr) {
                  try {
                    const evt = JSON.parse(jsonStr) as {
                      type?: string;
                      requests?: AccountPaymentOrder[];
                      ownerCodeExportAvailable?: boolean;
                    };
                    if (evt.requests) applyRequests(evt.requests);
                    if (
                      evt.type === "new_request" &&
                      Array.isArray(evt.requests) &&
                      typeof Notification !== "undefined" &&
                      Notification.permission === "granted"
                    ) {
                      const newestPending = evt.requests.find((r) => r.status === "pending");
                      if (newestPending) {
                        try {
                          new Notification("طلب دفع جديد — STiMAi", {
                            body: `هل تريد الموافقة على ${newestPending.buyerName || "مشتري"}؟ (${newestPending.amountEgp} ج.م · كاش: ${newestPending.senderPhone})`,
                            tag: `stimai-pay-${newestPending.id}`,
                          });
                        } catch {
                          // Ignore notification construction failure on restricted browsers
                        }
                      }
                    }
                    if (typeof evt.ownerCodeExportAvailable === "boolean") {
                      setOwnerCodeExportAvailable(evt.ownerCodeExportAvailable);
                    }
                  } catch {
                    // Ignore malformed chunk
                  }
                }
              }
            }
            idx = buffer.indexOf("\n\n");
          }
        }
      } catch {
        // Reconnect quietly below
      }
      if (active) {
        reconnectTimer = window.setTimeout(connectStream, 4000);
      }
    };

    fetchPending();
    void connectStream();
    const fallbackPoll = window.setInterval(fetchPending, 5000);
    const onFocus = () => fetchPending();
    window.addEventListener("focus", onFocus);

    return () => {
      active = false;
      streamController?.abort();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.clearInterval(fallbackPoll);
      window.removeEventListener("focus", onFocus);
    };
  }, [account?.id, account?.isOwnerVip]);

  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const langMenuRef = useRef<HTMLDivElement | null>(null);

  // Close language dropdown on outside click or Escape
  useEffect(() => {
    if (!langMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLangMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [langMenuOpen]);

  // Sync document dir and lang
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = strings.dir;
    localStorage.setItem("stimai_lang", language);
  }, [language, strings.dir]);

  // Load chats & saved media from IndexedDB
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [loadedChats, loadedMedia, loadedApps, loadedHomework] =
          await Promise.all([
            getAllChats(),
            getAllMedia(),
            getAllApps(),
            getAllHomework().catch(() => [] as SavedHomeworkItem[]),
          ]);
        if (!mounted) return;
        setChats(loadedChats);
        setMediaItems(loadedMedia);
        setSavedApps(loadedApps);
        setHomeworkItems(loadedHomework);
        if (loadedChats.length > 0) {
          setActiveChatId(loadedChats[0].id);
          setActiveAppId(loadedChats[0].activeAppId);
          setMessages(loadedChats[0].messages);
        }
      } catch {
        // IndexedDB fallback silently
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Map saved media IDs to object URLs for inline rendering
  const mediaUrlMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of mediaItems) {
      map[item.id] = URL.createObjectURL(item.blob);
    }
    return map;
  }, [mediaItems]);

  useEffect(() => {
    return () => {
      for (const url of Object.values(mediaUrlMap)) {
        URL.revokeObjectURL(url);
      }
    };
  }, [mediaUrlMap]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({
      behavior: isSending ? "auto" : "smooth",
    });
  }, [messages, statusNote, isSending]);

  const persistCurrentChat = useCallback(
    async (chatId: string, nextMessages: ChatMessage[], nextAppId?: string) => {
      if (nextMessages.length === 0) return;
      const firstUserMsg = nextMessages.find((m) => m.role === "user");
      const title =
        firstUserMsg?.text?.trim().slice(0, 46) ||
        firstUserMsg?.attachedMedia?.title ||
        "STiMAi";
      const session: ChatSession = {
        id: chatId,
        title,
        updatedAt: Date.now(),
        messages: nextMessages,
        activeAppId: nextAppId ?? activeAppId,
      };
      await saveChat(session);
      setChats((prev) => {
        const filtered = prev.filter((c) => c.id !== chatId);
        return [session, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
      });
    },
    [activeAppId]
  );

  const handleNewChat = () => {
    if (isSending) return;
    setActiveChatId(createId("chat"));
    setActiveAppId(undefined);
    setMessages([]);
    setAttached(null);
  };

  const handleSelectChat = (id: string) => {
    const found = chats.find((c) => c.id === id);
    if (!found) return;
    setActiveChatId(found.id);
    setActiveAppId(found.activeAppId);
    setMessages(found.messages);
  };

  const handleDeleteChat = async (id: string) => {
    const targetChat = chats.find((c) => c.id === id);
    const remaining = chats.filter((c) => c.id !== id);

    const appIdsInTarget = new Set<string>();
    if (targetChat?.activeAppId) appIdsInTarget.add(targetChat.activeAppId);
    for (const msg of targetChat?.messages || []) {
      if (msg.linkedApp?.id) appIdsInTarget.add(msg.linkedApp.id);
    }

    const referencedInRemaining = new Set<string>();
    for (const c of remaining) {
      if (c.activeAppId) referencedInRemaining.add(c.activeAppId);
      for (const msg of c.messages || []) {
        if (msg.linkedApp?.id) referencedInRemaining.add(msg.linkedApp.id);
      }
    }

    const appIdsToDelete = [...appIdsInTarget].filter(
      (appId) => !referencedInRemaining.has(appId)
    );

    await deleteChatById(id).catch(() => {});
    if (appIdsToDelete.length > 0) {
      const itemsToRemove = savedApps.filter((a) => appIdsToDelete.includes(a.id));
      await Promise.all([
        ...appIdsToDelete.map((appId) => deleteAppById(appId).catch(() => {})),
        ...itemsToRemove.map((item) => deletePublishedCopyOnServer(item)),
      ]);
      const deleteSet = new Set(appIdsToDelete);
      setSavedApps((prev) => prev.filter((a) => !deleteSet.has(a.id)));
      if (launchAppId && deleteSet.has(launchAppId)) {
        setLaunchAppId(null);
        setAppBuilderOpen(false);
      }
      if (launchSiteId && deleteSet.has(launchSiteId)) {
        setLaunchSiteId(null);
        setWebsiteBuilderOpen(false);
      }
      if (activeAppId && deleteSet.has(activeAppId)) {
        setActiveAppId(undefined);
      }
      if (shareAppItem && deleteSet.has(shareAppItem.id)) {
        setShareAppItem(null);
      }
    }

    setChats(remaining);
    if (id === activeChatId) {
      if (remaining.length > 0) {
        setActiveChatId(remaining[0].id);
        setActiveAppId(remaining[0].activeAppId);
        setMessages(remaining[0].messages);
      } else {
        setActiveChatId(createId("chat"));
        setActiveAppId(undefined);
        setMessages([]);
      }
    }
  };

  const handleClearChats = async () => {
    const linkedAppIds = new Set<string>();
    for (const c of chats) {
      if (c.activeAppId) linkedAppIds.add(c.activeAppId);
      for (const msg of c.messages || []) {
        if (msg.linkedApp?.id) linkedAppIds.add(msg.linkedApp.id);
      }
    }

    await clearAllChats().catch(() => {});
    if (linkedAppIds.size > 0) {
      const itemsToRemove = savedApps.filter((a) => linkedAppIds.has(a.id));
      await Promise.all([
        ...[...linkedAppIds].map((appId) => deleteAppById(appId).catch(() => {})),
        ...itemsToRemove.map((item) => deletePublishedCopyOnServer(item)),
      ]);
      setSavedApps((prev) => prev.filter((a) => !linkedAppIds.has(a.id)));
      if (launchAppId && linkedAppIds.has(launchAppId)) {
        setLaunchAppId(null);
        setAppBuilderOpen(false);
      }
      if (launchSiteId && linkedAppIds.has(launchSiteId)) {
        setLaunchSiteId(null);
        setWebsiteBuilderOpen(false);
      }
      if (shareAppItem && linkedAppIds.has(shareAppItem.id)) {
        setShareAppItem(null);
      }
    }

    setChats([]);
    setActiveChatId(createId("chat"));
    setActiveAppId(undefined);
    setMessages([]);
  };

  const handleDeleteMedia = async (id: string) => {
    await deleteMediaItemById(id);
    setMediaItems((prev) => prev.filter((m) => m.id !== id));
  };

  const handleClearMediaKind = async (kind: "image" | "video" | "pdf") => {
    await clearMediaByKind(kind);
    setMediaItems((prev) => prev.filter((m) => m.kind !== kind));
  };

  const handleLaunchApp = (appId: string) => {
    const found = savedApps.find((a) => a.id === appId);
    if (found?.kind === "website") {
      setLaunchSiteId(appId);
      setWebsiteBuilderOpen(true);
      return;
    }
    setLaunchAppId(appId);
    setAppBuilderOpen(true);
  };

  const handleAppSaved = (item: SavedAppItem) => {
    setSavedApps((prev) => {
      const rest = prev.filter((a) => a.id !== item.id);
      return [item, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
    });
    setActiveAppId(item.id);
  };

  const handleAppPublished = async (updated: SavedAppItem) => {
    await saveAppItem(updated).catch(() => {});
    setSavedApps((prev) => {
      const rest = prev.filter((a) => a.id !== updated.id);
      return [updated, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
    });
    setShareAppItem((prev) => (prev?.id === updated.id ? updated : prev));
  };

  const handleOpenShareApp = (item: SavedAppItem) => {
    setShareAppItem(item);
  };

  const deletePublishedCopyOnServer = async (item: SavedAppItem | undefined) => {
    if (!item?.deleteToken) return;
    try {
      if (item.kind === "website" && item.siteSlug) {
        await fetch("/api/delete-published-website", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            slug: item.siteSlug,
            deleteToken: item.deleteToken,
          }),
        });
      } else if (item.publishedId) {
        await fetch("/api/delete-published-app", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: item.publishedId,
            deleteToken: item.deleteToken,
          }),
        });
      }
    } catch {
      // Best-effort remote deletion; local deletion still completes
    }
  };

  const handleDeleteApp = async (id: string) => {
    const targetItem = savedApps.find((a) => a.id === id);
    await Promise.all([
      deleteAppById(id).catch(() => {}),
      deletePublishedCopyOnServer(targetItem),
    ]);
    setSavedApps((prev) => prev.filter((a) => a.id !== id));
    if (activeAppId === id) {
      setActiveAppId(undefined);
    }
    if (launchAppId === id) {
      setLaunchAppId(null);
      setAppBuilderOpen(false);
    }
    if (launchSiteId === id) {
      setLaunchSiteId(null);
      setWebsiteBuilderOpen(false);
    }
    if (shareAppItem?.id === id) {
      setShareAppItem(null);
    }
  };

  const handleClearApps = async () => {
    const appItems = savedApps.filter((a) => a.kind !== "website" && a.kind !== "game");
    if (appItems.length === 0) return;
    await Promise.all([
      ...appItems.map((item) => deleteAppById(item.id).catch(() => {})),
      ...appItems.map((item) => deletePublishedCopyOnServer(item)),
    ]);
    const deleteSet = new Set(appItems.map((a) => a.id));
    setSavedApps((prev) => prev.filter((a) => !deleteSet.has(a.id)));
    if (activeAppId && deleteSet.has(activeAppId)) {
      setActiveAppId(undefined);
    }
    if (launchAppId && deleteSet.has(launchAppId)) {
      setLaunchAppId(null);
      setAppBuilderOpen(false);
    }
    if (shareAppItem && deleteSet.has(shareAppItem.id)) {
      setShareAppItem(null);
    }
  };

  const handleClearGames = async () => {
    const gameItems = savedApps.filter((a) => a.kind === "game");
    if (gameItems.length === 0) return;
    await Promise.all(gameItems.map((g) => deleteAppById(g.id).catch(() => {})));
    const deleteSet = new Set(gameItems.map((g) => g.id));
    setSavedApps((prev) => prev.filter((a) => !deleteSet.has(a.id)));
    if (launchGameItem && deleteSet.has(launchGameItem.id)) {
      setLaunchGameItem(null);
      setGameStudioOpen(false);
    }
  };

  const handleHomeworkSaved = (item: SavedHomeworkItem) => {
    setHomeworkItems((prev) => {
      const rest = prev.filter((h) => h.id !== item.id);
      return [item, ...rest].sort((a, b) => b.createdAt - a.createdAt);
    });
  };

  const handleDeleteHomework = async (id: string) => {
    await deleteHomeworkById(id).catch(() => {});
    setHomeworkItems((prev) => prev.filter((h) => h.id !== id));
  };

  const handleClearHomework = async () => {
    await clearAllHomework().catch(() => {});
    setHomeworkItems([]);
  };

  const handleClearWebsites = async () => {
    const siteItems = savedApps.filter((a) => a.kind === "website");
    if (siteItems.length === 0) return;
    await Promise.all([
      ...siteItems.map((item) => deleteAppById(item.id).catch(() => {})),
      ...siteItems.map((item) => deletePublishedCopyOnServer(item)),
    ]);
    const deleteSet = new Set(siteItems.map((a) => a.id));
    setSavedApps((prev) => prev.filter((a) => !deleteSet.has(a.id)));
    if (activeAppId && deleteSet.has(activeAppId)) {
      setActiveAppId(undefined);
    }
    if (launchSiteId && deleteSet.has(launchSiteId)) {
      setLaunchSiteId(null);
      setWebsiteBuilderOpen(false);
    }
    if (shareAppItem && deleteSet.has(shareAppItem.id)) {
      setShareAppItem(null);
    }
  };

  const handleWipeAllMyData = async () => {
    const allItems = [...savedApps];
    await Promise.all([
      clearAllChats().catch(() => {}),
      clearAllHomework().catch(() => {}),
      clearMediaByKind("image").catch(() => {}),
      clearMediaByKind("video").catch(() => {}),
      clearMediaByKind("pdf").catch(() => {}),
      ...allItems.map((item) => deleteAppById(item.id).catch(() => {})),
      ...allItems.map((item) => deletePublishedCopyOnServer(item)),
    ]);
    setChats([]);
    setSavedApps([]);
    setMediaItems([]);
    setHomeworkItems([]);
    setMessages([]);
    setActiveAppId(undefined);
    setLaunchAppId(null);
    setLaunchSiteId(null);
    setLaunchGameItem(null);
    setLaunchHomeworkItem(null);
    setShareAppItem(null);
    setAppBuilderOpen(false);
    setWebsiteBuilderOpen(false);
    setGameStudioOpen(false);
    setHomeworkOpen(false);
    setActiveChatId(createId("chat"));
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isImage = /^image\/(jpeg|png|webp)$/i.test(file.type) ||
      /\.(jpe?g|png|webp)$/i.test(file.name);

    if (isImage) {
      if (file.size > 10 * 1024 * 1024) {
        setStatusNote(
          language.startsWith("ar")
            ? "حجم الصورة كبير جداً (الحد الأقصى 10 ميجابايت)."
            : "Image file is too large (max 10 MB)."
        );
        return;
      }
      const mimeType =
        file.type === "image/png" || /\.png$/i.test(file.name)
          ? "image/png"
          : file.type === "image/webp" || /\.webp$/i.test(file.name)
          ? "image/webp"
          : "image/jpeg";
      const base64 = await fileToBase64(file);
      const previewUrl = URL.createObjectURL(file);
      const mediaId = createId("img");
      const saved: SavedMediaItem = {
        id: mediaId,
        kind: "image",
        title: file.name.replace(/\.[^.]+$/, "") || "Photo",
        source: "uploaded",
        mimeType,
        blob: file,
        createdAt: Date.now(),
      };
      await saveMediaItem(saved).catch(() => {});
      setMediaItems((prev) => [saved, ...prev]);
      setAttached({
        id: mediaId,
        kind: "image",
        mimeType,
        base64,
        previewUrl,
        fileName: saved.title,
        fileSize: file.size,
        blob: file,
      });
      return;
    }

    if (!isPdf) {
      setStatusNote(
        language.startsWith("ar")
          ? "يمكنك إرفاق صورة (JPG / PNG / WebP) في الشات العادي مجاناً، أو ملف PDF للمشتركين."
          : "Attach a JPG/PNG/WebP image (free) or a PDF document (subscribers)."
      );
      return;
    }

    if (!requirePaidOrOpenModal()) return;
    if (file.size > 20 * 1024 * 1024) {
      setStatusNote(
        language.startsWith("ar")
          ? "حجم ملف PDF كبير جداً (الحد الأقصى 20 ميجابايت)."
          : "PDF file is too large (max 20 MB)."
      );
      return;
    }
    const base64 = await fileToBase64(file);
    const previewUrl = URL.createObjectURL(file);
    const mediaId = createId("pdf");
    const saved: SavedMediaItem = {
      id: mediaId,
      kind: "pdf",
      title: file.name.replace(/\.pdf$/i, "") || "PDF Document",
      source: "uploaded",
      mimeType: "application/pdf",
      blob: file,
      createdAt: Date.now(),
    };
    await saveMediaItem(saved).catch(() => {});
    setMediaItems((prev) => [saved, ...prev]);
    setAttached({
      id: mediaId,
      kind: "pdf",
      mimeType: "application/pdf",
      base64,
      previewUrl,
      fileName: saved.title,
      fileSize: file.size,
      blob: file,
    });
  };

  const clearAttachment = () => {
    if (attached?.previewUrl) {
      URL.revokeObjectURL(attached.previewUrl);
    }
    setAttached(null);
  };

  const handleDownloadRef = (
    mediaId: string,
    title: string,
    kind: "image" | "video" | "pdf"
  ) => {
    const url = mediaUrlMap[mediaId];
    if (!url) return;
    const item = mediaItems.find((m) => m.id === mediaId);
    const ext =
      kind === "pdf"
        ? "pdf"
        : kind === "video"
        ? (item?.mimeType || "").includes("mp4")
          ? "mp4"
          : "webm"
        : "png";
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title || "stimai"}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if ((!text && !attached) || isSending) return;

    const currentChatId = activeChatId;
    const currentAttachment = attached;
    const promptText =
      text ||
      (currentAttachment?.kind === "pdf"
        ? "اقرأ ملف PDF ده بالكامل ولخصه واشرحه بدقة ووضوح."
        : currentAttachment?.kind === "image"
        ? "شوف الصورة دي واشرحلي اللي فيها بالتفصيل ووضوح."
        : "");

    const userMsg: ChatMessage = {
      id: createId("msg"),
      role: "user",
      text: promptText,
      timestamp: Date.now(),
      attachedMedia: currentAttachment
        ? {
            id: currentAttachment.id,
            kind: currentAttachment.kind,
            mimeType: currentAttachment.mimeType,
            title: currentAttachment.fileName,
            source: "uploaded",
          }
        : undefined,
    };

    const assistantMsgId = createId("msg");
    const placeholderAssistant: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      text: "",
      timestamp: Date.now(),
    };

    const initialMessages = [...messages, userMsg, placeholderAssistant];
    setMessages(initialMessages);
    setInputText("");
    setAttached(null);
    setIsSending(true);

    const currentActiveApp = activeAppId
      ? savedApps.find((a) => a.id === activeAppId)
      : undefined;
    const isActiveWebsite = currentActiveApp?.kind === "website";
    const websiteIntent = detectWebsiteIntent(
      promptText,
      isActiveWebsite,
      Boolean(currentAttachment)
    );
    const appIntent = websiteIntent
      ? null
      : detectAppIntent(
          promptText,
          Boolean(currentActiveApp) && !isActiveWebsite,
          Boolean(currentAttachment)
        );

    try {
      if (websiteIntent) {
        if (!requirePaidOrOpenModal()) {
          const lockedMsg = language.startsWith("ar")
            ? "بناء المواقع ميزة مدفوعة — اشترك في الباقة الشهرية عبر اتصالات كاش لتفعيل جميع المميزات لمدة شهر واحد (30 يوم) وبعدها تقفل تلقائياً."
            : "Website building is a paid feature — subscribe via Etisalat Cash for 1 month (30 days) to unlock.";
          const finalMessages = initialMessages.map((m) =>
            m.id === assistantMsgId ? { ...m, text: lockedMsg } : m
          );
          setMessages(finalMessages);
          await persistCurrentChat(currentChatId, finalMessages);
          return;
        }
        setStatusNote(strings.websiteBuilding);
        const res = await authFetch("/api/build-website", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: promptText,
            previousHtml:
              websiteIntent === "edit" ? currentActiveApp?.html || "" : "",
            seoDescription:
              websiteIntent === "edit"
                ? currentActiveApp?.seoDescription || ""
                : "",
            language,
          }),
        });
        if (!res.ok || !res.body) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || "تعذر إنشاء الموقع حالياً.");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let builtHtml = "";
        let builtTitle = "";
        let builtDesc = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            try {
              const evt = JSON.parse(jsonStr);
              if (evt.type === "done" && evt.html) {
                builtHtml = evt.html;
                builtTitle = evt.title || promptText.slice(0, 42);
                builtDesc =
                  evt.description ||
                  (websiteIntent === "edit"
                    ? currentActiveApp?.seoDescription || ""
                    : "");
              } else if (evt.type === "error") {
                throw new Error(evt.message || "تعذر إنشاء الموقع.");
              }
            } catch (innerErr) {
              if (
                innerErr instanceof Error &&
                !innerErr.message.includes("JSON")
              ) {
                throw innerErr;
              }
            }
          }
        }

        if (!builtHtml) {
          throw new Error("لم يتم استلام كود الموقع، يرجى المحاولة مرة أخرى.");
        }

        const now = Date.now();
        const editingSite =
          websiteIntent === "edit" && isActiveWebsite
            ? currentActiveApp
            : undefined;
        const siteItem: SavedAppItem = {
          id: editingSite ? editingSite.id : createId("site"),
          kind: "website",
          title: builtTitle,
          prompt: promptText,
          html: builtHtml,
          seoDescription: builtDesc,
          publishedUrl: editingSite?.publishedUrl,
          publishedAt: editingSite?.publishedAt,
          seoKeywords: editingSite?.seoKeywords,
          siteSlug: editingSite?.siteSlug,
          sitemapUrl: editingSite?.sitemapUrl,
          createdAt: editingSite ? editingSite.createdAt : now,
          updatedAt: now,
        };
        await saveAppItem(siteItem).catch(() => {});
        handleAppSaved(siteItem);

        const finalMessages = initialMessages.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                text:
                  websiteIntent === "edit"
                    ? `${strings.websiteUpdatedMsg}\n«${siteItem.title}»`
                    : `${strings.websiteCreatedMsg}\n«${siteItem.title}»`,
                linkedApp: { id: siteItem.id, title: siteItem.title },
              }
            : m
        );
        setMessages(finalMessages);
        await persistCurrentChat(currentChatId, finalMessages, siteItem.id);
      } else if (appIntent) {
        if (!requirePaidOrOpenModal()) {
          const lockedMsg = language.startsWith("ar")
            ? "بناء التطبيقات ميزة مدفوعة — اشترك في الباقة الشهرية عبر اتصالات كاش لتفعيل جميع المميزات لمدة شهر واحد (30 يوم) وبعدها تقفل تلقائياً."
            : "App building is a paid feature — subscribe via Etisalat Cash for 1 month (30 days) to unlock.";
          const finalMessages = initialMessages.map((m) =>
            m.id === assistantMsgId ? { ...m, text: lockedMsg } : m
          );
          setMessages(finalMessages);
          await persistCurrentChat(currentChatId, finalMessages);
          return;
        }
        setStatusNote(strings.appBuilderBuilding);
        const res = await authFetch("/api/build-app", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: promptText,
            previousHtml: appIntent === "edit" ? currentActiveApp?.html || "" : "",
            language,
          }),
        });
        if (!res.ok || !res.body) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || "تعذر تصميم التطبيق حالياً.");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let builtHtml = "";
        let builtTitle = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            try {
              const evt = JSON.parse(jsonStr);
              if (evt.type === "done" && evt.html) {
                builtHtml = evt.html;
                builtTitle = evt.title || promptText.slice(0, 42);
              } else if (evt.type === "error") {
                throw new Error(evt.message || "تعذر إنشاء التطبيق.");
              }
            } catch (innerErr) {
              if (innerErr instanceof Error && !innerErr.message.includes("JSON")) {
                throw innerErr;
              }
            }
          }
        }

        if (!builtHtml) {
          throw new Error("لم يتم استلام كود التطبيق، يرجى المحاولة مرة أخرى.");
        }

        const now = Date.now();
        const appItem: SavedAppItem = {
          id:
            appIntent === "edit" && currentActiveApp
              ? currentActiveApp.id
              : createId("app"),
          title: builtTitle,
          prompt: promptText,
          html: builtHtml,
          createdAt:
            appIntent === "edit" && currentActiveApp
              ? currentActiveApp.createdAt
              : now,
          updatedAt: now,
        };
        await saveAppItem(appItem).catch(() => {});
        handleAppSaved(appItem);

        const finalMessages = initialMessages.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                text:
                  appIntent === "edit"
                    ? `${strings.appBuilderUpdatedMsg}\n«${appItem.title}»`
                    : `${strings.appBuilderCreatedMsg}\n«${appItem.title}»`,
                linkedApp: { id: appItem.id, title: appItem.title },
              }
            : m
        );
        setMessages(finalMessages);
        await persistCurrentChat(currentChatId, finalMessages, appItem.id);
      } else {
        // Streaming fast Q&A (Free: text chat | Paid: PDF analysis)
        const res = await authFetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: promptText,
            language,
            history: messages.map((m) => ({ role: m.role, text: m.text })),
            media: currentAttachment
              ? {
                  data: currentAttachment.base64,
                  mimeType: currentAttachment.mimeType,
                  kind: currentAttachment.kind,
                }
              : undefined,
          }),
        });

        if (!res.ok || !res.body) {
          const errJson = await res.json().catch(() => ({}));
          if (res.status === 402 || errJson.requiresPayment) {
            setPaymentsOpen(true);
          }
          throw new Error(errJson.error || "تعذر الاتصال بالخادم.");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let accumulated = "";

        const parseSseBlock = (block: string) => {
          for (const rawLine of block.split(/\r?\n/)) {
            const trimmed = rawLine.trim();
            if (!trimmed.startsWith("data:")) continue;
            const payloadStr = trimmed.slice(5).trim();
            if (!payloadStr) continue;
            let evt: { type?: string; text?: string; fullText?: string; message?: string } | null = null;
            try {
              evt = JSON.parse(payloadStr);
            } catch {
              continue;
            }
            if (!evt) continue;
            if (evt.type === "delta" && evt.text) {
              accumulated += evt.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, text: accumulated } : m
                )
              );
            } else if (evt.type === "done" && evt.fullText && !accumulated) {
              accumulated = evt.fullText;
            } else if (evt.type === "error") {
              throw new Error(evt.message || "حدث خطأ في الاستجابة.");
            }
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() || "";
          for (const block of blocks) {
            parseSseBlock(block);
          }
        }
        if (buffer.trim()) {
          parseSseBlock(buffer);
        }

        const finalText = accumulated.trim() || "تم الاستلام.";
        const finalMessages = initialMessages.map((m) =>
          m.id === assistantMsgId ? { ...m, text: finalText } : m
        );
        setMessages(finalMessages);
        await persistCurrentChat(currentChatId, finalMessages);
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "";
      const errorMsg =
        !rawMsg || /failed to fetch|networkerror|load failed/i.test(rawMsg)
          ? "تعذر الاتصال بالخادم حالياً — جرّب الإرسال تاني بعد ثانية."
          : rawMsg;
      const failedMessages = initialMessages.map((m) =>
        m.id === assistantMsgId
          ? { ...m, text: errorMsg, isError: true }
          : m
      );
      setMessages(failedMessages);
    } finally {
      if (currentAttachment?.previewUrl) {
        URL.revokeObjectURL(currentAttachment.previewUrl);
      }
      setStatusNote("");
      setIsSending(false);
    }
  };

  return (
    <div className="min-h-dvh h-dvh flex flex-col luxury-canvas text-[#E2E8F0] overflow-hidden">
      {/* Top Bar: 3-zone contract */}
      <header className="relative h-15 shrink-0 bg-[#070A16]/90 backdrop-blur-xl px-4 sm:px-6 flex items-center justify-between gap-4 border-b border-[#6366F1]/20">
        {/* Zone 1: 3-lines Menu + STiMAi Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl luxury-surface border border-[#CBD5E1]/18 text-[#E2E8F0] hover:border-[#6366F1]/70 hover:text-[#A5B4FC] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
            aria-label={strings.menuTitle}
          >
            <Menu className="w-5 h-5" />
            {account?.isOwnerVip && ownerPendingRequests.length > 0 && (
              <span className="absolute -top-1.5 -end-1.5 min-w-[20px] h-5 px-1 rounded-full bg-red-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow-lg">
                {ownerPendingRequests.length}
              </span>
            )}
          </button>
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src={LAUNCH_LOGO_SRC}
              alt="STiMAI"
              className="w-8 h-8 rounded-lg object-cover ring-1 ring-indigo-400/35 shadow-[0_0_14px_rgba(99,102,241,0.35)]"
            />
            <span
              dir="ltr"
              className="font-display text-xl font-bold tracking-wide whitespace-nowrap shrink-0 bg-gradient-to-r from-[#22D3EE] via-[#60A5FA] to-[#A855F7] bg-clip-text text-transparent"
            >
              STiMAI
            </span>
          </div>
        </div>

        {/* Zone 2: Globe Language Picker + New Chat */}
        <nav className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div ref={langMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setLangMenuOpen((v) => !v)}
              className="w-9 h-9 rounded-full luxury-surface border border-[#CBD5E1]/18 text-[#CBD5E1] hover:border-[#6366F1]/70 hover:text-[#A5B4FC] flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
              aria-label={strings.changeLanguage}
              title={strings.changeLanguage}
              aria-expanded={langMenuOpen}
            >
              <Globe className="w-4 h-4 text-[#6366F1]" />
            </button>

            {langMenuOpen && (
              <div
                className={`absolute top-12 z-50 w-80 sm:w-96 rounded-2xl bg-[#0C1022]/98 backdrop-blur-xl border border-[#6366F1]/50 shadow-2xl overflow-hidden ${
                  strings.dir === "rtl" ? "left-0" : "right-0"
                }`}
                role="menu"
              >
                <div className="p-3 border-b border-white/15">
                  <div className="flex items-center gap-2.5 px-3 h-11 rounded-xl bg-[#141B35] border border-white/15 focus-within:border-[#6366F1]/80">
                    <Search className="w-4 h-4 text-[#6366F1] shrink-0" />
                    <input
                      type="text"
                      value={langQuery}
                      onChange={(e) => setLangQuery(e.target.value)}
                      placeholder={
                        strings.dir === "rtl"
                          ? "ابحث عن أي لغة..."
                          : "Search any language..."
                      }
                      className="w-full bg-transparent text-sm text-white placeholder-[#9BA3B5] focus:outline-none"
                    />
                    {langQuery && (
                      <button
                        type="button"
                        onClick={() => setLangQuery("")}
                        className="text-[#94A3B8] hover:text-white"
                        aria-label={strings.close}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-[70dvh] overflow-y-auto p-2 space-y-1">
                  {filteredLanguages.length === 0 ? (
                    <div className="text-sm text-[#A8B0BE] text-center py-8 px-4">
                      {strings.dir === "rtl"
                        ? "لا توجد لغة مطابقة"
                        : "No matching language"}
                    </div>
                  ) : (
                    filteredLanguages.map((opt) => {
                      const isActive = opt.code === language;
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setLanguage(opt.code);
                            setLangMenuOpen(false);
                            setLangQuery("");
                          }}
                          className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-start transition-colors ${
                            isActive
                              ? "bg-[#6366F1]/25 border border-[#6366F1]/55 text-[#F1F5F9]"
                              : "border border-transparent text-white hover:bg-white/8 hover:text-[#F1F5F9]"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold leading-snug truncate">
                              {opt.label}
                            </div>
                            <div className="text-xs text-[#C2CAD6] leading-snug truncate mt-0.5">
                              {strings.dir === "rtl"
                                ? `${opt.arabicName} · ${opt.englishName}`
                                : `${opt.englishName} · ${opt.code.toUpperCase()}`}
                            </div>
                          </div>
                          {isActive && (
                            <Check className="w-4 h-4 text-[#38BDF8] shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleNewChat}
            className="min-h-[40px] px-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#CBD5E1] hover:text-[#A5B4FC] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 text-[#6366F1]" />
            <span>{strings.newChat}</span>
          </button>
        </nav>
      </header>

      {/* Main Conversation Viewport */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-3xl mx-auto flex flex-col gap-5">
          {messages.length === 0 ? (
            <div className="py-10 sm:py-16 flex flex-col items-center text-center">
              {/* Sculptural Luxury Medallion with Thin Color-Shifting Circle & STiM Ai */}
              <div className="relative flex items-center justify-center mb-7">
                <svg
                  viewBox="0 0 180 180"
                  className="w-40 h-40 orb-ring-spin pointer-events-none"
                  aria-hidden="true"
                >
                  <circle
                    cx="90"
                    cy="90"
                    r="84"
                    fill="none"
                    stroke="rgba(212, 216, 224, 0.2)"
                    strokeWidth="1"
                    strokeDasharray="2 8"
                  />
                  <circle
                    cx="90"
                    cy="90"
                    r="76"
                    fill="none"
                    stroke="rgba(99, 102, 241, 0.3)"
                    strokeWidth="0.75"
                  />
                </svg>

                <div
                  className="absolute w-32 h-32 rounded-[1.75rem] flex items-center justify-center border-[1.5px] thin-color-ring overflow-hidden p-1.5"
                  style={{
                    background:
                      "radial-gradient(circle at 32% 25%, #162145 0%, #090D1F 60%, #030408 100%)",
                    boxShadow:
                      "inset 0 1.5px 2px rgba(255,255,255,0.12), 0 24px 60px rgba(79,70,229,0.32)",
                  }}
                >
                  <img
                    src={LAUNCH_LOGO_SRC}
                    alt="STiMAI"
                    className="w-full h-full object-contain rounded-2xl"
                  />
                </div>
              </div>

              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance bg-gradient-to-r from-[#22D3EE] via-[#E2E8F0] to-[#A855F7] bg-clip-text text-transparent">
                {strings.welcomeTitle}
              </h1>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === "user";
              const attachedUrl = msg.attachedMedia
                ? mediaUrlMap[msg.attachedMedia.id]
                : undefined;
              const generatedUrl = msg.generatedMedia
                ? mediaUrlMap[msg.generatedMedia.id]
                : undefined;

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3.5 space-y-3 ${
                      isUser
                        ? "luxury-surface border border-[#CBD5E1]/22 text-[#F3F4F6]"
                        : msg.isError
                        ? "bg-[#1B1315] border border-indigo-400/40 text-sky-200"
                        : "bg-gradient-to-b from-[#11172E] to-[#090D1A] border border-[#6366F1]/35 shadow-[inset_0_1px_0_rgba(165, 180, 252,0.08),0_12px_30px_rgba(0,0,0,0.45)] text-[#E2E8F0]"
                    }`}
                  >
                    {!isUser && !msg.isError && (
                      <div
                        dir="ltr"
                        className="text-[11px] font-display font-bold tracking-wider text-[#6366F1]"
                      >
                        STiM Ai
                      </div>
                    )}
                    {/* Attached Media Preview inside User Message */}
                    {msg.attachedMedia && (
                      msg.attachedMedia.kind === "pdf" ? (
                        <div className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-cyan-500/20 text-cyan-300 flex items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {msg.attachedMedia.title}
                              </div>
                              <div className="text-[10px] text-cyan-200/80">PDF Document</div>
                            </div>
                          </div>
                          {attachedUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                handleDownloadRef(
                                  msg.attachedMedia!.id,
                                  msg.attachedMedia!.title,
                                  "pdf"
                                )
                              }
                              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-white/10 text-cyan-200 hover:bg-cyan-500/25 shrink-0"
                              aria-label={strings.download}
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ) : attachedUrl ? (
                        <div className="rounded-xl overflow-hidden border border-[#CBD5E1]/15 bg-black">
                          {msg.attachedMedia.kind === "video" ? (
                            <video
                              src={attachedUrl}
                              controls
                              playsInline
                              className="max-h-64 w-full object-contain"
                            />
                          ) : (
                            <img
                              src={attachedUrl}
                              alt={msg.attachedMedia.title}
                              referrerPolicy="no-referrer"
                              className="max-h-64 w-full object-contain"
                            />
                          )}
                        </div>
                      ) : null
                    )}

                    {/* Message Text */}
                    {msg.text ? (
                      <div className="text-[15px] leading-relaxed whitespace-pre-wrap">
                        {msg.text}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-sm text-[#6366F1]">
                        {statusNote ? (
                          <span>{statusNote}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 py-1" aria-label="...">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#6366F1] animate-bounce" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#6366F1]/80 animate-bounce [animation-delay:120ms]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#6366F1]/60 animate-bounce [animation-delay:240ms]" />
                          </span>
                        )}
                      </div>
                    )}

                    {/* Generated/Edited Media Output inside Assistant Message */}
                    {msg.generatedMedia && generatedUrl && (
                      <div className="pt-1 space-y-2">
                        <div className="rounded-xl overflow-hidden border border-[#6366F1]/35 bg-black">
                          {msg.generatedMedia.kind === "video" ? (
                            <video
                              src={generatedUrl}
                              controls
                              playsInline
                              className="max-h-80 w-full"
                            />
                          ) : (
                            <img
                              src={generatedUrl}
                              alt={msg.generatedMedia.title}
                              referrerPolicy="no-referrer"
                              className="max-h-80 w-full object-contain"
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadRef(
                              msg.generatedMedia!.id,
                              msg.generatedMedia!.title,
                              msg.generatedMedia!.kind
                            )
                          }
                          className="min-h-[38px] inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#6366F1] text-white text-xs font-bold hover:bg-[#818CF8] transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{strings.download}</span>
                        </button>
                      </div>
                    )}
                    {/* Linked App Launch & Publish/Share Buttons inside Assistant Message */}
                    {msg.linkedApp && (() => {
                      const linkedItem = savedApps.find((a) => a.id === msg.linkedApp!.id);
                      if (!linkedItem) return null;
                      return (
                        <div className="pt-1.5 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleLaunchApp(linkedItem.id)}
                            className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl luxury-gold-btn text-white text-xs font-bold hover:brightness-110 transition-all shadow-lg"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>
                              {linkedItem.kind === "website"
                                ? strings.websiteLaunchBtn
                                : strings.appBuilderLaunchBtn}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenShareApp(linkedItem)}
                            className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl luxury-surface border border-[#6366F1]/45 text-[#A5B4FC] text-xs font-semibold hover:border-[#6366F1] hover:bg-[#6366F1]/10 transition-all"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>{strings.appShareBtn}</span>
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })
          )}
          <div ref={scrollEndRef} />
        </div>
      </main>

      {/* Bottom Keyboard / Composer Bar */}
      <footer className="shrink-0 border-t border-[#6366F1]/20 bg-[#070A16]/95 backdrop-blur-xl px-3 sm:px-6 py-3.5">
        <div className="max-w-3xl mx-auto space-y-2.5">
          {/* Attachment Preview Strip */}
          {attached && (
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl luxury-surface border border-[#6366F1]/40">
              <div className="flex items-center gap-3 min-w-0">
                {attached.kind === "pdf" ? (
                  <div className="w-12 h-12 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 flex items-center justify-center shrink-0">
                    <FileText className="w-6 h-6" />
                  </div>
                ) : (
                  <img
                    src={attached.previewUrl}
                    alt={attached.fileName}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-lg object-cover bg-black shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#E5E7EB] truncate">
                    {attached.fileName}
                  </div>
                  {attached.kind === "pdf" && (
                    <div className="text-[10px] text-cyan-300 tabular-nums">
                      PDF
                      {attached.fileSize
                        ? ` · ${(attached.fileSize / (1024 * 1024) >= 1
                            ? `${(attached.fileSize / (1024 * 1024)).toFixed(1)} MB`
                            : `${Math.max(1, Math.round(attached.fileSize / 1024))} KB`)}`
                        : ""}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={clearAttachment}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
                aria-label={strings.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Mobile-first Composer: Spacious Input + Send + Free Live Voice Circle, with Attachment Actions row */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="space-y-2"
          >
            {/* Hidden Free Image File Input */}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            {/* Hidden Paid PDF File Input */}
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="flex items-center gap-2">
              {/* Send CTA */}
              <button
                type="submit"
                disabled={isSending || (!inputText.trim() && !attached)}
                className="min-h-[46px] min-w-[46px] flex items-center justify-center rounded-xl luxury-gold-btn text-white hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition-all shrink-0"
                aria-label={strings.send}
              >
                <Send className="w-4 h-4" />
              </button>

              {/* Spacious Keyboard Input Field */}
              <div className="flex-1 min-w-0 flex items-center luxury-surface border border-[#CBD5E1]/20 focus-within:border-[#6366F1]/80 rounded-xl px-3.5 py-1.5 min-h-[46px]">
                <input
                  type="text"
                  enterKeyHint="send"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={strings.inputPlaceholder}
                  className="w-full min-w-0 bg-transparent text-sm sm:text-[15px] text-[#F3F4F6] placeholder-[#828A9B] focus:outline-none py-1.5"
                />
              </div>

              {/* Free Live Voice Circle Button */}
              <button
                type="button"
                onClick={() => setLiveOpen(true)}
                className="min-h-[46px] px-3 sm:px-4 rounded-xl luxury-surface border-[1.5px] thin-color-ring text-[#F1F5F9] hover:brightness-110 inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 transition-all"
                dir="ltr"
                aria-label={strings.liveButton}
              >
                <Mic className="w-4 h-4 text-[#6366F1] shrink-0" />
                <span className="hidden sm:inline">{strings.liveButton}</span>
                <span className="sm:hidden">Live</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {/* Free Photo Upload Button (AI Vision inside normal chat) */}
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="min-h-[36px] px-3 rounded-lg luxury-surface border border-emerald-400/35 text-emerald-200 hover:border-emerald-300 inline-flex items-center gap-1.5 text-xs font-bold transition-colors"
                aria-label={language.startsWith("ar") ? "إرسال صورة ليشوفها" : "Send photo"}
              >
                <ImagePlus className="w-4 h-4 shrink-0" />
                <span>{language.startsWith("ar") ? "صورة" : "Photo"}</span>
              </button>

              {/* Paid PDF Upload Button */}
              <button
                type="button"
                onClick={() => {
                  if (!requirePaidOrOpenModal()) return;
                  pdfInputRef.current?.click();
                }}
                className="min-h-[36px] px-3 rounded-lg luxury-surface border border-cyan-400/35 text-cyan-200 hover:border-cyan-300 inline-flex items-center gap-1.5 text-xs font-bold transition-colors"
                aria-label={language.startsWith("ar") ? "إرسال ملف PDF" : "Send PDF"}
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>{language.startsWith("ar") ? "ملف PDF" : "PDF"}</span>
                {!isAllPaidUnlocked && (
                  <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                )}
              </button>
            </div>
          </form>
        </div>
      </footer>

      {/* Top 3-Lines Menu Slide-Over Drawer (All Studios & Unified History) */}
      <VaultDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        strings={strings}
        chats={chats}
        activeChatId={activeChatId}
        mediaItems={mediaItems}
        savedApps={savedApps}
        homeworkItems={homeworkItems}
        onSelectChat={handleSelectChat}
        onDeleteChat={handleDeleteChat}
        onClearChats={handleClearChats}
        onDeleteMedia={handleDeleteMedia}
        onClearMediaKind={handleClearMediaKind}
        onLaunchApp={(appId) => {
          if (requirePaidOrOpenModal()) handleLaunchApp(appId);
        }}
        onLaunchGame={(game) => {
          if (!requirePaidOrOpenModal()) return;
          setLaunchGameItem(game);
          setGameStudioOpen(true);
        }}
        onOpenHomeworkItem={(hw) => {
          if (!requirePaidOrOpenModal()) return;
          setLaunchHomeworkItem(hw);
          setHomeworkOpen(true);
        }}
        onDeleteHomework={handleDeleteHomework}
        onClearHomework={handleClearHomework}
        onShareApp={(app) => {
          if (requirePaidOrOpenModal()) handleOpenShareApp(app);
        }}
        onDeleteApp={handleDeleteApp}
        onClearApps={handleClearApps}
        onClearGames={handleClearGames}
        onClearWebsites={handleClearWebsites}
        onOpenCompanion={() => {
          if (requirePaidOrOpenModal()) setCompanionOpen(true);
        }}
        onOpenAppBuilder={() => {
          if (!requirePaidOrOpenModal()) return;
          setLaunchAppId(null);
          setAppBuilderOpen(true);
        }}
        onOpenWebsiteBuilder={() => {
          if (!requirePaidOrOpenModal()) return;
          setLaunchSiteId(null);
          setWebsiteBuilderOpen(true);
        }}
        onOpenGameStudio={() => {
          if (!requirePaidOrOpenModal()) return;
          setLaunchGameItem(null);
          setGameStudioOpen(true);
        }}
        onOpenHomework={() => {
          if (!requirePaidOrOpenModal()) return;
          setLaunchHomeworkItem(null);
          setHomeworkOpen(true);
        }}
        onOpenAccount={() => setAccountOpen(true)}
        accountName={account?.name}
        isAllPaidUnlocked={isAllPaidUnlocked}
        ownerCodeExportAvailable={ownerCodeExportAvailable}
        onOwnerCodeHidden={() => setOwnerCodeExportAvailable(false)}
        onOpenPayments={() => setPaymentsOpen(true)}
        onWipeAllData={handleWipeAllMyData}
      />

      {/* Full-Screen Live STiMAi Voice Call Circle (FREE) */}
      <LiveStiMAiModal
        open={liveOpen}
        onClose={() => setLiveOpen(false)}
        language={language}
        strings={strings}
      />

      {/* Interactive Video-Call AI Companion (Strictly Locked Until Paid or Owner VIP) */}
      <AvatarCompanionModal
        open={companionOpen}
        onClose={() => setCompanionOpen(false)}
        language={language}
        strings={strings}
        isUnlocked={isAllPaidUnlocked}
        onRequirePayment={() => {
          setCompanionOpen(false);
          setPaymentsOpen(true);
        }}
      />

      {/* 5K Pro Game Studio */}
      <GameStudioModal
        open={gameStudioOpen && isAllPaidUnlocked}
        onClose={() => {
          setGameStudioOpen(false);
          setLaunchGameItem(null);
        }}
        language={language}
        strings={strings}
        initialGame={launchGameItem}
        onGameSaved={handleAppSaved}
      />

      {/* Homework & Exam Tutor */}
      <HomeworkModal
        open={homeworkOpen && isAllPaidUnlocked}
        onClose={() => {
          setHomeworkOpen(false);
          setLaunchHomeworkItem(null);
        }}
        language={language}
        strings={strings}
        initialItem={launchHomeworkItem}
        onHomeworkSaved={handleHomeworkSaved}
      />

      {/* Etisalat Cash Payment & Auto WhatsApp Approval Hub */}
      <VodafoneCashModal
        open={paymentsOpen}
        onClose={() => setPaymentsOpen(false)}
        strings={strings}
        account={account}
        onActiveServicesChange={setActivePaidServices}
        onOpenAccount={() => {
          setPaymentsOpen(false);
          setAccountOpen(true);
        }}
        ownerCodeExportAvailable={ownerCodeExportAvailable}
        onOwnerCodeHidden={() => setOwnerCodeExportAvailable(false)}
      />

      {/* Personal Account Modal (Sign Up, Sign In, Phone Recovery, Saved Orders) */}
      <AccountAuthModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        strings={strings}
        account={account}
        activeServices={activePaidServices}
        onAccountChanged={(nextAcc, nextActive) => {
          setAccount(nextAcc);
          if (nextAcc) {
            setUserProfile({
              name: nextAcc.name,
              phone: nextAcc.phone,
              registeredAt: nextAcc.createdAt,
            });
          }
          if (nextActive) setActivePaidServices(nextActive);
        }}
        onOpenPayments={() => setPaymentsOpen(true)}
      />

      {/* STiMAI Launch Splash Screen with Attached Logo */}
      {splashVisible && (
        <LaunchSplashScreen
          ready={profileChecked}
          onFinished={() => setSplashVisible(false)}
        />
      )}

      {/* First-Run Welcome Gate (Account Signup / Login / Recovery) */}
      <WelcomeGateModal
        open={!splashVisible && profileChecked && !account && !userProfile && !hasRegisteredBefore()}
        strings={strings}
        onComplete={(profile, nextAcc, nextActive) => {
          setUserProfile(profile);
          if (nextAcc) setAccount(nextAcc);
          if (nextActive) setActivePaidServices(nextActive);
          setProfileChecked(true);
        }}
      />

      {/* Full-Screen Interactive App Builder */}
      <AppBuilderModal
        open={appBuilderOpen && isAllPaidUnlocked}
        onClose={() => {
          setAppBuilderOpen(false);
          setLaunchAppId(null);
        }}
        language={language}
        strings={strings}
        initialAppId={launchAppId}
        onAppSaved={handleAppSaved}
        onAppDeleted={handleDeleteApp}
        onShareApp={handleOpenShareApp}
      />

      {/* Full-Screen Website Builder & Google SEO Publisher */}
      <WebsiteBuilderModal
        open={websiteBuilderOpen && isAllPaidUnlocked}
        onClose={() => {
          setWebsiteBuilderOpen(false);
          setLaunchSiteId(null);
        }}
        language={language}
        strings={strings}
        initialSiteId={launchSiteId}
        onSiteSaved={handleAppSaved}
        onSiteDeleted={handleDeleteApp}
      />

      {/* Publish / WhatsApp / Copy / File Manager Modal */}
      <AppShareModal
        open={Boolean(shareAppItem) && isAllPaidUnlocked}
        appItem={shareAppItem}
        strings={strings}
        onClose={() => setShareAppItem(null)}
        onAppPublished={handleAppPublished}
      />

      {/* Real-time Owner Approval Popup ("هل تريد تشغيل التطبيق لـ ...؟ نعم / لا") */}
      {account?.isOwnerVip && (
        <OwnerApprovalAlertModal
          pendingRequests={ownerPendingRequests.filter(
            (r) => !snoozedOwnerIds.includes(r.id)
          )}
          strings={strings}
          onDecisionDone={(requestId) => {
            setOwnerPendingRequests((prev) => prev.filter((r) => r.id !== requestId));
            setSnoozedOwnerIds((prev) => prev.filter((id) => id !== requestId));
          }}
          onSnooze={(requestId) => {
            setSnoozedOwnerIds((prev) => (prev.includes(requestId) ? prev : [...prev, requestId]));
          }}
        />
      )}

      <OfflineIndicator strings={strings} />
    </div>
  );
}
