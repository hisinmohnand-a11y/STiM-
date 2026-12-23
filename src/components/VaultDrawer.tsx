import { useEffect, useMemo, useState } from "react";
import {
  Download,
  Film,
  Gamepad2,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Layers,
  MessageCircle,
  MessageSquare,
  Music2,
  Play,
  Share2,
  ShieldCheck,
  Trash2,
  User,
  Video,
  Wallet,
  X,
} from "lucide-react";
import type { UiStrings } from "../lib/i18n";
import type {
  ChatSession,
  SavedAppItem,
  SavedHomeworkItem,
  SavedMediaItem,
  SavedSongItem,
} from "../types/stimai";

interface VaultDrawerProps {
  open: boolean;
  onClose: () => void;
  strings: UiStrings;
  chats: ChatSession[];
  activeChatId: string;
  mediaItems: SavedMediaItem[];
  savedApps: SavedAppItem[];
  homeworkItems: SavedHomeworkItem[];
  songItems: SavedSongItem[];
  onSelectChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onClearChats: () => void;
  onDeleteMedia: (id: string) => void;
  onClearMediaKind: (kind: "image" | "video") => void;
  onLaunchApp: (appId: string) => void;
  onLaunchGame: (game: SavedAppItem) => void;
  onOpenHomeworkItem: (item: SavedHomeworkItem) => void;
  onDeleteHomework: (id: string) => void;
  onClearHomework: () => void;
  onOpenSongItem: (item: SavedSongItem) => void;
  onDeleteSong: (id: string) => void;
  onClearSongs: () => void;
  onShareApp: (app: SavedAppItem) => void;
  onDeleteApp: (id: string) => void;
  onClearApps: () => void;
  onClearGames: () => void;
  onClearWebsites: () => void;
  onOpenCompanion: () => void;
  onOpenAppBuilder: () => void;
  onOpenWebsiteBuilder: () => void;
  onOpenGameStudio: () => void;
  onOpenHomework: () => void;
  onOpenImageStudio: () => void;
  onOpenVideoStudio: () => void;
  onOpenSongStudio: () => void;
  onOpenSocialAutoReply: () => void;
  onOpenPayments: () => void;
  onOpenAccount?: () => void;
  accountName?: string;
  onWipeAllData?: () => void;
}

type DrawerTab =
  | "chats"
  | "games"
  | "apps"
  | "websites"
  | "homework"
  | "songs"
  | "images"
  | "videos";

export function VaultDrawer({
  open,
  onClose,
  strings,
  chats,
  activeChatId,
  mediaItems,
  savedApps,
  homeworkItems,
  songItems,
  onSelectChat,
  onDeleteChat,
  onClearChats,
  onDeleteMedia,
  onClearMediaKind,
  onLaunchApp,
  onLaunchGame,
  onOpenHomeworkItem,
  onDeleteHomework,
  onClearHomework,
  onOpenSongItem,
  onDeleteSong,
  onClearSongs,
  onShareApp,
  onDeleteApp,
  onClearApps,
  onClearGames,
  onClearWebsites,
  onOpenCompanion,
  onOpenAppBuilder,
  onOpenWebsiteBuilder,
  onOpenGameStudio,
  onOpenHomework,
  onOpenImageStudio,
  onOpenVideoStudio,
  onOpenSongStudio,
  onOpenSocialAutoReply,
  onOpenPayments,
  onOpenAccount,
  accountName,
  onWipeAllData,
}: VaultDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>("chats");
  const [previewUrlMap, setPreviewUrlMap] = useState<Record<string, string>>({});
  const [lightboxItem, setLightboxItem] = useState<SavedMediaItem | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const images = useMemo(
    () => mediaItems.filter((m) => m.kind === "image"),
    [mediaItems]
  );
  const videos = useMemo(
    () => mediaItems.filter((m) => m.kind === "video"),
    [mediaItems]
  );
  const onlyApps = useMemo(
    () => savedApps.filter((a) => a.kind !== "website" && a.kind !== "game"),
    [savedApps]
  );
  const onlyGames = useMemo(
    () => savedApps.filter((a) => a.kind === "game"),
    [savedApps]
  );
  const onlyWebsites = useMemo(
    () => savedApps.filter((a) => a.kind === "website"),
    [savedApps]
  );
  const chatByItemId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of chats) {
      if (c.activeAppId && !map.has(c.activeAppId)) {
        map.set(c.activeAppId, c.id);
      }
      for (const m of c.messages || []) {
        if (m.linkedApp?.id && !map.has(m.linkedApp.id)) {
          map.set(m.linkedApp.id, c.id);
        }
      }
    }
    return map;
  }, [chats]);

  useEffect(() => {
    if (!open) return;
    const nextMap: Record<string, string> = {};
    for (const item of mediaItems) {
      nextMap[item.id] = URL.createObjectURL(item.blob);
    }
    setPreviewUrlMap(nextMap);
    return () => {
      for (const url of Object.values(nextMap)) {
        URL.revokeObjectURL(url);
      }
    };
  }, [open, mediaItems]);

  if (!open) return null;

  const isRtl = strings.dir === "rtl";

  const handleDownload = (item: SavedMediaItem) => {
    const url = previewUrlMap[item.id] || URL.createObjectURL(item.blob);
    const a = document.createElement("a");
    a.href = url;
    const ext =
      item.kind === "video"
        ? (item.mimeType || "").includes("mp4")
          ? "mp4"
          : "webm"
        : "png";
    a.download = `${item.title || "stimai"}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDownloadApp = (item: SavedAppItem) => {
    const blob = new Blob([item.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = item.title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40) || "stimai-app";
    a.download = `${safeName}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const formatSourceTag = (source: SavedMediaItem["source"]) => {
    if (source === "edited") return strings.editedTag;
    if (source === "created") return strings.createdTag;
    return strings.uploadedTag;
  };

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-40 flex bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={strings.menuTitle}
    >
      <div
        className={`relative w-full max-w-md h-full bg-[#0B1020] border-[#CBD5E1]/15 flex flex-col shadow-2xl ${
          isRtl ? "border-l ml-auto" : "border-r mr-auto"
        }`}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#CBD5E1]/12">
          <h2 className="text-base font-bold text-[#F3F4F6]">
            {strings.menuTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#38BDF8] hover:bg-white/5 transition-colors"
            aria-label={strings.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Privacy Assurance Strip */}
        <div className="mx-4 mt-2.5 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-400/25 flex items-center gap-2 text-[11px] text-emerald-200/95">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="leading-snug">
            {isRtl
              ? "خصوصية كاملة: كل محادثاتك وتطبيقاتك ومواقعك خاصة بك على جهازك فقط — لا يراها أصدقاؤك ولا أي شخص آخر."
              : "100% Private: all chats, apps & sites stay isolated on your device only."}
          </span>
        </div>

        {/* All STiM Ai Studios & Smart Services Grid */}
        <div className="px-4 pt-2.5 pb-1.5 grid grid-cols-2 gap-1.5 max-h-[240px] overflow-y-auto">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCompanion();
            }}
            className="p-2.5 rounded-xl luxury-surface border border-[#6366F1]/45 hover:border-[#6366F1] flex items-center gap-2 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg luxury-gold-btn text-white flex items-center justify-center shrink-0">
              <Video className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#A5B4FC] truncate">
                {strings.companionTitle}
              </div>
              <div className="text-[9px] text-[#9CA3AF] truncate">
                {isRtl ? "اتصال صوت وصورة" : "Voice & video friends"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenGameStudio();
            }}
            className="p-2.5 rounded-xl luxury-surface border border-indigo-400/50 hover:border-indigo-400 flex items-center gap-2 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#F1F5F9] via-[#6366F1] to-[#7C3AED] text-white flex items-center justify-center shrink-0">
              <Gamepad2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#F1F5F9] truncate">
                {isRtl ? "ألعاب 5K" : "5K Games"}
              </div>
              <div className="text-[9px] text-[#9CA3AF] truncate">
                {isRtl ? "مسدسات·كورة·مصارعة" : "Build playable games"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenHomework();
            }}
            className="p-2.5 rounded-xl luxury-surface border border-sky-400/40 hover:border-sky-300 flex items-center gap-2 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-400 to-[#6366F1] text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#A5B4FC] truncate">
                {isRtl ? "الواجب والمذاكرة" : "Homework"}
              </div>
              <div className="text-[9px] text-[#9CA3AF] truncate">
                {isRtl ? "حل امتحانات واختبارات" : "Exams & quizzes"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenVideoStudio();
            }}
            className="p-2.5 rounded-xl luxury-surface border border-rose-400/40 hover:border-rose-300 flex items-center gap-2 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-rose-500 to-[#6366F1] text-white flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#A5B4FC] truncate">
                {isRtl ? "فيديوهات AI" : "AI Videos"}
              </div>
              <div className="text-[9px] text-[#9CA3AF] truncate">
                {isRtl ? "صناعة وتحريك فيديو" : "Motion video maker"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSongStudio();
            }}
            className="p-2.5 rounded-xl luxury-surface border border-violet-400/40 hover:border-violet-300 flex items-center gap-2 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-400 to-[#6366F1] text-white flex items-center justify-center shrink-0">
              <Music2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#A5B4FC] truncate">
                {isRtl ? "صانع الأغاني" : "AI Songs"}
              </div>
              <div className="text-[9px] text-[#9CA3AF] truncate">
                {isRtl ? "كلمات ولحن وWAV" : "Lyrics, beat & WAV"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenImageStudio();
            }}
            className="p-2.5 rounded-xl luxury-surface border border-indigo-400/45 hover:border-indigo-400 flex items-center gap-2 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-400 via-[#6366F1] to-purple-500 text-white flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#F1F5F9] truncate">
                {isRtl ? "صور AI" : "AI Images"}
              </div>
              <div className="text-[9px] text-[#9CA3AF] truncate">
                {isRtl ? "تصميم وتعديل صور" : "Logos, art & edits"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAppBuilder();
            }}
            className="p-2.5 rounded-xl luxury-surface border border-[#6366F1]/35 hover:border-[#6366F1] flex items-center gap-2 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#38BDF8] to-[#9333EA] text-white flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#A5B4FC] truncate">
                {strings.appBuilderTitle}
              </div>
              <div className="text-[9px] text-[#9CA3AF] truncate">
                {isRtl ? "بناء تطبيقات كاملة" : "Build apps"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenWebsiteBuilder();
            }}
            className="col-span-2 p-2.5 rounded-xl luxury-surface border border-emerald-400/35 hover:border-emerald-300 flex items-center gap-2.5 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-400 via-[#3B82F6] to-purple-600 text-white flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold text-[#A5B4FC] truncate">
                {strings.websiteBuilderTitle}
              </div>
              <div className="text-[9px] text-[#9CA3AF] truncate">
                {strings.websiteBuilderMenuDesc}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSocialAutoReply();
            }}
            className="col-span-2 p-2.5 rounded-xl bg-gradient-to-r from-[#0F2419] via-[#101826] to-[#11192A] border border-emerald-400/45 hover:border-emerald-300 flex items-center gap-2.5 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#25D366] to-[#1877F2] text-white flex items-center justify-center shrink-0">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold text-emerald-100 truncate">
                {isRtl ? "خدمة العملاء وربط الحسابات" : "Customer Service & Auto-Reply"}
              </div>
              <div className="text-[9px] text-emerald-200/75 truncate">
                {isRtl
                  ? "ربط واتساب · فيسبوك · إنستقرام · تويتر"
                  : "WhatsApp · Facebook · Instagram · Twitter"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPayments();
            }}
            className="col-span-2 p-2.5 rounded-xl bg-gradient-to-r from-[#071D17] via-[#0B1726] to-[#0D1226] border border-emerald-500/45 hover:border-[#38BDF8] flex items-center gap-2.5 text-start transition-all"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-[#6366F1] text-white flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold text-[#F1F5F9] truncate">
                {isRtl ? "اتصالات كاش / الباقة الكاملة 40 ج.م" : "Etisalat Cash / Full Bundle 40 EGP"}
              </div>
              <div className="text-[9px] text-emerald-200/85 truncate">
                {isRtl
                  ? "الشخصيات · التطبيقات · المواقع · الألعاب · الأغاني · الصور · خدمات العملاء وربط الحسابات"
                  : "Characters · Apps · Sites · Games · Songs · Images · Support & Account Linking"}
              </div>
            </div>
          </button>

          {onOpenAccount && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAccount();
              }}
              className="col-span-2 p-2.5 rounded-xl luxury-surface border border-indigo-400/45 hover:border-cyan-400 flex items-center gap-2.5 text-start transition-all"
            >
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 text-white flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold text-white truncate">
                  {isRtl ? "حسابي الشخصي" : "My Account"}
                </div>
                <div className="text-[9px] text-[#94A3B8] truncate">
                  {accountName || (isRtl ? "دخول / استرجاع برقم الموبايل" : "Sign in / Recover by phone")}
                </div>
              </div>
            </button>
          )}
        </div>

        {/* Scrollable Unified Vault Tabs */}
        <div className="px-3 pt-2 pb-2 border-b border-[#CBD5E1]/10">
          <div className="flex items-center gap-1 overflow-x-auto p-1 bg-[#131932] rounded-xl border border-[#CBD5E1]/10">
            {(
              [
                { id: "chats", icon: MessageSquare, label: strings.tabChats, count: chats.length },
                { id: "games", icon: Gamepad2, label: isRtl ? "الألعاب" : "Games", count: onlyGames.length },
                { id: "homework", icon: GraduationCap, label: isRtl ? "الواجب" : "Study", count: homeworkItems.length },
                { id: "songs", icon: Music2, label: isRtl ? "الأغاني" : "Songs", count: songItems.length },
                { id: "apps", icon: Layers, label: strings.tabApps, count: onlyApps.length },
                { id: "websites", icon: Globe, label: strings.tabWebsites, count: onlyWebsites.length },
                { id: "images", icon: ImageIcon, label: strings.tabImages, count: images.length },
                { id: "videos", icon: Film, label: strings.tabVideos, count: videos.length },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`min-h-[38px] px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap inline-flex items-center gap-1 shrink-0 transition-colors ${
                    active
                      ? "bg-[#6366F1] text-white"
                      : "text-[#94A3B8] hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                  {item.count > 0 && (
                    <span className="tabular-nums opacity-80">({item.count})</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {tab === "chats" && (
            <>
              {chats.length > 0 && (
                <div className="flex items-center justify-between text-xs text-[#9CA3AF] pb-1">
                  <span className="tabular-nums">{chats.length}</span>
                  <button
                    type="button"
                    onClick={onClearChats}
                    className="min-h-[36px] px-2.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    {strings.clearAll}
                  </button>
                </div>
              )}

              {chats.length === 0 ? (
                <p className="text-sm text-[#9CA3AF] text-center py-12 px-4">
                  {strings.emptyChats}
                </p>
              ) : (
                chats.map((chat) => {
                  const active = chat.id === activeChatId;
                  const linkedIds = [
                    ...(chat.activeAppId ? [chat.activeAppId] : []),
                    ...chat.messages
                      .map((m) => m.linkedApp?.id)
                      .filter((x): x is string => Boolean(x)),
                  ];
                  const hasWebsite = linkedIds.some(
                    (id) => savedApps.find((a) => a.id === id)?.kind === "website"
                  );
                  const hasApp = !hasWebsite && linkedIds.length > 0;
                  return (
                    <div
                      key={chat.id}
                      className={`flex items-center justify-between gap-2 p-3 rounded-xl border transition-colors ${
                        active
                          ? "bg-[#161E3B] border-[#6366F1]/50"
                          : "bg-[#10162C] border-[#CBD5E1]/10 hover:border-[#CBD5E1]/25"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectChat(chat.id);
                          onClose();
                        }}
                        className="flex-1 text-start min-w-0 py-1"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {hasWebsite && (
                            <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          )}
                          {hasApp && (
                            <Layers className="w-3.5 h-3.5 text-[#6366F1] shrink-0" />
                          )}
                          <span className="text-sm font-semibold text-[#F3F4F6] truncate">
                            {chat.title}
                          </span>
                        </div>
                        <div className="text-xs text-[#8E96A5] mt-1 tabular-nums">
                          {new Date(chat.updatedAt).toLocaleDateString()} ·{" "}
                          {chat.messages.length}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteChat(chat.id)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
                        aria-label={strings.deleteItem}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </>
          )}

          {tab === "images" && (
            <>
              {images.length > 0 && (
                <div className="flex items-center justify-between text-xs text-[#9CA3AF] pb-1">
                  <span className="tabular-nums">{images.length}</span>
                  <button
                    type="button"
                    onClick={() => onClearMediaKind("image")}
                    className="min-h-[36px] px-2.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    {strings.clearAll}
                  </button>
                </div>
              )}

              {images.length === 0 ? (
                <p className="text-sm text-[#9CA3AF] text-center py-12 px-4">
                  {strings.emptyImages}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {images.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl overflow-hidden bg-[#11172E] border border-[#CBD5E1]/12 flex flex-col"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxItem(item)}
                        className="relative aspect-square w-full bg-black overflow-hidden"
                      >
                        {previewUrlMap[item.id] && (
                          <img
                            src={previewUrlMap[item.id]}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                          />
                        )}
                      </button>
                      <div className="p-2.5 flex items-center justify-between gap-1">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#E5E7EB] truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                            {formatSourceTag(item.source)}
                          </div>
                        </div>
                        <div className="flex items-center shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDownload(item)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#CBD5E1] hover:text-[#38BDF8] hover:bg-white/5"
                            aria-label={strings.download}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMedia(item.id)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10"
                            aria-label={strings.deleteItem}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === "videos" && (
            <>
              {videos.length > 0 && (
                <div className="flex items-center justify-between text-xs text-[#9CA3AF] pb-1">
                  <span className="tabular-nums">{videos.length}</span>
                  <button
                    type="button"
                    onClick={() => onClearMediaKind("video")}
                    className="min-h-[36px] px-2.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    {strings.clearAll}
                  </button>
                </div>
              )}

              {videos.length === 0 ? (
                <p className="text-sm text-[#9CA3AF] text-center py-12 px-4">
                  {strings.emptyVideos}
                </p>
              ) : (
                <div className="space-y-3">
                  {videos.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl overflow-hidden bg-[#11172E] border border-[#CBD5E1]/12"
                    >
                      {previewUrlMap[item.id] && (
                        <video
                          src={previewUrlMap[item.id]}
                          controls
                          playsInline
                          className="w-full aspect-video bg-black"
                        />
                      )}
                      <div className="p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#E5E7EB] truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                            {formatSourceTag(item.source)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDownload(item)}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#CBD5E1] hover:text-[#38BDF8] hover:bg-white/5"
                            aria-label={strings.download}
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMedia(item.id)}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10"
                            aria-label={strings.deleteItem}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {tab === "apps" && (
            <>
              {onlyApps.length > 0 && (
                <div className="flex items-center justify-between text-xs text-[#9CA3AF] pb-1">
                  <span className="tabular-nums">{onlyApps.length}</span>
                  <button
                    type="button"
                    onClick={onClearApps}
                    className="min-h-[36px] px-2.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    {strings.clearAll}
                  </button>
                </div>
              )}

              {onlyApps.length === 0 ? (
                <p className="text-sm text-[#9CA3AF] text-center py-12 px-4">
                  {strings.emptyApps}
                </p>
              ) : (
                onlyApps.map((appItem) => (
                  <div
                    key={appItem.id}
                    className="p-3 rounded-xl bg-[#10162C] border border-[#6366F1]/25 hover:border-[#6366F1]/55 transition-colors space-y-2.5"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Layers className="w-3.5 h-3.5 text-[#6366F1] shrink-0" />
                        <div className="text-sm font-bold text-[#A5B4FC] truncate">
                          {appItem.title}
                        </div>
                      </div>
                      <p className="text-xs text-[#A5AEBD] line-clamp-2">
                        {appItem.prompt}
                      </p>
                      <div className="text-[11px] text-[#7E8796] tabular-nums">
                        {new Date(appItem.updatedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onLaunchApp(appItem.id);
                        }}
                        className="min-h-[36px] px-3 rounded-lg luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-110 transition-all"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>{strings.appBuilderLaunchBtn}</span>
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onShareApp(appItem)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#A5B4FC] hover:bg-[#6366F1]/15"
                          aria-label={strings.appShareBtn}
                          title={strings.appShareBtn}
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadApp(appItem)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#CBD5E1] hover:text-[#38BDF8] hover:bg-white/5"
                          aria-label={strings.download}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteApp(appItem.id)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10"
                          aria-label={strings.deleteItem}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {tab === "websites" && (
            <>
              <div className="flex items-center justify-between gap-2 text-xs pb-1.5 border-b border-white/10">
                <div className="flex items-center gap-1.5 text-[#E5E7EB] font-bold">
                  <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>
                    {isRtl ? "سجل مواقع الويب (خاص بك)" : "Website History (Private)"}
                  </span>
                  {onlyWebsites.length > 0 && (
                    <span className="text-[11px] font-normal text-[#9CA3AF] tabular-nums">
                      ({onlyWebsites.length})
                    </span>
                  )}
                </div>
                {onlyWebsites.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearWebsites}
                    className="min-h-[32px] px-2.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    {strings.clearAll}
                  </button>
                )}
              </div>

              {onlyWebsites.length === 0 ? (
                <p className="text-sm text-[#9CA3AF] text-center py-12 px-4">
                  {strings.emptyWebsites}
                </p>
              ) : (
                onlyWebsites.map((siteItem) => {
                  const linkedChatId = chatByItemId.get(siteItem.id);
                  return (
                    <div
                      key={siteItem.id}
                      className="p-3 rounded-xl bg-[#10162C] border border-emerald-400/30 hover:border-emerald-400/65 transition-colors space-y-2.5"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <div className="text-sm font-bold text-[#A5B4FC] truncate">
                            {siteItem.title}
                          </div>
                        </div>
                        <p className="text-xs text-[#A5AEBD] line-clamp-2">
                          {siteItem.seoDescription || siteItem.prompt}
                        </p>
                        <div className="text-[11px] text-[#7E8796] tabular-nums">
                          {new Date(siteItem.updatedAt).toLocaleDateString()}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onLaunchApp(siteItem.id);
                          }}
                          className="min-h-[36px] px-3 rounded-lg bg-gradient-to-r from-emerald-500 to-[#6366F1] text-[#05100A] text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-110 transition-all"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>{strings.websiteLaunchBtn}</span>
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onShareApp(siteItem)}
                            className="min-h-[36px] min-w-[34px] flex items-center justify-center rounded-lg text-[#A5B4FC] hover:bg-[#6366F1]/15"
                            aria-label={strings.appShareBtn}
                            title={strings.appShareBtn}
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadApp(siteItem)}
                            className="min-h-[36px] px-2.5 rounded-lg border border-white/15 bg-white/5 text-[#E2E8F0] hover:text-[#38BDF8] hover:border-[#6366F1]/50 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                            aria-label={strings.download}
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{isRtl ? "تحميل" : "Save"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteApp(siteItem.id)}
                            className="min-h-[36px] px-2.5 rounded-lg border border-red-400/25 bg-red-500/10 text-red-300 hover:bg-red-500/20 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                            aria-label={strings.deleteItem}
                            title={strings.deleteItem}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{isRtl ? "مسح" : "Delete"}</span>
                          </button>
                        </div>
                      </div>

                      {linkedChatId && (
                        <button
                          type="button"
                          onClick={() => onDeleteChat(linkedChatId)}
                          className="w-full min-h-[32px] px-2.5 rounded-lg border border-red-400/25 bg-red-500/10 text-red-300 hover:bg-red-500/20 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>{strings.deleteChatBtn}</span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}
          {tab === "games" && (
            <>
              {onlyGames.length > 0 && (
                <div className="flex items-center justify-between text-xs text-[#9CA3AF] pb-1">
                  <span className="tabular-nums">{onlyGames.length}</span>
                  <button
                    type="button"
                    onClick={onClearGames}
                    className="min-h-[36px] px-2.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    {strings.clearAll}
                  </button>
                </div>
              )}
              {onlyGames.length === 0 ? (
                <p className="text-sm text-[#9CA3AF] text-center py-12 px-4">
                  {isRtl
                    ? "لا توجد ألعاب محفوظة بعد — افتح استوديو الألعاب 5K واصنع أول لعبة!"
                    : "No saved games yet — open 5K Game Studio to create one!"}
                </p>
              ) : (
                onlyGames.map((game) => (
                  <div
                    key={game.id}
                    className="p-3 rounded-xl bg-[#10162C] border border-indigo-400/30 hover:border-indigo-400/70 transition-colors space-y-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Gamepad2 className="w-4 h-4 text-[#6366F1] shrink-0" />
                      <div className="text-sm font-bold text-[#F1F5F9] truncate">
                        {game.title}
                      </div>
                    </div>
                    <p className="text-xs text-[#A5AEBD] line-clamp-2">{game.prompt}</p>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onLaunchGame(game);
                        }}
                        className="min-h-[36px] px-3 rounded-lg luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>{isRtl ? "العب" : "Play"}</span>
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDownloadApp(game)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#CBD5E1] hover:text-[#38BDF8] hover:bg-white/5"
                          aria-label={strings.download}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteApp(game.id)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10"
                          aria-label={strings.deleteItem}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {tab === "homework" && (
            <>
              {homeworkItems.length > 0 && (
                <div className="flex items-center justify-between text-xs text-[#9CA3AF] pb-1">
                  <span className="tabular-nums">{homeworkItems.length}</span>
                  <button
                    type="button"
                    onClick={onClearHomework}
                    className="min-h-[36px] px-2.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    {strings.clearAll}
                  </button>
                </div>
              )}
              {homeworkItems.length === 0 ? (
                <p className="text-sm text-[#9CA3AF] text-center py-12 px-4">
                  {isRtl
                    ? "سجل الواجبات والامتحانات فارغ — ابدأ بحل سؤال أو اختبار!"
                    : "No saved homework or exams yet."}
                </p>
              ) : (
                homeworkItems.map((hw) => (
                  <div
                    key={hw.id}
                    className="p-3 rounded-xl bg-[#10162C] border border-sky-400/25 hover:border-sky-300/60 transition-colors space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-200 border border-sky-400/30">
                        {hw.subject}
                      </span>
                      <span className="text-[10px] text-[#8E96A5] tabular-nums">
                        {new Date(hw.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-[#F3F4F6] line-clamp-2">
                      {hw.question}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenHomeworkItem(hw);
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-sky-500/20 border border-sky-400/40 text-sky-100 text-xs font-bold"
                      >
                        {isRtl ? "عرض الحل" : "Open"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteHomework(hw.id)}
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10"
                        aria-label={strings.deleteItem}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {tab === "songs" && (
            <>
              {songItems.length > 0 && (
                <div className="flex items-center justify-between text-xs text-[#9CA3AF] pb-1">
                  <span className="tabular-nums">{songItems.length}</span>
                  <button
                    type="button"
                    onClick={onClearSongs}
                    className="min-h-[36px] px-2.5 rounded-lg text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    {strings.clearAll}
                  </button>
                </div>
              )}
              {songItems.length === 0 ? (
                <p className="text-sm text-[#9CA3AF] text-center py-12 px-4">
                  {isRtl
                    ? "لا توجد أغاني محفوظة بعد — افتح صانع الأغاني وألّف أول أغنية!"
                    : "No saved songs yet."}
                </p>
              ) : (
                songItems.map((song) => (
                  <div
                    key={song.id}
                    className="p-3 rounded-xl bg-[#10162C] border border-violet-400/30 hover:border-violet-300/65 transition-colors space-y-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Music2 className="w-4 h-4 text-violet-300 shrink-0" />
                      <div className="text-sm font-bold text-[#F1F5F9] truncate">
                        {song.title}
                      </div>
                    </div>
                    <div className="text-[11px] text-[#9CA3AF]">
                      {song.style} · {song.bpm} BPM
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenSongItem(song);
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-violet-500/25 border border-violet-400/45 text-violet-100 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>{isRtl ? "استماع" : "Play"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSong(song.id)}
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10"
                        aria-label={strings.deleteItem}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </>
          )}
        </div>

        {/* Optional full private-device data wipe */}
        {onWipeAllData && (chats.length > 0 || savedApps.length > 0 || mediaItems.length > 0 || homeworkItems.length > 0 || songItems.length > 0) && (
          <div className="shrink-0 px-4 py-2.5 border-t border-white/10 bg-[#070A16]">
            {!confirmWipe ? (
              <button
                type="button"
                onClick={() => setConfirmWipe(true)}
                className="w-full min-h-[36px] px-3 rounded-xl border border-red-400/25 bg-red-500/5 hover:bg-red-500/15 text-red-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isRtl ? "مسح كل بياناتي من هذا الجهاز" : "Wipe All My Data"}
                </span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmWipe(false);
                    onWipeAllData();
                  }}
                  className="flex-1 min-h-[38px] px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition-colors"
                >
                  {isRtl ? "تأكيد المسح النهائي" : "Confirm Wipe"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmWipe(false)}
                  className="min-h-[38px] px-3 rounded-xl border border-white/20 text-[#CBD5E1] text-xs font-semibold hover:bg-white/5 transition-colors"
                >
                  {isRtl ? "إلغاء" : "Cancel"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Click outside to close */}
      <button
        type="button"
        onClick={onClose}
        className="flex-1 h-full cursor-default"
        aria-label={strings.close}
      />

      {/* Image Lightbox */}
      {lightboxItem && previewUrlMap[lightboxItem.id] && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4">
          <button
            type="button"
            onClick={() => setLightboxItem(null)}
            className="self-end mb-3 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white/10 text-white hover:text-[#38BDF8]"
            aria-label={strings.close}
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewUrlMap[lightboxItem.id]}
            alt={lightboxItem.title}
            referrerPolicy="no-referrer"
            className="max-h-[80vh] max-w-full rounded-xl border border-[#6366F1]/30 object-contain"
          />
        </div>
      )}

    </div>
  );
}
