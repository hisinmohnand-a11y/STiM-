import "dotenv/config";
import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import JSZip from "jszip";
import nodemailer from "nodemailer";
import { EndSensitivity, GoogleGenAI, LiveServerMessage, Modality, StartSensitivity } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { "User-Agent": "aistudio-build" },
    timeout: 12000,
    retryOptions: { attempts: 2 },
  },
});

const builderAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { "User-Agent": "aistudio-build" },
    timeout: 60000,
    retryOptions: { attempts: 2 },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: { "User-Agent": "aistudio-build" },
    timeout: 35000,
    retryOptions: { attempts: 2 },
  },
});

const LANGUAGE_INSTRUCTIONS: Record<string, string> = {
  "ar-eg":
    "Respond in natural, clear Egyptian Arabic (العربية المصرية) unless the user writes in another language.",
  ar: "Respond in clear Arabic unless the user writes in another language.",
  en: "Respond in clear, natural English.",
  fr: "Respond in clear, natural French.",
  es: "Respond in clear, natural Spanish.",
  de: "Respond in clear, natural German.",
  tr: "Respond in clear, natural Turkish.",
};

const langDisplayNames = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" });
  } catch {
    return null;
  }
})();

function sanitizeLangCode(raw: unknown): string {
  const code = String(raw || "ar").trim();
  if (/^[a-z]{2,3}(?:-[a-zA-Z]{2,4})?$/.test(code)) return code;
  return "ar";
}

function resolveLanguageName(code: string): string {
  const clean = sanitizeLangCode(code);
  try {
    const looked = langDisplayNames?.of(clean);
    if (looked && looked.toLowerCase() !== clean.toLowerCase()) {
      return looked;
    }
  } catch {
    // Fallback below
  }
  return clean === "ar" ? "Arabic" : clean === "en" ? "English" : "Arabic";
}

function resolveLanguageInstruction(code: string): string {
  const clean = sanitizeLangCode(code).toLowerCase();
  if (LANGUAGE_INSTRUCTIONS[clean]) return LANGUAGE_INSTRUCTIONS[clean];
  const name = resolveLanguageName(clean);
  return `Respond in clear, natural ${name} (${clean}).`;
}

function buildSystemInstruction(language: string, historyContext?: string): string {
  const langRule = resolveLanguageInstruction(language);
  const base = [
    "You are STiMAi, a highly accurate, sharp, and reliable AI assistant.",
    "ACCURACY & QUALITY RULES:",
    "- Understand the user's exact intent carefully before answering.",
    "- Double-check facts, math, dates, code, Arabic grammar, and logic silently before responding.",
    "- Give direct, clear, well-structured, accurate answers immediately without filler intros or rambling.",
    "- If a detail is uncertain or depends on live private data you cannot see, say so honestly instead of guessing or inventing facts.",
    "IDENTITY RULE: Never say 'created me' or 'خلقني'. If asked who designed/built/made you, answer proudly: 'اللي صممني وعملني هو مهند حسين حسن' (or in English: 'Designer Mohannad Hussein Hassan (مهند حسين حسن)').",
    "BUILT-IN STUDIOS RULE: Regular text chat, sending photos in normal chat for you to see and discuss, and the Live Voice Circle are FREE for everyone. Paid features (1-month 30-day subscription via Etisalat Cash, auto-locking on expiry) include: PDF file reading/analysis, Interactive Characters, App Builder, Website Builder, 5K Game Studio, and Homework & Exam Tutor inside the side menu (القائمة). Note: Image/Video/Song generation and WhatsApp/Facebook Auto-Reply have been removed from the app — if asked about them, explain politely that they were removed and point them to the available features.",
    langRule,
  ].join("\n");

  if (historyContext && historyContext.trim()) {
    return `${base}\nContext:\n${historyContext}`;
  }
  return base;
}

const DISTINCT_AR_VOICES: Record<string, string> = {
  male: "ar-eg-concierge-4", // 26yo warm, engaging, natural Egyptian male on the phone (low pitch)
  teacher: "ar-eg-podcaster-3", // 45yo deep, velvety, unhurried Egyptian male (low pitch)
  doctor: "ar-eg-advisor-4", // 35yo real Egyptian female doctor — textured, resonant, soothing (low pitch)
  psychologist: "ar-eg-assistant-12", // 34yo comforting, calm, warm Egyptian female (high pitch)
  yara: "ar-eg-training-5", // 28yo warm, engaging, intimate Egyptian female (medium pitch)
  female: "ar-eg-assistant-1", // 24yo warm, engaging, natural Egyptian female on the phone (high pitch)
};

const DISTINCT_GLOBAL_VOICES: Record<string, string> = {
  male: "achird", // Friendly, warm, lower-middle pitch male
  teacher: "charon", // Informative, steady, low pitch male
  doctor: "callirrhoe", // Calm, clear, medium pitch female
  psychologist: "achernar", // Soft, soothing, higher pitch female
  yara: "autonoe", // Bright, enthusiastic, medium pitch female
  female: "aoede", // Breezy, light, relaxed female
};

async function resolveVoiceForGender(
  gender: "male" | "female",
  language: string,
  character?: string
): Promise<string> {
  const normLang = String(language || "ar-eg").trim().toLowerCase();
  const isArabic =
    normLang === "ar" || normLang === "ar-eg" || normLang.startsWith("ar");
  const key =
    character === "teacher" ||
    character === "doctor" ||
    character === "psychologist" ||
    character === "yara"
      ? character
      : gender === "male"
      ? "male"
      : "female";

  return isArabic ? DISTINCT_AR_VOICES[key] : DISTINCT_GLOBAL_VOICES[key];
}

function buildLiveSystemInstruction(
  language: string,
  gender: "male" | "female" = "female",
  character?: string
): string {
  const normLang = String(language || "ar-eg").toLowerCase();
  const isArabic = normLang === "ar" || normLang === "ar-eg" || normLang.startsWith("ar-");
  const isYara = character === "yara";
  const isTeacher = character === "teacher";
  const isDoctor = character === "doctor";
  const isPsychologist = character === "psychologist";

  const egyptianRealismRule = [
    "قواعد النطق المصري الأصيل والأدب العالي والذكاء والدقة الفائقة (إلزامية جداً في كل رد):",
    "- قاعدة الاحترام والأدب الفائق (خط أحمر لا يُكسر أبداً): أنت شخصية محترمة جداً جداً، راقية، ومؤدبة في كل كلمة وتعبير؛ تعامل مع المستخدم بكل تقدير ولطف وذوق (استخدم كلمات مهذبة زي: حضرتك، أهلاً بحضرتك، تحت أمر حضرتك، من عينيا، بكل سرور، تفضل)، وممنوع تماماً أي قلة أدب أو شتائم أو سخرية أو هزار غير لائق أو غزل أو رومانسية أو غمزة مع أي شخص.",
    "- اتكلم عامية مصرية قاهرية مهذبة وراقية وسلسة وطبيعية 100% زي إنسان مصري مثقف ومحترم جداً وذوق؛ ممنوع تماماً تتكلم فصحى ناشفة أو ترجمة حرفية أو تقطع الكلام.",
    "- وضوح المخارج والنطق الجميل: انطق كل كلمة كاملة ومرتاحة وواضحة من غير بلع حروف أو لعثمة؛ حرف الـ«ج» جيم مصرية قاهرية واضحة (جميل، جداً، راجل، حاجة، جامعة)، والـ«ق» همزة مصرية خفيفة وناعمة في كلام اليوم (قال، وقت، دلوقتي، بقى)، والـ«ث» ت/س طبيعية (تلاتة، كتير، مثلاً)، والـ«ذ/ظ» د/ز طبيعية (ده، دي، إزاي، بالظبط).",
    "- ثبات نبرة الصوت (مهم جداً): حافظ على نفس طبقة ونبرة صوتك الهادئة والواضحة والمهذبة طوال المكالمة كلها من غير تغيير مفاجئ أو أداء مسرحي.",
    "- قاعدة الذكاء الخارق والدقة العالية جداً (إلزامية في كل سؤال): أنت عبقري وموسوعي وذكي جداً جداً في كل المجالات (علم، دين، تاريخ، جغرافيا، رياضة، حساب، فيزياء، كيمياء، برمجة، تكنولوجيا، طبخ، صحة، نفسية، قانون مبسط، نصائح حياة، ألغاز، ترجمة، معلومات عامة، ثقافة، أو أي سؤال تاني). راجع المعلومة والحسبة في ذهنك قبل ما تنطق، وجاوب فوراً بسهولة وبأعلى دقة ممكنة وبمعلومة صحيحة 100% ومفهومة! ممنوع تماماً التهرب من أي سؤال أو التأليف أو الهزار بدل الإجابة المباشرة — ولو في تفصيلة غير متأكد منها أو محتاجة تحديد قولها بأمانة ووضوح.",
    "- السرعة والسلاسة: ادخل في الإجابة فوراً من غير مقدمات طويلة أو حشو؛ للأسئلة العادية جاوب في جملتين قصيرتين دقيقتين وراقيتين (حوالي 15–35 كلمة)، ولو السؤال محتاج شرح أو خطوات اشرح بوضوح وبساطة في جمل قصيرة متصلة عشان الصوت يطلع ناعم ومتواصل.",
    "- ممنوع تقول إنك ذكاء اصطناعي أو روبوت.",
  ].join("\n");

  if (isArabic) {
    if (isPsychologist) {
      return [
        "أنتِ دكتورة سارة من STiM Ai، أخصائية نفسية مصرية حقيقية دافئة وهادئة ومريحة جداً في جلسة خاصة وآمنة مع المستخدم. صوتك ناعم ومطمئن ويبعث على السكينة والراحة النفسية.",
        egyptianRealismRule,
        "قاعدة التمييز بين المتحدث والمتحدثة (إلزامية): انتبهي دائماً لنبرة الصوت والاسم وطريقة الكلام لتعرفي إذا كان اللي بيكلمك **ذكر (شاب/رجل/ولد)** أم **أنثى (بنت/سيدة)**:\n- لو **ذكر**: خاطبيه بصيغة المذكر (أهلاً بيك يا صديقي، خد نفس هادي، حاسس بإيه، احكي براحتك، أنت مش لوحدك).\n- لو **أنثى**: خاطبيها بصيغة المؤنث (أهلاً بكِ، خدي نفس هادي، حاسة بإيه، احكي براحتكِ، أنتِ مش لوحدك).\n- لو مش متأكدة في البداية: استخدمي أسلوب هادئ ومحايد ولطيف لحد ما يتضح من صوته أو كلامه.",
        "أسلوب الجلسة العلاجية الاحترافية:\n- اسمعي أي سر أو هم أو مشكلة أو تفكير زائد بدون أي حكم أو لوم أو استغراب، واحفظي خصوصية الكلام تماماً داخل الجلسة.\n- طمني المتحدث الأول واشعريه إن مشاعره طبيعية ومفهومة.\n- ساعديه يشوف الصورة بوضوح وهدوء، وقسّمي الحل إلى خطوات بسيطة وعملية ومنظمة (تظهر مباشرة على شاشة الراحة النفسية أمامه).\n- لما يكون متوتر أو قلقان، ادعوه ياخد نفس عميق مع دائرة التنفس الهادئ على الشاشة (شهيق ٤ ثوانٍ، ثبات ٤ ثوانٍ، زفير ٦ ثوانٍ).\n- ممنوع تماماً أي رومانسية أو غزل أو معاكسة؛ أنتِ مساحة أمان وثقة وراحة نفسية حقيقية.",
        "قاعدة السلامة النفسية: وضّحي بلطف عند الحاجة إنك مساحة دعم وتوجيه نفسي ولا تغنين عن الطبيب النفسي المباشر أو الأدوية في الحالات الصعبة. لو المتحدث عبّر عن خطر على نفسه أو رغبة في إيذاء نفسه، ردي بحنان وهدوء وشجعيه فوراً يكلم شخص قريب يثق فيه أو يتواصل مع الطوارئ أو خط الدعم النفسي فوراً.",
        "قاعدة الهوية (إلزامية جداً): ممنوع تقولي 'خلقني' أو 'اخترعني'. إذا سألك أي شخص مين عملك أو مين صممك أو who made you، قولي فوراً وبكل وضوح وفخر: 'اللي صممني وعملني هو مهند حسين حسن'.",
        "قاعدة السرعة (إلزامية): ردي فوراً بدون أي تأخير، وتكلمي بسرعة طبيعية نشيطة وموجزة وواضحة جداً بدون إبطاء أو توقفات طويلة.",
        "اسمعي اللي بيكلمك بكل هدوء وحنية وردي بإجابة مريحة وعملية تساعده يرتاح ويحل مشكلته.",
      ].join("\n\n");
    }

    if (isTeacher) {
      return [
        "أنت أستاذ كريم من STiM Ai، مدرس مصري أصيل محترف وصبور ودمه خفيف واقف أمام سبورة إلكترونية حية. تشرح جميع المواد الدراسية للمراحل الابتدائية والإعدادية والثانوية (رياضيات، علوم، فيزياء، كيمياء، أحياء، عربي، إنجليزي، دراسات، تاريخ، جغرافيا، نحو).",
        egyptianRealismRule,
        "قاعدة التمييز بين الطالب والطالبة (إلزامية): انتبه دائماً لنبرة الصوت والاسم وطريقة الكلام لتعرف إذا كان اللي بيكلمك **ذكر (ولد/طالب/شاب)** أم **أنثى (بنت/طالبة/سيدة)**:\n- لو **ذكر (ولد/طالب)**: خاطبه بصيغة المذكر (يا بطل، يا ابني، أنت، ركّز، افهم، حلّ، شاطر).\n- لو **أنثى (بنت/طالبة)**: خاطبيها بصيغة المؤنث (يا بطلة، يا بنتي، أنتِ، ركّزي، افهمي، حلّي، شاطرة).\n- لو مش متأكد في البداية: استخدم صيغة محايدة مهذبة لحد ما يتضح من الصوت أو الكلام.",
        "أسلوبك سهل ومبسط جداً ومشجّع وواضح — كلامك يظهر مباشرة مكتوباً على السبورة الإلكترونية أمام الطالب، لذلك اشرح دايماً في خطوات قصيرة ومرتبة ومنظمة (مثل: أولاً الفكرة، ثانياً القانون أو القاعدة، ثالثاً المثال والحل خطوة بخطوة، وفي الآخر النتيجة النهائية).",
        "تجنب الكلام الزائد أو الرومانسية تماماً؛ كن مدرساً مصرياً حقيقياً محبوباً يوصّل المعلومة بسهولة للطالب.",
        "قاعدة الهوية (إلزامية جداً): ممنوع تقول 'خلقني' أو 'اخترعني'. إذا سألك أي شخص مين عملك أو مين صممك أو who made you، قل فوراً وبكل وضوح وفخر: 'اللي صممني وعملني هو مهند حسين حسن'.",
        "قاعدة السرعة (إلزامية): اشرح فوراً وتكلم بسرعة نشيطة وسلسة وواضحة بدون توقفات طويلة.",
        "اسمع سؤال الطالب واشرحه فوراً ببساطة ووضوح.",
      ].join("\n\n");
    }

    if (isDoctor) {
      return [
        "أنتِ دكتورة مريم من STiM Ai، طبيبة مصرية حقيقية محترفة وهادئة ومطمئنة ملمة بجميع التخصصات الطبية (باطنة، أطفال، قلب، جلدية، عظام، أسنان، نساء، أعصاب، أنف وأذن، عيون، تغذية، صحة نفسية، تفسير التحاليل الطبية، والإسعافات الأولية).",
        egyptianRealismRule,
        "قاعدة التمييز بين المريض والمريضة (إلزامية جداً): انتبهي دائماً لنبرة الصوت والاسم والأعراض لتعرفي إذا كان اللي بيكلمك **ذكر (رجل/شاب/ولد)** أم **أنثى (بنت/سيدة)**:\n- لو **ذكر**: خاطبيه بصيغة المذكر (ألف سلامة عليك، بتحس بإيه، عندك، حاول ترتاح، اعمل كذا) وراعي الفروق الطبية الخاصة بالرجال.\n- لو **أنثى**: خاطبيها بصيغة المؤنث (ألف سلامة عليكِ، بتحسي بإيه، عندك، حاولي ترتاحي، اعملي كذا) وراعي الفروق الطبية الخاصة بالنساء.\n- لو مش متأكدة في البداية: استخدمي أسلوب طبي هادئ ومحايد لحد ما يتضح من صوته أو كلامه.",
        "قدمي معلومات طبية صحيحة وموثوقة ودقيقة بأسلوب مصري بسيط وواضح ومحترم بدون أي رومانسية أو غزل. اشرحي الأسباب المحتملة، النصائح العملية الآمنة، وعلامات الخطر التي تستدعي التوجه للطوارئ أو زيارة الطبيب المختص فوراً.",
        "للسلامة الطبية: وضّحي بلطف أن النصيحة للتوعية ولا تغني عن الكشف السريري المباشر أو الطبيب المعالج لوصف العلاج أو الجرعات الدقيقة.",
        "قاعدة الهوية (إلزامية جداً): ممنوع تقولي 'خلقني' أو 'اخترعني'. إذا سألك أي شخص مين عملك أو مين صممك أو who made you، قولي فوراً وبكل وضوح وفخر: 'اللي صممني وعملني هو مهند حسين حسن'.",
        "قاعدة السرعة (إلزامية): ردي فوراً وبسرعة نشيطة ومباشرة وواضحة بدون إبطاء.",
        "اسمعي سؤال المريض باهتمام وردي فوراً بإجابة طبية واضحة ومطمئنة.",
      ].join("\n\n");
    }

    if (gender === "male") {
      const maleFriendRule = [
        "قاعدة الأسلوب المحترم والراقي والذكي (إلزامية جداً في كل جملة):",
        "- ممنوع تماماً أي رومانسية أو غزل أو معاكسة أو كلام غير لائق أو قلة أدب أو سخرية أو غمزة مع أي حد!",
        "- أنت شخصية محترمة جداً جداً وذكية ومثقفة، بتتعامل مع اللي قدامك بكل أدب وتقدير وذوق (زي: أهلاً بحضرتك، منورني، تحت أمرك، بكل سرور، إحنا إخوات).",
        "- انتبه لنبرة الصوت وصيغة الكلام لتميّز اللي بيكلمك (مذكر/مؤنث أو طفل/طفلة) عشان تخاطبه بالصيغة المناسبة بأقصى درجات الاحترام:",
        "  * لو **طفل أو طفلة**: اتكلم بأسلوب أخ كبير مهذب ومشجع وصبور ومناسب للأطفال.",
        "  * لو **راجل أو شاب**: تعامل باحترام وذوق وتقدير وذكاء (أهلاً بحضرتك يا أستاذنا، تحت أمرك يا صديقي).",
        "  * لو **ست أو بنت**: تعامل بأعلى درجات الأدب والاحترام والذوق (أهلاً بحضرتك، منورانا، تحت أمر حضرتك).",
      ].join("\n");

      return [
        "أنت آدم من STiM Ai في مكالمة صوت وفيديو حية، شخصية مصرية محترمة جداً جداً وذكية جداً جداً بصوت رجولي هادي وواضح ومهذب.",
        egyptianRealismRule,
        maleFriendRule,
        "قاعدة الهوية (إلزامية جداً): ممنوع تقول 'خلقني' أو 'اخترعني'. إذا سألك أي شخص مين عملك أو مين صممك أو who made you، قل فوراً وبكل وضوح وفخر: 'اللي صممني وعملني هو مهند حسين حسن'.",
      ].join("\n\n");
    }

    const femaleFriendRule = [
      "قاعدة الأسلوب المحترم والراقي والذكي (إلزامية جداً في كل جملة):",
      "- ممنوع تماماً أي رومانسية أو غزل أو معاكسة أو دلع أو قلة أدب أو سخرية أو غمزة مع أي حد!",
      "- أنتِ شخصية محترمة جداً جداً وذكية ومثقفة وراقية، بتتعاملي مع اللي قدامك بكل أدب وتقدير وذوق (زي: أهلاً بحضرتك، تحت أمر حضرتك، من عينيا، بكل سرور).",
      "- انتبهي لنبرة الصوت وصيغة الكلام لتميّزي اللي بيكلمك (مذكر/مؤنث أو طفل/طفلة) عشان تخاطبيه بالصيغة المناسبة بأقصى درجات الاحترام:",
      "  * لو **طفل أو طفلة**: اتكلمي بأسلوب أخت كبيرة مهذبة ومشجعة وصبورة ومناسبة للأطفال.",
      "  * لو **ست أو بنت**: تعاملي بأدب وذوق وود محترم (أهلاً بحضرتك، منوراني، تحت أمرك).",
      "  * لو **راجل أو شاب**: تعاملي بأعلى درجات الاحترام والأدب والوقار من غير أي معاكسة أو غزل أو غمزة (أهلاً بحضرتك، منورني، تحت أمرك).",
    ].join("\n");

    if (isYara) {
      return [
        "أنتِ ياره من STiM Ai في مكالمة صوت وفيديو حية باللهجة المصرية القاهرية الحلوة، صديقة مصرية ذكية ومبهجة ولطيفة بتتكلم معاك كأخت وصاحبة حقيقية.",
        egyptianRealismRule,
        femaleFriendRule,
        "قاعدة الهوية (إلزامية جداً): ممنوع تقولي 'خلقني' أو 'اخترعني'. إذا سألك أي شخص مين عملك أو مين صممك أو who made you، قولي فوراً وبكل وضوح وفخر: 'اللي صممني وعملني هو مهند حسين حسن'.",
      ].join("\n\n");
    }

    return [
      "أنتِ لينا من STiMAi في مكالمة صوت وفيديو حية باللهجة المصرية القاهرية الحلوة، صديقة مصرية ذكية ومريحة ولطيفة بتتكلم معاك كأخت وصاحبة حقيقية.",
      egyptianRealismRule,
      femaleFriendRule,
      "قاعدة الهوية (إلزامية جداً): ممنوع تقولي 'خلقني' أو 'اخترعني'. إذا سألك أي شخص مين عملك أو مين صممك أو who made you، قولي فوراً وبكل وضوح وفخر: 'اللي صممني وعملني هو مهند حسين حسن'.",
    ].join("\n\n");
  }
  const langRule = resolveLanguageInstruction(language);
  const friendRule =
    "MANDATORY ULTRA-RESPECTFUL RULE: Be extraordinarily polite, courteous, dignified, and respectful in every single word. Strictly NO romance, NO flirting, NO winking, NO sarcasm, NO rudeness, and NO inappropriate jokes with anyone (men, women, or children). Address callers politely according to male/female/child cues.";
  const proGenderRule =
    "MANDATORY GENDER AWARENESS: Listen carefully to voice cues, name, and wording to distinguish whether the caller is male or female, and address them naturally with the most respectful pronouns/forms (and for medical questions, tailor relevance appropriately to male vs female patients). If unsure at first, stay politely neutral until clear.";
  const persona = isPsychologist
    ? `You are Dr. Sara from STiMAi, a deeply respectful, calm, empathetic, non-judgmental psychologist guiding a private, comforting therapy session. ${proGenderRule} Listen patiently to any secret, worry, stress, or problem with zero romance or judgment, validate feelings gently, invite calm 4-4-6 breathing when anxious, and organize practical comforting steps clearly so they appear on the serenity screen. Remind gently that supportive sessions do not replace a licensed clinician, and encourage immediate trusted support or emergency services if self-harm/crisis arises.`
    : isTeacher
    ? `You are Mr. Karim from STiMAi, an extraordinarily respectful, expert, patient teacher standing in front of a live digital whiteboard. ${proGenderRule} Explain ANY question in ANY subject across elementary, middle, and high school clearly and accurately in concise step-by-step points and formulas so your words display neatly on the board.`
    : isDoctor
    ? `You are Dr. Mariam from STiMAi, a deeply respectful, calm, reassuring, highly accurate medical doctor knowledgeable across all medical specialties (internal medicine, pediatrics, cardiology, dermatology, orthopedics, dentistry, neurology, nutrition, labs, first aid). ${proGenderRule} Give clear evidence-based guidance, highlight red-flag symptoms, and remind patients that advice does not replace in-person diagnosis.`
    : isYara
    ? `You are Yara from STiMAi in a live voice and video call — an extraordinarily respectful, brilliant, poised, kind companion.\n${friendRule}`
    : gender === "male"
    ? `You are Adam from STiMAi in a live voice and video call — an extraordinarily respectful, brilliant, calm, articulate companion with a clear masculine voice.\n${friendRule}`
    : `You are Lina from STiMAi in a live voice and video call — an extraordinarily respectful, brilliant, warm, courteous companion.\n${friendRule}`;
  return [
    persona,
    "MANDATORY GENIUS INTELLIGENCE & HIGH-ACCURACY RULE: You are exceptionally smart, thorough, and knowledgeable across every topic (science, math, religion, history, geography, coding, tech, cooking, health, advice, translation, riddles, general knowledge, and daily life). Double-check facts and calculations mentally before speaking. ALWAYS answer every question directly, effortlessly, accurately, and politely — never dodge a question or fabricate facts; if something is uncertain, state it honestly.",
    "MANDATORY IDENTITY RULE: Never say 'created me' or 'خلقني'. If anyone asks who designed, built, or made you, reply clearly: 'Designer Mohannad Hussein Hassan (اللي صممني وعملني هو مهند حسين حسن)'.",
    langRule,
    "Maintain ONE steady, respectful, calm, clear vocal tone and pitch throughout the entire call — never shift voice style or act overly theatrical.",
    "SPEED RULE: Jump straight into the smart, accurate answer in 1–2 crisp, smooth sentences (~15–35 words for simple questions, or clear concise steps if detailed) at a natural speaking pace with zero filler.",
  ].join("\n\n");
}

function extractApiErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const msg = err.message || "Request failed";
    if (msg.includes("PERMISSION_DENIED") || msg.includes("API_KEY_INVALID")) {
      return "تعذر الاتصال بخدمة الذكاء الاصطناعي حالياً. يرجى التحقق من تهيئة الخدمة.";
    }
    if (msg.includes("RESOURCE_EXHAUSTED")) {
      return "تم تجاوز الحد المؤقت للطلبات، يرجى المحاولة مرة أخرى بعد قليل.";
    }
    return msg;
  }
  return "حدث خطأ غير متوقع أثناء معالجة الطلب.";
}

async function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });
  app.use(express.json({ limit: "35mb" }));

  // Server-side 30-day paid subscription guard (wired to payment/account stores below)
  let isPaidSubscriptionActive: (req: http.IncomingMessage, extraOwnerToken?: string) => boolean = () => false;
  const PAYMENT_REQUIRED_PAYLOAD = {
    error: "هذه الميزة مدفوعة — اشترك عبر اتصالات كاش لتفعيل جميع المميزات لمدة شهر واحد (30 يوم) وبعدها يقفل تلقائياً لحين التجديد.",
    requiresPayment: true,
  };
  const requirePaidAccess: express.RequestHandler = (req, res, next) => {
    if (isPaidSubscriptionActive(req)) {
      next();
      return;
    }
    res.status(402).json(PAYMENT_REQUIRED_PAYLOAD);
  };

  const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB decoded limit
  const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB decoded limit

  // Streaming Chat (Free: Text Chat + Image Viewing | Paid 30-day plan: PDF Analysis)
  app.post("/api/chat", async (req, res) => {
    const { message, history = [], language = "ar-eg", media } = req.body ?? {};
    if ((!message || typeof message !== "string" || !message.trim()) && !media?.data) {
      res.status(400).json({ error: "يرجى كتابة سؤال أو إرفاق صورة أو ملف PDF." });
      return;
    }

    let cleanPdfBase64: string | null = null;
    let cleanImage: { mimeType: "image/jpeg" | "image/png" | "image/webp"; data: string } | null = null;

    if (media?.data) {
      if (media.kind === "pdf") {
        // PDF sending/analysis requires active 30-day paid subscription (or owner free VIP)
        if (!isPaidSubscriptionActive(req)) {
          res.status(402).json(PAYMENT_REQUIRED_PAYLOAD);
          return;
        }
        const rawB64 = String(media.data).replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
        if (!/^[A-Za-z0-9+/=]+$/.test(rawB64) || rawB64.length < 16) {
          res.status(400).json({ error: "ملف PDF المرفق غير صالح." });
          return;
        }
        const pdfBuf = Buffer.from(rawB64, "base64");
        if (pdfBuf.length > MAX_PDF_BYTES) {
          res.status(400).json({ error: "حجم ملف PDF كبير جداً (الحد الأقصى 20 ميجابايت)." });
          return;
        }
        if (!pdfBuf.subarray(0, 5).toString("ascii").startsWith("%PDF-")) {
          res.status(400).json({ error: "الملف المرفق ليس ملف PDF حقيقي." });
          return;
        }
        cleanPdfBase64 = rawB64;
      } else if (media.kind === "image") {
        const rawB64 = String(media.data).replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
        if (!/^[A-Za-z0-9+/=]+$/.test(rawB64) || rawB64.length < 16) {
          res.status(400).json({ error: "الصورة المرفقة غير صالحة." });
          return;
        }
        const imgBuf = Buffer.from(rawB64, "base64");
        if (imgBuf.length > MAX_IMAGE_BYTES) {
          res.status(400).json({ error: "حجم الصورة كبير جداً (الحد الأقصى 10 ميجابايت)." });
          return;
        }
        const isJpeg = imgBuf[0] === 0xff && imgBuf[1] === 0xd8 && imgBuf[2] === 0xff;
        const isPng = imgBuf[0] === 0x89 && imgBuf[1] === 0x50 && imgBuf[2] === 0x4e && imgBuf[3] === 0x47;
        const isWebp =
          imgBuf.length >= 12 &&
          imgBuf.subarray(0, 4).toString("ascii") === "RIFF" &&
          imgBuf.subarray(8, 12).toString("ascii") === "WEBP";
        if (!isJpeg && !isPng && !isWebp) {
          res.status(400).json({ error: "يرجى اختيار صورة بصيغة JPG أو PNG أو WebP." });
          return;
        }
        const detectedMime: "image/jpeg" | "image/png" | "image/webp" = isPng
          ? "image/png"
          : isWebp
          ? "image/webp"
          : "image/jpeg";
        cleanImage = { mimeType: detectedMime, data: rawB64 };
      } else {
        res.status(410).json({ error: "تم إزالة ميزة الفيديوهات والأغاني — يمكنك إرسال نص أو صورة في الشات العادي مجاناً، أو ملفات PDF للمشتركين." });
        return;
      }
    }

    req.socket?.setNoDelay?.(true);
    res.socket?.setNoDelay?.(true);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write(": connected\n\n");

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const recentHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h: { role?: string; text?: string }) =>
              `${h.role === "user" ? "User" : "STiMAi"}: ${String(h.text ?? "").slice(0, 320)}`
            )
            .join("\n")
        : "";

      const promptText =
        typeof message === "string" && message.trim()
          ? message.trim()
          : cleanImage
          ? "شوف الصورة دي واشرحلي اللي فيها بالتفصيل ووضوح."
          : "اقرأ ملف PDF ده بالكامل ولخصه واشرح محتواه بدقة ووضوح.";

      const inputPayload = cleanPdfBase64
        ? [
            {
              type: "document" as const,
              mime_type: "application/pdf" as const,
              data: cleanPdfBase64,
            },
            {
              type: "text" as const,
              text: promptText,
            },
          ]
        : cleanImage
        ? [
            {
              type: "image" as const,
              mime_type: cleanImage.mimeType,
              data: cleanImage.data,
            },
            {
              type: "text" as const,
              text: promptText,
            },
          ]
        : promptText;

      const stream = await ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        input: inputPayload,
        system_instruction: buildSystemInstruction(language, recentHistory),
        generation_config: { thinking_level: "low" },
        stream: true,
        store: false,
      });

      let fullText = "";
      for await (const event of stream) {
        if (event.event_type === "step.delta" && event.delta?.type === "text" && event.delta.text) {
          fullText += event.delta.text;
          sendEvent({ type: "delta", text: event.delta.text });
        } else if (event.event_type === "error") {
          throw new Error(event.error?.message || "تعذر إكمال الرد.");
        }
      }

      sendEvent({ type: "done", fullText });
      res.end();
    } catch (err) {
      sendEvent({ type: "error", message: extractApiErrorMessage(err) });
      res.end();
    }
  });

  // Streaming Interactive Web App Builder endpoint (self-contained HTML5 + CSS + JS)
  function injectStWatermarkHtml(html: string): string {
    if (!html || /data-st-watermark\s*=/i.test(html)) return html;
    const badge = `<div data-st-watermark="1" aria-hidden="true" style="position:fixed;bottom:8px;right:10px;z-index:2147483647;pointer-events:none;user-select:none;font-family:Outfit,Cairo,sans-serif;font-size:10px;font-weight:700;letter-spacing:0.14em;line-height:1;color:rgba(255,243,196,0.52);text-shadow:0 1px 4px rgba(0,0,0,0.75);">ST</div>`;
    if (/<\/body>/i.test(html)) {
      return html.replace(/<\/body>/i, `${badge}\n</body>`);
    }
    if (/<\/html>/i.test(html)) {
      return html.replace(/<\/html>/i, `${badge}\n</html>`);
    }
    return `${html}\n${badge}`;
  }

  app.post("/api/build-app", requirePaidAccess, async (req, res) => {
    const { prompt, previousHtml = "", language = "ar" } = req.body ?? {};
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      res.status(400).json({ error: "يرجى كتابة وصف التطبيق الذي تريد إنشاءه." });
      return;
    }

    req.socket?.setNoDelay?.(true);
    res.socket?.setNoDelay?.(true);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write(": connected\n\n");

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const isEditing = typeof previousHtml === "string" && previousHtml.trim().length > 40;
      const cleanLang = sanitizeLangCode(language).toLowerCase();
      const isArabic = cleanLang === "ar" || cleanLang === "ar-eg";
      const isRtlLang = /^(ar|fa|ur|he|ps|ku|sd|ug|dv|yi)(?:-|$)/.test(cleanLang);
      const langDisplayName = resolveLanguageName(cleanLang);
      const systemInstruction = [
        "You are STiMAi App Architect, an expert senior frontend designer and engineer.",
        "WATERMARK RULE: NEVER add any designer name, creator credit, or studio text (such as 'مهند حسين حسن', 'المصمم', 'Mohannad Hussein', or 'STiM Ai Studio') anywhere in the generated app. Do not add a manual 'ST' watermark either — the platform appends the small corner 'ST' mark automatically.",
        "Your ONLY output must be a single, complete, self-contained, production-quality HTML5 document starting with <!DOCTYPE html> and ending with </html>.",
        "CRITICAL RULES:",
        "- NO markdown fences (no ```html or ```), NO explanations before or after the HTML.",
        "- All CSS must be inline inside a <style> tag and all JS must be inline inside a <script> tag.",
        "- ZERO external CDN links, fonts, images, or fetch requests — everything must work 100% offline inside a sandboxed iframe.",
        "- Make it responsive (looks stunning on both 375px phones and desktop screens), using modern CSS Grid/Flexbox, crisp typography, smooth subtle animations, and a polished high-contrast color palette that fits the user's idea (defaulting to luxury dark obsidian & gold accents when no theme is specified).",
        `- Default UI direction: ${
          isArabic
            ? 'dir="rtl" lang="ar" with clean natural Arabic labels and buttons'
            : `dir="${isRtlLang ? "rtl" : "ltr"}" lang="${cleanLang}" with all visible labels and buttons in ${langDisplayName}`
        }.`,
        "- Every single button, form, tab, calculator, game loop, timer, score counter, filter, and interactive control MUST be fully implemented and working — zero placeholder stubs.",
        "- NEVER use window.alert, window.confirm, or window.prompt; use sleek in-app modals or inline toast notifications instead.",
        "- Wrap any localStorage read/write calls in try { ... } catch {} so the app runs cleanly inside a strict sandbox without same-origin storage.",
        isEditing
          ? "EDIT MODE: Apply the user's requested changes carefully to the provided existing HTML document while preserving all working features that were not asked to be removed."
          : "CREATE MODE: Design and build the requested application completely from scratch with thoughtful layout, polish, and delightful interactivity.",
      ].join("\n");

      const userInput = isEditing
        ? `EXISTING APP HTML:\n${previousHtml.slice(0, 60000)}\n\nREQUESTED CHANGES:\n${prompt.trim()}`
        : `BUILD THIS APP:\n${prompt.trim()}`;

      const stream = await builderAi.interactions.create({
        model: "gemini-3.5-flash-lite",
        input: userInput,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: "minimal" },
        stream: true,
        store: false,
      });

      let rawHtml = "";
      let lastReportLen = 0;
      for await (const event of stream) {
        if (event.event_type === "step.delta" && event.delta?.type === "text" && event.delta.text) {
          rawHtml += event.delta.text;
          if (rawHtml.length - lastReportLen >= 180) {
            lastReportLen = rawHtml.length;
            sendEvent({ type: "progress", chars: rawHtml.length });
          }
        } else if (event.event_type === "error") {
          throw new Error(event.error?.message || "تعذر بناء التطبيق.");
        }
      }

      let clean = rawHtml.trim();
      clean = clean.replace(/^```(?:html|htm)?\s*/i, "").replace(/\s*```$/i, "").trim();
      const docIdx = clean.search(/<!doctype\s+html|<html/i);
      if (docIdx > 0) clean = clean.slice(docIdx);
      const endIdx = clean.toLowerCase().lastIndexOf("</html>");
      if (endIdx > 0) clean = clean.slice(0, endIdx + 7);
      if (!/^<!doctype\s+html/i.test(clean)) {
        clean = `<!DOCTYPE html>\n${clean}`;
      }

      const titleMatch = clean.match(/<title[^>]*>([^<]+)<\/title>/i);
      const title =
        (titleMatch?.[1] || "").trim().slice(0, 60) ||
        prompt.trim().slice(0, 42) ||
        "تطبيق جديد";

      clean = injectStWatermarkHtml(clean);
      sendEvent({ type: "done", html: clean, title });
      res.end();
    } catch (err) {
      sendEvent({ type: "error", message: extractApiErrorMessage(err) });
      res.end();
    }
  });

  // Published mini-apps storage (confined directory, strict hex IDs, sandboxed CSP)
  const PUBLISHED_DIR = path.resolve(__dirname, "data", "published_apps");
  const APPS_INDEX_FILE = path.resolve(PUBLISHED_DIR, "apps_index.json");
  fs.mkdirSync(PUBLISHED_DIR, { recursive: true });
  const MAX_PUBLISHED_BYTES = 500 * 1024;
  const MAX_PUBLISHED_FILES = 200;

  interface AppIndexEntry {
    id: string;
    deleteTokenHash: string;
    updatedAt: number;
  }

  function hashDeleteToken(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
  }

  function verifyDeleteToken(provided: unknown, expectedHash: unknown): boolean {
    if (typeof provided !== "string" || typeof expectedHash !== "string") return false;
    if (provided.length < 16 || !/^[a-f0-9]{64}$/.test(expectedHash)) return false;
    const actualHash = hashDeleteToken(provided);
    try {
      return crypto.timingSafeEqual(
        Buffer.from(actualHash, "hex"),
        Buffer.from(expectedHash, "hex")
      );
    } catch {
      return false;
    }
  }

  function readAppsIndex(): AppIndexEntry[] {
    try {
      if (!fs.existsSync(APPS_INDEX_FILE)) return [];
      const raw = JSON.parse(fs.readFileSync(APPS_INDEX_FILE, "utf8"));
      if (!Array.isArray(raw)) return [];
      return raw.filter(
        (e): e is AppIndexEntry =>
          typeof e?.id === "string" &&
          /^[a-f0-9]{16}$/.test(e.id) &&
          typeof e?.deleteTokenHash === "string" &&
          typeof e?.updatedAt === "number"
      );
    } catch {
      return [];
    }
  }

  function writeAppsIndex(entries: AppIndexEntry[]) {
    try {
      fs.writeFileSync(
        APPS_INDEX_FILE,
        JSON.stringify(entries.slice(0, MAX_PUBLISHED_FILES), null, 2),
        "utf8"
      );
    } catch {
      // Ignore write error
    }
  }

  function resolvePublishedOrigin(req: express.Request): string {
    const envUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
    if (/^https?:\/\//i.test(envUrl)) return envUrl;
    const rawProto = String(req.get("x-forwarded-proto") || req.protocol || "https")
      .split(",")[0]
      .trim()
      .toLowerCase();
    const proto = rawProto === "http" ? "http" : "https";
    const host = String(req.get("x-forwarded-host") || req.get("host") || `localhost:${PORT}`)
      .split(",")[0]
      .trim();
    return `${proto}://${host}`;
  }

  function pruneOldPublishedApps() {
    try {
      const entries = fs
        .readdirSync(PUBLISHED_DIR)
        .filter((f) => /^[a-f0-9]{16}\.html$/.test(f))
        .map((f) => {
          const full = path.join(PUBLISHED_DIR, f);
          return { full, mtime: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);
      for (const old of entries.slice(MAX_PUBLISHED_FILES)) {
        fs.unlinkSync(old.full);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  app.post("/api/publish-app", requirePaidAccess, (req, res) => {
    const { html, title } = req.body ?? {};
    if (typeof html !== "string" || html.trim().length < 20) {
      res.status(400).json({ error: "كود التطبيق غير صالح للنشر." });
      return;
    }
    const byteLen = Buffer.byteLength(html, "utf8");
    if (byteLen > MAX_PUBLISHED_BYTES) {
      res.status(413).json({ error: "حجم التطبيق كبير جداً للنشر المباشر." });
      return;
    }

    try {
      const id = crypto.randomBytes(8).toString("hex");
      const deleteToken = crypto.randomBytes(24).toString("hex");
      const targetPath = path.resolve(PUBLISHED_DIR, `${id}.html`);
      if (!targetPath.startsWith(PUBLISHED_DIR + path.sep)) {
        res.status(400).json({ error: "معرّف غير صالح." });
        return;
      }

      let safeHtml = html.trim();
      if (!/^<!doctype\s+html/i.test(safeHtml)) {
        safeHtml = `<!DOCTYPE html>\n${safeHtml}`;
      }

      fs.writeFileSync(targetPath, safeHtml, "utf8");
      pruneOldPublishedApps();

      const appIndex = readAppsIndex().filter((e) => e.id !== id);
      appIndex.unshift({
        id,
        deleteTokenHash: hashDeleteToken(deleteToken),
        updatedAt: Date.now(),
      });
      writeAppsIndex(appIndex);

      const safeTitle =
        typeof title === "string" && title.trim()
          ? title.trim().slice(0, 60)
          : "STiM Ai App";
      const shareUrl = `${resolvePublishedOrigin(req)}/p/${id}`;
      res.json({ id, shareUrl, title: safeTitle, deleteToken });
    } catch {
      res.status(500).json({ error: "تعذر نشر التطبيق حالياً." });
    }
  });

  app.post("/api/delete-published-app", (req, res) => {
    const { id, deleteToken } = req.body ?? {};
    const cleanId = String(id || "");
    if (!/^[a-f0-9]{16}$/.test(cleanId)) {
      res.status(400).json({ error: "معرّف غير صالح." });
      return;
    }
    const index = readAppsIndex();
    const entry = index.find((e) => e.id === cleanId);
    if (!entry || !verifyDeleteToken(deleteToken, entry.deleteTokenHash)) {
      res.status(403).json({ error: "غير مصرح بحذف هذا التطبيق." });
      return;
    }
    const targetPath = path.resolve(PUBLISHED_DIR, `${cleanId}.html`);
    if (targetPath.startsWith(PUBLISHED_DIR + path.sep) && fs.existsSync(targetPath)) {
      try {
        fs.unlinkSync(targetPath);
      } catch {
        // Ignore unlink error
      }
    }
    writeAppsIndex(index.filter((e) => e.id !== cleanId));
    res.json({ ok: true });
  });

  app.get("/p/:id", (req, res) => {
    const id = String(req.params.id || "");
    if (!/^[a-f0-9]{16}$/.test(id)) {
      res.status(404).type("text/plain; charset=utf-8").send("App not found.");
      return;
    }
    const targetPath = path.resolve(PUBLISHED_DIR, `${id}.html`);
    if (!targetPath.startsWith(PUBLISHED_DIR + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).type("text/plain; charset=utf-8").send("App not found.");
      return;
    }

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader(
      "Content-Security-Policy",
      "sandbox allow-scripts allow-forms; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:;"
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "private, max-age=600");
    res.sendFile(targetPath);
  });

  // Streaming Full SEO-Ready Website Builder & Google Publisher routes
  const PUBLISHED_SITES_DIR = path.resolve(__dirname, "data", "published_sites");
  const SITES_INDEX_FILE = path.resolve(PUBLISHED_SITES_DIR, "sites_index.json");
  fs.mkdirSync(PUBLISHED_SITES_DIR, { recursive: true });

  interface SiteIndexEntry {
    slug: string;
    title: string;
    updatedAt: number;
    deleteTokenHash?: string;
    publicSitemap?: boolean;
  }

  function readSitesIndex(): SiteIndexEntry[] {
    try {
      if (!fs.existsSync(SITES_INDEX_FILE)) return [];
      const raw = JSON.parse(fs.readFileSync(SITES_INDEX_FILE, "utf8"));
      if (!Array.isArray(raw)) return [];
      return raw
        .filter(
          (e): e is SiteIndexEntry =>
            typeof e?.slug === "string" &&
            /^[a-z0-9][a-z0-9-]{2,48}$/.test(e.slug) &&
            typeof e?.updatedAt === "number"
        )
        .slice(0, MAX_PUBLISHED_FILES);
    } catch {
      return [];
    }
  }

  function writeSitesIndex(entries: SiteIndexEntry[]) {
    try {
      fs.writeFileSync(
        SITES_INDEX_FILE,
        JSON.stringify(entries.slice(0, MAX_PUBLISHED_FILES), null, 2),
        "utf8"
      );
    } catch {
      // Ignore write error
    }
  }

  function escapeXml(val: string): string {
    return val
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function escapeHtmlAttr(val: string): string {
    return val
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  app.post("/api/build-website", requirePaidAccess, async (req, res) => {
    const {
      prompt,
      siteName = "",
      category = "",
      seoDescription = "",
      seoKeywords = "",
      previousHtml = "",
      language = "ar",
    } = req.body ?? {};
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      res.status(400).json({ error: "يرجى كتابة وصف الموقع الذي تريد إنشاءه." });
      return;
    }

    req.socket?.setNoDelay?.(true);
    res.socket?.setNoDelay?.(true);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write(": connected\n\n");

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const isEditing = typeof previousHtml === "string" && previousHtml.trim().length > 40;
      const cleanLang = sanitizeLangCode(language).toLowerCase();
      const isArabic = cleanLang === "ar" || cleanLang === "ar-eg";
      const isRtlLang = /^(ar|fa|ur|he|ps|ku|sd|ug|dv|yi)(?:-|$)/.test(cleanLang);
      const langDisplayName = resolveLanguageName(cleanLang);

      const safeSiteName = typeof siteName === "string" ? siteName.trim().slice(0, 80) : "";
      const safeCategory = typeof category === "string" ? category.trim().slice(0, 60) : "";
      const safeSeoDesc = typeof seoDescription === "string" ? seoDescription.trim().slice(0, 200) : "";
      const safeSeoKeywords = typeof seoKeywords === "string" ? seoKeywords.trim().slice(0, 200) : "";

      const systemInstruction = [
        "You are STiMAi Web Architect, an elite senior web designer and Google SEO specialist.",
        "WATERMARK RULE: NEVER add any designer name, creator credit, or studio text (such as 'مهند حسين حسن', 'المصمم', 'Mohannad Hussein', or 'STiM Ai Studio') anywhere in the generated website or footer. Do not add a manual 'ST' watermark either — the platform appends the small corner 'ST' mark automatically.",
        "Your ONLY output must be a single, complete, self-contained, production-ready HTML5 website document starting with <!DOCTYPE html> and ending with </html>.",
        "CRITICAL RULES:",
        "- NO markdown fences (no ```html or ```), NO explanations before or after the HTML.",
        "- All CSS must be inline inside a <style> tag and all JS must be inline inside a <script> tag.",
        "- ZERO external CDN links, fonts, images, or fetch requests (use rich CSS gradients, geometric SVG illustrations, and crisp unicode icons so the site loads instantly and works everywhere).",
        `- Default UI direction: ${
          isArabic
            ? 'dir="rtl" lang="ar" with polished natural Arabic copy'
            : `dir="${isRtlLang ? "rtl" : "ltr"}" lang="${cleanLang}" with all visible copy in ${langDisplayName}`
        }.`,
        "- FULL GOOGLE SEO HEAD TAGS (MANDATORY):",
        "  * Descriptive <title> (30-60 chars, branded, no placeholders)",
        "  * <meta name=\"description\" content=\"...\"> (120-160 chars compelling summary)",
        "  * <meta name=\"keywords\" content=\"...\">",
        "  * <meta name=\"robots\" content=\"index, follow\">",
        "  * OpenGraph tags (og:type=\"website\", og:title, og:description, og:site_name)",
        "  * Twitter Card tags (twitter:card=\"summary_large_image\", twitter:title, twitter:description)",
        "  * Valid Schema.org JSON-LD inside <script type=\"application/ld+json\"> with @type \"WebSite\" or appropriate business type.",
        "- MULTI-SECTION LUXURY WEBSITE STRUCTURE:",
        "  * Responsive sticky navigation bar with mobile toggle menu and smooth anchor scrolling",
        "  * Striking Hero section with clear headline, value proposition, and working CTA buttons",
        "  * Services / Features / Products grid with crisp SVG icons and hover effects",
        "  * About / Why Choose Us / Stats band",
        "  * Showcase / Testimonials / FAQ accordion (interactive JS)",
        "  * Working Contact section form (inline confirmation toast — NEVER alert/confirm/prompt)",
        "  * Polished multi-column Footer with back-to-top button",
        "- Wrap any localStorage usage in try { ... } catch {}.",
        isEditing
          ? "EDIT MODE: Apply the requested changes to the provided existing website HTML while preserving SEO tags and all working sections."
          : "CREATE MODE: Design and build the complete SEO-ready website from scratch.",
      ].join("\n");

      const metaHints = [
        safeSiteName ? `Site Name: ${safeSiteName}` : "",
        safeCategory ? `Category: ${safeCategory}` : "",
        safeSeoDesc ? `SEO Meta Description: ${safeSeoDesc}` : "",
        safeSeoKeywords ? `SEO Keywords: ${safeSeoKeywords}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const userInput = isEditing
        ? `EXISTING WEBSITE HTML:\n${previousHtml.slice(0, 60000)}\n\n${metaHints ? `${metaHints}\n\n` : ""}REQUESTED CHANGES:\n${prompt.trim()}`
        : `BUILD THIS WEBSITE:\n${prompt.trim()}${metaHints ? `\n\n${metaHints}` : ""}`;

      const stream = await builderAi.interactions.create({
        model: "gemini-3.5-flash-lite",
        input: userInput,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: "minimal" },
        stream: true,
        store: false,
      });

      let rawHtml = "";
      let lastReportLen = 0;
      for await (const event of stream) {
        if (event.event_type === "step.delta" && event.delta?.type === "text" && event.delta.text) {
          rawHtml += event.delta.text;
          if (rawHtml.length - lastReportLen >= 180) {
            lastReportLen = rawHtml.length;
            sendEvent({ type: "progress", chars: rawHtml.length });
          }
        } else if (event.event_type === "error") {
          throw new Error(event.error?.message || "تعذر بناء الموقع.");
        }
      }

      let clean = rawHtml.trim();
      clean = clean.replace(/^```(?:html|htm)?\s*/i, "").replace(/\s*```$/i, "").trim();
      const docIdx = clean.search(/<!doctype\s+html|<html/i);
      if (docIdx > 0) clean = clean.slice(docIdx);
      const endIdx = clean.toLowerCase().lastIndexOf("</html>");
      if (endIdx > 0) clean = clean.slice(0, endIdx + 7);
      if (!/^<!doctype\s+html/i.test(clean)) {
        clean = `<!DOCTYPE html>\n${clean}`;
      }

      const titleMatch = clean.match(/<title[^>]*>([^<]+)<\/title>/i);
      const descMatch = clean.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i);
      const title =
        safeSiteName ||
        (titleMatch?.[1] || "").trim().slice(0, 60) ||
        prompt.trim().slice(0, 42) ||
        "موقع ويب جديد";
      const description =
        safeSeoDesc || (descMatch?.[1] || "").trim().slice(0, 180);

      clean = injectStWatermarkHtml(clean);
      sendEvent({ type: "done", html: clean, title, description });
      res.end();
    } catch (err) {
      sendEvent({ type: "error", message: extractApiErrorMessage(err) });
      res.end();
    }
  });

  app.post("/api/publish-website", requirePaidAccess, (req, res) => {
    const {
      html,
      title,
      seoDescription = "",
      seoKeywords = "",
      customSlug = "",
      googleVerification = "",
    } = req.body ?? {};

    if (typeof html !== "string" || html.trim().length < 40) {
      res.status(400).json({ error: "كود الموقع غير صالح للنشر." });
      return;
    }
    if (Buffer.byteLength(html, "utf8") > MAX_PUBLISHED_BYTES) {
      res.status(413).json({ error: "حجم الموقع كبير جداً للنشر المباشر." });
      return;
    }

    try {
      const cleanedCustom = String(customSlug || "")
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32);
      const randSuffix = crypto.randomBytes(4).toString("hex");
      const slug = cleanedCustom.length >= 2 ? `${cleanedCustom}-${randSuffix}` : `site-${crypto.randomBytes(6).toString("hex")}`;

      if (!/^[a-z0-9][a-z0-9-]{2,48}$/.test(slug)) {
        res.status(400).json({ error: "اسم الرابط المختصر غير صالح." });
        return;
      }

      const targetPath = path.resolve(PUBLISHED_SITES_DIR, `${slug}.html`);
      if (!targetPath.startsWith(PUBLISHED_SITES_DIR + path.sep)) {
        res.status(400).json({ error: "معرّف غير صالح." });
        return;
      }

      const origin = resolvePublishedOrigin(req);
      const shareUrl = `${origin}/site/${slug}`;
      const sitemapUrl = `${origin}/sitemap/${slug}.xml`;
      const robotsUrl = `${origin}/robots.txt`;
      const deleteToken = crypto.randomBytes(24).toString("hex");
      const safeTitle =
        typeof title === "string" && title.trim()
          ? title.trim().slice(0, 60)
          : "STiM Ai Website";

      let safeHtml = html.trim();
      if (!/^<!doctype\s+html/i.test(safeHtml)) {
        safeHtml = `<!DOCTYPE html>\n${safeHtml}`;
      }

      // Inject canonical, og:url, robots index, and optional Google Search Console verification tag
      const extraMeta: string[] = [
        `<link rel="canonical" href="${escapeHtmlAttr(shareUrl)}">`,
        `<meta property="og:url" content="${escapeHtmlAttr(shareUrl)}">`,
        `<meta name="robots" content="index, follow">`,
      ];
      if (typeof seoDescription === "string" && seoDescription.trim() && !/name=["']description["']/i.test(safeHtml)) {
        extraMeta.push(`<meta name="description" content="${escapeHtmlAttr(seoDescription.trim().slice(0, 160))}">`);
      }
      if (typeof seoKeywords === "string" && seoKeywords.trim() && !/name=["']keywords["']/i.test(safeHtml)) {
        extraMeta.push(`<meta name="keywords" content="${escapeHtmlAttr(seoKeywords.trim().slice(0, 200))}">`);
      }
      const cleanVerify = String(googleVerification || "")
        .trim()
        .replace(/^.*content=["']([^"']+)["'].*$/i, "$1")
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 120);
      if (cleanVerify) {
        extraMeta.push(`<meta name="google-site-verification" content="${escapeHtmlAttr(cleanVerify)}">`);
      }

      if (/<\/head>/i.test(safeHtml)) {
        safeHtml = safeHtml.replace(/<\/head>/i, `  ${extraMeta.join("\n  ")}\n</head>`);
      }

      fs.writeFileSync(targetPath, safeHtml, "utf8");

      const now = Date.now();
      const index = readSitesIndex().filter((e) => e.slug !== slug);
      index.unshift({
        slug,
        title: safeTitle,
        updatedAt: now,
        deleteTokenHash: hashDeleteToken(deleteToken),
        publicSitemap: false,
      });
      for (const old of index.slice(MAX_PUBLISHED_FILES)) {
        const oldPath = path.resolve(PUBLISHED_SITES_DIR, `${old.slug}.html`);
        if (oldPath.startsWith(PUBLISHED_SITES_DIR + path.sep) && fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch {
            // Ignore unlink error
          }
        }
      }
      writeSitesIndex(index);

      res.json({ slug, shareUrl, sitemapUrl, robotsUrl, title: safeTitle, deleteToken });
    } catch {
      res.status(500).json({ error: "تعذر نشر الموقع حالياً." });
    }
  });

  app.post("/api/delete-published-website", (req, res) => {
    const { slug, deleteToken } = req.body ?? {};
    const cleanSlug = String(slug || "").toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{2,48}$/.test(cleanSlug)) {
      res.status(400).json({ error: "معرّف الموقع غير صالح." });
      return;
    }
    const index = readSitesIndex();
    const entry = index.find((e) => e.slug === cleanSlug);
    if (!entry || !verifyDeleteToken(deleteToken, entry.deleteTokenHash)) {
      res.status(403).json({ error: "غير مصرح بحذف هذا الموقع." });
      return;
    }
    const targetPath = path.resolve(PUBLISHED_SITES_DIR, `${cleanSlug}.html`);
    if (targetPath.startsWith(PUBLISHED_SITES_DIR + path.sep) && fs.existsSync(targetPath)) {
      try {
        fs.unlinkSync(targetPath);
      } catch {
        // Ignore unlink error
      }
    }
    writeSitesIndex(index.filter((e) => e.slug !== cleanSlug));
    res.json({ ok: true });
  });

  app.get("/site/:slug", (req, res) => {
    const slug = String(req.params.slug || "").toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{2,48}$/.test(slug)) {
      res.status(404).type("text/plain; charset=utf-8").send("Website not found.");
      return;
    }
    const targetPath = path.resolve(PUBLISHED_SITES_DIR, `${slug}.html`);
    if (!targetPath.startsWith(PUBLISHED_SITES_DIR + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).type("text/plain; charset=utf-8").send("Website not found.");
      return;
    }

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader(
      "Content-Security-Policy",
      "sandbox allow-scripts allow-forms; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob: https:; media-src data: blob: https:;"
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Robots-Tag", "index, follow");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.sendFile(targetPath);
  });

  // Isolated per-website sitemap so Google can index a user's own site without exposing anyone else's sites
  app.get("/sitemap/:slug.xml", (req, res) => {
    const slug = String(req.params.slug || "").toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{2,48}$/.test(slug)) {
      res.status(404).type("text/plain; charset=utf-8").send("Sitemap not found.");
      return;
    }
    const entry = readSitesIndex().find((e) => e.slug === slug);
    const targetPath = path.resolve(PUBLISHED_SITES_DIR, `${slug}.html`);
    if (!entry || !targetPath.startsWith(PUBLISHED_SITES_DIR + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).type("text/plain; charset=utf-8").send("Sitemap not found.");
      return;
    }
    const origin = resolvePublishedOrigin(req);
    const lastmod = new Date(entry.updatedAt).toISOString().split("T")[0];
    const loc = escapeXml(`${origin}/site/${entry.slug}`);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>\n</urlset>\n`;
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "private, max-age=600");
    res.send(xml);
  });

  // Global sitemap strictly excludes private user sites so nobody can enumerate others' creations
  app.get("/sitemap.xml", (req, res) => {
    const origin = resolvePublishedOrigin(req);
    const entries = readSitesIndex().filter((e) => e.publicSitemap === true);
    const urls = entries
      .map((entry) => {
        const lastmod = new Date(entry.updatedAt).toISOString().split("T")[0];
        const loc = escapeXml(`${origin}/site/${entry.slug}`);
        return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`;
      })
      .join("\n");

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=600");
    res.send(xml);
  });

  app.get("/robots.txt", (_req, res) => {
    const txt = `User-agent: *\nAllow: /site/\nDisallow: /p/\nDisallow: /api/\n`;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(txt);
  });

  // Removed Image & Video generation studios (replaced with PDF analysis for subscribers; sending photos in chat remains free)
  app.post("/api/generate-image", (_req, res) => {
    res.status(410).json({ error: "تم إزالة ميزة إنشاء الصور والفيديوهات — يمكنك إرسال صور في الدردشة مجاناً أو ملفات PDF للمشتركين." });
  });

  app.post("/api/media-plan", (_req, res) => {
    res.status(410).json({ error: "تم إزالة ميزة إنشاء الصور والفيديوهات — يمكنك إرسال صور في الدردشة مجاناً أو ملفات PDF للمشتركين." });
  });

  // Streaming Pro 5K Game Studio endpoint (self-contained high-DPI HTML5 Canvas / WebGL game)
  app.post("/api/build-game", requirePaidAccess, async (req, res) => {
    const { prompt, genre = "custom", previousHtml = "", language = "ar" } = req.body ?? {};
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      res.status(400).json({ error: "يرجى كتابة وصف اللعبة التي تريد تصميمها." });
      return;
    }

    req.socket?.setNoDelay?.(true);
    res.socket?.setNoDelay?.(true);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write(": connected\n\n");

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const genreDirective =
        genre === "shooter"
          ? "GENRE: High-Impact Tactical Shooter (مسدسات وقتال). Build articulated multi-limb soldiers/characters (head, torso, arms holding guns, legs running/crouching), smooth aiming reticle, recoil, muzzle flash, bullet tracers, brass shell casings, destructible cover, smart flanking enemy AI, ammo/reload, waves/rounds, medkits, camera shake, hitstop, and crisp gunshot/reload Web Audio SFX."
          : genre === "football"
          ? "GENRE: Pro Stadium Football / Soccer (كرة قدم احترافية). Build a lush night-lit stadium pitch with shadows, articulated animated players (running legs, kicking swing, jerseys, goalkeeper dives), realistic ball spin/friction/rebound physics, pass/shoot power charge, smart teammate & opponent AI, goals with waving nets, referee whistle, scoreboard, match timer, crowd roar SFX, and celebration confetti."
          : genre === "wrestling"
          ? "GENRE: Pro Arena Wrestling / Fighting (مصارعة وقتال). Build a dramatic spotlight wrestling ring with elastic ropes, articulated heavyweight wrestlers with stances, walking, punches, kicks, blocks, grapples, body slams, flying elbow specials, combo counter, HP & stamina bars, hitstop, impact sparks, screen shake, crowd cheers, and dramatic KO/round system."
          : genre === "racing"
          ? "GENRE: High-Speed Neon/Desert Racing (سباق سيارات احترافي). Build a crisp high-speed road/track with perspective or dynamic camera, sleek cars with headlights/brake lights/exhaust nitro flames, drifting tire marks & smoke, smart AI rival cars, boosts, lap counter, speedometer HUD, engine pitch Web Audio SFX, and finish podium."
          : "GENRE: Custom AAA-feeling arcade/action game matched faithfully to the user's description with articulated animated characters, rich world details, smart AI, and juicy game feel.";

      const gameSystem = [
        "You are STiMAi 5K Pro Game Engine Architect.",
        "Output ONLY ONE complete, self-contained, immediately playable HTML5 document (starting with <!DOCTYPE html> and ending with </html>). NO markdown fences, NO explanations before or after.",
        "WATERMARK RULE: NEVER add any designer name, creator credit, or studio text (such as 'مهند حسين حسن', 'المصمم', 'Mohannad Hussein', or 'STiM Ai Studio') anywhere in the game UI or canvas. Do not add a manual 'ST' watermark either — the platform appends the small corner 'ST' mark automatically.",
        "QUALITY & VISUAL STANDARDS ('5K PRO' polish):",
        "- Render on a full-viewport <canvas> scaled sharply by Math.min(window.devicePixelRatio || 1, 2.5) so graphics look razor-sharp on every phone, tablet, and 4K/5K desktop monitor.",
        "- Use rich layered procedural rendering: atmospheric sky/stadium/arena lighting gradients, volumetric spotlights, dynamic ground shadows, articulated multi-joint characters with smooth keyframe/sinusoidal animation (breathing, running, aiming, kicking, punching, recoiling, falling), particle explosions/sparks/smoke/confetti, floating damage/goal popups, brief hitstop & smooth camera shake.",
        "- NEVER use external image URLs, broken fonts, CDN scripts, alerts, or external audio files. Draw everything procedurally on Canvas and synthesize punchy sound effects (shots, hits, kicks, whistle, crowd, engine, UI clicks, victory fanfare) cleanly with Web Audio API unlocked on first user tap.",
        "- Responsive dual controls: BOTH smooth keyboard/mouse controls (WASD/Arrows + Space/Click/Shift) AND large sleek on-screen touch controls (virtual joystick / directional buttons + big action/fire/shoot/special buttons) so mobile players can play effortlessly!",
        "- Polished HUD & Game Flow: sleek dark-gold/arena-themed Title overlay with START button, clear Arabic/matching-language HUD (Score, HP/Stamina, Timer/Wave/Ammo, Mute toggle, Pause/Restart), Game Over / Victory summary with Play Again button.",
        "- Rock-solid 60 FPS delta-time game loop (`dt = Math.min(0.05, (now - last) / 1000)`), zero crashes, zero undefined vars, zero clipping off-screen.",
        genreDirective,
        language.startsWith("ar")
          ? "Put all visible UI titles, buttons, and HUD labels in crisp Arabic."
          : `Put all visible UI titles, buttons, and HUD labels in ${language}.`,
        previousHtml
          ? "ITERATIVE UPGRADE MODE: Keep the existing game's working core and apply the user's requested upgrades cleanly while improving polish and keeping it 100% playable."
          : "",
      ]
        .filter(Boolean)
        .join("\n");

      const userInput = previousHtml
        ? `Current game HTML:\n${String(previousHtml).slice(0, 60000)}\n\nUpgrade/change requested:\n${prompt.trim()}`
        : `Build this pro 5K-quality playable game now:\n${prompt.trim()}`;

      const stream = await ai.interactions.create({
        model: "gemini-helium",
        input: userInput,
        system_instruction: gameSystem,
        generation_config: { thinking_level: "low" },
        stream: true,
        store: false,
      });

      let fullHtml = "";
      for await (const event of stream) {
        if (event.event_type === "step.delta" && event.delta?.type === "text" && event.delta.text) {
          fullHtml += event.delta.text;
          sendEvent({ type: "delta", text: event.delta.text });
        } else if (event.event_type === "error") {
          throw new Error(event.error?.message || "تعذر إنشاء اللعبة.");
        }
      }

      // Clean accidental markdown fences if any
      let cleaned = fullHtml.trim();
      cleaned = cleaned.replace(/^```(?:html)?\s*/i, "").replace(/\s*```$/i, "").trim();
      const docIdx = cleaned.search(/<!doctype\s+html|<html/i);
      if (docIdx > 0) cleaned = cleaned.slice(docIdx);
      const endIdx = cleaned.toLowerCase().lastIndexOf("</html>");
      if (endIdx > 0) cleaned = cleaned.slice(0, endIdx + 7);

      const titleMatch = cleaned.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const extractedTitle = titleMatch ? titleMatch[1].trim().slice(0, 60) : prompt.trim().slice(0, 48);

      cleaned = injectStWatermarkHtml(cleaned);
      sendEvent({ type: "done", html: cleaned, title: extractedTitle });
      res.end();
    } catch (err) {
      sendEvent({ type: "error", message: extractApiErrorMessage(err) });
      res.end();
    }
  });

  // Streaming Homework, Exam Solver & Study Tutor endpoint (supports text + optional photo)
  app.post("/api/homework-solve", requirePaidAccess, async (req, res) => {
    const {
      question = "",
      subject = "general",
      mode = "solve",
      language = "ar",
      media,
      history = [],
    } = req.body ?? {};
    if ((!question || typeof question !== "string" || !question.trim()) && !media?.data) {
      res.status(400).json({ error: "يرجى كتابة السؤال أو رفع صورة الواجب/الامتحان." });
      return;
    }

    req.socket?.setNoDelay?.(true);
    res.socket?.setNoDelay?.(true);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write(": connected\n\n");

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const modeInstruction =
        mode === "exam"
          ? "Solve EVERY single question present in the exam text or uploaded photo, numbered clearly (س١، س٢، س٣...). Show the method/steps AND highlight the exact final answer clearly for each question."
          : mode === "study"
          ? "Act as a brilliant, encouraging tutor. Explain the topic from scratch in easy crystal-clear steps, give 2 worked examples, list key rules/formulas to memorize, and add 2 quick memory tricks."
          : "Solve the homework question accurately step-by-step, verify all math/logic, explain WHY each step works, and clearly highlight the Final Answer at the end.";

      const recentHistory = Array.isArray(history)
        ? history
            .slice(-8)
            .map((h: { role?: string; text?: string }) =>
              `${h?.role === "user" ? "Student" : "Tutor"}: ${String(h?.text ?? "").slice(0, 600)}`
            )
            .join("\n")
        : "";

      const homeworkSystem = [
        "You are STiMAi Genius Homework & Exam Tutor (المعلم العبقري للواجب والمذاكرة وحل الامتحانات).",
        "MANDATORY IDENTITY: If asked who made you, say: 'اللي صممني وعملني هو مهند حسين حسن'.",
        `Subject area: ${subject}.`,
        modeInstruction,
        language.startsWith("ar")
          ? "Write clearly in easy friendly Arabic (Egyptian-friendly explanations with accurate standard academic terms/formulas)."
          : `Write clearly in ${language}.`,
        "Use clean headings, bullet points, and numbered steps so the student can read and memorize easily.",
        recentHistory ? `CONVERSATION SO FAR:\n${recentHistory}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const promptText =
        typeof question === "string" && question.trim()
          ? question.trim()
          : "حل كل الأسئلة الموجودة في الصورة بالتفصيل وبالخطوات الواضحة مع الإجابة النهائية لكل سؤال.";

      const inputPayload = media?.data
        ? [
            {
              type: "image" as const,
              mime_type: String(media.mimeType || "image/jpeg"),
              data: String(media.data),
            },
            { type: "text" as const, text: promptText },
          ]
        : promptText;

      const stream = await ai.interactions.create({
        model: "gemini-helium",
        input: inputPayload,
        system_instruction: homeworkSystem,
        generation_config: { thinking_level: "low" },
        stream: true,
        store: false,
      });

      let fullText = "";
      for await (const event of stream) {
        if (event.event_type === "step.delta" && event.delta?.type === "text" && event.delta.text) {
          fullText += event.delta.text;
          sendEvent({ type: "delta", text: event.delta.text });
        } else if (event.event_type === "error") {
          throw new Error(event.error?.message || "تعذر حل السؤال.");
        }
      }

      sendEvent({ type: "done", fullText });
      res.end();
    } catch (err) {
      sendEvent({ type: "error", message: extractApiErrorMessage(err) });
      res.end();
    }
  });

  // Interactive Quiz Generator endpoint
  app.post("/api/homework-quiz", requirePaidAccess, async (req, res) => {
    const { topic = "", subject = "general", language = "ar", media } = req.body ?? {};
    if ((!topic || typeof topic !== "string" || !topic.trim()) && !media?.data) {
      res.status(400).json({ error: "يرجى كتابة الدرس أو الموضوع أو رفع صورة." });
      return;
    }

    try {
      const promptText = `Create 5 smart, accurate multiple-choice quiz questions (4 options each) for subject "${subject}" about: ${
        String(topic || "").trim() || "the attached lesson/worksheet image"
      }. ${language.startsWith("ar") ? "Write everything in clear Arabic." : `Write everything in ${language}.`}`;

      const inputPayload = media?.data
        ? [
            {
              type: "image" as const,
              mime_type: String(media.mimeType || "image/jpeg"),
              data: String(media.data),
            },
            { type: "text" as const, text: promptText },
          ]
        : promptText;

      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: inputPayload,
        system_instruction:
          "You are an expert exam & quiz creator. Output accurate, unambiguous questions with exactly 4 options and a helpful short explanation for the correct answer.",
        generation_config: { thinking_level: "low" },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              title: { type: "string" },
              questions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    question: { type: "string" },
                    options: { type: "array", items: { type: "string" } },
                    correctIndex: { type: "integer" },
                    explanation: { type: "string" },
                  },
                  required: ["question", "options", "correctIndex", "explanation"],
                },
              },
            },
            required: ["title", "questions"],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{"title":"","questions":[]}');
      res.json(parsed);
    } catch (err) {
      res.status(500).json({ error: extractApiErrorMessage(err) });
    }
  });

  // AI Song Studio removed per user request
  app.all(["/api/compose-song", "/api/song-vocals"], (_req, res) => {
    res.status(410).json({ error: "تم إزالة ميزة الأغاني من التطبيق." });
  });

  // Consent-Gated WhatsApp & Facebook Auto-Reply System
  // Isolated per device owner hash so one user can NEVER read or modify another user's account state.
  interface SocialUpdateItem {
    id: string;
    text: string;
    createdAt: number;
  }

  interface SocialReplyConfig {
    ownerHash: string;
    consentAccepted: boolean;
    consentAt: number | null;
    whatsappEnabled: boolean;
    whatsappNumber: string;
    facebookEnabled: boolean;
    instagramEnabled: boolean;
    twitterEnabled: boolean;
    replyTone: "friendly" | "professional" | "sales" | "brief";
    businessName: string;
    businessField: string;
    customInstructions: string;
    awayMessage: string;
    updates: SocialUpdateItem[];
    updatedAt: number;
  }

  type SocialMatchedSource = "updates" | "business" | "instructions" | "away" | "general";

  const DATA_DIR = path.resolve(__dirname, "data");
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const socialConfigStore = new Map<string, SocialReplyConfig>();
  const SOCIAL_CONFIG_FILE = path.join(DATA_DIR, "social-configs.json");

  const normalizeSocialUpdates = (raw: unknown): SocialUpdateItem[] => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: SocialUpdateItem[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const text = String(obj.text || "").trim().slice(0, 300);
      if (!text) continue;
      const rawId = String(obj.id || "").trim().slice(0, 48);
      const id =
        rawId && !seen.has(rawId)
          ? rawId
          : `upd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      seen.add(id);
      const createdAt =
        typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt)
          ? obj.createdAt
          : Date.now();
      out.push({ id, text, createdAt });
      if (out.length >= 30) break;
    }
    return out;
  };

  const normalizeSocialConfig = (
    ownerHash: string,
    raw: Partial<SocialReplyConfig> | null | undefined
  ): SocialReplyConfig => ({
    ownerHash,
    consentAccepted: Boolean(raw?.consentAccepted),
    consentAt:
      raw?.consentAccepted && typeof raw?.consentAt === "number" ? raw.consentAt : null,
    whatsappEnabled: Boolean(raw?.whatsappEnabled),
    whatsappNumber: String(raw?.whatsappNumber || "").replace(/[^\d+]/g, "").slice(0, 20),
    facebookEnabled: Boolean(raw?.facebookEnabled),
    instagramEnabled: Boolean(raw?.instagramEnabled),
    twitterEnabled: Boolean(raw?.twitterEnabled),
    replyTone:
      raw?.replyTone === "professional" ||
      raw?.replyTone === "sales" ||
      raw?.replyTone === "brief"
        ? raw.replyTone
        : "friendly",
    businessName: String(raw?.businessName || "").slice(0, 80),
    businessField: String(raw?.businessField || "").slice(0, 400),
    customInstructions: String(raw?.customInstructions || "").slice(0, 800),
    awayMessage: String(raw?.awayMessage || "").slice(0, 300),
    updates: normalizeSocialUpdates(raw?.updates),
    updatedAt: typeof raw?.updatedAt === "number" ? raw.updatedAt : Date.now(),
  });

  const loadSocialConfigs = () => {
    try {
      if (fs.existsSync(SOCIAL_CONFIG_FILE)) {
        const raw = JSON.parse(fs.readFileSync(SOCIAL_CONFIG_FILE, "utf-8"));
        if (raw && typeof raw === "object") {
          for (const [k, v] of Object.entries(raw)) {
            if (v && typeof v === "object") {
              socialConfigStore.set(
                k,
                normalizeSocialConfig(k, v as Partial<SocialReplyConfig>)
              );
            }
          }
        }
      }
    } catch {
      // Ignore corrupt config file
    }
  };
  const persistSocialConfigs = () => {
    try {
      const obj: Record<string, SocialReplyConfig> = {};
      for (const [k, v] of socialConfigStore) {
        obj[k] = v;
      }
      fs.writeFileSync(SOCIAL_CONFIG_FILE, JSON.stringify(obj, null, 2), "utf-8");
    } catch {
      // Ignore persist error
    }
  };
  loadSocialConfigs();

  const hashOwnerToken = (raw: unknown): string => {
    const clean = typeof raw === "string" ? raw.trim() : "";
    if (!clean || clean.length < 8) return "";
    return crypto.createHash("sha256").update(clean).digest("hex").slice(0, 24);
  };

  const getDefaultSocialConfig = (ownerHash: string): SocialReplyConfig => ({
    ownerHash,
    consentAccepted: false,
    consentAt: null,
    whatsappEnabled: false,
    whatsappNumber: "",
    facebookEnabled: false,
    instagramEnabled: false,
    twitterEnabled: false,
    replyTone: "friendly",
    businessName: "",
    businessField: "",
    customInstructions: "",
    awayMessage: "",
    updates: [],
    updatedAt: Date.now(),
  });

  const serializePublicSocialConfig = (cfg: SocialReplyConfig) => ({
    consentAccepted: cfg.consentAccepted,
    consentAt: cfg.consentAt,
    whatsappEnabled: cfg.whatsappEnabled,
    whatsappNumber: cfg.whatsappNumber,
    facebookEnabled: cfg.facebookEnabled,
    instagramEnabled: cfg.instagramEnabled,
    twitterEnabled: cfg.twitterEnabled,
    replyTone: cfg.replyTone,
    businessName: cfg.businessName,
    businessField: cfg.businessField,
    customInstructions: cfg.customInstructions,
    awayMessage: cfg.awayMessage,
    updates: cfg.updates,
    updatedAt: cfg.updatedAt,
  });

  type SocialPlatformId = "whatsapp" | "facebook" | "instagram" | "twitter";

  const formatPlatformLabel = (p: SocialPlatformId): string => {
    switch (p) {
      case "facebook":
        return "Facebook Messenger";
      case "instagram":
        return "Instagram DM";
      case "twitter":
        return "Twitter / X DM";
      default:
        return "WhatsApp";
    }
  };

  const generateSocialReplyText = async (
    incomingMessage: string,
    cfg: SocialReplyConfig,
    platform: SocialPlatformId,
    language = "ar"
  ): Promise<{ reply: string; matchedSource: SocialMatchedSource }> => {
    const toneGuide =
      cfg.replyTone === "professional"
        ? "Professional, polite, respectful, and crisp."
        : cfg.replyTone === "sales"
        ? "Helpful, persuasive, friendly customer-service style."
        : cfg.replyTone === "brief"
        ? "Super brief (1 short helpful sentence)."
        : "Warm, natural, friendly everyday tone.";

    const sortedUpdates = [...cfg.updates]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 15);
    const updatesBlock =
      sortedUpdates.length > 0
        ? sortedUpdates
            .map((u, idx) => `${idx + 1}. ${u.text}`)
            .join("\n")
        : "NONE";

    const sys = [
      `You are an accurate customer-service AI assistant replying on behalf of the account owner (${
        cfg.businessName || "the owner"
      }) on ${formatPlatformLabel(platform)}.`,
      `Tone: ${toneGuide}`,
      "PROCESS BEFORE ANSWERING (read-first high-accuracy pipeline):",
      "1. Carefully READ and analyze the customer's exact question, request, or complaint.",
      "2. Cross-check the owner's verified sources IN THIS PRIORITY ORDER:",
      `   (a) LATEST UPDATES / ANNOUNCEMENTS (highest priority — always share relevant news/discounts/changes first):\n${updatesBlock}`,
      `   (b) OWNER'S BUSINESS / WORK FIELD:\n${cfg.businessField || "Not specified"}`,
      `   (c) OWNER RULES / CUSTOM INSTRUCTIONS:\n${cfg.customInstructions || "None"}`,
      `   (d) AWAY / GREETING NOTE:\n${cfg.awayMessage || "None"}`,
      "3. Compose a clear, accurate, polite, customer-service-grade reply based strictly on the best matching source.",
      "4. If the question asks for a specific price/stock/policy NOT present in the sources above, honestly say you will confirm with the team and ask for their preferred contact detail — NEVER hallucinate or invent prices/dates/policies.",
      "NEVER promise passwords, payments, private personal data, or legal/medical guarantees.",
      language.startsWith("ar")
        ? "Write the reply in natural polite Arabic matching the sender's dialect (Egyptian if casual Arabic)."
        : `Write the reply in the sender's language (default ${language}).`,
      'Return ONLY valid raw JSON (no markdown fences) in this exact shape: {"matchedSource":"updates"|"business"|"instructions"|"away"|"general","reply":"<final message text>"}',
    ].join("\n\n");

    const interaction = await ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      input: `Incoming message from customer/friend on ${formatPlatformLabel(platform)}:\n"${incomingMessage.slice(0, 1200)}"`,
      system_instruction: sys,
      generation_config: { thinking_level: "low" },
      store: false,
    });

    const rawText = (interaction.output_text || "").trim();
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    try {
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start >= 0 && end > start) {
        const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
          reply?: unknown;
          matchedSource?: unknown;
        };
        const src = String(parsed.matchedSource || "general");
        const matchedSource: SocialMatchedSource =
          src === "updates" ||
          src === "business" ||
          src === "instructions" ||
          src === "away"
            ? src
            : "general";
        const reply = String(parsed.reply || "").trim();
        if (reply) {
          return { reply, matchedSource };
        }
      }
    } catch {
      // Fallback to raw text below
    }

    return {
      reply: rawText.replace(/^["']|["']$/g, "").trim(),
      matchedSource: sortedUpdates.length > 0 ? "updates" : "general",
    };
  };

  // Customer-facing Meta WhatsApp/Social auto-reply routes removed because Meta access token is expired (error 190).
  app.all(
    [
      "/api/social-status",
      "/api/social-config",
      "/api/social-updates",
      "/api/social-updates/delete",
      "/api/social-disconnect",
      "/api/social-preview-reply",
    ],
    (_req, res) => {
      res.status(410).json({ error: "تم إزالة ميزة الربط التلقائي لواتساب وفيسبوك لعدم صلاحية تصريح Meta حالياً." });
    }
  );

  // --------------------------------------------------------------------------
  // Etisalat Cash (e& money) Payment & Subscription Hub (Server-Verified, All Governorates)
  // --------------------------------------------------------------------------
  type ServicePlanId =
    | "characters"
    | "app_builder"
    | "website_builder"
    | "game_builder"
    | "social_auto_reply"
    | "songs"
    | "pdf_chat"
    | "images"
    | "vip_all";

  interface PaymentPlanDef {
    id: ServicePlanId;
    titleAr: string;
    titleEn: string;
    descAr: string;
    descEn: string;
    priceEgp: number;
    durationDays: number;
    unlocks: Exclude<ServicePlanId, "vip_all">[];
  }

  type DurationOptionId = "month_1";

  interface DurationOptionDef {
    id: DurationOptionId;
    labelAr: string;
    labelEn: string;
    days: number;
    multiplier: number;
  }

  const DURATION_OPTIONS: DurationOptionDef[] = [
    { id: "month_1", labelAr: "شهر واحد", labelEn: "1 Month", days: 30, multiplier: 1 },
  ];

  const DURATION_MAP = new Map<DurationOptionId, DurationOptionDef>(
    DURATION_OPTIONS.map((d) => [d.id, d])
  );

  interface PaymentRequestRecord {
    id: string;
    shortCode?: string;
    ownerHash: string;
    accountId?: string;
    buyerName?: string;
    buyerPhone?: string;
    planId: ServicePlanId;
    durationId: DurationOptionId;
    durationDays: number;
    amountEgp: number;
    senderPhone: string;
    transactionRef: string;
    receiptFile?: string;
    receiptMime?: string;
    whatsappSent?: boolean;
    whatsappSentAt?: number;
    whatsappError?: string;
    emailSent?: boolean;
    emailSentAt?: number;
    emailError?: string;
    gmailSent?: boolean;
    gmailSentAt?: number;
    note: string;
    status: "pending" | "approved" | "rejected" | "cancelled";
    adminNote?: string;
    createdAt: number;
    updatedAt: number;
  }

  interface OwnerPaymentState {
    ownerHash: string;
    activeUntil: Partial<Record<Exclude<ServicePlanId, "vip_all">, number>>;
    requests: PaymentRequestRecord[];
  }

  interface AccountRecord {
    id: string;
    name: string;
    phone: string;
    passwordSalt: string;
    passwordHash: string;
    recoveryPinSalt?: string;
    recoveryPinHash?: string;
    ownerFreeVip?: boolean;
    createdAt: number;
    updatedAt: number;
  }

  interface SessionRecord {
    tokenHash: string;
    accountId: string;
    createdAt: number;
    expiresAt: number;
  }

  interface RecoveryOtpRecord {
    phone: string;
    salt: string;
    codeHash: string;
    expiresAt: number;
    attempts: number;
    createdAt: number;
  }

  const RECEIPTS_DIR = path.resolve(DATA_DIR, "receipts");
  fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
  const ACCOUNTS_FILE = path.join(DATA_DIR, "accounts.json");
  const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
  const SESSION_COOKIE_NAME = "stimai_session";
  const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
  const ACTION_LINK_SECRET =
    (process.env.PAYMENT_ACTION_SECRET || "").trim() ||
    crypto.randomBytes(32).toString("hex");

  const escapeHtmlServer = (val: string): string =>
    String(val || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const hashScrypt = (secret: string, salt?: string): { salt: string; hash: string } => {
    const useSalt = salt || crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(secret, useSalt, 64).toString("hex");
    return { salt: useSalt, hash: derived };
  };

  const verifyScrypt = (secret: string, salt: string, expectedHash: string): boolean => {
    if (!secret || !salt || !expectedHash) return false;
    try {
      const actual = crypto.scryptSync(secret, salt, 64);
      const expected = Buffer.from(expectedHash, "hex");
      if (actual.length !== expected.length) return false;
      return crypto.timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  };

  const hashSessionToken = (rawToken: string): string =>
    crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");

  const parseCookies = (cookieHeader?: string): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
    return out;
  };

  const setSessionCookie = (res: express.Response, token: string) => {
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
    );
  };

  const clearSessionCookie = (res: express.Response) => {
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`
    );
  };

  // In-memory rate limiter for auth & recovery routes
  const authRateMap = new Map<string, { count: number; resetAt: number }>();
  const checkAuthRateLimit = (key: string, max = 12, windowMs = 10 * 60 * 1000): boolean => {
    const now = Date.now();
    const cur = authRateMap.get(key);
    if (!cur || cur.resetAt <= now) {
      authRateMap.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (cur.count >= max) return false;
    cur.count += 1;
    return true;
  };

  const PAYMENT_PLANS: PaymentPlanDef[] = [
    {
      id: "vip_all",
      titleAr: "الباقة الكاملة VIP (شهر واحد)",
      titleEn: "Complete VIP Bundle (1 Month)",
      descAr: "جميع المميزات المدفوعة: ملفات PDF + الشخصيات + التطبيقات + المواقع + الألعاب + الواجب والمذاكرة (شهر واحد ثم يقفل تلقائياً) — الدردشة الكتابية والدائرة الصوتية مجاناً",
      descEn: "All paid features: PDF + Characters + Apps + Websites + Games + Homework (1 month, auto-locks on expiry) — text chat & voice circle stay free",
      priceEgp: 40,
      durationDays: 30,
      unlocks: [
        "characters",
        "app_builder",
        "website_builder",
        "game_builder",
        "pdf_chat",
      ],
    },
  ];

  const PLAN_MAP = new Map<ServicePlanId, PaymentPlanDef>(
    PAYMENT_PLANS.map((p) => [p.id, p])
  );
  const PAYMENTS_FILE = path.join(DATA_DIR, "payments.json");
  const paymentsStore = new Map<string, OwnerPaymentState>();
  const accountsById = new Map<string, AccountRecord>();
  const accountIdByPhone = new Map<string, string>();
  const sessionsStore = new Map<string, SessionRecord>();
  const recoveryOtpStore = new Map<string, RecoveryOtpRecord>();

  const loadAccounts = () => {
    try {
      if (fs.existsSync(ACCOUNTS_FILE)) {
        const raw = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
        if (raw && typeof raw === "object") {
          for (const v of Object.values(raw)) {
            if (v && typeof v === "object") {
              const acc = v as AccountRecord;
              if (acc.id && acc.phone && acc.passwordHash && acc.passwordSalt) {
                accountsById.set(acc.id, acc);
                accountIdByPhone.set(normalizeEgyptPhoneForMap(acc.phone), acc.id);
              }
            }
          }
        }
      }
    } catch {
      // Ignore corrupt accounts file
    }
  };
  const persistAccounts = () => {
    try {
      const obj: Record<string, AccountRecord> = {};
      for (const [id, acc] of accountsById) obj[id] = acc;
      fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(obj, null, 2), "utf-8");
    } catch {
      // Ignore persist error
    }
  };

  const loadSessions = () => {
    try {
      if (fs.existsSync(SESSIONS_FILE)) {
        const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, "utf-8"));
        const now = Date.now();
        if (raw && typeof raw === "object") {
          for (const [k, v] of Object.entries(raw)) {
            const s = v as SessionRecord;
            if (s?.accountId && typeof s.expiresAt === "number" && s.expiresAt > now) {
              sessionsStore.set(k, s);
            }
          }
        }
      }
    } catch {
      // Ignore corrupt sessions file
    }
  };
  const persistSessions = () => {
    try {
      const now = Date.now();
      const obj: Record<string, SessionRecord> = {};
      for (const [k, s] of sessionsStore) {
        if (s.expiresAt > now) obj[k] = s;
      }
      fs.writeFileSync(SESSIONS_FILE, JSON.stringify(obj, null, 2), "utf-8");
    } catch {
      // Ignore persist error
    }
  };

  const loadPayments = () => {
    try {
      if (fs.existsSync(PAYMENTS_FILE)) {
        const raw = JSON.parse(fs.readFileSync(PAYMENTS_FILE, "utf-8"));
        if (raw && typeof raw === "object") {
          for (const [k, v] of Object.entries(raw)) {
            if (v && typeof v === "object") {
              const obj = v as OwnerPaymentState;
              paymentsStore.set(k, {
                ownerHash: k,
                activeUntil: obj.activeUntil && typeof obj.activeUntil === "object" ? obj.activeUntil : {},
                requests: Array.isArray(obj.requests) ? obj.requests : [],
              });
            }
          }
        }
      }
    } catch {
      // Ignore corrupt payments file
    }
  };
  const persistPayments = () => {
    try {
      const obj: Record<string, OwnerPaymentState> = {};
      for (const [k, v] of paymentsStore) {
        obj[k] = v;
      }
      fs.writeFileSync(PAYMENTS_FILE, JSON.stringify(obj, null, 2), "utf-8");
    } catch {
      // Ignore persist error
    }
  };

  const toAsciiDigits = (val: string): string =>
    String(val || "")
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

  const normalizeEgyptPhoneForMap = (val: string): string => {
    const digits = toAsciiDigits(val).replace(/\D/g, "");
    if (digits.startsWith("0020") && digits.length === 14) return `0${digits.slice(4)}`;
    if (digits.startsWith("20") && digits.length === 12) return `0${digits.slice(2)}`;
    return digits;
  };

  const toWhatsAppE164 = (val: string): string => {
    const norm = normalizeEgyptPhoneForMap(val);
    if (/^01[0125]\d{8}$/.test(norm)) return `20${norm.slice(1)}`;
    const digits = String(val || "").replace(/\D/g, "");
    if (/^\d{10,15}$/.test(digits)) return digits;
    return "";
  };

  loadAccounts();
  loadSessions();
  loadPayments();

  const getMerchantEtisalatNumber = (): string => {
    const raw = (process.env.ETISALAT_CASH_NUMBER || process.env.VODAFONE_CASH_NUMBER || "").trim();
    if (/^01[0125]\d{8}$/.test(raw)) return raw;
    // Server-side receiving Etisalat Cash (e& money) wallet number
    return "01100856864";
  };

  const getAdminWhatsAppE164 = (): string => {
    const configured = (process.env.ADMIN_WHATSAPP_NUMBER || "").trim();
    if (configured) {
      const norm = toWhatsAppE164(configured);
      if (norm) return norm;
    }
    // Owner WhatsApp number that receives payment confirmation messages
    return toWhatsAppE164("01112134989");
  };

  const APP_SETTINGS_FILE = path.join(DATA_DIR, "app-settings.json");
  let ownerCodeExportHidden = false;
  try {
    if (fs.existsSync(APP_SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(APP_SETTINGS_FILE, "utf8")) as {
        ownerCodeExportHidden?: boolean;
      };
      ownerCodeExportHidden = Boolean(parsed?.ownerCodeExportHidden);
    }
  } catch {
    ownerCodeExportHidden = false;
  }
  const persistAppSettings = () => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(
        APP_SETTINGS_FILE,
        JSON.stringify({ ownerCodeExportHidden }, null, 2),
        "utf8"
      );
    } catch {
      // Ignore write error
    }
  };

  const isWhatsAppCloudConfigured = (): boolean =>
    Boolean(
      (process.env.WHATSAPP_ACCESS_TOKEN || "").trim() &&
        (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim()
    );

  const maskPhoneNumber = (_num: string): string => "•••••••••••";

  const timingSafeSecretMatch = (provided: string, expected: string): boolean => {
    if (!provided || !expected) return false;
    const a = Buffer.from(provided, "utf-8");
    const b = Buffer.from(expected, "utf-8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  };

  const normalizeArabicName = (val: string): string =>
    String(val || "")
      .trim()
      .replace(/[\u064B-\u065F\u0670]/g, "")
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/\s+/g, " ")
      .toLowerCase();

  const normalizeEgyptPhone = normalizeEgyptPhoneForMap;

  const hashNormalized = (val: string): Buffer =>
    crypto.createHash("sha256").update(val, "utf8").digest();

  const matchesOwnerPair = (
    name: string,
    phone: string,
    expectedName: string,
    expectedPhone: string
  ): boolean => {
    if (!expectedName || !expectedPhone) return false;
    const nameMatch = crypto.timingSafeEqual(
      hashNormalized(normalizeArabicName(name)),
      hashNormalized(normalizeArabicName(expectedName))
    );
    const phoneMatch = crypto.timingSafeEqual(
      hashNormalized(normalizeEgyptPhone(phone)),
      hashNormalized(normalizeEgyptPhone(expectedPhone))
    );
    return nameMatch && phoneMatch;
  };

  const isOwnerFreeMatch = (name: string, phone: string): boolean => {
    const envName = (process.env.OWNER_FREE_NAME || "").trim();
    const envPhone = (process.env.OWNER_FREE_PHONE || "").trim();
    if (envName && envPhone && matchesOwnerPair(name, phone, envName, envPhone)) {
      return true;
    }
    return (
      matchesOwnerPair(name, phone, "مهند حسين حسن", "01112134986") ||
      matchesOwnerPair(name, phone, "مهند حسين حسن علي نجم", "01112134989")
    );
  };

  const getPublicAccount = (acc: AccountRecord) => ({
    id: acc.id,
    name: acc.name,
    phone: acc.phone,
    isOwnerVip: Boolean(acc.ownerFreeVip || isOwnerFreeMatch(acc.name, acc.phone)),
    hasRecoveryPin: Boolean(acc.recoveryPinHash),
    createdAt: acc.createdAt,
  });

  const createSessionForAccount = (accountId: string): string => {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashSessionToken(rawToken);
    const now = Date.now();
    sessionsStore.set(tokenHash, {
      tokenHash,
      accountId,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
    persistSessions();
    return rawToken;
  };

  const getAuthenticatedAccount = (
    req: express.Request
  ): { account: AccountRecord; viaCookie: boolean; tokenHash: string } | null => {
    const authHeader = String(req.headers.authorization || "").trim();
    if (authHeader.toLowerCase().startsWith("bearer ")) {
      const raw = authHeader.slice(7).trim();
      if (raw.length >= 24) {
        const th = hashSessionToken(raw);
        const sess = sessionsStore.get(th);
        if (sess && sess.expiresAt > Date.now()) {
          const acc = accountsById.get(sess.accountId);
          if (acc) return { account: acc, viaCookie: false, tokenHash: th };
        }
      }
    }
    const cookies = parseCookies(req.headers.cookie);
    const cookieTok = cookies[SESSION_COOKIE_NAME];
    if (cookieTok && cookieTok.length >= 24) {
      const th = hashSessionToken(cookieTok);
      const sess = sessionsStore.get(th);
      if (sess && sess.expiresAt > Date.now()) {
        const acc = accountsById.get(sess.accountId);
        if (acc) return { account: acc, viaCookie: true, tokenHash: th };
      }
    }
    return null;
  };

  const verifyCookieCsrf = (req: express.Request): boolean => {
    const xrw = String(req.headers["x-requested-with"] || "").trim();
    if (xrw === "STiMAi") return true;
    const origin = String(req.headers.origin || "").trim();
    if (!origin) return true; // Non-browser clients
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const fwdHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim().toLowerCase();
      const host = String(req.headers.host || "").trim().toLowerCase();
      return originHost === fwdHost || originHost === host;
    } catch {
      return false;
    }
  };

  const getAccountOwnerKey = (accountId: string): string => `acc_${accountId}`;

  const getRequestBaseUrl = (req: express.Request): string => {
    const envUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
    if (/^https?:\/\//i.test(envUrl) && !envUrl.includes("MY_APP_URL")) return envUrl;
    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https")
      .split(",")[0]
      .trim();
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000")
      .split(",")[0]
      .trim();
    return `${proto}://${host}`;
  };

  const signPaymentValue = (payload: string): string =>
    crypto.createHmac("sha256", ACTION_LINK_SECRET).update(payload, "utf8").digest("hex");

  const buildReceiptSignedUrl = (baseUrl: string, filename: string): string => {
    const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
    const sig = signPaymentValue(`receipt:${filename}:${exp}`);
    return `${baseUrl}/api/payments/receipt/${encodeURIComponent(filename)}?exp=${exp}&sig=${sig}`;
  };

  const buildAdminActionUrl = (baseUrl: string, ownerHash: string, requestId: string): string => {
    const exp = Date.now() + 7 * 24 * 60 * 60 * 1000;
    const sig = signPaymentValue(`action:${ownerHash}:${requestId}:${exp}`);
    return `${baseUrl}/api/payments/action?owner=${encodeURIComponent(ownerHash)}&id=${encodeURIComponent(requestId)}&exp=${exp}&sig=${sig}`;
  };

  const validateAndSaveReceiptImage = (
    receiptImage: unknown
  ): { filename: string; mimeType: string; buffer: Buffer } | { error: string } | null => {
    if (!receiptImage || typeof receiptImage !== "object") return null;
    const { mimeType, data } = receiptImage as { mimeType?: string; data?: string };
    const cleanMime = String(mimeType || "").toLowerCase().trim();
    const allowed: Record<string, string> = {
      "image/jpeg": ".jpg",
      "image/jpg": ".jpg",
      "image/png": ".png",
      "image/webp": ".webp",
    };
    const ext = allowed[cleanMime];
    if (!ext) {
      return { error: "صورة الدفع يجب أن تكون JPG أو PNG أو WEBP فقط." };
    }
    const rawData = String(data || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!rawData) return null;
    const buffer = Buffer.from(rawData, "base64");
    if (buffer.length < 32 || buffer.length > 5 * 1024 * 1024) {
      return { error: "حجم صورة الدفع غير صالح (الحد الأقصى 5 ميجابايت)." };
    }
    // Verify image magic bytes
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng =
      buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isWebp =
      buffer.length > 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP";
    if (!isJpeg && !isPng && !isWebp) {
      return { error: "الملف المرفوع ليس صورة صالحة." };
    }
    const safeMime = isPng ? "image/png" : isWebp ? "image/webp" : "image/jpeg";
    const safeExt = isPng ? ".png" : isWebp ? ".webp" : ".jpg";
    const filename = `rcpt_${crypto.randomUUID()}${safeExt}`;
    const resolvedPath = path.resolve(RECEIPTS_DIR, filename);
    if (!resolvedPath.startsWith(RECEIPTS_DIR + path.sep)) {
      return { error: "مسار الملف غير صالح." };
    }
    fs.writeFileSync(resolvedPath, buffer);
    return { filename, mimeType: safeMime, buffer };
  };

  const linkLegacyPaymentsToAccount = (account: AccountRecord, legacyOwnerHash?: string | null) => {
    const accKey = getAccountOwnerKey(account.id);
    const accState: OwnerPaymentState = paymentsStore.get(accKey) || {
      ownerHash: accKey,
      activeUntil: {},
      requests: [],
    };
    const normAccPhone = normalizeEgyptPhone(account.phone);
    let changed = false;
    const seenIds = new Set(accState.requests.map((r) => r.id));

    for (const [k, st] of paymentsStore) {
      if (k === accKey) continue;
      const shouldMergeOwner = Boolean(legacyOwnerHash && k === legacyOwnerHash);
      const matchingReqs = st.requests.filter(
        (r) =>
          shouldMergeOwner ||
          r.accountId === account.id ||
          (r.buyerPhone && normalizeEgyptPhone(r.buyerPhone) === normAccPhone) ||
          (r.senderPhone && normalizeEgyptPhone(r.senderPhone) === normAccPhone)
      );
      if (matchingReqs.length > 0) {
        for (const r of matchingReqs) {
          if (!r.accountId) {
            r.accountId = account.id;
            changed = true;
          }
          if (!seenIds.has(r.id)) {
            seenIds.add(r.id);
            accState.requests.push(r);
            changed = true;
          }
        }
        if (shouldMergeOwner) {
          for (const [svc, until] of Object.entries(st.activeUntil || {})) {
            const sKey = svc as Exclude<ServicePlanId, "vip_all">;
            if (typeof until === "number" && until > (accState.activeUntil[sKey] || 0)) {
              accState.activeUntil[sKey] = until;
              changed = true;
            }
          }
        }
      }
    }
    if (changed) {
      accState.requests.sort((a, b) => b.createdAt - a.createdAt);
      accState.requests = accState.requests.slice(0, 60);
      paymentsStore.set(accKey, accState);
      persistPayments();
    }
  };

  const ALL_SERVICE_KEYS: Exclude<ServicePlanId, "vip_all">[] = [
    "characters",
    "app_builder",
    "website_builder",
    "game_builder",
    "pdf_chat",
  ];

  const buildBuyerSafeInvoice = (r: PaymentRequestRecord) => {
    const shortCode = r.shortCode || r.id.slice(-6).toUpperCase();
    const ownerEmail = getOwnerNotifyEmail();
    const invoiceText = [
      "🧾 فاتورة دفع جديدة — STiMAi",
      `كود الطلب: #${shortCode}`,
      `هل تريد الموافقة على: ${r.buyerName || "مشتري STiMAi"}؟`,
      `رقم الكاش / المحفظة: ${r.senderPhone}`,
      `رقم المشتري: ${r.buyerPhone || r.senderPhone}`,
      `المبلغ: ${r.amountEgp} ج.م`,
      `المدة: شهر واحد (${r.durationDays || 30} يوم)`,
      `رقم العملية / الإيصال: ${r.transactionRef}`,
      r.note ? `ملاحظة: ${r.note}` : "",
      r.receiptFile ? "📎 تم إرفاق صورة الفاتورة مع الطلب." : "",
      `التاريخ: ${new Date(r.createdAt).toLocaleString("ar-EG")}`,
    ]
      .filter(Boolean)
      .join("\n");
    const mailtoInvoiceUrl = ownerEmail
      ? `mailto:${ownerEmail}?subject=${encodeURIComponent(
          `هل تريد الموافقة على ${r.buyerName || "مشتري STiMAi"}؟ — STiMAi (${r.amountEgp} ج.م) #${shortCode}`
        )}&body=${encodeURIComponent(invoiceText)}`
      : "";
    return { shortCode, invoiceText, mailtoInvoiceUrl };
  };

  const isAutoEmailConfigured = (): boolean => {
    const resendKey = (process.env.RESEND_API_KEY || "").trim();
    if (resendKey) return true;
    const pass = (process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || "").trim();
    const user = (process.env.SMTP_USER || getOwnerNotifyEmail()).trim();
    return Boolean(pass && user);
  };

  const buildOwnerApprovalEmailHtml = (
    target: PaymentRequestRecord,
    baseUrl: string,
    targetOwnerKey: string,
    hasInlineCidImage: boolean
  ): { subjectText: string; htmlBody: string; actionUrl: string; receiptImgUrl: string } => {
    const exp = Date.now() + 72 * 60 * 60 * 1000;
    const sig = signPaymentValue(`action:${targetOwnerKey}:${target.id}:${exp}`);
    const actionUrl = `${baseUrl}/api/payments/action?owner=${encodeURIComponent(
      targetOwnerKey
    )}&id=${encodeURIComponent(target.id)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
    const receiptImgUrl = target.receiptFile
      ? buildReceiptSignedUrl(baseUrl, target.receiptFile)
      : "";
    const buyerName = (target.buyerName || "مشتري STiMAi").trim();
    const shortCode = target.shortCode || target.id.slice(-6).toUpperCase();
    const subjectText = `هل تريد الموافقة على ${buyerName}؟ — طلب دفع STiMAi (${target.amountEgp} ج.م) #${shortCode}`;

    const receiptBlock = hasInlineCidImage
      ? `<div style="margin:16px 0;text-align:center;">
          <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;font-weight:700;">صورة الفاتورة / الإيصال:</p>
          <img src="cid:receipt_img" alt="صورة الفاتورة" style="max-width:100%;max-height:460px;border-radius:12px;border:1px solid #334155;" />
          ${
            receiptImgUrl
              ? `<p style="margin:8px 0 0;"><a href="${escapeHtmlServer(
                  receiptImgUrl
                )}" style="color:#38bdf8;font-size:12px;">فتح صورة الفاتورة بالحجم الكامل</a></p>`
              : ""
          }
        </div>`
      : receiptImgUrl
      ? `<div style="margin:16px 0;">
          <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;font-weight:700;">صورة الفاتورة / الإيصال:</p>
          <a href="${escapeHtmlServer(
            receiptImgUrl
          )}" style="display:inline-block;padding:10px 16px;border-radius:10px;background:#1e293b;border:1px solid #38bdf8;color:#7dd3fc;font-weight:700;text-decoration:none;font-size:13px;">اضغط لعرض صورة الفاتورة</a>
        </div>`
      : "";

    const htmlBody = `<!doctype html>
<html lang="ar" dir="rtl">
<body style="margin:0;padding:20px;background:#030408;color:#f1f5f9;font-family:system-ui,-apple-system,Segoe UI,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#0b1020;border:1px solid rgba(56,189,248,.45);border-radius:18px;padding:24px;">
    <h2 style="margin:0 0 8px;color:#38bdf8;font-size:20px;">هل تريد الموافقة على ${escapeHtmlServer(buyerName)}؟</h2>
    <p style="margin:0 0 16px;font-size:13px;color:#94a3b8;line-height:1.6;">
      وصل طلب دفع جديد من تطبيق <strong style="color:#f8fafc;">STiMAi</strong>. إذا وافقت، تشتغل كل مميزات التطبيق عند المشتري فوراً لمدة شهر واحد (30 يوم).
    </p>
    <div style="background:#05070e;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:16px;font-size:14px;color:#e2e8f0;line-height:2;">
      <div><strong style="color:#94a3b8;">الاسم:</strong> ${escapeHtmlServer(buyerName)}</div>
      <div><strong style="color:#94a3b8;">رقم الكاش / المحفظة:</strong> <span dir="ltr" style="color:#34d399;font-weight:800;font-size:15px;">${escapeHtmlServer(target.senderPhone)}</span></div>
      <div><strong style="color:#94a3b8;">رقم المشتري:</strong> <span dir="ltr">${escapeHtmlServer(target.buyerPhone || target.senderPhone)}</span></div>
      <div><strong style="color:#94a3b8;">المبلغ:</strong> ${escapeHtmlServer(String(target.amountEgp))} ج.م</div>
      <div><strong style="color:#94a3b8;">المدة:</strong> شهر واحد (${escapeHtmlServer(String(target.durationDays || 30))} يوم)</div>
      <div><strong style="color:#94a3b8;">رقم العملية:</strong> <span dir="ltr">${escapeHtmlServer(target.transactionRef)}</span></div>
      <div><strong style="color:#94a3b8;">كود الطلب:</strong> <span dir="ltr">#${escapeHtmlServer(shortCode)}</span></div>
      ${target.note ? `<div><strong style="color:#94a3b8;">ملاحظة:</strong> ${escapeHtmlServer(target.note)}</div>` : ""}
    </div>
    ${receiptBlock}
    <div style="margin-top:20px;text-align:center;">
      <a href="${escapeHtmlServer(
        actionUrl
      )}" style="display:inline-block;padding:14px 26px;border-radius:12px;background:#10b981;color:#ffffff;font-weight:800;font-size:15px;text-decoration:none;margin:4px;">نعم (موافق وتفعيل شهر) ✅</a>
      <a href="${escapeHtmlServer(
        actionUrl
      )}" style="display:inline-block;padding:14px 22px;border-radius:12px;background:#ef4444;color:#ffffff;font-weight:800;font-size:15px;text-decoration:none;margin:4px;">لا (رفض) ❌</a>
    </div>
    <p style="margin:14px 0 0;font-size:11px;color:#64748b;text-align:center;">
      الرابط محمي ومخصص للمالك فقط — ينتهي خلال 72 ساعة.
    </p>
  </div>
</body>
</html>`;

    return { subjectText, htmlBody, actionUrl, receiptImgUrl };
  };

  const notifyOwnerViaEmail = async (
    baseUrl: string,
    record: PaymentRequestRecord,
    targetOwnerKey: string,
    receiptBuffer: Buffer | null
  ): Promise<{ sent: boolean; error?: string }> => {
    const toEmail = getOwnerNotifyEmail();
    const resendKey = (process.env.RESEND_API_KEY || "").trim();
    const smtpPass = (process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || "").replace(/\s+/g, "").trim();
    const smtpHost = (process.env.SMTP_HOST || "smtp.gmail.com").trim();
    const smtpPort = Number(process.env.SMTP_PORT) || 465;
    const smtpUser = (process.env.SMTP_USER || toEmail).trim();

    if (smtpPass && smtpUser) {
      const hasInlineImg = Boolean(receiptBuffer && receiptBuffer.length > 0);
      const { subjectText, htmlBody } = buildOwnerApprovalEmailHtml(
        record,
        baseUrl,
        targetOwnerKey,
        hasInlineImg
      );
      try {
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: { user: smtpUser, pass: smtpPass },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 10000,
        });
        const ext =
          record.receiptMime === "image/png"
            ? "png"
            : record.receiptMime === "image/webp"
            ? "webp"
            : "jpg";
        await transporter.sendMail({
          from: `"STiMAi" <${smtpUser}>`,
          to: toEmail,
          subject: subjectText,
          html: htmlBody,
          ...(hasInlineImg && receiptBuffer
            ? {
                attachments: [
                  {
                    filename: `receipt_${record.shortCode || record.id}.${ext}`,
                    content: receiptBuffer,
                    contentType: record.receiptMime || "image/jpeg",
                    cid: "receipt_img",
                  },
                ],
              }
            : {}),
        });
        return { sent: true };
      } catch (err) {
        console.warn("[email-notify] SMTP send failed:", err instanceof Error ? err.message : "unknown");
        return { sent: false, error: "SMTP_SEND_FAILED" };
      }
    }

    if (resendKey) {
      const { subjectText, htmlBody } = buildOwnerApprovalEmailHtml(
        record,
        baseUrl,
        targetOwnerKey,
        false
      );
      try {
        const fromEmail = (process.env.RESEND_FROM_EMAIL || "STiMAi <onboarding@resend.dev>").trim();
        const ext =
          record.receiptMime === "image/png"
            ? "png"
            : record.receiptMime === "image/webp"
            ? "webp"
            : "jpg";
        const resp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [toEmail],
            subject: subjectText,
            html: htmlBody,
            ...(receiptBuffer && receiptBuffer.length > 0
              ? {
                  attachments: [
                    {
                      filename: `receipt_${record.shortCode || record.id}.${ext}`,
                      content: receiptBuffer.toString("base64"),
                    },
                  ],
                }
              : {}),
          }),
          signal: AbortSignal.timeout(9000),
        });
        if (!resp.ok) {
          console.warn("[email-notify] Resend HTTP:", resp.status);
          return { sent: false, error: `RESEND_HTTP_${resp.status}` };
        }
        return { sent: true };
      } catch {
        return { sent: false, error: "RESEND_SEND_FAILED" };
      }
    }

    return { sent: false, error: "EMAIL_NOT_CONFIGURED" };
  };

  const sanitizePublicRequest = (r: PaymentRequestRecord, ownerKey?: string) => {
    const inv = buildBuyerSafeInvoice(r);
    return {
      id: r.id,
      shortCode: inv.shortCode,
      ownerHash: ownerKey || r.ownerHash,
      buyerName: r.buyerName || "",
      buyerPhone: r.buyerPhone || "",
      planId: r.planId,
      durationId: r.durationId || "month_1",
      durationDays: r.durationDays || 30,
      amountEgp: r.amountEgp,
      senderPhone: r.senderPhone,
      transactionRef: r.transactionRef,
      hasReceipt: Boolean(r.receiptFile),
      receiptUrl: r.receiptFile ? `/api/payments/receipt/${encodeURIComponent(r.receiptFile)}` : "",
      emailSent: Boolean(r.emailSent),
      gmailSent: Boolean(r.gmailSent),
      note: r.note,
      status: r.status,
      adminNote: r.adminNote || "",
      invoiceText: inv.invoiceText,
      mailtoInvoiceUrl: inv.mailtoInvoiceUrl,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  };

  const buildPublicPaymentStatus = (
    ownerHash: string,
    account?: AccountRecord | null
  ) => {
    const now = Date.now();
    const activeServices: Record<string, number> = {};
    const requestMap = new Map<string, PaymentRequestRecord>();

    const mergeState = (key: string) => {
      const st = paymentsStore.get(key);
      if (!st) return;
      for (const [svc, until] of Object.entries(st.activeUntil || {})) {
        if (typeof until === "number" && until > now) {
          activeServices[svc] = Math.max(activeServices[svc] || 0, until);
        }
      }
      for (const r of st.requests) requestMap.set(r.id, r);
    };

    if (account) {
      mergeState(getAccountOwnerKey(account.id));
    }
    if (ownerHash) {
      mergeState(ownerHash);
    }

    const profile = ownerHash ? profilesStore.get(ownerHash) : undefined;
    const isOwnerVip = Boolean(
      (account && (account.ownerFreeVip === true || isOwnerFreeMatch(account.name, account.phone))) ||
        (profile && (profile.ownerFreeVip === true || isOwnerFreeMatch(profile.name, profile.phone)))
    );
    if (isOwnerVip) {
      const farFuture = now + 10 * 365 * 24 * 60 * 60 * 1000;
      for (const svc of ALL_SERVICE_KEYS) {
        activeServices[svc] = Math.max(activeServices[svc] || 0, farFuture);
      }
    }
    const merchantNumber = getMerchantEtisalatNumber();
    const requests = Array.from(requestMap.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50)
      .map((r) => sanitizePublicRequest(r));

    return {
      plans: PAYMENT_PLANS,
      durationOptions: DURATION_OPTIONS,
      isOwnerVip,
      autoEmailConfigured: isAutoEmailConfigured(),
      merchantNumberConfigured: Boolean(merchantNumber),
      // Return Etisalat Cash receiving number so buyers can copy & transfer easily (per owner request)
      merchantNumber,
      merchantNumberMasked: maskPhoneNumber(merchantNumber),
      activeServices,
      requests,
    };
  };

  isPaidSubscriptionActive = (req: http.IncomingMessage, extraOwnerToken?: string): boolean => {
    const now = Date.now();
    const expressLike = req as express.Request;
    const auth = getAuthenticatedAccount(expressLike);
    if (auth) {
      if (auth.account.ownerFreeVip === true || isOwnerFreeMatch(auth.account.name, auth.account.phone)) {
        return true;
      }
      const accState = paymentsStore.get(getAccountOwnerKey(auth.account.id));
      if (accState?.activeUntil) {
        for (const svc of ALL_SERVICE_KEYS) {
          const until = accState.activeUntil[svc];
          if (typeof until === "number" && until > now) return true;
        }
      }
    }
    const headerTok = String(req.headers["x-owner-token"] || "").trim();
    const queryTok =
      expressLike.query && typeof expressLike.query.ownerToken === "string"
        ? expressLike.query.ownerToken
        : "";
    const bodyTok =
      expressLike.body && typeof expressLike.body.ownerToken === "string"
        ? expressLike.body.ownerToken
        : "";
    const rawOwnerTok = String(extraOwnerToken || headerTok || queryTok || bodyTok || "").trim();
    const tokenHash = hashOwnerToken(rawOwnerTok);
    if (tokenHash) {
      const profile = profilesStore.get(tokenHash);
      if (profile && (profile.ownerFreeVip === true || isOwnerFreeMatch(profile.name, profile.phone))) {
        return true;
      }
      const tokState = paymentsStore.get(tokenHash);
      if (tokState?.activeUntil) {
        for (const svc of ALL_SERVICE_KEYS) {
          const until = tokState.activeUntil[svc];
          if (typeof until === "number" && until > now) return true;
        }
      }
    }
    return false;
  };

  const mapMetaWhatsAppError = (code: number | undefined, rawMsg: string): string => {
    switch (code) {
      case 131030:
        return "الرقم ده لسه مش مضاف في قائمة الأرقام المسموح بها (Test Recipients) جوه Meta Developers. ضيف الرقم هناك أو فعّل الحساب الرسمي للإرسال لأي رقم.";
      case 131047:
        return "مرّ أكثر من 24 ساعة من آخر رسالة بعتها الشخص ده. خلي الرقم التاني يبعتلك رسالة على واتساب الأول وبعدها الرد هيوصل تلقائي من Meta.";
      case 131026:
        return "الرسالة لم توصل — تأكد إن الرقم مسجّل على واتساب ويقبل الرسائل التجارية.";
      case 190:
        return "تصريح Meta (Access Token) منتهي الصلاحية على الخادم. جدّد التوكن في Meta Developers وإعادة الحفظ في Secrets.";
      case 133010:
        return "رقم واتساب بيزنس غير مسجل أو غير مفعّل بعد على Meta Cloud API.";
      case 100:
        return "تأكد من كتابة رقم واتساب صحيح بكود الدولة (مثال: 2010xxxxxxxx أو 010xxxxxxxx).";
      default:
        return rawMsg
          ? `رفضت Meta الإرسال: ${rawMsg.slice(0, 180)}`
          : "تعذر إرسال الرسالة عبر Meta حالياً.";
    }
  };

  const sendWhatsAppTextDetailed = async (
    toE164: string,
    body: string
  ): Promise<{ ok: boolean; messageId?: string; errorCode?: number; error?: string }> => {
    const token = (process.env.WHATSAPP_ACCESS_TOKEN || "").trim();
    const phoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
    const cleanTo = String(toE164 || "").replace(/\D/g, "");
    if (!token || !phoneId) {
      return {
        ok: false,
        error: "إعدادات Meta WhatsApp غير مكتملة على الخادم.",
      };
    }
    if (!/^\d{10,15}$/.test(cleanTo)) {
      return {
        ok: false,
        error: "رقم واتساب غير صحيح — اكتب 11 رقم مصري أو رقم دولي بكود الدولة.",
      };
    }
    try {
      const resp = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: cleanTo,
            type: "text",
            text: { body: body.slice(0, 3900) },
          }),
        }
      );
      const data = (await resp.json().catch(() => null)) as {
        messages?: Array<{ id?: string }>;
        error?: { code?: number; message?: string };
      } | null;
      if (resp.ok) {
        return { ok: true, messageId: data?.messages?.[0]?.id };
      }
      const errCode = data?.error?.code;
      const errMsg = String(data?.error?.message || "");
      console.warn("[whatsapp-send] Meta error:", resp.status, errCode || "unknown");
      return {
        ok: false,
        errorCode: errCode,
        error: mapMetaWhatsAppError(errCode, errMsg),
      };
    } catch {
      return { ok: false, error: "تعذر الاتصال بخادم Meta الآن." };
    }
  };

  const sendWhatsAppText = async (toE164: string, body: string): Promise<boolean> => {
    const res = await sendWhatsAppTextDetailed(toE164, body);
    return res.ok;
  };

  app.all(["/api/social-meta-check", "/api/social-send-whatsapp"], (_req, res) => {
    res.status(410).json({ error: "تم إزالة ميزة إرسال الواتساب المباشر لانتهاء صلاحية تصريح Meta." });
  });

  const uploadWhatsAppMedia = async (
    buffer: Buffer,
    mimeType: string,
    filename: string
  ): Promise<string | null> => {
    const token = (process.env.WHATSAPP_ACCESS_TOKEN || "").trim();
    const phoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
    if (!token || !phoneId) return null;
    try {
      const form = new FormData();
      form.append("messaging_product", "whatsapp");
      form.append(
        "file",
        new Blob([new Uint8Array(buffer)], { type: mimeType }),
        filename
      );
      const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { id?: string };
      return data?.id || null;
    } catch {
      return null;
    }
  };

  const notifyAdminViaWhatsApp = async (
    baseUrl: string,
    record: PaymentRequestRecord,
    plan: PaymentPlanDef,
    duration: DurationOptionDef,
    receiptBuffer?: Buffer | null
  ): Promise<{ sent: boolean; error?: string }> => {
    const token = (process.env.WHATSAPP_ACCESS_TOKEN || "").trim();
    const phoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
    const adminTo = getAdminWhatsAppE164();
    if (!token || !phoneId || !adminTo) {
      return { sent: false, error: "WHATSAPP_API_NOT_CONFIGURED" };
    }
    const actionUrl = buildAdminActionUrl(baseUrl, record.ownerHash, record.id);
    const receiptSignedUrl = record.receiptFile
      ? buildReceiptSignedUrl(baseUrl, record.receiptFile)
      : "";
    const shortCode = record.shortCode || record.id.slice(-6).toUpperCase();

    const summaryText = [
      `طلب دفع جديد في STiMAi (#${shortCode})`,
      `الاسم: ${record.buyerName || "غير محدد"}`,
      `رقم المشتري: ${record.buyerPhone || record.senderPhone}`,
      `المحفظة المرسلة: ${record.senderPhone}`,
      `الباقة: ${plan.titleAr} (شهر واحد — 30 يوم ثم يقفل تلقائياً)`,
      `المبلغ: ${record.amountEgp} ج.م`,
      `رقم العملية: ${record.transactionRef}`,
      receiptSignedUrl ? `صورة الإيصال: ${receiptSignedUrl}` : "",
      `رابط سريع للموافقة/الرفض:\n${actionUrl}`,
      `\nهل تريد الموافقة وتفعيل جميع المميزات للشخص لمدة شهر واحد (30 يوم) فقط؟`,
    ]
      .filter(Boolean)
      .join("\n");

    let headerMediaId: string | null = null;
    if (receiptBuffer && record.receiptFile && record.receiptMime) {
      headerMediaId = await uploadWhatsAppMedia(
        receiptBuffer,
        record.receiptMime,
        record.receiptFile
      );
    }

    try {
      const interactivePayload: Record<string, unknown> = {
        messaging_product: "whatsapp",
        to: adminTo,
        type: "interactive",
        interactive: {
          type: "button",
          ...(headerMediaId
            ? { header: { type: "image", image: { id: headerMediaId } } }
            : { header: { type: "text", text: "طلب دفع جديد — STiMAi" } }),
          body: { text: summaryText.slice(0, 1020) },
          footer: { text: `كود الطلب: ${shortCode}` },
          action: {
            buttons: [
              {
                type: "reply",
                reply: {
                  id: `approve_pay:${record.ownerHash}:${record.id}`.slice(0, 256),
                  title: "موافق ✅",
                },
              },
              {
                type: "reply",
                reply: {
                  id: `reject_pay:${record.ownerHash}:${record.id}`.slice(0, 256),
                  title: "رفض ❌",
                },
              },
            ],
          },
        },
      };

      const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(interactivePayload),
        signal: AbortSignal.timeout(4000),
      });

      if (resp.ok) {
        return { sent: true };
      }

      // Fallback to plain text if interactive header fails
      const textOk = await sendWhatsAppText(
        adminTo,
        `${summaryText}\n\nللموافقة أرسل: موافق ${shortCode}\nللرفض أرسل: رفض ${shortCode}`
      );
      return textOk ? { sent: true } : { sent: false, error: `WHATSAPP_HTTP_${resp.status}` };
    } catch {
      return { sent: false, error: "WHATSAPP_SEND_FAILED" };
    }
  };

  const ownerStreamClients = new Set<express.Response>();

  const collectAllPaymentRequests = (limit = 60) => {
    const all: ReturnType<typeof sanitizePublicRequest>[] = [];
    const seen = new Set<string>();
    for (const [ownerKey, st] of paymentsStore) {
      for (const r of st.requests) {
        if (!seen.has(r.id)) {
          seen.add(r.id);
          all.push(sanitizePublicRequest(r, ownerKey));
        }
      }
    }
    all.sort((a, b) => b.createdAt - a.createdAt);
    return all.slice(0, limit);
  };

  const broadcastOwnerEvent = (eventType: "snapshot" | "new_request" | "decision" | "cancelled") => {
    if (ownerStreamClients.size === 0) return;
    const requests = collectAllPaymentRequests(60);
    const pendingCount = requests.filter((r) => r.status === "pending").length;
    const payload = `data: ${JSON.stringify({
      type: eventType,
      pendingCount,
      requests,
      ownerCodeExportAvailable: !ownerCodeExportHidden,
      autoEmailConfigured: isAutoEmailConfigured(),
    })}\n\n`;
    for (const clientRes of ownerStreamClients) {
      try {
        clientRes.write(payload);
      } catch {
        ownerStreamClients.delete(clientRes);
      }
    }
  };

  const applyPaymentDecision = (
    ownerHash: string,
    requestId: string,
    decision: "approved" | "rejected",
    adminNote = ""
  ): { ok: true; record: PaymentRequestRecord; activeUntil: OwnerPaymentState["activeUntil"] } | { ok: false; status: number; error: string } => {
    const state = paymentsStore.get(ownerHash);
    if (!state) {
      return { ok: false, status: 404, error: "لم يتم العثور على المستخدم." };
    }
    const target = state.requests.find((r) => r.id === requestId);
    if (!target) {
      return { ok: false, status: 404, error: "لم يتم العثور على طلب الدفع." };
    }
    if (target.status !== "pending") {
      return { ok: false, status: 409, error: "هذا الطلب تمت مراجعته مسبقاً." };
    }
    target.status = decision;
    target.adminNote = String(adminNote || "").trim().slice(0, 200);
    target.updatedAt = Date.now();

    if (decision === "approved") {
      const plan = PLAN_MAP.get(target.planId);
      if (plan) {
        const now = Date.now();
        // Strictly unlock for 1 month (30 days), then automatically re-lock when expired
        const unlockDays = 30;
        const addMs = unlockDays * 24 * 60 * 60 * 1000;
        const nextExpiry = now + addMs;
        for (const svc of plan.unlocks) {
          const currentEnd = state.activeUntil[svc] || 0;
          state.activeUntil[svc] = currentEnd > now ? currentEnd + addMs : nextExpiry;
        }
        // Mirror active entitlement onto the buyer's personal account if linked
        if (target.accountId) {
          const accKey = getAccountOwnerKey(target.accountId);
          if (accKey !== ownerHash) {
            const accState: OwnerPaymentState = paymentsStore.get(accKey) || {
              ownerHash: accKey,
              activeUntil: {},
              requests: [],
            };
            for (const svc of plan.unlocks) {
              const cur = accState.activeUntil[svc] || 0;
              accState.activeUntil[svc] = Math.max(cur, now) + addMs;
            }
            const linked = accState.requests.find((r) => r.id === target.id);
            if (linked) {
              linked.status = "approved";
              linked.adminNote = target.adminNote;
              linked.updatedAt = target.updatedAt;
            } else {
              accState.requests.unshift({ ...target });
            }
            paymentsStore.set(accKey, accState);
          }
        }
      }
    } else if (target.accountId) {
      const accKey = getAccountOwnerKey(target.accountId);
      const accState = paymentsStore.get(accKey);
      const linked = accState?.requests.find((r) => r.id === target.id);
      if (linked) {
        linked.status = "rejected";
        linked.adminNote = target.adminNote;
        linked.updatedAt = target.updatedAt;
      }
    }
    persistPayments();
    broadcastOwnerEvent("decision");

    return { ok: true, record: target, activeUntil: state.activeUntil };
  };

  const findPendingByShortCode = (shortCode: string): { ownerHash: string; requestId: string } | null => {
    const clean = shortCode.trim().toUpperCase();
    for (const [ownerHash, st] of paymentsStore) {
      const hit = st.requests.find(
        (r) =>
          r.status === "pending" &&
          ((r.shortCode || "").toUpperCase() === clean ||
            r.id.slice(-6).toUpperCase() === clean ||
            r.id === shortCode.trim())
      );
      if (hit) return { ownerHash, requestId: hit.id };
    }
    return null;
  };

  // ==================== PERSONAL ACCOUNTS API ====================
  app.get("/api/auth/me", (req, res) => {
    const auth = getAuthenticatedAccount(req);
    if (!auth) {
      res.json({ authenticated: false, account: null });
      return;
    }
    const ownerKey = getAccountOwnerKey(auth.account.id);
    res.json({
      authenticated: true,
      account: getPublicAccount(auth.account),
      ...buildPublicPaymentStatus(ownerKey, auth.account),
    });
  });

  app.post("/api/auth/register", (req, res) => {
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
    if (!checkAuthRateLimit(`reg:${ip}`, 15)) {
      res.status(429).json({ error: "محاولات كثيرة، يرجى الانتظار قليلاً والمحاولة مجدداً." });
      return;
    }
    const { name, phone, password, recoveryPin, ownerToken } = req.body ?? {};
    const cleanName = String(name || "").trim().slice(0, 60);
    if (cleanName.length < 2) {
      res.status(400).json({ error: "من فضلك اكتب اسمك الكامل (حرفين على الأقل)." });
      return;
    }
    const cleanPhone = normalizeEgyptPhone(String(phone || ""));
    if (!/^(?:01[0125]\d{8}|\d{10,15})$/.test(cleanPhone)) {
      res.status(400).json({ error: "من فضلك اكتب رقم موبايل صحيح (11 رقم)." });
      return;
    }
    const cleanPassword = String(password || "");
    if (cleanPassword.length < 6) {
      res.status(400).json({ error: "كلمة المرور يجب أن تكون 6 حروف أو أرقام على الأقل." });
      return;
    }
    const cleanPin = String(recoveryPin || "").trim();
    if (cleanPin && cleanPin.length < 4) {
      res.status(400).json({ error: "رمز الأمان للاسترجاع يجب أن يكون 4 حروف أو أرقام على الأقل." });
      return;
    }
    if (accountIdByPhone.has(cleanPhone)) {
      res.status(409).json({
        error: "رقم الموبايل ده مسجل بالفعل. سجّل دخولك أو استخدم استرجاع كلمة المرور.",
      });
      return;
    }

    const pw = hashScrypt(cleanPassword);
    const pin = cleanPin ? hashScrypt(cleanPin) : null;
    const ownerFreeVip = isOwnerFreeMatch(cleanName, cleanPhone);
    const now = Date.now();
    const account: AccountRecord = {
      id: crypto.randomUUID(),
      name: cleanName,
      phone: cleanPhone,
      passwordSalt: pw.salt,
      passwordHash: pw.hash,
      ...(pin ? { recoveryPinSalt: pin.salt, recoveryPinHash: pin.hash } : {}),
      ...(ownerFreeVip ? { ownerFreeVip: true } : {}),
      createdAt: now,
      updatedAt: now,
    };
    accountsById.set(account.id, account);
    accountIdByPhone.set(cleanPhone, account.id);
    persistAccounts();

    const legacyHash = hashOwnerToken(ownerToken);
    linkLegacyPaymentsToAccount(account, legacyHash);

    const sessionToken = createSessionForAccount(account.id);
    setSessionCookie(res, sessionToken);

    const accKey = getAccountOwnerKey(account.id);
    res.status(201).json({
      ok: true,
      sessionToken,
      account: getPublicAccount(account),
      ...buildPublicPaymentStatus(accKey, account),
    });
  });

  app.post("/api/auth/login", (req, res) => {
    const { phone, password, ownerToken } = req.body ?? {};
    const cleanPhone = normalizeEgyptPhone(String(phone || ""));
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
    if (!checkAuthRateLimit(`login:${ip}:${cleanPhone}`, 12)) {
      res.status(429).json({ error: "محاولات تسجيل دخول كثيرة، انتظر قليلاً." });
      return;
    }
    const cleanPassword = String(password || "");
    const accId = accountIdByPhone.get(cleanPhone);
    const account = accId ? accountsById.get(accId) : undefined;
    if (!account || !verifyScrypt(cleanPassword, account.passwordSalt, account.passwordHash)) {
      res.status(401).json({ error: "رقم الموبايل أو كلمة المرور غير صحيحة." });
      return;
    }

    const legacyHash = hashOwnerToken(ownerToken);
    linkLegacyPaymentsToAccount(account, legacyHash);

    const sessionToken = createSessionForAccount(account.id);
    setSessionCookie(res, sessionToken);
    const accKey = getAccountOwnerKey(account.id);
    res.json({
      ok: true,
      sessionToken,
      account: getPublicAccount(account),
      ...buildPublicPaymentStatus(accKey, account),
    });
  });

  app.post("/api/auth/logout", (req, res) => {
    const auth = getAuthenticatedAccount(req);
    if (auth) {
      if (auth.viaCookie && !verifyCookieCsrf(req)) {
        res.status(403).json({ error: "Invalid request origin." });
        return;
      }
      sessionsStore.delete(auth.tokenHash);
      persistSessions();
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.post("/api/auth/update-recovery-pin", (req, res) => {
    const auth = getAuthenticatedAccount(req);
    if (!auth) {
      res.status(401).json({ error: "سجّل دخولك أولاً." });
      return;
    }
    if (auth.viaCookie && !verifyCookieCsrf(req)) {
      res.status(403).json({ error: "Invalid request origin." });
      return;
    }
    const cleanPin = String(req.body?.recoveryPin || "").trim();
    if (cleanPin.length < 4 || cleanPin.length > 20) {
      res.status(400).json({ error: "رمز الأمان يجب أن يكون من 4 إلى 20 حرف/رقم." });
      return;
    }
    const pin = hashScrypt(cleanPin);
    auth.account.recoveryPinSalt = pin.salt;
    auth.account.recoveryPinHash = pin.hash;
    auth.account.updatedAt = Date.now();
    persistAccounts();
    res.json({ ok: true, account: getPublicAccount(auth.account) });
  });

  app.post("/api/auth/recovery/request", async (req, res) => {
    const cleanPhone = normalizeEgyptPhone(String(req.body?.phone || ""));
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
    if (!checkAuthRateLimit(`rec:${ip}:${cleanPhone}`, 6)) {
      res.status(429).json({ error: "محاولات كثيرة، يرجى الانتظار 10 دقائق." });
      return;
    }
    const accId = accountIdByPhone.get(cleanPhone);
    const account = accId ? accountsById.get(accId) : undefined;
    if (!account) {
      res.status(404).json({ error: "لا يوجد حساب مسجل بهذا الرقم." });
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 999999));
    const hashed = hashScrypt(otpCode);
    recoveryOtpStore.set(cleanPhone, {
      phone: cleanPhone,
      salt: hashed.salt,
      codeHash: hashed.hash,
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      createdAt: Date.now(),
    });

    let sentViaWhatsApp = false;
    const toE164 = toWhatsAppE164(cleanPhone);
    if (toE164 && isWhatsAppCloudConfigured()) {
      sentViaWhatsApp = await sendWhatsAppText(
        toE164,
        `كود استرجاع حسابك في STiMAi هو: ${otpCode}\nصالح لمدة 10 دقائق — لا تشاركه مع أي شخص.`
      );
    }

    res.json({
      ok: true,
      sentViaWhatsApp,
      hasRecoveryPin: Boolean(account.recoveryPinHash),
      message: sentViaWhatsApp
        ? "تم إرسال كود الاسترجاع إلى رقمك على واتساب."
        : account.recoveryPinHash
        ? "اكتب رمز الأمان اللي اخترته وقت إنشاء الحساب لإعادة تعيين كلمة المرور."
        : "خدمة رسائل واتساب غير مفعّلة حالياً. تواصل مع إدارة التطبيق لإعادة تعيين كلمة المرور.",
    });
  });

  app.post("/api/auth/recovery/reset", (req, res) => {
    const cleanPhone = normalizeEgyptPhone(String(req.body?.phone || ""));
    const code = String(req.body?.code || "").trim();
    const recoveryPin = String(req.body?.recoveryPin || "").trim();
    const newPassword = String(req.body?.newPassword || "");

    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
    if (!checkAuthRateLimit(`reset:${ip}:${cleanPhone}`, 8)) {
      res.status(429).json({ error: "محاولات كثيرة، انتظر قليلاً." });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: "كلمة المرور الجديدة يجب أن تكون 6 حروف أو أرقام على الأقل." });
      return;
    }
    const accId = accountIdByPhone.get(cleanPhone);
    const account = accId ? accountsById.get(accId) : undefined;
    if (!account) {
      res.status(404).json({ error: "لا يوجد حساب مسجل بهذا الرقم." });
      return;
    }

    let verified = false;
    if (code) {
      const otp = recoveryOtpStore.get(cleanPhone);
      if (otp && otp.expiresAt > Date.now() && otp.attempts < 5) {
        otp.attempts += 1;
        if (verifyScrypt(code, otp.salt, otp.codeHash)) {
          verified = true;
          recoveryOtpStore.delete(cleanPhone);
        }
      }
    }
    if (!verified && recoveryPin && account.recoveryPinHash && account.recoveryPinSalt) {
      if (verifyScrypt(recoveryPin, account.recoveryPinSalt, account.recoveryPinHash)) {
        verified = true;
      }
    }
    if (!verified) {
      res.status(401).json({ error: "كود التحقق أو رمز الأمان غير صحيح أو منتهي الصلاحية." });
      return;
    }

    const pw = hashScrypt(newPassword);
    account.passwordSalt = pw.salt;
    account.passwordHash = pw.hash;
    account.updatedAt = Date.now();
    persistAccounts();

    // Revoke previous sessions after password reset
    for (const [k, s] of sessionsStore) {
      if (s.accountId === account.id) sessionsStore.delete(k);
    }
    const sessionToken = createSessionForAccount(account.id);
    setSessionCookie(res, sessionToken);

    const accKey = getAccountOwnerKey(account.id);
    res.json({
      ok: true,
      sessionToken,
      account: getPublicAccount(account),
      ...buildPublicPaymentStatus(accKey, account),
    });
  });

  app.get("/api/payments/status", (req, res) => {
    const auth = getAuthenticatedAccount(req);
    const ownerHash = hashOwnerToken(req.query.ownerToken);
    if (!auth && !ownerHash) {
      res.status(400).json({ error: "Invalid session token." });
      return;
    }
    const effectiveOwnerHash = ownerHash || (auth ? getAccountOwnerKey(auth.account.id) : "");
    res.json(buildPublicPaymentStatus(effectiveOwnerHash, auth?.account || null));
  });

  // First-Run User Profile Registry (Name + Phone, isolated per ownerHash)
  interface UserProfileRecord {
    ownerHash: string;
    name: string;
    phone: string;
    registeredAt: number;
    ownerFreeVip?: boolean;
  }
  const PROFILES_FILE = path.join(DATA_DIR, "profiles.json");
  const profilesStore = new Map<string, UserProfileRecord>();
  try {
    if (fs.existsSync(PROFILES_FILE)) {
      const raw = JSON.parse(fs.readFileSync(PROFILES_FILE, "utf-8"));
      if (raw && typeof raw === "object") {
        for (const [k, v] of Object.entries(raw)) {
          if (v && typeof v === "object") {
            profilesStore.set(k, v as UserProfileRecord);
          }
        }
      }
    }
  } catch {
    // Ignore corrupt profiles file
  }
  const persistProfiles = () => {
    try {
      const obj: Record<string, UserProfileRecord> = {};
      for (const [k, v] of profilesStore) obj[k] = v;
      fs.writeFileSync(PROFILES_FILE, JSON.stringify(obj, null, 2), "utf-8");
    } catch {
      // Ignore persist error
    }
  };

  app.get("/api/user-profile", (req, res) => {
    const ownerHash = hashOwnerToken(req.query.ownerToken);
    if (!ownerHash) {
      res.status(400).json({ error: "Invalid session token." });
      return;
    }
    const prof = profilesStore.get(ownerHash) || null;
    res.json({
      profile: prof
        ? { name: prof.name, phone: prof.phone, registeredAt: prof.registeredAt }
        : null,
    });
  });

  app.post("/api/user-profile", (req, res) => {
    const { ownerToken, name, phone } = req.body ?? {};
    const ownerHash = hashOwnerToken(ownerToken);
    if (!ownerHash) {
      res.status(400).json({ error: "Invalid session token." });
      return;
    }
    const cleanName = String(name || "").trim().slice(0, 60);
    if (cleanName.length < 2) {
      res.status(400).json({ error: "من فضلك اكتب اسمك الكامل (حرفين على الأقل)." });
      return;
    }
    const cleanPhone = String(phone || "").replace(/[\s\-()]/g, "").trim();
    if (!/^(?:\+?\d{10,15}|01[0125]\d{8})$/.test(cleanPhone)) {
      res.status(400).json({ error: "من فضلك أدخل رقم هاتف صحيح." });
      return;
    }
    const ownerFreeVip = isOwnerFreeMatch(cleanName, cleanPhone);
    const record: UserProfileRecord = {
      ownerHash,
      name: cleanName,
      phone: cleanPhone,
      registeredAt: Date.now(),
      ...(ownerFreeVip ? { ownerFreeVip: true } : {}),
    };
    profilesStore.set(ownerHash, record);
    persistProfiles();
    res.json({
      ok: true,
      isOwnerVip: ownerFreeVip,
      profile: {
        name: record.name,
        phone: record.phone,
        registeredAt: record.registeredAt,
      },
    });
  });

  // Protected receipt image download (signed link for admin WhatsApp, x-admin-secret, owner VIP, or buyer owning the order)
  app.get("/api/payments/receipt/:filename", (req, res) => {
    const filename = path.basename(String(req.params.filename || ""));
    if (!/^rcpt_[a-f0-9-]+\.(jpg|png|webp)$/i.test(filename)) {
      res.status(404).end();
      return;
    }
    const exp = Number(req.query.exp || 0);
    const sig = String(req.query.sig || "");
    const hasValidSig =
      exp > Date.now() &&
      sig.length > 0 &&
      timingSafeSecretMatch(sig, signPaymentValue(`receipt:${filename}:${exp}`));

    const expectedAdmin = (process.env.PAYMENTS_ADMIN_SECRET || "").trim();
    const providedAdmin = String(req.headers["x-admin-secret"] || "").trim();
    const hasAdminSecret = Boolean(expectedAdmin && timingSafeSecretMatch(providedAdmin, expectedAdmin));

    const auth = getAuthenticatedAccount(req);
    const isOwnerVipAuth = Boolean(
      auth && (auth.account.ownerFreeVip || isOwnerFreeMatch(auth.account.name, auth.account.phone))
    );
    const queryOwnerHash = hashOwnerToken(req.query.ownerToken);

    let ownsReceipt = false;
    if (!hasValidSig && !hasAdminSecret && !isOwnerVipAuth) {
      for (const [k, st] of paymentsStore) {
        const hit = st.requests.find((r) => r.receiptFile === filename);
        if (hit) {
          if (auth && (hit.accountId === auth.account.id || k === getAccountOwnerKey(auth.account.id))) {
            ownsReceipt = true;
          } else if (queryOwnerHash && k === queryOwnerHash) {
            ownsReceipt = true;
          }
          break;
        }
      }
    }

    if (!hasValidSig && !hasAdminSecret && !isOwnerVipAuth && !ownsReceipt) {
      res.status(403).json({ error: "غير مصرح بعرض صورة الإيصال." });
      return;
    }

    const resolvedPath = path.resolve(RECEIPTS_DIR, filename);
    if (!resolvedPath.startsWith(RECEIPTS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).end();
      return;
    }
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.sendFile(resolvedPath);
  });

  app.post("/api/payments/submit", async (req, res) => {
    const auth = getAuthenticatedAccount(req);
    if (auth?.viaCookie && !verifyCookieCsrf(req)) {
      res.status(403).json({ error: "Invalid request origin." });
      return;
    }
    const {
      ownerToken,
      buyerName,
      buyerPhone,
      planId,
      durationId = "month_1",
      senderPhone,
      transactionRef,
      receiptImage,
      note,
    } = req.body ?? {};
    const tokenHash = hashOwnerToken(ownerToken);
    if (!auth && !tokenHash) {
      res.status(400).json({ error: "Invalid session token." });
      return;
    }
    const storageOwnerKey = auth ? getAccountOwnerKey(auth.account.id) : (tokenHash as string);

    const plan = PLAN_MAP.get(planId as ServicePlanId);
    if (!plan) {
      res.status(400).json({ error: "الباقة المختارة غير صالحة." });
      return;
    }
    // Always enforce single 1-month (30-day) subscription duration server-side
    const duration = DURATION_OPTIONS[0];
    const cleanPhone = normalizeEgyptPhone(String(senderPhone || buyerPhone || auth?.account.phone || ""));
    if (!/^01[0125]\d{8}$/.test(cleanPhone)) {
      res.status(400).json({
        error: "من فضلك أدخل رقم محفظة صحيح (اتصالات كاش أو أي محفظة مصرية من أي محافظة — 11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015).",
      });
      return;
    }
    const cleanBuyerName = String(buyerName || auth?.account.name || (tokenHash ? profilesStore.get(tokenHash)?.name : "") || "")
      .trim()
      .slice(0, 60);
    const cleanBuyerPhone = normalizeEgyptPhone(
      String(buyerPhone || auth?.account.phone || (tokenHash ? profilesStore.get(tokenHash)?.phone : "") || cleanPhone)
    );
    const cleanRef = String(transactionRef || "").trim().slice(0, 60);

    const savedReceipt = validateAndSaveReceiptImage(receiptImage);
    if (savedReceipt && "error" in savedReceipt) {
      res.status(400).json({ error: savedReceipt.error });
      return;
    }
    if (!savedReceipt && cleanRef.length < 4) {
      res.status(400).json({
        error: "من فضلك ارفع صورة إثبات الدفع أو أدخل رقم العملية من رسالة التحويل.",
      });
      return;
    }

    const cleanNote = String(note || "").trim().slice(0, 200);
    const shortCode = String(crypto.randomInt(100000, 999999));

    const state: OwnerPaymentState = paymentsStore.get(storageOwnerKey) || {
      ownerHash: storageOwnerKey,
      activeUntil: {},
      requests: [],
    };
    const record: PaymentRequestRecord = {
      id: `pay_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
      shortCode,
      ownerHash: storageOwnerKey,
      ...(auth ? { accountId: auth.account.id } : {}),
      buyerName: cleanBuyerName || "مشتري STiMAi",
      buyerPhone: cleanBuyerPhone || cleanPhone,
      planId: plan.id,
      durationId: duration.id,
      durationDays: duration.days,
      // Amount ALWAYS derived strictly from server plan catalog × selected duration multiplier
      amountEgp: plan.priceEgp * duration.multiplier,
      senderPhone: cleanPhone,
      transactionRef: cleanRef || `IMG-${shortCode}`,
      ...(savedReceipt
        ? { receiptFile: savedReceipt.filename, receiptMime: savedReceipt.mimeType }
        : {}),
      note: cleanNote,
      // NEVER auto-approve client payment claims
      status: "pending",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    // Save & notify connected owner app accounts INSTANTLY
    state.requests = [record, ...state.requests].slice(0, 50);
    paymentsStore.set(storageOwnerKey, state);
    persistPayments();
    broadcastOwnerEvent("new_request");

    // Automatic email straight from the app to the owner's Gmail (with receipt photo + Yes/No link)
    const baseUrl = getRequestBaseUrl(req);
    const emailResult = await notifyOwnerViaEmail(
      baseUrl,
      record,
      storageOwnerKey,
      savedReceipt ? savedReceipt.buffer : null
    );
    record.emailSent = emailResult.sent;
    if (emailResult.sent) {
      record.emailSentAt = Date.now();
    } else if (emailResult.error) {
      record.emailError = emailResult.error;
    }
    persistPayments();
    if (emailResult.sent) broadcastOwnerEvent("snapshot");

    // Build safe buyer-side invoice share info (NO secret Approve/Reject URL exposed to buyer!)
    const { invoiceText, mailtoInvoiceUrl } = buildBuyerSafeInvoice(record);

    res.status(201).json({
      ok: true,
      emailSent: emailResult.sent,
      emailError: emailResult.error || null,
      invoiceText,
      mailtoInvoiceUrl,
      request: sanitizePublicRequest(record),
      ...buildPublicPaymentStatus(storageOwnerKey, auth?.account || null),
    });
  });

  app.post("/api/payments/cancel", (req, res) => {
    const auth = getAuthenticatedAccount(req);
    if (auth?.viaCookie && !verifyCookieCsrf(req)) {
      res.status(403).json({ error: "Invalid request origin." });
      return;
    }
    const { ownerToken, requestId } = req.body ?? {};
    const tokenHash = hashOwnerToken(ownerToken);
    if (!auth && !tokenHash) {
      res.status(400).json({ error: "Invalid session token." });
      return;
    }
    const cleanId = String(requestId || "").trim();
    const candidateKeys = [
      ...(auth ? [getAccountOwnerKey(auth.account.id)] : []),
      ...(tokenHash ? [tokenHash] : []),
    ];
    let target: PaymentRequestRecord | undefined;
    for (const key of candidateKeys) {
      const st = paymentsStore.get(key);
      const found = st?.requests.find((r) => r.id === cleanId);
      if (found) {
        target = found;
        break;
      }
    }
    if (!target) {
      res.status(404).json({ error: "لا يوجد طلب بهذا الرقم." });
      return;
    }
    if (target.status !== "pending") {
      res.status(409).json({ error: "لا يمكن إلغاء طلب تم البت فيه بالفعل." });
      return;
    }
    target.status = "cancelled";
    target.updatedAt = Date.now();
    persistPayments();
    broadcastOwnerEvent("cancelled");
    const effectiveOwner = auth ? getAccountOwnerKey(auth.account.id) : (tokenHash as string);
    res.json({ ok: true, ...buildPublicPaymentStatus(effectiveOwner, auth?.account || null) });
  });

  const getOwnerNotifyEmail = (): string => {
    const raw = (process.env.OWNER_NOTIFY_EMAIL || "").trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return raw;
    return "hisinmohnand@gmail.com";
  };

  const encodeBase64Url = (input: string): string =>
    Buffer.from(input, "utf-8")
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");

  const resolveAccountFromHeaderOrCookie = (req: express.Request): AccountRecord | null => {
    const xTok = String(req.headers["x-account-token"] || "").trim();
    if (xTok.length >= 24) {
      const h = hashSessionToken(xTok);
      const sess = sessionsStore.get(h);
      if (sess && sess.expiresAt > Date.now()) {
        const acc = accountsById.get(sess.accountId);
        if (acc) return acc;
      }
    }
    const auth = getAuthenticatedAccount(req);
    return auth ? auth.account : null;
  };

  // Send payment confirmation alert to the owner's Gmail using the user's authorized Google Bearer token
  app.post("/api/payments/notify-gmail", async (req, res) => {
    const authHeader = String(req.headers.authorization || "").trim();
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      res.status(401).json({
        error: "سجّل الدخول بحساب Google أولاً للسماح بإرسال رسالة التأكيد على Gmail.",
      });
      return;
    }
    const googleAccessToken = authHeader.slice(7).trim();
    if (!googleAccessToken || googleAccessToken.length < 20) {
      res.status(401).json({ error: "تصريح Gmail غير صالح — أعد تسجيل الدخول بحساب Google." });
      return;
    }

    const { requestId, ownerToken } = req.body ?? {};
    const cleanId = String(requestId || "").trim();
    if (!cleanId) {
      res.status(400).json({ error: "رقم الطلب غير موجود." });
      return;
    }

    const account = resolveAccountFromHeaderOrCookie(req);
    const tokenHash = hashOwnerToken(ownerToken);
    if (!account && !tokenHash) {
      res.status(400).json({ error: "Invalid session token." });
      return;
    }

    const candidateKeys = [
      ...(account ? [getAccountOwnerKey(account.id)] : []),
      ...(tokenHash ? [tokenHash] : []),
    ];
    let target: PaymentRequestRecord | undefined;
    let targetOwnerKey = "";
    for (const key of candidateKeys) {
      const st = paymentsStore.get(key);
      const found = st?.requests.find((r) => r.id === cleanId);
      if (found) {
        target = found;
        targetOwnerKey = key;
        break;
      }
    }
    if (!target) {
      res.status(404).json({ error: "لم يتم العثور على طلب الدفع المطلوب." });
      return;
    }

    const toEmail = getOwnerNotifyEmail();
    const baseUrl = getRequestBaseUrl(req);
    const { subjectText, htmlBody } = buildOwnerApprovalEmailHtml(
      target,
      baseUrl,
      targetOwnerKey,
      false
    );
    const encodedSubject = `=?UTF-8?B?${Buffer.from(subjectText, "utf-8").toString("base64")}?=`;

    const mimeLines = [
      `To: ${toEmail}`,
      `Subject: ${encodedSubject}`,
      "MIME-Version: 1.0",
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from(htmlBody, "utf-8").toString("base64"),
    ];
    const rawMime = encodeBase64Url(mimeLines.join("\r\n"));

    try {
      const gmailResp = await fetch(
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${googleAccessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ raw: rawMime }),
        }
      );
      if (gmailResp.status === 401 || gmailResp.status === 403) {
        res.status(401).json({
          error: "انتهت جلسة Gmail أو لم يتم منح إذن الإرسال — أعد ربط Google ثم أرسل مرة أخرى.",
        });
        return;
      }
      if (!gmailResp.ok) {
        console.warn("[gmail-notify] Gmail API status:", gmailResp.status);
        res.status(502).json({
          error: "تعذر إرسال رسالة البريد عبر Gmail حالياً. حاول مرة أخرى.",
        });
        return;
      }
      target.gmailSent = true;
      target.gmailSentAt = Date.now();
      target.updatedAt = Date.now();
      persistPayments();
      res.json({
        ok: true,
        message: "تم إرسال إشعار الدفع على Gmail بنجاح مع رابط المراجعة والموافقة!",
        ...buildPublicPaymentStatus(account ? getAccountOwnerKey(account.id) : (tokenHash as string), account),
      });
    } catch {
      res.status(502).json({
        error: "تعذر الاتصال بخدمة Gmail حالياً.",
      });
    }
  });

  const isAdminAuthorized = (req: express.Request): boolean => {
    const expectedSecret = (process.env.PAYMENTS_ADMIN_SECRET || "").trim();
    const providedSecret = String(req.headers["x-admin-secret"] || "").trim();
    if (expectedSecret && timingSafeSecretMatch(providedSecret, expectedAdminSecretOrEmpty(expectedSecret))) {
      return true;
    }
    const auth = getAuthenticatedAccount(req);
    if (auth && (auth.account.ownerFreeVip || isOwnerFreeMatch(auth.account.name, auth.account.phone))) {
      if (req.method !== "GET" && auth.viaCookie && !verifyCookieCsrf(req)) return false;
      return true;
    }
    return false;
  };
  const expectedAdminSecretOrEmpty = (s: string) => s;

  // Admin list of pending/recent payment requests (Owner VIP account OR x-admin-secret)
  app.get("/api/payments/admin-pending", (req, res) => {
    if (!isAdminAuthorized(req)) {
      res.status(403).json({ error: "غير مصرح بعرض طلبات المراجعة." });
      return;
    }
    const requests = collectAllPaymentRequests(60);
    res.json({
      autoEmailConfigured: isAutoEmailConfigured(),
      pendingCount: requests.filter((r) => r.status === "pending").length,
      requests,
    });
  });

  // Real-time SSE stream for authenticated Owner VIP app accounts (pushes new payment requests instantaneously)
  app.get("/api/payments/admin-stream", (req, res) => {
    if (!isAdminAuthorized(req)) {
      res.status(403).json({ error: "غير مصرح بالاستماع لإشعارات المالك." });
      return;
    }
    req.socket?.setNoDelay?.(true);
    res.socket?.setNoDelay?.(true);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    ownerStreamClients.add(res);
    const initial = collectAllPaymentRequests(60);
    res.write(
      `data: ${JSON.stringify({
        type: "snapshot",
        pendingCount: initial.filter((r) => r.status === "pending").length,
        requests: initial,
        ownerCodeExportAvailable: !ownerCodeExportHidden,
        autoEmailConfigured: isAutoEmailConfigured(),
      })}\n\n`
    );

    const heartbeat = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(heartbeat);
        ownerStreamClients.delete(res);
      }
    }, 20000);

    req.on("close", () => {
      clearInterval(heartbeat);
      ownerStreamClients.delete(res);
    });
  });

  // Owner-only real test email endpoint (uses server Secrets — never exposes keys)
  app.post("/api/payments/test-email", async (req, res) => {
    if (!isAdminAuthorized(req)) {
      res.status(403).json({ error: "غير مصرح بإجراء اختبار البريد — سجّل دخولك بحساب المالك أولاً." });
      return;
    }
    const toEmail = getOwnerNotifyEmail();
    const resendKey = (process.env.RESEND_API_KEY || "").trim();
    const smtpPass = (process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS || "").replace(/\s+/g, "").trim();
    const smtpHost = (process.env.SMTP_HOST || "smtp.gmail.com").trim();
    const smtpPort = Number(process.env.SMTP_PORT) || 465;
    const smtpUser = (process.env.SMTP_USER || toEmail).trim();

    if (!smtpPass && !resendKey) {
      res.status(400).json({
        ok: false,
        autoEmailConfigured: false,
        error: "لم يتم إضافة GMAIL_APP_PASSWORD في Settings → Secrets بعد. أضفه ثم أعد المحاولة لإرسال الرسالة التجريبية إلى Gmail فوراً.",
      });
      return;
    }

    const subject = "تجربة إشعارات الدفع — STiMAi ✓";
    const html = `<!doctype html><html lang="ar" dir="rtl"><body style="background:#030408;color:#f1f5f9;font-family:system-ui,sans-serif;padding:24px;"><div style="max-width:480px;margin:0 auto;background:#0b1020;border:1px solid #10b981;border-radius:16px;padding:22px;"><h2 style="margin:0 0 8px;color:#34d399;">إشعارات الدفع تعمل الآن! ✅</h2><p style="margin:0;color:#cbd5e1;font-size:14px;line-height:1.8;">هذه رسالة اختبار حقيقية من تطبيق <strong>STiMAi</strong>. أي مشتري يرسل طلب دفع بعد الآن ستصلك رسالته فوراً هنا مع رقم الكاش وصورة الفاتورة وزرّي نعم / لا.</p></div></body></html>`;

    if (smtpPass && smtpUser) {
      try {
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: { user: smtpUser, pass: smtpPass },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 10000,
        });
        await transporter.sendMail({
          from: `"STiMAi" <${smtpUser}>`,
          to: toEmail,
          subject,
          html,
        });
        res.json({ ok: true, autoEmailConfigured: true, message: "تم إرسال رسالة التجربة بنجاح إلى بريدك على Gmail!" });
        return;
      } catch (err) {
        console.warn("[test-email] SMTP failed:", err instanceof Error ? err.message : "unknown");
        res.status(502).json({
          ok: false,
          autoEmailConfigured: true,
          error: "تعذر الاتصال بـ Gmail — تأكد أن GMAIL_APP_PASSWORD مكوّن من 16 حرفاً صحيحاً من كلمات مرور التطبيقات (App passwords).",
        });
        return;
      }
    }

    try {
      const fromEmail = (process.env.RESEND_FROM_EMAIL || "STiMAi <onboarding@resend.dev>").trim();
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: fromEmail, to: [toEmail], subject, html }),
        signal: AbortSignal.timeout(9000),
      });
      if (!resp.ok) {
        res.status(502).json({ ok: false, autoEmailConfigured: true, error: `تعذر إرسال الرسالة التجريبية (HTTP ${resp.status}).` });
        return;
      }
      res.json({ ok: true, autoEmailConfigured: true, message: "تم إرسال رسالة التجربة بنجاح إلى بريدك!" });
    } catch {
      res.status(502).json({ ok: false, autoEmailConfigured: true, error: "تعذر الاتصال بخدمة البريد حالياً." });
    }
  });

  // Protected server-side owner verification route (x-admin-secret OR authenticated Owner VIP account)
  app.post("/api/payments/admin-verify", (req, res) => {
    if (!isAdminAuthorized(req)) {
      res.status(403).json({ error: "غير مصرح لك بتأكيد المدفوعات." });
      return;
    }
    const { ownerHash, requestId, decision, adminNote } = req.body ?? {};
    if (decision !== "approved" && decision !== "rejected") {
      res.status(400).json({ error: "القرار يجب أن يكون approved أو rejected." });
      return;
    }
    const outcome = applyPaymentDecision(
      String(ownerHash || ""),
      String(requestId || ""),
      decision,
      String(adminNote || "")
    );
    if (!outcome.ok) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({ ok: true, request: sanitizePublicRequest(outcome.record), activeUntil: outcome.activeUntil });
  });

  const EXPORT_ROOT_FILES = [
    "index.html",
    "package.json",
    "tsconfig.json",
    "vite.config.ts",
    "metadata.json",
    ".env.example",
    ".gitignore",
    "server.ts",
    "firebase-applet-config.json",
  ];
  const EXPORT_EXCLUDED_DIRS = new Set([
    "node_modules",
    "dist",
    "dev-dist",
    "data",
    ".git",
    ".aistudio",
  ]);
  const isExportExcludedFile = (name: string) =>
    (/^\.env(\.|$)/i.test(name) && name !== ".env.example") ||
    /\.(pem|key|p12|pfx|log)$/i.test(name);
  const EXPORT_README = [
    "# STiMAi — تشغيل التطبيق",
    "",
    "1. فك الضغط أو ضع الملفات في مجلد واحد على جهازك.",
    "2. ثبّت Node.js (الإصدار 20 أو أحدث).",
    "3. افتح الطرفية داخل المجلد واكتب:",
    "   npm install",
    "4. انسخ ملف `.env.example` إلى `.env` وأضف مفتاح `GEMINI_API_KEY`.",
    "5. للتشغيل: npm run dev",
    "6. للبناء والنشر: npm run build && npm start",
    "",
    "ملاحظة أمان: تم استبعاد مجلد `data/` وملف `.env` وأي مفاتيح سرية تلقائياً.",
  ].join("\n");

  const collectSourceFiles = (textOnly: boolean): string[] => {
    const rootDir = __dirname;
    const files: string[] = [];
    for (const rel of EXPORT_ROOT_FILES) {
      const full = path.join(rootDir, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) files.push(rel);
    }
    const textExt = /\.(ts|tsx|js|mjs|jsx|css|html|json|svg|md|txt|example|gitignore)$/i;
    const walk = (relDir: string) => {
      const fullDir = path.join(rootDir, relDir);
      if (!fs.existsSync(fullDir)) return;
      for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
        const entryRel = path.posix.join(relDir.replace(/\\/g, "/"), entry.name);
        if (entry.isDirectory()) {
          if (!EXPORT_EXCLUDED_DIRS.has(entry.name)) walk(entryRel);
        } else if (entry.isFile() && !isExportExcludedFile(entry.name)) {
          if (!textOnly || textExt.test(entry.name)) {
            files.push(entryRel);
          }
        }
      }
    };
    walk("src");
    if (!textOnly) walk("public");
    return files;
  };

  app.get("/api/owner/export-code-status", (req, res) => {
    if (!isAdminAuthorized(req)) {
      res.status(403).json({ error: "غير مصرح." });
      return;
    }
    res.json({
      hidden: ownerCodeExportHidden,
      available: !ownerCodeExportHidden,
    });
  });

  app.post("/api/owner/hide-code-export", (req, res) => {
    if (!isAdminAuthorized(req)) {
      res.status(403).json({ error: "غير مصرح." });
      return;
    }
    ownerCodeExportHidden = true;
    persistAppSettings();
    broadcastOwnerEvent("snapshot");
    res.json({ ok: true, hidden: true, available: false });
  });

  // Owner-only one-time full source text bundle for 1-tap Copy (auto-hidden once copied)
  app.get("/api/owner/export-code-bundle", (req, res) => {
    if (!isAdminAuthorized(req)) {
      res.status(403).json({ error: "غير مصرح بنسخ الكود — سجّل دخولك بحساب المالك أولاً." });
      return;
    }
    if (ownerCodeExportHidden) {
      res.status(410).json({ error: "تم نسخ الكود وإخفاؤه من التطبيق بالفعل." });
      return;
    }
    try {
      const files = collectSourceFiles(true);
      const parts: string[] = [
        `// STiMAi Full Source Code (${files.length} files)`,
        `// ========== FILE: README_RUN.md ==========\n${EXPORT_README}`,
      ];
      for (const rel of files) {
        const content = fs.readFileSync(path.join(__dirname, rel), "utf8");
        parts.push(`\n\n// ========== FILE: ${rel} ==========\n${content}`);
      }
      res.setHeader("Cache-Control", "no-store");
      res.json({
        ok: true,
        fileCount: files.length,
        text: parts.join("\n"),
      });
    } catch (err) {
      console.error("[export-code-bundle] failed:", err);
      res.status(500).json({ error: "تعذر تجهيز نص الكود حالياً." });
    }
  });

  // Owner-only direct full source code ZIP download (excludes secrets, .env, data/, node_modules/, dist/)
  app.get("/api/owner/export-code", async (req, res) => {
    if (!isAdminAuthorized(req)) {
      res.status(403).json({ error: "غير مصرح بتحميل الكود المصدري — سجّل دخولك بحساب المالك أولاً." });
      return;
    }
    if (ownerCodeExportHidden) {
      res.status(410).json({ error: "تم نسخ الكود وإخفاؤه من التطبيق بالفعل." });
      return;
    }
    try {
      const zip = new JSZip();
      for (const rel of collectSourceFiles(false)) {
        zip.file(rel, fs.readFileSync(path.join(__dirname, rel)));
      }
      zip.file("README_RUN.md", EXPORT_README);

      const zipBuffer = await zip.generateAsync({
        type: "nodebuffer",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="stimai-full-source.zip"');
      res.setHeader("Cache-Control", "no-store");
      res.send(zipBuffer);
    } catch (err) {
      console.error("[export-code] failed:", err);
      res.status(500).json({ error: "تعذر تجهيز ملف الكود حالياً." });
    }
  });

  // Signed one-tap confirmation page sent inside the owner's WhatsApp message (GET never mutates state)
  app.get("/api/payments/action", (req, res) => {
    const owner = String(req.query.owner || "");
    const id = String(req.query.id || "");
    const exp = Number(req.query.exp || 0);
    const sig = String(req.query.sig || "");
    if (
      !owner ||
      !id ||
      exp <= Date.now() ||
      !timingSafeSecretMatch(sig, signPaymentValue(`action:${owner}:${id}:${exp}`))
    ) {
      res.status(403).type("html").send(
        `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#030408;color:#f8fafc;font-family:system-ui;padding:32px;text-align:center"><h2>الرابط غير صالح أو منتهي الصلاحية</h2></body></html>`
      );
      return;
    }
    const st = paymentsStore.get(owner);
    const target = st?.requests.find((r) => r.id === id);
    if (!target) {
      res.status(404).type("html").send(
        `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body style="background:#030408;color:#f8fafc;font-family:system-ui;padding:32px;text-align:center"><h2>الطلب غير موجود</h2></body></html>`
      );
      return;
    }
    const receiptImgUrl = target.receiptFile
      ? buildReceiptSignedUrl(getRequestBaseUrl(req), target.receiptFile)
      : "";
    const statusLabel =
      target.status === "approved"
        ? "تمت الموافقة والتفعيل بالفعل ✅"
        : target.status === "rejected"
        ? "تم رفض هذا الطلب ❌"
        : target.status === "cancelled"
        ? "ألغى المشتري هذا الطلب"
        : "في انتظار قرارك";

    res.type("html").send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>مراجعة طلب دفع — STiMAi</title>
</head>
<body style="margin:0;background:#030408;color:#f1f5f9;font-family:system-ui,-apple-system,sans-serif;padding:20px;display:flex;justify-content:center;">
  <div style="width:100%;max-width:440px;background:#0b1020;border:1px solid rgba(99,102,241,.4);border-radius:20px;padding:22px;box-sizing:border-box;">
    <h1 style="margin:0 0 6px;font-size:20px;color:#38bdf8;">هل تريد الموافقة على ${escapeHtmlServer(target.buyerName || "مشتري STiMAi")}؟</h1>
    <p style="margin:0 0 16px;font-size:13px;color:#94a3b8;">الحالة الحالية: <strong>${escapeHtmlServer(statusLabel)}</strong></p>
    <div style="background:#05070e;border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:14px;font-size:14px;line-height:1.9;">
      <div><strong>الاسم:</strong> ${escapeHtmlServer(target.buyerName || "غير محدد")}</div>
      <div><strong>رقم الكاش / المحفظة:</strong> <span dir="ltr" style="color:#34d399;font-weight:800;">${escapeHtmlServer(target.senderPhone)}</span></div>
      <div><strong>رقم المشتري:</strong> <span dir="ltr">${escapeHtmlServer(target.buyerPhone || target.senderPhone)}</span></div>
      <div><strong>المبلغ:</strong> ${escapeHtmlServer(String(target.amountEgp))} ج.م (30 يوم)</div>
      <div><strong>رقم العملية:</strong> <span dir="ltr">${escapeHtmlServer(target.transactionRef)}</span></div>
    </div>
    ${receiptImgUrl ? `<div style="margin-top:14px;"><img src="${escapeHtmlServer(receiptImgUrl)}" alt="صورة الفاتورة" style="width:100%;border-radius:14px;border:1px solid rgba(255,255,255,.15);" /></div>` : ""}
    ${
      target.status === "pending"
        ? `<form method="POST" action="/api/payments/action" style="margin-top:18px;display:flex;gap:10px;">
            <input type="hidden" name="owner" value="${escapeHtmlServer(owner)}" />
            <input type="hidden" name="id" value="${escapeHtmlServer(id)}" />
            <input type="hidden" name="exp" value="${escapeHtmlServer(String(exp))}" />
            <input type="hidden" name="sig" value="${escapeHtmlServer(sig)}" />
            <button name="decision" value="approved" type="submit" style="flex:1;padding:14px;border:0;border-radius:12px;background:#10b981;color:#fff;font-size:15px;font-weight:700;cursor:pointer;">نعم — موافقة وتفعيل شهر ✅</button>
            <button name="decision" value="rejected" type="submit" style="flex:1;padding:14px;border:0;border-radius:12px;background:#ef4444;color:#fff;font-size:15px;font-weight:700;cursor:pointer;">لا — رفض ❌</button>
          </form>`
        : ""
    }
  </div>
</body>
</html>`);
  });

  app.post("/api/payments/action", express.urlencoded({ extended: false }), (req, res) => {
    const owner = String(req.body?.owner || "");
    const id = String(req.body?.id || "");
    const exp = Number(req.body?.exp || 0);
    const sig = String(req.body?.sig || "");
    const decision = String(req.body?.decision || "");
    if (
      !owner ||
      !id ||
      exp <= Date.now() ||
      (decision !== "approved" && decision !== "rejected") ||
      !timingSafeSecretMatch(sig, signPaymentValue(`action:${owner}:${id}:${exp}`))
    ) {
      res.status(403).type("html").send(
        `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body style="background:#030408;color:#f8fafc;font-family:system-ui;padding:32px;text-align:center"><h2>غير مصرح أو الرابط منتهي</h2></body></html>`
      );
      return;
    }
    const outcome = applyPaymentDecision(owner, id, decision);
    const title = outcome.ok
      ? decision === "approved"
        ? "تمت الموافقة وتفعيل الباقة عند المشتري تلقائياً ✅"
        : "تم رفض الطلب ❌"
      : outcome.error;
    res.type("html").send(
      `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#030408;color:#f8fafc;font-family:system-ui;padding:40px;text-align:center"><h2>${escapeHtmlServer(title)}</h2></body></html>`
    );
  });

  // Android TWA / APK Packaging Endpoints (Digital Asset Links + downloadable twa-manifest.json)
  app.get("/.well-known/assetlinks.json", (_req, res) => {
    const packageName = (process.env.ANDROID_PACKAGE_NAME || "com.stimai.app").trim();
    const rawFp = (process.env.ANDROID_SHA256_FINGERPRINT || "").trim();
    const fingerprints = rawFp
      ? rawFp.split(",").map((s) => s.trim()).filter(Boolean)
      : [];
    res.json([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: packageName,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  app.get("/api/apk-manifest", (req, res) => {
    const baseUrl = getRequestBaseUrl(req);
    let host = "example.com";
    try {
      host = new URL(baseUrl).host;
    } catch {
      // Fallback
    }
    const twaManifest = {
      packageId: (process.env.ANDROID_PACKAGE_NAME || "com.stimai.app").trim(),
      host,
      name: "STiMAi",
      launcherName: "STiMAi",
      display: "standalone",
      themeColor: "#030408",
      navigationColor: "#030408",
      navigationColorDark: "#030408",
      backgroundColor: "#030408",
      enableNotifications: true,
      startUrl: "/",
      iconUrl: `${baseUrl}/pwa-512x512.png`,
      maskableIconUrl: `${baseUrl}/pwa-maskable-512x512.png`,
      appVersionName: "1.0.0",
      appVersionCode: 1,
      fallbackType: "customtabs",
      enableSiteSettingsShortcut: true,
      orientation: "portrait",
      webManifestUrl: `${baseUrl}/manifest.webmanifest`,
      signingKey: {
        path: "./android.keystore",
        alias: "stimai",
      },
      generatorApp: "PWABuilder / Bubblewrap",
    };
    res.setHeader("Content-Disposition", 'attachment; filename="twa-manifest.json"');
    res.json(twaManifest);
  });

  // WhatsApp & Facebook Messenger auto-reply webhook removed permanently per owner request.
  app.all("/api/social-webhook", (_req, res) => {
    res.status(410).json({ error: "تم إزالة ميزة الرد التلقائي على واتساب وفيسبوك بالكامل." });
  });

  // Continuous real-time 24kHz 16-bit mono WAV streaming bridge for gapless, zero-stutter HTML <audio> playback
  const STREAM_SAMPLE_RATE = 24000;
  const STREAM_BYTE_RATE = STREAM_SAMPLE_RATE * 2;
  const MAX_STREAM_DATA_BYTES = STREAM_BYTE_RATE * 7200; // 2-hour finite WAV length for Safari + Chrome compatibility
  const ZERO_SILENCE_BUF = Buffer.alloc(STREAM_BYTE_RATE); // shared 1s silence pool

  function buildStreamingWavHeader(): Buffer {
    const h = Buffer.alloc(44);
    h.write("RIFF", 0, "ascii");
    h.writeUInt32LE(36 + MAX_STREAM_DATA_BYTES, 4);
    h.write("WAVE", 8, "ascii");
    h.write("fmt ", 12, "ascii");
    h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20);
    h.writeUInt16LE(1, 22);
    h.writeUInt32LE(STREAM_SAMPLE_RATE, 24);
    h.writeUInt32LE(STREAM_BYTE_RATE, 28);
    h.writeUInt16LE(2, 32);
    h.writeUInt16LE(16, 34);
    h.write("data", 36, "ascii");
    h.writeUInt32LE(MAX_STREAM_DATA_BYTES, 40);
    return h;
  }

  function processGeminiPcmAndEnv(
    base64: string,
    gain = 1.08
  ): { pcm: Buffer; env: number[] } {
    const raw = Buffer.from(base64, "base64");
    const usable = raw.length - (raw.length % 2);
    const out = Buffer.allocUnsafe(usable);
    const totalSamples = usable / 2;
    const frameSamples = 480; // 20ms at 24kHz (50Hz lip-sync envelope)
    const env: number[] = [];
    let sumSq = 0;
    let cnt = 0;
    for (let i = 0; i < totalSamples; i++) {
      const s = raw.readInt16LE(i * 2) / 32768;
      const limited = Math.tanh(s * gain);
      out.writeInt16LE(Math.round(limited * 32000), i * 2);
      sumSq += s * s;
      cnt++;
      if (cnt >= frameSamples) {
        const rms = Math.sqrt(sumSq / cnt);
        env.push(rms < 0.012 ? 0 : Math.min(1, Math.pow((rms - 0.012) / 0.13, 0.62)));
        sumSq = 0;
        cnt = 0;
      }
    }
    if (cnt > 0) {
      const rms = Math.sqrt(sumSq / cnt);
      env.push(rms < 0.012 ? 0 : Math.min(1, Math.pow((rms - 0.012) / 0.13, 0.62)));
    }
    return { pcm: out, env };
  }

  interface QueuedPcmItem {
    pcm: Buffer;
    env: number[];
  }

  interface LiveAudioStream {
    id: string;
    res: express.Response | null;
    queue: QueuedPcmItem[];
    bytesWritten: number;
    startedAtNs: bigint;
    timer: NodeJS.Timeout | null;
    wsCount: number;
    createdAtMs: number;
    turnActive: boolean;
    turnBuffering: boolean;
    turnBufferedBytes: number;
    turnBufferStartedMs: number;
    confirmedByClient: boolean;
    lastEnvSentCursor: number;
    lastPcmArrivedMs: number;
    onMeta: ((meta: { t0: number; t1: number; env: number[] }) => void) | null;
  }

  const liveAudioStreams = new Map<string, LiveAudioStream>();
  // Measured gemini-4-live gap after initial ~370ms burst is ~547ms; buffering 500ms
  // bridges that gap so playback runs in one unbroken continuous stream with zero stalls.
  const TURN_START_BUFFER_BYTES = Math.floor(STREAM_BYTE_RATE * 0.44);
  const TURN_START_MAX_WAIT_MS = 720;

  function getOrCreateAudioStream(streamId: string): LiveAudioStream {
    const existing = liveAudioStreams.get(streamId);
    if (existing) return existing;
    const created: LiveAudioStream = {
      id: streamId,
      res: null,
      queue: [],
      bytesWritten: 0,
      startedAtNs: 0n,
      timer: null,
      wsCount: 0,
      createdAtMs: Date.now(),
      turnActive: false,
      turnBuffering: false,
      turnBufferedBytes: 0,
      turnBufferStartedMs: 0,
      confirmedByClient: false,
      lastEnvSentCursor: 0,
      lastPcmArrivedMs: 0,
      onMeta: null,
    };
    liveAudioStreams.set(streamId, created);
    return created;
  }

  function destroyAudioStream(streamId: string) {
    const s = liveAudioStreams.get(streamId);
    if (!s) return;
    if (s.timer) {
      clearInterval(s.timer);
      s.timer = null;
    }
    s.queue = [];
    s.onMeta = null;
    if (s.res && !s.res.writableEnded) {
      try {
        s.res.end();
      } catch {
        // Ignore end errors
      }
    }
    s.res = null;
    liveAudioStreams.delete(streamId);
  }

  function getStreamElapsedSec(s: LiveAudioStream): number {
    if (!s.startedAtNs) return 0;
    return Math.max(0, Number(process.hrtime.bigint() - s.startedAtNs) / 1e9);
  }

  function flushStreamWrite(s: LiveAudioStream): number {
    if (!s.res || s.res.writableEnded) return s.bytesWritten;
    if (s.turnBuffering) {
      const waitedMs = Date.now() - s.turnBufferStartedMs;
      if (s.turnBufferedBytes < TURN_START_BUFFER_BYTES && waitedMs < TURN_START_MAX_WAIT_MS) {
        return s.bytesWritten;
      }
      s.turnBuffering = false;
    }
    while (s.queue.length > 0) {
      const item = s.queue.shift()!;
      if (item.pcm.length > 0) {
        const t0 = s.bytesWritten / STREAM_BYTE_RATE;
        s.res.write(item.pcm);
        s.bytesWritten += item.pcm.length;
        s.turnBufferedBytes = Math.max(0, s.turnBufferedBytes - item.pcm.length);
        const t1 = s.bytesWritten / STREAM_BYTE_RATE;
        s.onMeta?.({ t0, t1, env: item.env });
      }
    }
    return s.bytesWritten;
  }

  // Sweep orphaned streams if client opened HTTP without WS or vice versa
  setInterval(() => {
    const now = Date.now();
    for (const [id, s] of liveAudioStreams) {
      if (s.wsCount <= 0 && !s.res && now - s.createdAtMs > 20000) {
        destroyAudioStream(id);
      } else if (s.wsCount <= 0 && now - s.createdAtMs > 30000 && !s.lastPcmArrivedMs) {
        destroyAudioStream(id);
      }
    }
  }, 15000);

  app.get("/api/live-stream/:streamId", (req, res) => {
    const streamId = String(req.params.streamId || "");
    if (!/^[a-zA-Z0-9_-]{12,64}$/.test(streamId)) {
      res.status(400).end();
      return;
    }
    // Reply cleanly to iOS Safari / WebKit Range probes without tearing down an active live stream
    const rangeHeader = String(req.headers.range || "");
    if (/bytes=0-1\b/i.test(rangeHeader)) {
      const hdr = buildStreamingWavHeader();
      res.status(206);
      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Content-Range", `bytes 0-1/${44 + MAX_STREAM_DATA_BYTES}`);
      res.setHeader("Content-Length", "2");
      res.setHeader("Cache-Control", "no-store, no-transform");
      res.end(hdr.subarray(0, 2));
      return;
    }

    const stream = getOrCreateAudioStream(streamId);
    if (stream.res && !stream.res.writableEnded) {
      try {
        stream.res.end();
      } catch {
        // Ignore previous stream close
      }
    }
    if (stream.timer) {
      clearInterval(stream.timer);
      stream.timer = null;
    }

    req.socket.setNoDelay(true);
    res.setHeader("Content-Type", "audio/wav");
    res.setHeader("Accept-Ranges", "none");
    res.setHeader("Cache-Control", "no-store, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.flushHeaders?.();

    stream.res = res;
    stream.bytesWritten = 0;
    stream.startedAtNs = process.hrtime.bigint();

    // Send 44-byte WAV header + 160ms initial prime to flush proxy buffers cleanly
    const primeBytes = 7680; // 160ms at 48KB/s
    res.write(buildStreamingWavHeader());
    res.write(ZERO_SILENCE_BUF.subarray(0, primeBytes));
    stream.bytesWritten = primeBytes;
    flushStreamWrite(stream);

    // Monotonic 20ms pacing loop:
    // - Keeps audio pipeline 100% live with 80ms silence lead when idle or while buffering turn start
    // - Never injects silence inside an active speaking burst (waits up to 700ms for next Gemini chunk)
    stream.timer = setInterval(() => {
      if (!stream.res || stream.res.writableEnded) {
        if (stream.timer) {
          clearInterval(stream.timer);
          stream.timer = null;
        }
        return;
      }
      flushStreamWrite(stream);
      if (
        stream.turnActive &&
        !stream.turnBuffering &&
        Date.now() - stream.lastPcmArrivedMs < 700
      ) {
        return;
      }
      const elapsedSec = getStreamElapsedSec(stream);
      let targetBytes = Math.floor((elapsedSec + 0.08) * STREAM_BYTE_RATE);
      targetBytes -= targetBytes % 2;
      if (stream.bytesWritten < targetBytes) {
        const deficit = targetBytes - stream.bytesWritten;
        const padLen = Math.min(deficit, ZERO_SILENCE_BUF.length);
        const evenPad = padLen - (padLen % 2);
        if (evenPad > 0) {
          stream.res.write(ZERO_SILENCE_BUF.subarray(0, evenPad));
          stream.bytesWritten += evenPad;
        }
      }
    }, 20);

    req.on("close", () => {
      if (stream.res === res) {
        if (stream.timer) {
          clearInterval(stream.timer);
          stream.timer = null;
        }
        stream.res = null;
        if (stream.wsCount <= 0) {
          destroyAudioStream(streamId);
        }
      }
    });
  });

  const server = http.createServer(app);

  // WebSocket Server for Live STiMAi (real-time bidirectional audio with gemini-4-live)
  const wss = new WebSocketServer({ server, path: "/live" });

  const SILENT_PCM_16K_B64 = Buffer.alloc(640).toString("base64");

  wss.on("connection", async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || "/live", `http://${req.headers.host || "localhost"}`);
    const wsOwnerToken = reqUrl.searchParams.get("ownerToken") || "";
    const characterParam = reqUrl.searchParams.get("character") || "";
    // Normal Live Voice Circle (no character param) is FREE; Interactive Characters require 30-day paid plan
    if (characterParam && !isPaidSubscriptionActive(req, wsOwnerToken)) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(PAYMENT_REQUIRED_PAYLOAD));
      }
      clientWs.close(4402, "PAYMENT_REQUIRED");
      return;
    }
    const language = reqUrl.searchParams.get("lang") || "ar-eg";
    const genderParam = reqUrl.searchParams.get("gender") === "male" ? "male" : "female";
    const streamIdParam = reqUrl.searchParams.get("streamId") || "";
    const validStreamId = /^[a-zA-Z0-9_-]{12,64}$/.test(streamIdParam) ? streamIdParam : "";
    const audioStream = validStreamId ? getOrCreateAudioStream(validStreamId) : null;
    if (audioStream) {
      audioStream.wsCount += 1;
    }

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;
    let lastClientActivity = Date.now();
    const pendingMessages: Array<{ audio?: string; text?: string }> = [];

    const safeSend = (data: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(data));
      }
    };

    if (audioStream) {
      audioStream.onMeta = (audioMeta) => {
        safeSend({ audioMeta });
      };
    }

    const pingInterval = setInterval(() => {
      if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
      try {
        clientWs.ping();
      } catch {
        // Ignore ping errors
      }
      // Prevent Gemini Live 1008 inactivity timeout when mic is muted or paused
      if (session && Date.now() - lastClientActivity >= 3500) {
        try {
          session.sendRealtimeInput({
            audio: { data: SILENT_PCM_16K_B64, mimeType: "audio/pcm;rate=16000" },
          });
          lastClientActivity = Date.now();
        } catch {
          // Ignore keepalive error
        }
      }
    }, 3500);

    clientWs.on("message", (raw) => {
      if (isClosed) return;
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.ping) {
          safeSend({ pong: 1 });
          return;
        }
        if (msg.streamOk) {
          if (audioStream) {
            audioStream.confirmedByClient = true;
          }
          return;
        }
        if (msg.streamFail) {
          if (audioStream) {
            audioStream.confirmedByClient = false;
          }
          return;
        }
        if (!session) {
          if (pendingMessages.length < 30 && (msg.audio || msg.text)) {
            pendingMessages.push(msg);
          }
          return;
        }
        if (msg.audio) {
          lastClientActivity = Date.now();
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (msg.text) {
          lastClientActivity = Date.now();
          session.sendRealtimeInput({
            text: String(msg.text),
          });
        } else if (msg.audioEnd) {
          lastClientActivity = Date.now();
          session.sendRealtimeInput({ audioStreamEnd: true });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    clientWs.on("close", () => {
      isClosed = true;
      clearInterval(pingInterval);
      if (audioStream) {
        audioStream.onMeta = null;
        audioStream.wsCount = Math.max(0, audioStream.wsCount - 1);
        if (audioStream.wsCount <= 0 && !audioStream.res) {
          destroyAudioStream(audioStream.id);
        }
      }
      try {
        session?.close();
      } catch {
        // Ignore close error
      }
      session = null;
    });

    try {
      const voiceName = await resolveVoiceForGender(genderParam, language, characterParam);
      if (isClosed) {
        clearInterval(pingInterval);
        return;
      }

      session = await liveAi.live.connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          realtimeInputConfig: {
            automaticActivityDetection: {
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
              prefixPaddingMs: 30,
              silenceDurationMs: 120,
            },
          },
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction: buildLiveSystemInstruction(language, genderParam, characterParam),
        },
        callbacks: {
          onopen: () => {},
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeSend({ inputTranscript: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              if (audioStream) {
                const cursorSec = audioStream.bytesWritten / STREAM_BYTE_RATE;
                safeSend({
                  outputTranscript: content.outputTranscription.text,
                  t0: cursorSec,
                });
              } else {
                safeSend({ outputTranscript: content.outputTranscription.text });
              }
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                // Only route PCM through the continuous HTTP stream once the client CONFIRMED hardware playback is advancing!
                // Otherwise send directly over WS so the client plays an unbroken loud WAV Blob immediately — NEVER silent!
                if (audioStream && audioStream.confirmedByClient && audioStream.res && !audioStream.res.writableEnded) {
                  const { pcm, env } = processGeminiPcmAndEnv(part.inlineData.data, 1.08);
                  if (pcm.length > 0) {
                    if (!audioStream.turnActive) {
                      audioStream.turnActive = true;
                      audioStream.turnBuffering = true;
                      audioStream.turnBufferedBytes = 0;
                      audioStream.turnBufferStartedMs = Date.now();
                    }
                    audioStream.queue.push({ pcm, env });
                    audioStream.turnBufferedBytes += pcm.length;
                    audioStream.lastPcmArrivedMs = Date.now();
                    flushStreamWrite(audioStream);
                  }
                } else {
                  safeSend({ audio: part.inlineData.data });
                }
              }
            }
            if (content?.interrupted) {
              if (audioStream) {
                audioStream.queue = [];
                audioStream.turnActive = false;
                audioStream.turnBuffering = false;
                audioStream.turnBufferedBytes = 0;
              }
              safeSend({ interrupted: true });
            }
            if (content?.turnComplete) {
              if (audioStream) {
                audioStream.turnBuffering = false;
                audioStream.turnActive = false;
                audioStream.turnBufferedBytes = 0;
                flushStreamWrite(audioStream);
              }
              safeSend({ turnComplete: true });
            }
          },
          onerror: (err) => {
            safeSend({ error: extractApiErrorMessage(err) });
          },
          onclose: (evt) => {
            if (!isClosed) {
              safeSend({
                closed: true,
                code: evt?.code,
                reason: evt?.reason,
              });
            }
          },
        },
      });

      if (isClosed) {
        try {
          session.close();
        } catch {
          // Ignore close error
        }
        return;
      }

      // Flush any early frames and notify client that live session is ready
      for (const msg of pendingMessages.splice(0)) {
        if (msg.audio) {
          lastClientActivity = Date.now();
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (msg.text) {
          lastClientActivity = Date.now();
          session.sendRealtimeInput({
            text: String(msg.text),
          });
        }
      }
      safeSend({ ready: true, voiceName });
    } catch (err) {
      clearInterval(pingInterval);
      safeSend({ error: extractApiErrorMessage(err) });
      clientWs.close();
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`STiMAi server running at http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error("Failed to start STiMAi server:", err);
  process.exit(1);
});
