import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, Auth } from "firebase/auth";
import { getFirestore, Firestore } from "firebase/firestore";

const envConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "",
};

export const isFirebaseEnvConfigured = Boolean(
  envConfig.apiKey && envConfig.projectId && envConfig.apiKey !== "undefined"
);

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function getFirebaseServices(customConfig?: Record<string, string>): {
  app: FirebaseApp | null;
  auth: Auth | null;
  db: Firestore | null;
  googleProvider: GoogleAuthProvider;
} {
  const googleProvider = new GoogleAuthProvider();
  const cfg = customConfig?.apiKey && customConfig?.projectId ? customConfig : envConfig;

  if (!cfg.apiKey || !cfg.projectId) {
    return { app: null, auth: null, db: null, googleProvider };
  }

  try {
    if (!appInstance) {
      appInstance = getApps().length > 0 ? getApp() : initializeApp(cfg);
      authInstance = getAuth(appInstance);
      dbInstance = getFirestore(appInstance);
    }
    return {
      app: appInstance,
      auth: authInstance,
      db: dbInstance,
      googleProvider,
    };
  } catch (err) {
    console.error("Erro ao inicializar Firebase:", err);
    return { app: null, auth: null, db: null, googleProvider };
  }
}
