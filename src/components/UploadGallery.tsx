import { useEffect, useRef, useState } from "react";
import heic2any from "heic2any";

type BatchStatus = "ready" | "uploading" | "success" | "error";

type BatchItem = {
  id: string;
  file: File;
  previewUrl: string;
  caption: string;
  status: BatchStatus;
  progress: number;
  error?: string;
};

type UploadedItem = {
  id: string;
  imageName: string;
  uploaderName: string;
  uploadDate: string;
  cloudinaryUrl: string;
  format: string;
  isCloudinary: boolean;
  fileType: "image" | "video";
  publicId?: string;
};

type UploadGalleryProps = {
  onUploadSuccess?: () => void;
};

const STORAGE_KEY = "fotokenanganXIEA";
const CLOUDINARY_CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || "";
const CLOUDINARY_UPLOAD_PRESET =
  import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || "";
const MAX_FILE_SIZE = 10 * 1024 * 1024;

async function convertImageToWebP(file: File): Promise<Blob> {
  const fileName = file.name.toLowerCase();
  let sourceBlob: Blob = file;

  if (
    file.type.toLowerCase().includes("heic") ||
    file.type.toLowerCase().includes("heif") ||
    fileName.endsWith(".heic") ||
    fileName.endsWith(".heif")
  ) {
    const result = await heic2any({ blob: file, toType: "image/jpeg" });
    sourceBlob = Array.isArray(result) ? result[0] : result;
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(sourceBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      let { width, height } = img;
      const maxDimension = 1280;
      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) {
        URL.revokeObjectURL(url);
        reject(new Error("Browser could not create an image canvas."));
        return;
      }
      context.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          if (blob) resolve(blob);
          else reject(new Error("Image conversion failed."));
        },
        "image/webp",
        0.6,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The image could not be read."));
    };
    img.src = url;
  });
}

function fallbackCaption(file: File): string {
  const name = file.name.replace(/\.[^/.]+$/, "").trim();
  return name || "Memori tanpa judul";
}

function generatePublicId(uploaderName: string, caption: string): string {
  const safeUploader = uploaderName.toLowerCase().replace(/[^a-z0-9]/g, "_");
  const safeCaption = caption.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 60);
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return `gallery-ea/${safeUploader}_${safeCaption}_${unique}`;
}

function uploadWithProgress(
  file: File | Blob,
  publicId: string,
  context: string,
  resourceType: "image" | "video",
  onProgress: (progress: number) => void,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
    formData.append("public_id", publicId);
    formData.append("tags", "gallery-ea");
    formData.append("context", context);

    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`,
    );
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const result = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) resolve(result);
        else reject(new Error(result.error?.message || "Cloudinary upload failed."));
      } catch {
        reject(new Error("Cloudinary returned an invalid response."));
      }
    };
    xhr.onerror = () => reject(new Error("Network error while uploading."));
    xhr.send(formData);
  });
}

export function UploadGallery({ onUploadSuccess }: UploadGalleryProps) {
  const [caption, setCaption] = useState("");
  const [uploaderName, setUploaderName] = useState("");
  const [items, setItems] = useState<BatchItem[]>([]);
  const [uploadedItems, setUploadedItems] = useState<UploadedItem[]>(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    try {
      return JSON.parse(stored);
    } catch (error) {
      console.error("Failed to load uploaded items:", error);
      return [];
    }
  });
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState("");
  const isSubmitting = useRef(false);
  const itemsRef = useRef<BatchItem[]>([]);
  const cloudinaryConfigured = !!(
    CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET
  );

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(uploadedItems));
  }, [uploadedItems]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    return () => {
      itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  const updateItem = (id: string, update: Partial<BatchItem>) => {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...update } : item)),
    );
  };

  const handleFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    setFormError("");

    const accepted = files.reduce<BatchItem[]>((result, file) => {
      const name = file.name.toLowerCase();
      const isImage =
        file.type.startsWith("image/") ||
        name.endsWith(".heic") ||
        name.endsWith(".heif");
      const isVideo = file.type.startsWith("video/");
      if (!isImage && !isVideo) {
        setFormError("Only image and video files can be selected.");
        return result;
      }
      if (file.size > MAX_FILE_SIZE) {
        setFormError("Each file must be 10 MB or smaller.");
        return result;
      }
      result.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        caption: caption.trim(),
        status: "ready",
        progress: 0,
      });
      return result;
    }, []);

    setItems((current) => [...current, ...accepted]);
    event.target.value = "";
  };

  const removeItem = (id: string) => {
    setItems((current) => {
      const removed = current.find((item) => item.id === id);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return current.filter((item) => item.id !== id);
    });
  };

  const readAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error("Could not read the selected file."));
      reader.readAsDataURL(file);
    });

  const uploadItem = async (item: BatchItem, uploader: string) => {
    updateItem(item.id, { status: "uploading", progress: 0, error: undefined });
    const isVideo = item.file.type.startsWith("video/");
    const fileType: "image" | "video" = isVideo ? "video" : "image";
    const itemCaption = item.caption.trim() || fallbackCaption(item.file);

    let uploadUrl = "";
    let publicId = "";
    let format = item.file.name.split(".").pop()?.toLowerCase() || "jpg";

    if (cloudinaryConfigured) {
      let fileToUpload: File | Blob = item.file;
      if (!isVideo) {
        const webpBlob = await convertImageToWebP(item.file);
        fileToUpload = new File([webpBlob], `${itemCaption}.webp`, {
          type: "image/webp",
        });
        format = "webp";
      }
      if (fileToUpload.size > MAX_FILE_SIZE) {
        throw new Error("The processed file exceeds the 10 MB upload limit.");
      }
      publicId = generatePublicId(uploader, itemCaption);
      const contextData = `uploader=${uploader}|title=${itemCaption}`;
      const response = await uploadWithProgress(
        fileToUpload,
        publicId,
        contextData,
        fileType,
        (progress) => updateItem(item.id, { progress }),
      );
      uploadUrl = response.secure_url;
      publicId = response.public_id || publicId;
    } else {
      if (item.file.size > 5 * 1024 * 1024) {
        throw new Error("Local storage supports files up to 5 MB.");
      }
      uploadUrl = await readAsDataUrl(item.file);
    }

    const newItem: UploadedItem = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
      imageName: itemCaption,
      uploaderName: uploader,
      uploadDate: new Date().toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      cloudinaryUrl: uploadUrl,
      format,
      isCloudinary: cloudinaryConfigured,
      fileType,
      publicId: publicId || undefined,
    };

    setUploadedItems((current) => [newItem, ...current]);
    updateItem(item.id, { status: "success", progress: 100 });
  };

  const handleUpload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting.current) return;

    const uploader = uploaderName.trim();
    if (!uploader) {
      setFormError("Nama pengunggah wajib diisi.");
      return;
    }
    const pendingItems = items.filter((item) => item.status !== "success");
    if (pendingItems.length === 0) {
      setFormError("Pilih minimal satu foto atau video.");
      return;
    }

    isSubmitting.current = true;
    setUploading(true);
    setFormError("");

    let successCount = 0;
    for (const item of pendingItems) {
      try {
        await uploadItem(item, uploader);
        successCount += 1;
      } catch (error) {
        updateItem(item.id, {
          status: "error",
          progress: 0,
          error: error instanceof Error ? error.message : "Upload gagal.",
        });
      }
    }

    setUploading(false);
    isSubmitting.current = false;
    if (successCount > 0 && onUploadSuccess) onUploadSuccess();
  };

  const retryFailed = async () => {
    if (isSubmitting.current) return;
    const uploader = uploaderName.trim();
    if (!uploader) {
      setFormError("Nama pengunggah wajib diisi.");
      return;
    }

    const failedItems = items.filter((item) => item.status === "error");
    if (failedItems.length === 0) return;

    isSubmitting.current = true;
    setUploading(true);
    setFormError("");
    let successCount = 0;

    for (const item of failedItems) {
      try {
        await uploadItem(item, uploader);
        successCount += 1;
      } catch (error) {
        updateItem(item.id, {
          status: "error",
          progress: 0,
          error: error instanceof Error ? error.message : "Upload gagal.",
        });
      }
    }

    setUploading(false);
    isSubmitting.current = false;
    if (successCount > 0 && onUploadSuccess) onUploadSuccess();
  };

  const failedCount = items.filter((item) => item.status === "error").length;

  return (
    <div className="flex flex-col h-full">
      {!cloudinaryConfigured && (
        <div className="mb-4 p-3 bg-yellow-100 border-2 border-yellow-500 rounded text-xs">
          <p className="font-bold text-yellow-800">⚠️ Cloudinary not configured</p>
          <p className="text-yellow-700 mt-1">Uploads will be stored locally in this browser.</p>
        </div>
      )}

      <div className="pb-4 border-b-4 border-[#FF00FF]">
        <h3 className="text-lg font-bold text-[#FF00FF] mb-4">UPLOAD MOMEN BARU</h3>
        <form onSubmit={handleUpload} className="space-y-3">
          <div>
            <label className="block text-sm font-bold text-[#2D1B4E] mb-1">
              Nama Kamu <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={uploaderName}
              onChange={(event) => setUploaderName(event.target.value)}
              placeholder="contoh, Mero"
              className="w-full px-3 py-2 border-2 border-[#FF00FF] text-sm focus:outline-none focus:border-[#C44BFF]"
              disabled={uploading}
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-[#2D1B4E] mb-1">
              Judul / Caption Sekali Upload <span className="text-gray-500">(opsional)</span>
            </label>
            <input
              type="text"
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              placeholder="Kosongkan untuk memakai nama file"
              className="w-full px-3 py-2 border-2 border-[#FF00FF] text-sm focus:outline-none focus:border-[#C44BFF]"
              disabled={uploading}
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-[#2D1B4E] mb-1">
              Pilih Foto atau Video
            </label>
            <input
              type="file"
              accept="image/*,video/*,.heic,.heif"
              multiple
              onChange={handleFiles}
              className="w-full text-sm"
              disabled={uploading}
            />
            <p className="text-[11px] text-gray-600 mt-1">
              Maks. 10 MB per file. Gambar dan video dapat dipilih bersama.
            </p>
          </div>

          {formError && (
            <p role="alert" className="p-2 border-2 border-red-500 bg-red-50 text-xs text-red-700">
              {formError}
            </p>
          )}

          {items.length > 0 && (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              <p className="text-xs font-bold text-[#8A2BE2]">
                {items.length} file dipilih
              </p>
              {items.map((item) => (
                <div key={item.id} className="flex gap-2 p-2 border-2 border-[#C44BFF] bg-white">
                  {item.file.type.startsWith("video/") ? (
                    <div className="w-16 h-16 shrink-0 bg-black text-white flex items-center justify-center rounded">▶</div>
                  ) : (
                    <img src={item.previewUrl} alt="" className="w-16 h-16 object-cover rounded" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold truncate">{item.file.name}</p>
                    <p className="text-[10px] text-gray-500">
                      {(item.file.size / 1024 / 1024).toFixed(1)} MB
                    </p>
                    <input
                      type="text"
                      value={item.caption}
                      onChange={(event) => updateItem(item.id, { caption: event.target.value })}
                      placeholder="Caption per foto (opsional)"
                      className="mt-1 w-full px-2 py-1 border text-xs"
                      disabled={uploading || item.status === "success"}
                    />
                    {item.status === "uploading" && (
                      <div className="mt-1">
                        <div className="h-2 bg-gray-200 border">
                          <div
                            className="h-full bg-[#FF00FF] transition-all"
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                        <p className="text-[10px] mt-1">{item.progress}% uploading</p>
                      </div>
                    )}
                    {item.status === "success" && (
                      <p className="text-[10px] text-green-700 font-bold mt-1">✓ Berhasil</p>
                    )}
                    {item.status === "error" && (
                      <p className="text-[10px] text-red-700 mt-1">✕ {item.error}</p>
                    )}
                  </div>
                  {item.status !== "success" && (
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      disabled={uploading}
                      className="w-7 h-7 shrink-0 border border-red-500 text-red-600"
                      aria-label={`Remove ${item.file.name}`}
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="submit"
              disabled={uploading || items.length === 0}
              className="w-full nes-btn is-primary font-bold"
            >
              {uploading ? "UPLOADING..." : "UPLOAD FILE"}
            </button>
            {failedCount > 0 && (
              <button
                type="button"
                onClick={retryFailed}
                disabled={uploading}
                className="w-full nes-btn is-warning font-bold"
              >
                RETRY FAILED
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
