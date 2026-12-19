/**
 * Typed client for the independent /api/ai-classroom/* backend endpoints.
 * Falls back gracefully when running offline or on static hosts.
 */

import {
  DataRetentionPolicyRecord,
  DatasetVersionRecord,
  GestureDatasetSample,
  ModelVersionRecord,
  MultimodalFrameInput,
  MultimodalFusionResult,
} from '../types/multimodal';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data as T;
  } catch {
    return null;
  }
}

export async function fetchMultimodalApiStatus() {
  return requestJson<{
    status: string;
    modelVersion: string;
    datasetVersion: string;
    privacy: {
      storeClassroomVideo: boolean;
      storeFaceBiometrics: boolean;
      encryptionConfigured: boolean;
    };
  }>('/api/ai-classroom/status');
}

export async function fetchServerModelVersions(): Promise<ModelVersionRecord[] | null> {
  const res = await requestJson<{ models: ModelVersionRecord[] }>('/api/ai-classroom/model-versions');
  return res?.models || null;
}

export async function fetchServerDatasets(): Promise<{
  versions: DatasetVersionRecord[];
  samples: GestureDatasetSample[];
} | null> {
  return requestJson('/api/ai-classroom/datasets');
}

export async function submitServerGestureSample(
  sample: Partial<GestureDatasetSample>,
  role: 'teacher' | 'admin'
) {
  return requestJson<{ success: boolean; sample?: GestureDatasetSample; error?: string }>(
    '/api/ai-classroom/datasets/gesture-samples',
    {
      method: 'POST',
      headers: { 'x-edutest-role': role },
      body: JSON.stringify(sample),
    }
  );
}

export async function sealEncryptedBackup(
  payload: unknown,
  role: 'teacher' | 'admin'
): Promise<{ iv: string; authTag: string; ciphertext: string; algorithm: string } | null> {
  const res = await requestJson<{
    success: boolean;
    envelope?: { iv: string; authTag: string; ciphertext: string; algorithm: string };
  }>('/api/ai-classroom/encryption/seal', {
    method: 'POST',
    headers: { 'x-edutest-role': role },
    body: JSON.stringify({ payload }),
  });
  return res?.envelope || null;
}

export async function runServerFusion(
  frame: MultimodalFrameInput,
  role: 'teacher' | 'admin'
): Promise<MultimodalFusionResult | null> {
  const res = await requestJson<{ success: boolean; result?: MultimodalFusionResult }>(
    '/api/ai-classroom/fuse',
    {
      method: 'POST',
      headers: { 'x-edutest-role': role },
      body: JSON.stringify(frame),
    }
  );
  return res?.result || null;
}

export async function syncRetentionPolicyToServer(
  policy: Partial<DataRetentionPolicyRecord>,
  role: 'teacher' | 'admin'
) {
  return requestJson<{ success: boolean; policy?: DataRetentionPolicyRecord }>(
    '/api/ai-classroom/retention-policy',
    {
      method: 'PUT',
      headers: { 'x-edutest-role': role },
      body: JSON.stringify(policy),
    }
  );
}
