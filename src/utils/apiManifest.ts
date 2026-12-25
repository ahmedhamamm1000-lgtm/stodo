// Shared pure-TypeScript builder for the single unified JSON connection config.
// Used identically by both the Express backend (GET /api/ai/manifest) and the React UI.

export interface ApiEndpointSpec {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  url: string;
  authRequired: boolean;
  description: string;
  contentType?: string;
  headers?: Record<string, string>;
  queryParams?: Record<string, string>;
  body?: Record<string, unknown>;
  responseExample?: Record<string, unknown>;
  curl?: string;
}

export interface FullApiManifest {
  schemaVersion: string;
  platform: {
    name: string;
    nameEn: string;
    role: string;
  };
  connection: {
    baseUrl: string;
    apiKey: string;
    apiKeyLength: number;
    viewerUrl: string;
    manifestUrl: string;
    authentication: {
      methods: string[];
      recommendedHeader: Record<string, string>;
      bearerHeader: Record<string, string>;
      queryParam: string;
      note: string;
    };
  };
  limits: {
    maxFileSizeBytes: number;
    maxFileSizeMB: number;
    maxFilesPerUpload: number;
    chunkSizeBytes: number;
    chunkSizeMB: number;
    maxMemoryKeyLength: number;
    maxMemoryValueLength: number;
    streamingRangeRequests: boolean;
  };
  supportedFormats: {
    audio: string[];
    video: string[];
    image: string[];
    document: string[];
  };
  quickInstructions: string[];
  endpoints: {
    manifest: ApiEndpointSpec;
    files: {
      list: ApiEndpointSpec;
      getById: ApiEndpointSpec;
      upload: ApiEndpointSpec;
      importUrl: ApiEndpointSpec;
      delete: ApiEndpointSpec;
      streamOrView: ApiEndpointSpec;
      download: ApiEndpointSpec;
    };
    chunkedUpload: {
      init: ApiEndpointSpec;
      uploadChunk: ApiEndpointSpec;
      complete: ApiEndpointSpec;
      cancel: ApiEndpointSpec;
    };
    search: {
      voiceSearch: ApiEndpointSpec;
      voiceSearchPublic: ApiEndpointSpec;
      searchAllFiles: ApiEndpointSpec;
    };
    esp32: {
      allMedia: ApiEndpointSpec;
      random: ApiEndpointSpec;
      publicList: ApiEndpointSpec;
      publicRandom: ApiEndpointSpec;
    };
    manage: {
      updateItem: ApiEndpointSpec;
      deleteItem: ApiEndpointSpec;
      reorder: ApiEndpointSpec;
      bulkAction: ApiEndpointSpec;
    };
    memory: {
      list: ApiEndpointSpec;
      getByKey: ApiEndpointSpec;
      save: ApiEndpointSpec;
      delete: ApiEndpointSpec;
    };
  };
  examples: {
    curlUploadAnyFile: string;
    curlUploadImage: string;
    curlUploadVideo: string;
    curlImportFromUrl: string;
    curlListFiles: string;
    curlVoiceSearch: string;
    curlSaveMemory: string;
    curlReadMemory: string;
    javascriptFetchList: string;
    javascriptUploadFile: string;
  };
}

export function buildFullApiManifest(rawBaseUrl: string, apiKey: string): FullApiManifest {
  const base = rawBaseUrl.replace(/\/+$/, '');
  const key = apiKey.trim();
  const encodedKey = encodeURIComponent(key);
  const authHeader = { 'X-API-Key': key };

  return {
    schemaVersion: '1.0',
    platform: {
      name: 'موجة صوت',
      nameEn: 'Mawjat Sawt AI Storage & ESP32 Hub',
      role: 'منصة سحابية موحدة لتخزين وبث الصوتيات والفيديوهات والصور والمستندات، مع ذاكرة نصية للذكاء الاصطناعي وبحث صوتي ذكي لقطعة ESP32.',
    },
    connection: {
      baseUrl: base,
      apiKey: key,
      apiKeyLength: key.length,
      viewerUrl: `${base}/?code=${encodedKey}`,
      manifestUrl: `${base}/api/ai/manifest?key=${encodedKey}`,
      authentication: {
        methods: [
          'Header: X-API-Key: <apiKey> (الأفضل والأكثر أماناً)',
          'Header: Authorization: Bearer <apiKey>',
          'Query Parameter: ?key=<apiKey>',
        ],
        recommendedHeader: { 'X-API-Key': key },
        bearerHeader: { Authorization: `Bearer ${key}` },
        queryParam: `?key=${encodedKey}`,
        note: 'يمكن للذكاء الاصطناعي استخدام نفس الرمز لكل عمليات الرفع والاستلام والبحث والحذف والذاكرة.',
      },
    },
    limits: {
      maxFileSizeBytes: 250 * 1024 * 1024,
      maxFileSizeMB: 250,
      maxFilesPerUpload: 20,
      chunkSizeBytes: 4 * 1024 * 1024,
      chunkSizeMB: 4,
      maxMemoryKeyLength: 120,
      maxMemoryValueLength: 100000,
      streamingRangeRequests: true,
    },
    supportedFormats: {
      audio: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'],
      video: ['.mp4', '.webm', '.mov', '.mkv', '.m4v', '.avi'],
      image: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif'],
      document: [
        '.pdf',
        '.txt',
        '.md',
        '.json',
        '.csv',
        '.xml',
        '.zip',
        '.doc',
        '.docx',
        '.xls',
        '.xlsx',
        '.ppt',
        '.pptx',
      ],
    },
    quickInstructions: [
      `استخدم baseUrl = ${base} وأرسل مفتاح API في الهيدر X-API-Key: ${key} (أو ?key=${encodedKey}).`,
      'لرفع أي ملف (صوت، فيديو، صورة، PDF، مستند) أرسل POST إلى /api/ai/upload بصيغة multipart/form-data مع الحقل file أو files.',
      'للملفات الكبيرة جداً (فوق 20MB)، استخدم مسار الرفع المتقطع (chunkedUpload) بحجم 4MB لكل جزء.',
      'للبحث الذكي باللغة العربية أو الإنجليزية (مع تجاهل الهمزات والمسافات) استخدم /api/esp32/search?q=الكلمة.',
      'لاستعراض كل الملفات أو تصفيتها حسب النوع استخدم /api/ai/files مع ?type=audio|video|image|document و ?q=نص_البحث.',
      'لحفظ أو استرجاع ملاحظات وبيانات في ذاكرة الذكاء الاصطناعي استخدم /api/ai/memory.',
      'للبث المباشر للملفات الصوتية والمرئية والصور استخدم رابط url الراجع من الـ API (يدعم HTTP Range Requests)، وللتحميل المباشر أضف ?download=1.',
    ],
    endpoints: {
      manifest: {
        method: 'GET',
        path: '/api/ai/manifest',
        url: `${base}/api/ai/manifest?key=${encodedKey}`,
        authRequired: true,
        description: 'إرجاع كود JSON الشامل هذا مباشرة من الخادم لاكتشاف كل الروابط تلقائياً.',
        headers: authHeader,
        queryParams: { key: 'رمز API المكون من 16 حرفاً ورقماً (إذا لم يُمرر في الهيدر)' },
      },
      files: {
        list: {
          method: 'GET',
          path: '/api/ai/files',
          url: `${base}/api/ai/files?key=${encodedKey}`,
          authRequired: true,
          description: 'عرض جميع الملفات والصور والفيديوهات والصوتيات والمستندات مع إمكانية التصفية والبحث.',
          headers: authHeader,
          queryParams: {
            type: 'اختياري: audio | video | image | document',
            q: 'اختياري: نص للبحث في الاسم أو المعرّف',
          },
          responseExample: {
            ok: true,
            count: 1,
            files: [
              {
                id: 'abc12345',
                title: 'اسم الملف',
                type: 'image',
                mimeType: 'image/png',
                size: 12345,
                url: `${base}/uploads/filename.png`,
                downloadUrl: `${base}/uploads/filename.png?download=1`,
              },
            ],
          },
        },
        getById: {
          method: 'GET',
          path: '/api/ai/files/:id',
          url: `${base}/api/ai/files/{id}?key=${encodedKey}`,
          authRequired: true,
          description: 'جلب بيانات ورابط ملف محدد باستخدام المعرّف id.',
          headers: authHeader,
        },
        upload: {
          method: 'POST',
          path: '/api/ai/upload',
          url: `${base}/api/ai/upload`,
          authRequired: true,
          description: 'رفع ملف واحد أو عدة ملفات (صوت، فيديو، صورة، PDF، مستند) حتى 20 ملفاً في الطلب الواحد و250MB لكل ملف.',
          contentType: 'multipart/form-data',
          headers: authHeader,
          body: {
            file: 'ملف واحد (أو استخدم files لعدة ملفات)',
            title: 'اختياري: اسم صوتي أو عنوان مخصص عند رفع ملف واحد',
            titles: 'اختياري: مصفوفة JSON بعناوين الملفات عند رفع أكثر من ملف',
          },
          responseExample: {
            ok: true,
            count: 1,
            files: [
              {
                id: 'abc12345',
                title: 'اسم الملف',
                type: 'image',
                url: `${base}/uploads/uuid.png`,
                downloadUrl: `${base}/uploads/uuid.png?download=1`,
              },
            ],
          },
          curl: `curl -X POST "${base}/api/ai/upload" -H "X-API-Key: ${key}" -F "file=@./myfile.png" -F "title=اسم الملف"`,
        },
        importUrl: {
          method: 'POST',
          path: '/api/ai/import-url',
          url: `${base}/api/ai/import-url`,
          authRequired: true,
          description: 'سحب وحفظ ملف (صوت، فيديو، صورة، مستند) مباشرة من رابط خارجي إلى المخزن.',
          contentType: 'application/json',
          headers: { ...authHeader, 'Content-Type': 'application/json' },
          body: {
            url: 'https://example.com/file.mp3 (مطلوب: رابط تحميل مباشر)',
            title: 'اختياري: الاسم المطلوب للملف داخل المخزن',
          },
          curl: `curl -X POST "${base}/api/ai/import-url" -H "X-API-Key: ${key}" -H "Content-Type: application/json" -d '{"url":"https://example.com/photo.jpg","title":"صورة"}'`,
        },
        delete: {
          method: 'DELETE',
          path: '/api/ai/files/:id',
          url: `${base}/api/ai/files/{id}`,
          authRequired: true,
          description: 'حذف ملف من قاعدة البيانات ومن قرص الخادم نهائياً.',
          headers: authHeader,
          curl: `curl -X DELETE "${base}/api/ai/files/{id}" -H "X-API-Key: ${key}"`,
        },
        streamOrView: {
          method: 'GET',
          path: '/uploads/:filename',
          url: `${base}/uploads/{filename}`,
          authRequired: false,
          description: 'رابط مباشر للبث المتدفق (HTTP Range Requests) أو عرض الصور وملفات PDF مباشرة.',
        },
        download: {
          method: 'GET',
          path: '/uploads/:filename?download=1',
          url: `${base}/uploads/{filename}?download=1`,
          authRequired: false,
          description: 'تحميل أي ملف مباشرة كملف مرفق (Content-Disposition: attachment).',
        },
      },
      chunkedUpload: {
        init: {
          method: 'POST',
          path: '/api/upload/init',
          url: `${base}/api/upload/init`,
          authRequired: false,
          description: 'بدء جلسة رفع متقطع للملفات الكبيرة (4MB لكل جزء، حتى 250MB).',
          contentType: 'application/json',
          headers: { 'Content-Type': 'application/json' },
          body: {
            filename: 'video.mp4',
            size: 52428800,
            mimeType: 'video/mp4',
            title: 'اختياري: عنوان الملف',
          },
          responseExample: { uploadId: 'uuid', chunkSize: 4194304 },
        },
        uploadChunk: {
          method: 'POST',
          path: '/api/upload/chunk',
          url: `${base}/api/upload/chunk`,
          authRequired: false,
          description: 'رفع جزء واحد (Binary chunk) باستخدام X-Upload-Id و X-Chunk-Index (يبدأ من 0).',
          contentType: 'application/octet-stream',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Upload-Id': '<uploadId>',
            'X-Chunk-Index': '0',
          },
        },
        complete: {
          method: 'POST',
          path: '/api/upload/complete',
          url: `${base}/api/upload/complete`,
          authRequired: false,
          description: 'إنهاء جلسة الرفع المتقطع وتجميع الملف وحفظه في المخزن.',
          contentType: 'application/json',
          headers: { 'Content-Type': 'application/json' },
          body: { uploadId: '<uploadId>' },
        },
        cancel: {
          method: 'DELETE',
          path: '/api/upload/:uploadId',
          url: `${base}/api/upload/{uploadId}`,
          authRequired: false,
          description: 'إلغاء جلسة رفع متقطع وحذف الأجزاء المؤقتة.',
        },
      },
      search: {
        voiceSearch: {
          method: 'GET',
          path: '/api/esp32/search',
          url: `${base}/api/esp32/search?q={query}&key=${encodedKey}`,
          authRequired: true,
          description: 'بحث صوتي ذكي (Fuzzy Search) بالعربية والإنجليزية وتجاهل الهمزات والمسافات — محمي برمز API.',
          headers: authHeader,
          queryParams: {
            q: 'اسم الأغنية أو الملف المطلوب البحث عنه',
            type: 'اختياري: audio | video',
          },
          responseExample: {
            found: true,
            id: 'abc12345',
            title: 'اسم الأغنية',
            type: 'audio',
            url: `${base}/uploads/uuid.mp3`,
          },
        },
        voiceSearchPublic: {
          method: 'GET',
          path: '/api/search',
          url: `${base}/api/search?q={query}`,
          authRequired: false,
          description: 'نفس البحث الصوتي الذكي بدون اشتراط إرسال مفتاح API.',
          queryParams: {
            q: 'اسم الأغنية أو الفيديو',
            type: 'اختياري: audio | video',
          },
        },
        searchAllFiles: {
          method: 'GET',
          path: '/api/ai/files',
          url: `${base}/api/ai/files?q={query}&key=${encodedKey}`,
          authRequired: true,
          description: 'البحث داخل كل أنواع الملفات (صوت، فيديو، صور، مستندات) مع إمكانية الدمج مع &type=.',
          headers: authHeader,
        },
      },
      esp32: {
        allMedia: {
          method: 'GET',
          path: '/api/esp32/songs',
          url: `${base}/api/esp32/songs?key=${encodedKey}`,
          authRequired: true,
          description: 'جلب القائمة الكاملة لجميع الأغاني والملفات لقطعة ESP32 (أضف &type=audio للصوت فقط).',
          headers: authHeader,
          queryParams: { type: 'اختياري: audio | video | image | document' },
        },
        random: {
          method: 'GET',
          path: '/api/esp32/random',
          url: `${base}/api/esp32/random?key=${encodedKey}`,
          authRequired: true,
          description: 'إرجاع رابط مباشر لأغنية أو فيديو عشوائي محمي برمز API.',
          headers: authHeader,
          queryParams: { type: 'اختياري: audio | video' },
        },
        publicList: {
          method: 'GET',
          path: '/api/songs',
          url: `${base}/api/songs`,
          authRequired: false,
          description: 'قائمة خفيفة بصيغة JSON مناسبة لذاكرة ESP32 (أضف ?full=1 للتفاصيل الكاملة أو ?type=audio).',
          queryParams: {
            full: 'اختياري: 1 لإرجاع كامل التفاصيل والحجم',
            type: 'اختياري: audio | video',
          },
        },
        publicRandom: {
          method: 'GET',
          path: '/api/random',
          url: `${base}/api/random`,
          authRequired: false,
          description: 'إرجاع مقطع عشوائي بدون اشتراط رمز API.',
        },
      },
      manage: {
        updateItem: {
          method: 'PATCH',
          path: '/api/songs/:id',
          url: `${base}/api/songs/{id}`,
          authRequired: false,
          description: 'تعديل الاسم الصوتي أو الملاحظة أو الترتيب أو حالة المفضلة أو المدة الزمنية لملف موجود.',
          contentType: 'application/json',
          headers: { 'Content-Type': 'application/json' },
          body: {
            title: 'اختياري: الاسم الجديد',
            notes: 'اختياري: ملاحظة أو وصف (حتى 1000 حرف)',
            favorite: 'اختياري: true أو false',
            duration: 'اختياري: المدة بالثواني',
            order: 'اختياري: رقم الترتيب',
          },
        },
        deleteItem: {
          method: 'DELETE',
          path: '/api/songs/:id',
          url: `${base}/api/songs/{id}`,
          authRequired: false,
          description: 'حذف ملف من القائمة ومن قرص الخادم.',
        },
        reorder: {
          method: 'POST',
          path: '/api/songs/reorder',
          url: `${base}/api/songs/reorder`,
          authRequired: false,
          description: 'إعادة ترتيب قائمة الأغاني والملفات بالكامل وحفظ الترتيب الجديد للويب وESP32.',
          contentType: 'application/json',
          headers: { 'Content-Type': 'application/json' },
          body: { orderedIds: ['id1', 'id2', 'id3'] },
        },
        bulkAction: {
          method: 'POST',
          path: '/api/songs/bulk',
          url: `${base}/api/songs/bulk`,
          authRequired: false,
          description: 'تنفيذ إجراء جماعي على عدة ملفات محددة (delete | favorite | unfavorite).',
          contentType: 'application/json',
          headers: { 'Content-Type': 'application/json' },
          body: { action: 'favorite', ids: ['id1', 'id2'] },
        },
      },
      memory: {
        list: {
          method: 'GET',
          path: '/api/ai/memory',
          url: `${base}/api/ai/memory?key=${encodedKey}`,
          authRequired: true,
          description: 'قراءة كل السجلات المحفوظة في ذاكرة الذكاء الاصطناعي (مع بحث اختياري ?q=).',
          headers: authHeader,
          queryParams: { q: 'اختياري: بحث داخل المفتاح أو القيمة أو الوسوم' },
        },
        getByKey: {
          method: 'GET',
          path: '/api/ai/memory/:key',
          url: `${base}/api/ai/memory/{memoryKey}?key=${encodedKey}`,
          authRequired: true,
          description: 'قراءة قيمة مفتاح محدد من ذاكرة الذكاء الاصطناعي.',
          headers: authHeader,
        },
        save: {
          method: 'POST',
          path: '/api/ai/memory',
          url: `${base}/api/ai/memory`,
          authRequired: true,
          description: 'حفظ أو تحديث سجل داخل ذاكرة الذكاء الاصطناعي (نص أو كائن JSON).',
          contentType: 'application/json',
          headers: { ...authHeader, 'Content-Type': 'application/json' },
          body: {
            key: 'اسم المفتاح (حتى 120 حرفاً)',
            value: 'القيمة النصية أو JSON (حتى 100,000 حرف)',
            tags: 'اختياري: مصفوفة وسوم مثل ["note","important"]',
          },
          curl: `curl -X POST "${base}/api/ai/memory" -H "X-API-Key: ${key}" -H "Content-Type: application/json" -d '{"key":"last_note","value":"معلومة محفوظة","tags":["ai"]}'`,
        },
        delete: {
          method: 'DELETE',
          path: '/api/ai/memory/:key',
          url: `${base}/api/ai/memory/{memoryKey}`,
          authRequired: true,
          description: 'حذف سجل محدد من ذاكرة الذكاء الاصطناعي.',
          headers: authHeader,
          curl: `curl -X DELETE "${base}/api/ai/memory/{memoryKey}" -H "X-API-Key: ${key}"`,
        },
      },
    },
    examples: {
      curlUploadAnyFile: `curl -X POST "${base}/api/ai/upload" -H "X-API-Key: ${key}" -F "file=@./document.pdf" -F "title=مستند"`,
      curlUploadImage: `curl -X POST "${base}/api/ai/upload" -H "X-API-Key: ${key}" -F "file=@./photo.png" -F "title=صورة"`,
      curlUploadVideo: `curl -X POST "${base}/api/ai/upload" -H "X-API-Key: ${key}" -F "file=@./clip.mp4" -F "title=فيديو"`,
      curlImportFromUrl: `curl -X POST "${base}/api/ai/import-url" -H "X-API-Key: ${key}" -H "Content-Type: application/json" -d '{"url":"https://example.com/song.mp3","title":"أغنية"}'`,
      curlListFiles: `curl "${base}/api/ai/files?key=${encodedKey}"`,
      curlVoiceSearch: `curl "${base}/api/esp32/search?q=music&key=${encodedKey}"`,
      curlSaveMemory: `curl -X POST "${base}/api/ai/memory" -H "X-API-Key: ${key}" -H "Content-Type: application/json" -d '{"key":"user_pref","value":"المستخدم يفضل الروابط المباشرة"}'`,
      curlReadMemory: `curl "${base}/api/ai/memory?key=${encodedKey}"`,
      javascriptFetchList: `const res = await fetch("${base}/api/ai/files", { headers: { "X-API-Key": "${key}" } });\nconst data = await res.json();\nconsole.log(data.files);`,
      javascriptUploadFile: `const fd = new FormData();\nfd.append("file", fileInput.files[0]);\nfd.append("title", "ملف جديد");\nconst res = await fetch("${base}/api/ai/upload", { method: "POST", headers: { "X-API-Key": "${key}" }, body: fd });\nconsole.log(await res.json());`,
    },
  };
}

export function buildFullApiManifestJson(rawBaseUrl: string, apiKey: string): string {
  return JSON.stringify(buildFullApiManifest(rawBaseUrl, apiKey), null, 2);
}
