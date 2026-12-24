import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  HelpCircle,
  ImagePlus,
  Loader2,
  Send,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { authFetch } from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";
import { saveHomeworkItem } from "../lib/vaultDb";
import type {
  LanguageCode,
  QuizQuestionItem,
  SavedHomeworkItem,
} from "../types/stimai";

interface HomeworkModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
  initialItem?: SavedHomeworkItem | null;
  onHomeworkSaved: (item: SavedHomeworkItem) => void;
}

type TutorMode = "solve" | "exam" | "study" | "quiz";

const SUBJECT_OPTIONS = [
  { id: "general", ar: "عام / أي مادة", en: "Any Subject" },
  { id: "math", ar: "رياضيات", en: "Mathematics" },
  { id: "physics", ar: "فيزياء", en: "Physics" },
  { id: "chemistry", ar: "كيمياء", en: "Chemistry" },
  { id: "biology", ar: "أحياء", en: "Biology" },
  { id: "arabic", ar: "لغة عربية", en: "Arabic" },
  { id: "english", ar: "لغة إنجليزية", en: "English" },
  { id: "history", ar: "تاريخ وجغرافيا", en: "History & Geo" },
  { id: "programming", ar: "برمجة وحاسوب", en: "CS & Coding" },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || "");
      const idx = str.indexOf(",");
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function createHwId(): string {
  return `hw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function HomeworkModal({
  open,
  onClose,
  language,
  strings,
  initialItem,
  onHomeworkSaved,
}: HomeworkModalProps) {
  const isRtl = strings.dir === "rtl";
  const [mode, setMode] = useState<TutorMode>("solve");
  const [subject, setSubject] = useState("general");
  const [question, setQuestion] = useState("");
  const [photo, setPhoto] = useState<{
    data: string;
    mimeType: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [answerText, setAnswerText] = useState("");
  const [followUpMessages, setFollowUpMessages] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [followUpInput, setFollowUpInput] = useState("");
  const [isSendingFollowUp, setIsSendingFollowUp] = useState(false);
  const [quizTitle, setQuizTitle] = useState("");
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestionItem[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [quizChecked, setQuizChecked] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open || !initialItem) return;
    setMode(initialItem.mode);
    setSubject(initialItem.subject || "general");
    setQuestion(initialItem.question || "");
    setAnswerText(initialItem.answer || "");
    setFollowUpMessages([]);
    setFollowUpInput("");
    setQuizQuestions(initialItem.quiz || []);
    setQuizTitle(initialItem.question || "");
    setSelectedAnswers({});
    setQuizChecked(false);
    setErrorMsg("");
  }, [open, initialItem]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (photo?.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    };
  }, [photo?.previewUrl]);

  if (!open) return null;

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const base64 = await fileToBase64(file);
    if (photo?.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    setPhoto({
      data: base64,
      mimeType: file.type || "image/jpeg",
      previewUrl: URL.createObjectURL(file),
      name: file.name,
    });
  };

  const clearPhoto = () => {
    if (photo?.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    setPhoto(null);
  };

  const handleSubmit = async () => {
    if (isLoading) return;
    if (!question.trim() && !photo) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setErrorMsg("");

    const subjectLabel =
      SUBJECT_OPTIONS.find((s) => s.id === subject)?.[isRtl ? "ar" : "en"] ||
      subject;

    try {
      if (mode === "quiz") {
        setQuizQuestions([]);
        setSelectedAnswers({});
        setQuizChecked(false);
        setAnswerText("");
        const res = await authFetch("/api/homework-quiz", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: question.trim() || (isRtl ? "اختبار من الصورة" : "Quiz from image"),
            subject: subjectLabel,
            language,
            media: photo ? { data: photo.data, mimeType: photo.mimeType } : undefined,
          }),
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data?.questions) || data.questions.length === 0) {
          throw new Error(
            data?.error || (isRtl ? "تعذر تجهيز الاختبار." : "Could not generate quiz.")
          );
        }
        setQuizTitle(data.title || question.trim());
        setQuizQuestions(data.questions);

        const saved: SavedHomeworkItem = {
          id: createHwId(),
          mode: "quiz",
          subject: subjectLabel,
          question: data.title || question.trim() || subjectLabel,
          answer: `${data.questions.length} ${isRtl ? "أسئلة" : "questions"}`,
          quiz: data.questions,
          createdAt: Date.now(),
          hasImage: Boolean(photo),
        };
        await saveHomeworkItem(saved);
        onHomeworkSaved(saved);
      } else {
        setAnswerText("");
        setFollowUpMessages([]);
        setFollowUpInput("");
        setQuizQuestions([]);
        const res = await authFetch("/api/homework-solve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: question.trim() || (isRtl ? "حل جميع الأسئلة الموجودة في الصورة خطوة بخطوة." : "Solve all questions in the image step by step."),
            subject: subjectLabel,
            mode,
            language,
            media: photo ? { data: photo.data, mimeType: photo.mimeType } : undefined,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const errData = await res.json().catch(() => null);
          throw new Error(
            errData?.error || (isRtl ? "تعذر حل السؤال الآن." : "Could not solve right now.")
          );
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let fullText = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split("\n\n");
          buffer = events.pop() || "";

          for (const raw of events) {
            const line = raw.split("\n").find((l) => l.startsWith("data:"));
            if (!line) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            let evt: { type?: string; text?: string; fullText?: string; message?: string };
            try {
              evt = JSON.parse(jsonStr);
            } catch {
              continue;
            }
            if (evt.type === "delta" && evt.text) {
              fullText += evt.text;
              setAnswerText(fullText);
            } else if (evt.type === "done" && evt.fullText) {
              fullText = evt.fullText;
              setAnswerText(fullText);
            } else if (evt.type === "error") {
              throw new Error(evt.message || "Error");
            }
          }
        }

        if (fullText.trim()) {
          const saved: SavedHomeworkItem = {
            id: createHwId(),
            mode,
            subject: subjectLabel,
            question: question.trim() || (isRtl ? "سؤال من صورة" : "Image question"),
            answer: fullText,
            createdAt: Date.now(),
            hasImage: Boolean(photo),
          };
          await saveHomeworkItem(saved);
          onHomeworkSaved(saved);
        }
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isRtl
            ? "حدث خطأ غير متوقع."
            : "Unexpected error."
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendFollowUp = async () => {
    const msg = followUpInput.trim();
    if (!msg || isSendingFollowUp || isLoading) return;
    const subjectLabel =
      SUBJECT_OPTIONS.find((s) => s.id === subject)?.[isRtl ? "ar" : "en"] ||
      subject;
    const historyPayload = [
      ...(question.trim() ? [{ role: "user" as const, text: question.trim() }] : []),
      ...(answerText.trim() ? [{ role: "assistant" as const, text: answerText.trim() }] : []),
      ...followUpMessages,
    ];
    setFollowUpInput("");
    setErrorMsg("");
    setIsSendingFollowUp(true);
    setFollowUpMessages((prev) => [
      ...prev,
      { role: "user", text: msg },
      { role: "assistant", text: "" },
    ]);

    try {
      const res = await authFetch("/api/homework-solve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: msg,
          subject: subjectLabel,
          mode,
          language,
          history: historyPayload,
        }),
      });
      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.error || (isRtl ? "تعذر إرسال الرسالة الآن." : "Could not send message."));
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let fullText = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";
        for (const raw of events) {
          const line = raw.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          let evt: { type?: string; text?: string; fullText?: string; message?: string };
          try {
            evt = JSON.parse(jsonStr);
          } catch {
            continue;
          }
          if (evt.type === "delta" && evt.text) {
            fullText += evt.text;
            setFollowUpMessages((prev) => {
              const next = [...prev];
              next[next.length - 1] = { role: "assistant", text: fullText };
              return next;
            });
          } else if (evt.type === "done" && evt.fullText) {
            fullText = evt.fullText;
            setFollowUpMessages((prev) => {
              const next = [...prev];
              next[next.length - 1] = { role: "assistant", text: fullText };
              return next;
            });
          } else if (evt.type === "error") {
            throw new Error(evt.message || "Error");
          }
        }
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : isRtl ? "حدث خطأ غير متوقع." : "Unexpected error."
      );
      setFollowUpMessages((prev) => prev.slice(0, -1));
    } finally {
      setIsSendingFollowUp(false);
    }
  };

  const correctCount = quizQuestions.reduce(
    (sum, q, idx) => sum + (selectedAnswers[idx] === q.correctIndex ? 1 : 0),
    0
  );

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col bg-[#030408]/98 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isRtl ? "الواجب والمذاكرة وحل الامتحانات" : "Homework & Exam Tutor"}
    >
      {/* Header */}
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#6366F1]/25 bg-[#090C18]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 via-[#3B82F6] to-purple-600 text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#F1F5F9] truncate">
              {isRtl ? "الواجب والمذاكرة وحل الامتحانات" : "Homework, Exams & Tutor"}
            </h2>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              {isRtl
                ? "اكتب سؤالك أو صوّر ورقة الامتحان والواجب للحل فوراً"
                : "Type any question or upload an exam photo for step-by-step help"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            abortRef.current?.abort();
            onClose();
          }}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-[#38BDF8] hover:bg-white/5"
          aria-label={strings.close}
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-3xl mx-auto space-y-5">
          {/* Mode Tabs */}
          <div className="grid grid-cols-4 gap-1.5 p-1 bg-[#10162C] rounded-2xl border border-white/10">
            {(
              [
                { id: "solve", icon: Sparkles, ar: "حل سؤال", en: "Solve" },
                { id: "exam", icon: ClipboardCheck, ar: "حل امتحان", en: "Exam" },
                { id: "study", icon: BookOpen, ar: "ذاكرلي", en: "Study" },
                { id: "quiz", icon: HelpCircle, ar: "اختبار", en: "Quiz" },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = mode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMode(t.id)}
                  className={`min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                    active
                      ? "bg-[#6366F1] text-white"
                      : "text-[#94A3B8] hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{isRtl ? t.ar : t.en}</span>
                </button>
              );
            })}
          </div>

          {/* Subject Pills */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {SUBJECT_OPTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSubject(s.id)}
                className={`min-h-[34px] px-3 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors shrink-0 ${
                  subject === s.id
                    ? "bg-[#6366F1]/20 border-[#6366F1] text-[#F1F5F9]"
                    : "bg-[#0E1326] border-white/12 text-[#9CA3AF] hover:text-white"
                }`}
              >
                {isRtl ? s.ar : s.en}
              </button>
            ))}
          </div>

          {/* Input Area + Photo Upload */}
          <div className="rounded-2xl bg-[#0E1326] border border-[#CBD5E1]/15 p-3.5 space-y-3">
            {photo && (
              <div className="flex items-center justify-between gap-3 p-2 rounded-xl bg-black/40 border border-[#6366F1]/35">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={photo.previewUrl}
                    alt={photo.name}
                    className="w-14 h-14 rounded-lg object-cover bg-black shrink-0"
                  />
                  <span className="text-xs text-[#E5E7EB] truncate">{photo.name}</span>
                </div>
                <button
                  type="button"
                  onClick={clearPhoto}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={3}
              placeholder={
                mode === "exam"
                  ? isRtl
                    ? "اكتب أسئلة الامتحان أو ارفع صورة ورقة الامتحان..."
                    : "Paste exam questions or upload the exam sheet photo..."
                  : mode === "study"
                  ? isRtl
                    ? "اكتب اسم الدرس أو الموضوع الذي تريد مذاكرته وشرحه..."
                    : "Enter the lesson or topic you want explained clearly..."
                  : mode === "quiz"
                  ? isRtl
                    ? "اكتب اسم الدرس لنعمل لك اختبار تفاعلي مع تصحيح فوري..."
                    : "Enter a topic for an interactive quiz with instant grading..."
                  : isRtl
                  ? "اكتب أي سؤال في أي مادة أو ارفع صورة الواجب..."
                  : "Type any question in any subject or upload a photo..."
              }
              className="w-full bg-transparent text-sm text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none resize-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-xl border border-white/15 bg-white/5 text-[#E5E7EB] hover:border-[#6366F1]/60 text-xs font-semibold inline-flex items-center gap-2"
              >
                <ImagePlus className="w-4 h-4 text-[#6366F1]" />
                <span>{isRtl ? "صورة الواجب / الامتحان" : "Upload Photo"}</span>
              </button>

              <button
                type="button"
                disabled={isLoading || (!question.trim() && !photo)}
                onClick={handleSubmit}
                className="min-h-[40px] px-5 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-2 hover:brightness-110 disabled:opacity-40"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>
                  {mode === "quiz"
                    ? isRtl
                      ? "ابدأ الاختبار"
                      : "Generate Quiz"
                    : mode === "study"
                    ? isRtl
                      ? "اشرح وذاكرلي"
                      : "Teach Me"
                    : isRtl
                    ? "حل الآن"
                    : "Solve Now"}
                </span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {/* Streaming Solution Viewer + Follow-up Message Chat */}
          {answerText && mode !== "quiz" && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-gradient-to-b from-[#131620] to-[#090D1A] border border-[#6366F1]/35 p-5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#A5B4FC]">
                  <GraduationCap className="w-4 h-4 text-[#6366F1]" />
                  <span>{isRtl ? "الإجابة والشرح التفصيلي" : "Step-by-Step Solution"}</span>
                </div>
                <div className="text-[15px] text-[#F3F4F6] leading-loose whitespace-pre-wrap">
                  {answerText}
                </div>
              </div>

              {followUpMessages.length > 0 && (
                <div className="space-y-2.5">
                  {followUpMessages.map((fm, idx) => (
                    <div
                      key={idx}
                      className={`rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                        fm.role === "user"
                          ? "bg-[#6366F1]/20 border border-[#6366F1]/45 text-white ms-8"
                          : "bg-[#0E1326] border border-white/12 text-[#F3F4F6] me-4"
                      }`}
                    >
                      {fm.text || (isRtl ? "جاري الرد..." : "Thinking...")}
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendFollowUp();
                }}
                className="flex items-center gap-2 rounded-2xl bg-[#0E1326] border border-[#6366F1]/40 p-2"
              >
                <input
                  type="text"
                  value={followUpInput}
                  onChange={(e) => setFollowUpInput(e.target.value)}
                  placeholder={
                    isRtl
                      ? "ابعت رسالة أو سؤال تاني في المذاكرة..."
                      : "Send a follow-up question..."
                  }
                  className="flex-1 min-w-0 bg-transparent px-3 py-2 text-sm text-white placeholder-[#828A9B] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isSendingFollowUp || !followUpInput.trim()}
                  className="min-h-[40px] px-4 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0"
                >
                  {isSendingFollowUp ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>{isRtl ? "إرسال" : "Send"}</span>
                </button>
              </form>
            </div>
          )}

          {/* Interactive Quiz Player */}
          {mode === "quiz" && quizQuestions.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#F1F5F9]">{quizTitle}</h3>
                {quizChecked && (
                  <span className="text-xs font-bold px-3 py-1 rounded-full bg-[#6366F1]/20 text-[#F1F5F9] border border-[#6366F1]/50 tabular-nums">
                    {correctCount} / {quizQuestions.length}
                  </span>
                )}
              </div>

              {quizQuestions.map((q, qIdx) => {
                const chosen = selectedAnswers[qIdx];
                return (
                  <div
                    key={qIdx}
                    className="rounded-2xl bg-[#0E1326] border border-white/12 p-4 space-y-3"
                  >
                    <div className="text-sm font-bold text-[#F3F4F6] leading-relaxed">
                      <span className="text-[#6366F1] me-1.5">{qIdx + 1}.</span>
                      {q.question}
                    </div>
                    <div className="space-y-2">
                      {q.options.map((opt, optIdx) => {
                        const isSelected = chosen === optIdx;
                        const isCorrect = optIdx === q.correctIndex;
                        let cls =
                          "bg-white/5 border-white/10 text-[#E5E7EB] hover:border-[#6366F1]/50";
                        if (quizChecked) {
                          if (isCorrect) {
                            cls =
                              "bg-emerald-500/20 border-emerald-400 text-emerald-100";
                          } else if (isSelected && !isCorrect) {
                            cls = "bg-red-500/20 border-red-400 text-red-100";
                          }
                        } else if (isSelected) {
                          cls = "bg-[#6366F1]/25 border-[#6366F1] text-[#F1F5F9]";
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={quizChecked}
                            onClick={() =>
                              setSelectedAnswers((prev) => ({
                                ...prev,
                                [qIdx]: optIdx,
                              }))
                            }
                            className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl border text-start text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors ${cls}`}
                          >
                            <span>{opt}</span>
                            {quizChecked && isCorrect && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            )}
                            {quizChecked && isSelected && !isCorrect && (
                              <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {quizChecked && q.explanation && (
                      <div className="text-xs text-[#C7D0DC] bg-black/30 rounded-xl p-3 border border-white/10">
                        {q.explanation}
                      </div>
                    )}
                  </div>
                );
              })}

              {!quizChecked ? (
                <button
                  type="button"
                  onClick={() => setQuizChecked(true)}
                  disabled={Object.keys(selectedAnswers).length < quizQuestions.length}
                  className="w-full min-h-[48px] rounded-xl luxury-gold-btn text-white text-sm font-bold disabled:opacity-40"
                >
                  {isRtl ? "صحّح الاختبار واعرض النتيجة" : "Check Answers & Score"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAnswers({});
                    setQuizChecked(false);
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[#6366F1]/45 bg-[#6366F1]/10 text-[#A5B4FC] text-xs font-bold"
                >
                  {isRtl ? "إعادة المحاولة" : "Retry Quiz"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
