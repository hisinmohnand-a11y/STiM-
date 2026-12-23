export type LanguageCode = "ar" | "en" | "fr" | "es" | "de" | "tr" | (string & {});

export interface AttachedMedia {
  id: string;
  kind: "image" | "video" | "pdf";
  mimeType: string;
  base64: string;
  previewUrl: string;
  fileName: string;
  fileSize?: number;
  blob: Blob;
}

export interface ChatMessageMediaRef {
  id: string;
  kind: "image" | "video" | "pdf";
  mimeType: string;
  title: string;
  source: "uploaded" | "edited" | "created";
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
  attachedMedia?: ChatMessageMediaRef;
  generatedMedia?: ChatMessageMediaRef;
  linkedApp?: { id: string; title: string };
  isError?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
  activeAppId?: string;
}

export interface SavedMediaItem {
  id: string;
  kind: "image" | "video" | "pdf";
  title: string;
  source: "uploaded" | "edited" | "created";
  mimeType: string;
  blob: Blob;
  createdAt: number;
}

export interface ImageEditPlan {
  brightness: number;
  contrast: number;
  saturate: number;
  sepia: number;
  grayscale: number;
  hueRotate: number;
  blur: number;
  vignette: number;
  warmth: number;
  glowGold: boolean;
  frameStyle: "none" | "gold" | "silver" | "cinema";
  overlayText: string;
  textColor: string;
  textPosition: "top" | "center" | "bottom";
}

export interface SvgArtworkPlan {
  title: string;
  svgCode: string;
}

export interface VideoScenePlan {
  headline: string;
  subtext: string;
  bgStart: string;
  bgEnd: string;
}

export interface VideoPlan {
  title: string;
  durationSec: number;
  motionStyle: "ken_burns_zoom" | "ken_burns_pan" | "cinematic_pulse" | "luxury_reveal";
  filterCss: string;
  overlayTitle: string;
  overlaySubtitle: string;
  accentColor: string;
  scenes: VideoScenePlan[];
}

export interface MediaPlanResponse {
  mode: "image_edit" | "image_create" | "video_create" | "video_edit";
  reply: string;
  imageEdit?: ImageEditPlan;
  svgArtwork?: SvgArtworkPlan;
  videoPlan?: VideoPlan;
}

export interface SavedAppItem {
  id: string;
  title: string;
  prompt: string;
  html: string;
  updatedAt: number;
  createdAt: number;
  publishedUrl?: string;
  publishedAt?: number;
  kind?: "app" | "website" | "game";
  gameGenre?: string;
  seoDescription?: string;
  seoKeywords?: string;
  siteSlug?: string;
  sitemapUrl?: string;
  publishedId?: string;
  deleteToken?: string;
}

export interface QuizQuestionItem {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface SavedHomeworkItem {
  id: string;
  mode: "solve" | "exam" | "study" | "quiz";
  subject: string;
  question: string;
  answer: string;
  quiz?: QuizQuestionItem[];
  createdAt: number;
  hasImage?: boolean;
}

export interface SongMelodyNote {
  midi: number;
  beat: number;
  dur: number;
}

export interface SongArrangement {
  title: string;
  style: string;
  mood: string;
  bpm: number;
  key: string;
  lyrics: string;
  chords: number[][];
  melody: SongMelodyNote[];
  bassLine: number[];
  kick: number[];
  snare: number[];
  hihat: number[];
}

export interface SavedSongItem {
  id: string;
  title: string;
  prompt: string;
  style: string;
  bpm: number;
  lyrics: string;
  arrangement: SongArrangement;
  createdAt: number;
  vocalBase64?: string;
  vocalMimeType?: string;
  voiceGender?: "male" | "female";
}

