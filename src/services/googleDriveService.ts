export interface GoogleDrivePickedItem {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
}

export class DriveAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthError';
  }
}

const SUPPORTED_DRIVE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

let gapiLoaderPromise: Promise<void> | null = null;

/**
 * Loads Google API JS client and Picker module cleanly on-demand.
 */
function ensureGooglePickerLoaded(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Picker chỉ khả dụng trên trình duyệt.'));
  }

  const w = window as any;
  if (w.google?.picker && w.gapi) {
    return Promise.resolve();
  }

  if (gapiLoaderPromise) return gapiLoaderPromise;

  gapiLoaderPromise = new Promise<void>((resolve, reject) => {
    const loadPickerModule = () => {
      const gapi = (window as any).gapi;
      if (!gapi?.load) {
        reject(new Error('Không khởi tạo được Google API client.'));
        return;
      }
      gapi.load('picker', {
        callback: () => resolve(),
        onerror: () => reject(new Error('Không tải được Google Picker.')),
      });
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://apis.google.com/js/api.js"]'
    );
    if (existingScript) {
      if ((window as any).gapi) {
        loadPickerModule();
      } else {
        existingScript.addEventListener('load', loadPickerModule, { once: true });
        existingScript.addEventListener(
          'error',
          () => reject(new Error('Không thể tải thư viện Google Picker.')),
          { once: true }
        );
      }
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = loadPickerModule;
    script.onerror = () => reject(new Error('Không thể kết nối tới apis.google.com để mở Google Picker.'));
    document.head.appendChild(script);
  }).catch((err) => {
    gapiLoaderPromise = null;
    throw err;
  });

  return gapiLoaderPromise;
}

function getPickerOrigin(): string {
  if (typeof window === 'undefined') return '';
  const ancestors = (window.location as any).ancestorOrigins;
  if (ancestors && ancestors.length > 0) {
    return ancestors[ancestors.length - 1];
  }
  return window.location.origin;
}

/**
 * Opens Google Picker to choose a Google Drive folder containing student OMR sheets.
 * Uses user OAuth token without developer API key per Workspace Picker specification.
 */
export async function pickGoogleDriveFolder(
  accessToken: string
): Promise<GoogleDrivePickedItem | null> {
  await ensureGooglePickerLoaded();
  const google = (window as any).google;
  if (!google?.picker) {
    throw new Error('Google Picker chưa sẵn sàng.');
  }

  return new Promise<GoogleDrivePickedItem | null>((resolve) => {
    const docsView = new google.picker.DocsView(google.picker.ViewId.FOLDERS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setMimeTypes('application/vnd.google-apps.folder');

    const picker = new google.picker.PickerBuilder()
      .addView(docsView)
      .setTitle('Chọn thư mục Google Drive chứa bài thi OMR')
      .setLocale('vi')
      .setOAuthToken(accessToken)
      .setOrigin(getPickerOrigin())
      .setCallback((data: any) => {
        if (data.action === google.picker.Action.PICKED && Array.isArray(data.docs) && data.docs[0]) {
          const doc = data.docs[0];
          resolve({
            id: doc.id,
            name: doc.name || 'Thư mục Google Drive',
            mimeType: doc.mimeType || 'application/vnd.google-apps.folder',
          });
        } else if (data.action === google.picker.Action.CANCEL) {
          resolve(null);
        }
      })
      .build();

    picker.setVisible(true);
  });
}

/**
 * Opens Google Picker to multi-select specific JPG/PNG/WEBP/PDF files from Google Drive.
 */
export async function pickGoogleDriveFiles(
  accessToken: string
): Promise<GoogleDrivePickedItem[]> {
  await ensureGooglePickerLoaded();
  const google = (window as any).google;
  if (!google?.picker) {
    throw new Error('Google Picker chưa sẵn sàng.');
  }

  return new Promise<GoogleDrivePickedItem[]>((resolve) => {
    const docsView = new google.picker.DocsView(google.picker.ViewId.DOCS)
      .setIncludeFolders(true)
      .setMimeTypes('image/jpeg,image/png,image/webp,application/pdf');

    const picker = new google.picker.PickerBuilder()
      .addView(docsView)
      .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
      .setTitle('Chọn ảnh hoặc file PDF bài thi từ Google Drive')
      .setLocale('vi')
      .setOAuthToken(accessToken)
      .setOrigin(getPickerOrigin())
      .setCallback((data: any) => {
        if (data.action === google.picker.Action.PICKED && Array.isArray(data.docs)) {
          resolve(
            data.docs.map((doc: any) => ({
              id: doc.id,
              name: doc.name || 'sheet',
              mimeType: doc.mimeType || '',
              size: doc.sizeBytes ? Number(doc.sizeBytes) : undefined,
            }))
          );
        } else if (data.action === google.picker.Action.CANCEL) {
          resolve([]);
        }
      })
      .build();

    picker.setVisible(true);
  });
}

/**
 * Lists all supported image (.jpg, .jpeg, .png, .webp) and PDF (.pdf) files inside
 * a user-authorized Google Drive folder (single level, sorted cleanly by name).
 */
export async function listSupportedFilesInDriveFolder(
  accessToken: string,
  folderId: string
): Promise<GoogleDrivePickedItem[]> {
  const escapedId = folderId.replace(/'/g, "\\'");
  const mimeClause = Array.from(SUPPORTED_DRIVE_MIME_TYPES)
    .map((m) => `mimeType='${m}'`)
    .join(' or ');
  const query = `'${escapedId}' in parents and trashed = false and (${mimeClause})`;

  const results: GoogleDrivePickedItem[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      q: query,
      fields: 'nextPageToken,files(id,name,mimeType,size)',
      orderBy: 'name',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (res.status === 401 || res.status === 403) {
      throw new DriveAuthError(
        'Phiên kết nối Google Drive đã hết hạn hoặc chưa đủ quyền đọc thư mục. Vui lòng kết nối lại Google Drive.'
      );
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Lỗi đọc thư mục Google Drive (${res.status}): ${errText || res.statusText}`);
    }

    const data = await res.json();
    const files = Array.isArray(data.files) ? data.files : [];
    for (const f of files) {
      results.push({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        size: f.size ? Number(f.size) : undefined,
      });
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return results;
}

/**
 * Downloads an image or PDF file from Google Drive using Bearer token into a Blob.
 */
export async function downloadDriveFileBlob(
  accessToken: string,
  fileId: string
): Promise<Blob> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media&supportsAllDrives=true`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new DriveAuthError(
      'Phiên Google Drive đã hết hạn hoặc quyền truy cập bị thu hồi. Vui lòng kết nối lại Google Drive.'
    );
  }

  if (!res.ok) {
    throw new Error(`Không tải được tệp từ Google Drive (HTTP ${res.status}).`);
  }

  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Tệp tải về từ Google Drive bị rỗng.');
  }
  return blob;
}
