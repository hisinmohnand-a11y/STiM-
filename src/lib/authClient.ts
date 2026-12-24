export interface UserAccount {
  id: string;
  name: string;
  phone: string;
  isOwnerVip: boolean;
  hasRecoveryPin: boolean;
  createdAt: number;
}

export interface AccountPaymentOrder {
  id: string;
  shortCode?: string;
  ownerHash?: string;
  buyerName?: string;
  buyerPhone?: string;
  planId: string;
  durationId?: string;
  durationDays?: number;
  amountEgp: number;
  senderPhone: string;
  transactionRef: string;
  hasReceipt?: boolean;
  receiptUrl?: string;
  whatsappSent?: boolean;
  gmailSent?: boolean;
  note?: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  adminNote?: string;
  createdAt: number;
  updatedAt: number;
}

// Keep any Bearer session token strictly in React/JS memory (HttpOnly cookie handles reload persistence).
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token && token.length >= 24 ? token : null;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

export function readStoredOwnerToken(): string | null {
  try {
    const local = localStorage.getItem("stimai_social_owner_token");
    if (local && local.length >= 16) return local;
  } catch {
    // Ignore storage error
  }
  try {
    const match = document.cookie.match(/(?:^|;\s*)stimai_owner_tok=([^;]+)/);
    if (match) {
      const tok = decodeURIComponent(match[1]);
      if (tok && tok.length >= 16) return tok;
    }
  } catch {
    // Ignore cookie error
  }
  return null;
}

export function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Requested-With": "STiMAi",
    ...(extra || {}),
  };
  if (memorySessionToken) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }
  const ownerTok = readStoredOwnerToken();
  if (ownerTok && !headers["X-Owner-Token"]) {
    headers["X-Owner-Token"] = ownerTok;
  }
  return headers;
}

export function authFetch(url: string, init?: RequestInit): Promise<Response> {
  const baseHeaders = authHeaders(
    init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
      ? (init.headers as Record<string, string>)
      : undefined
  );
  return fetch(url, {
    credentials: "include",
    ...init,
    headers: baseHeaders,
  });
}

export async function compressReceiptImage(
  file: File
): Promise<{ mimeType: string; data: string; previewUrl: string }> {
  if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
    throw new Error("من فضلك اختر صورة بصيغة JPG أو PNG أو WEBP فقط.");
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error("حجم الصورة كبير جداً (الحد الأقصى 12 ميجابايت).");
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذر قراءة صورة الإيصال."));
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const img = new Image();
      img.onerror = () => reject(new Error("الملف المختار ليس صورة صالحة."));
      img.onload = () => {
        const maxSide = 1280;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxSide || h > maxSide) {
          const ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("تعذر معالجة الصورة."));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.82);
        const commaIdx = compressedDataUrl.indexOf(",");
        resolve({
          mimeType: "image/jpeg",
          data: commaIdx >= 0 ? compressedDataUrl.slice(commaIdx + 1) : compressedDataUrl,
          previewUrl: compressedDataUrl,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
