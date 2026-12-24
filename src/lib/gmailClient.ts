import { getApps, initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from "firebase/auth";
import firebaseConfig from "../../firebase-applet-config.json";
import { authHeaders, getMemorySessionToken } from "./authClient";

export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.send"];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
// Keep OAuth access token strictly in memory — never persist in localStorage or sessionStorage.
let cachedAccessToken: string | null = null;

export const initGmailAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      if (!user) cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const signInWithGoogleForGmail = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("لم يتم الحصول على تصريح Gmail من Google.");
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getGmailAccessToken = (): string | null => cachedAccessToken;

export const clearGmailAccessToken = () => {
  cachedAccessToken = null;
};

export const logoutGmail = async () => {
  cachedAccessToken = null;
  await auth.signOut();
};

export const sendPaymentAlertViaGmail = async (
  accessToken: string,
  requestId: string,
  ownerToken: string
): Promise<{ ok: boolean; status: number; message?: string; error?: string }> => {
  const acctTok = getMemorySessionToken();
  const res = await fetch("/api/payments/notify-gmail", {
    method: "POST",
    credentials: "include",
    headers: {
      ...authHeaders(),
      ...(acctTok ? { "X-Account-Token": acctTok } : {}),
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ requestId, ownerToken }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };
  return {
    ok: Boolean(res.ok && data.ok),
    status: res.status,
    message: data.message,
    error: data.error,
  };
};
