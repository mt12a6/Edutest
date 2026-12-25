import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import fileConfig from '../../firebase-applet-config.json';
import {
  isFirestoreQuotaCooldownActive,
  isQuotaExceededError,
  markFirestoreQuotaExceeded,
} from './firestoreErrors';

// Support both firebase-applet-config.json and VITE_ environment variables (for Vercel deployment)
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || fileConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || fileConfig.authDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || fileConfig.projectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || fileConfig.storageBucket,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || fileConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || fileConfig.appId,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || fileConfig.measurementId,
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID || (fileConfig as any).firestoreDatabaseId || 'ai-studio-386028a1-6798-4f45-8bc3-5d3485253eed'
};

// Initialize Firebase App
export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

// Initialize Firestore: connect to the provisioned database ID
const targetDatabaseId = firebaseConfig.firestoreDatabaseId || 'ai-studio-386028a1-6798-4f45-8bc3-5d3485253eed';
export const db = (targetDatabaseId && targetDatabaseId !== '(default)')
  ? getFirestore(app, targetDatabaseId) 
  : getFirestore(app);

// Initialize Firebase Auth with standard profile/email permissions (avoid 403 access_denied in test mode)
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
];

export const GOOGLE_DRIVE_OMR_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
];

// Dedicated provider for optional Google Workspace export & Drive OMR batch grading requested on-demand
export function getGoogleWorkspaceProvider(extraScopes?: string[]): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  const merged = new Set([...GOOGLE_WORKSPACE_SCOPES, ...(extraScopes || [])]);
  merged.forEach((scope) => provider.addScope(scope));
  provider.setCustomParameters({
    prompt: 'consent',
  });
  return provider;
}

// Test connection to Firestore on boot as mandated by Firebase skill
export async function testConnection() {
  try {
    if (isFirestoreQuotaCooldownActive()) return;
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return;
    }
    if (isQuotaExceededError(error)) {
      markFirestoreQuotaExceeded();
    }
  }
}

// Execute connection test
testConnection();
