import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";

const API_BASE_URL = import.meta.env.VITE_API_URL || "";
type MediaItem = {
  id: number | string;
  publicId?: string;
  type: "image" | "video";
  title: string;
  date: string;
  createdAt?: string;
  uploader: string;
  imageData?: string;
  fileType?: "image" | "video";
  source: "cloudinary";
  tags?: string[];
};

type MediaCursors = {
  image: string | null;
  video: string | null;
};

type MediaPage = {
  items: MediaItem[];
  nextCursors: MediaCursors;
};

const optimizeUrl = (url: string): string => {
  if (!url.includes("cloudinary.com")) return url;
  return url.replace("/upload/", "/upload/f_auto,q_auto/");
};

async function fetchMediaFromAPI(
  cursors: MediaCursors,
  include: { image: boolean; video: boolean },
): Promise<MediaPage> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 45000);

  try {
    const params = new URLSearchParams();
    if (include.image && cursors.image) params.set("image_cursor", cursors.image);
    if (include.video && cursors.video) params.set("video_cursor", cursors.video);
    if (!include.image) params.set("include_images", "false");
    if (!include.video) params.set("include_videos", "false");
    const queryString = params.toString();
    const query = queryString ? `?${queryString}` : "";
    const response = await fetch(`${API_BASE_URL}/api/media${query}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error || `Media API request failed (${response.status}).`);
    }
    if (!data?.success || !Array.isArray(data.data)) {
      throw new Error(data?.error || "Media API returned an invalid response.");
    }

    return {
      items: data.data.map((item: any) => ({
        ...item,
        imageData: optimizeUrl(item.imageData || item.secure_url || ""),
      })),
      nextCursors: {
        image: data.nextCursors?.image || null,
        video: data.nextCursors?.video || null,
      },
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function LazyImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const imgRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "100px" },
    );
    if (imgRef.current) observer.observe(imgRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={imgRef} className={`relative ${className || ""}`}>
      {!isLoaded && (
        <div className="absolute inset-0 bg-gray-200 animate-pulse flex items-center justify-center">
          <span className="text-2xl">📸</span>
        </div>
      )}
      {isInView && (
        <img
          src={src}
          alt={alt}
          className={`w-full h-full object-cover transition-opacity duration-300 ${isLoaded ? "opacity-100" : "opacity-0"}`}
          onLoad={() => setIsLoaded(true)}
          loading="lazy"
        />
      )}
    </div>
  );
}

// ─── CUSTOM HOOK PERBAIKAN: MENDUKUNG PINCH MOBILE & MOUSE WHEEL ZOOM PC ───
function usePinchZoom() {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({
    initialDistance: 0,
    initialScale: 1,
    isPinching: false,
    isDragging: false,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
  });

  const getDistance = (touches: TouchList) => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  };

  // Fungsi untuk membatasi pergeseran agar gambar tidak keluar dari area layar (Bounding Box)
  const clampPosition = useCallback((x: number, y: number, currentScale: number) => {
    if (!containerRef.current || currentScale <= 1) return { x: 0, y: 0 };

    const rect = containerRef.current.getBoundingClientRect();
    // Menghitung batas maksimum pergeseran kiri-kanan dan atas-bawah berdasarkan skala zoom
    const maxBoundX = (rect.width * (currentScale - 1)) / 2;
    const maxBoundY = (rect.height * (currentScale - 1)) / 2;

    return {
      x: Math.min(Math.max(x, -maxBoundX), maxBoundX),
      y: Math.min(Math.max(y, -maxBoundY), maxBoundY),
    };
  }, []);

  // Touch Handlers (Untuk HP / Touchscreen Laptop)
  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        stateRef.current.isPinching = true;
        stateRef.current.initialDistance = getDistance(e.touches as unknown as TouchList);
        stateRef.current.initialScale = scale;
      } else if (e.touches.length === 1 && scale > 1.05) {
        stateRef.current.isDragging = true;
        stateRef.current.startX = e.touches[0].clientX;
        stateRef.current.startY = e.touches[0].clientY;
        stateRef.current.startPanX = position.x;
        stateRef.current.startPanY = position.y;
      }
    },
    [scale, position],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length === 2 && stateRef.current.isPinching) {
        e.preventDefault();
        const distance = getDistance(e.touches as unknown as TouchList);
        const newScale = Math.min(
          Math.max(stateRef.current.initialScale * (distance / stateRef.current.initialDistance), 1),
          4
        );
        setScale(newScale);
        if (newScale <= 1.05) {
          setPosition({ x: 0, y: 0 });
        } else {
          // Sesuaikan posisi saat mencubit layar
          setPosition((prev) => clampPosition(prev.x, prev.y, newScale));
        }
      } else if (e.touches.length === 1 && stateRef.current.isDragging && scale > 1.05) {
        const deltaX = e.touches[0].clientX - stateRef.current.startX;
        const deltaY = e.touches[0].clientY - stateRef.current.startY;
        const targetX = stateRef.current.startPanX + deltaX;
        const targetY = stateRef.current.startPanY + deltaY;
        setPosition(clampPosition(targetX, targetY, scale));
      }
    },
    [scale, clampPosition],
  );

  const handleTouchEnd = useCallback(() => {
    stateRef.current.isPinching = false;
    stateRef.current.isDragging = false;
    if (scale < 1.05) {
      setScale(1);
      setPosition({ x: 0, y: 0 });
    }
  }, [scale]);

  // Mouse Handlers (Untuk Geser Kiri, Kanan, Atas, Bawah via Mouse PC)
  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      // Hanya aktif jika gambar sedang di-zoom dan klik kiri (button 0)
      if (scale > 1.05 && e.button === 0) {
        e.preventDefault();
        e.stopPropagation(); // Mencegah event bocor ke container/jendela aplikasi
        
        stateRef.current.isDragging = true;
        stateRef.current.startX = e.clientX;
        stateRef.current.startY = e.clientY;
        stateRef.current.startPanX = position.x;
        stateRef.current.startPanY = position.y;
      }
    },
    [scale, position],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (stateRef.current.isDragging && scale > 1.05) {
        e.preventDefault();
        e.stopPropagation(); // Pastikan gerakan mouse hanya fokus ke gambar saja

        const deltaX = e.clientX - stateRef.current.startX;
        const deltaY = e.clientY - stateRef.current.startY;
        
        const targetX = stateRef.current.startPanX + deltaX;
        const targetY = stateRef.current.startPanY + deltaY;

        // Terapkan posisi baru yang sudah dibatasi border layar
        setPosition(clampPosition(targetX, targetY, scale));
      }
    },
    [scale, clampPosition],
  );

  const handleMouseUp = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (stateRef.current.isDragging) {
      e.stopPropagation();
      stateRef.current.isDragging = false;
    }
  }, []);

  // Mouse Wheel Handler (Scroll Zoom)
  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const zoomIntensity = 0.15;
    const delta = e.deltaY < 0 ? 1 : -1;
    
    setScale((prevScale) => {
      const newScale = Math.min(Math.max(prevScale + delta * zoomIntensity, 1), 4);
      if (newScale <= 1.05) {
        setPosition({ x: 0, y: 0 });
      } else {
        // Jaga agar posisi tetap presisi saat di-zoom out di tengah pergeseran
        setPosition((prev) => clampPosition(prev.x, prev.y, newScale));
      }
      return newScale;
    });
  }, [clampPosition]);

  const handleDoubleTap = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (scale > 1.05) {
        setScale(1);
        setPosition({ x: 0, y: 0 });
      } else {
        setScale(2.5);
      }
    },
    [scale],
  );

  const resetZoom = useCallback(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

  return {
    scale,
    position,
    containerRef,
    handlers: {
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleTouchEnd,
      onMouseDown: handleMouseDown,
      onMouseMove: handleMouseMove,
      onMouseUp: handleMouseUp,
      onMouseLeave: handleMouseUp,
      onWheel: handleWheel,
      onDoubleClick: handleDoubleTap,
    },
    resetZoom,
  };
}

export function CloudinaryMedia() {
  const [view, setView] = useState<"grid" | "list">("grid");
  const [filter, setFilter] = useState<"all" | "image" | "video">("all");
  const [selected, setSelected] = useState<MediaItem | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isSelecting, setIsSelecting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [apiConnected, setApiConnected] = useState(false);
  const lightboxZoom = usePinchZoom();
  const loadInProgressRef = useRef(false);
  const cursorsRef = useRef<MediaCursors>({ image: null, video: null });
  const resourceDoneRef = useRef({ image: false, video: false });
  const lastSelectedIndexRef = useRef<number | null>(null);

  useEffect(() => {
    if (!selected) lightboxZoom.resetZoom();
  }, [selected]);

  const checkApiHealth = useCallback(async () => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`${API_BASE_URL}/api/health`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
      });
      if (response.ok) {
        setApiConnected(true);
        return true;
      }
      setApiConnected(false);
    } catch {
      setApiConnected(false);
    } finally {
      window.clearTimeout(timeoutId);
    }
    return false;
  }, []);

  const loadAllMedia = useCallback(async (reset = true, refreshHead = false) => {
    if (loadInProgressRef.current) return;
    loadInProgressRef.current = true;
    setIsLoading(true);
    setFetchError(null);
    if (reset) {
      cursorsRef.current = { image: null, video: null };
      resourceDoneRef.current = { image: false, video: false };
    }
    try {
      const isApiUp = await checkApiHealth();
      if (!isApiUp) {
        throw new Error(`Backend API offline at ${API_BASE_URL || window.location.origin}`);
      }
      const page = await fetchMediaFromAPI(
        reset || refreshHead
          ? { image: null, video: null }
          : cursorsRef.current,
        {
          image: reset || refreshHead || !resourceDoneRef.current.image,
          video: reset || refreshHead || !resourceDoneRef.current.video,
        },
      );
      if (!refreshHead) {
        cursorsRef.current = page.nextCursors;
        resourceDoneRef.current = {
          image: !page.nextCursors.image,
          video: !page.nextCursors.video,
        };
        setHasMore(!!page.nextCursors.image || !!page.nextCursors.video);
      }

      setMediaItems((current) => {
        const combined =
          reset && !refreshHead ? page.items : [...current, ...page.items];
        const unique = new Map<string, MediaItem>();
        combined.forEach((item) => {
          const key = item.publicId || item.imageData || String(item.id);
          if (!unique.has(key)) unique.set(key, item);
        });
        return [...unique.values()].sort((a, b) => {
          const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return dateB - dateA;
        });
      });
    } catch (error) {
      console.error(error);
      setFetchError(
        error instanceof DOMException && error.name === "AbortError"
          ? "Loading media timed out. Please try again."
          : error instanceof Error
            ? error.message
            : "Failed to load media.",
      );
    } finally {
      loadInProgressRef.current = false;
      setIsLoading(false);
    }
  }, [checkApiHealth]);

  useEffect(() => {
    loadAllMedia();
  }, [loadAllMedia]);

  useEffect(() => {
    const interval = setInterval(() => {
      loadAllMedia(false, true);
    }, 30000);
    return () => clearInterval(interval);
  }, [loadAllMedia]);

  const handleDelete = async (e: React.MouseEvent, item: MediaItem) => {
    e.stopPropagation();

    const confirmDelete = window.confirm(
      `Hapus memori "${item.title}" secara permanen?`,
    );
    if (!confirmDelete) return;

    if (!apiConnected) {
      alert("Gagal menghapus: API Server sedang offline.");
      return;
    }

    setIsDeleting(true);
    const result = await deleteMediaItems([item]);
    setIsDeleting(false);
    if (result.deleted.length > 0) {
      if (selected && selected.id === item.id) setSelected(null);
      alert("Item berhasil dihapus! 🗑️");
    } else {
      alert(`Gagal menghapus: ${result.failed[0] || "Terjadi kesalahan"}`);
    }
  };

  const deleteMediaItems = async (items: MediaItem[]) => {
    const deleted: string[] = [];
    const failed: string[] = [];
    const batches = [];
    for (let index = 0; index < items.length; index += 25) {
      batches.push(items.slice(index, index + 25));
    }

    for (const batch of batches) {
      try {
        const response = await fetch(`${API_BASE_URL}/api/media`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: batch.map((item) => ({
              publicId: item.publicId,
              resourceType: isVideo(item) ? "video" : "image",
            })),
          }),
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.results)) {
          throw new Error(data.error || "Bulk delete request failed.");
        }

        const succeeded = new Set<string>();
        data.results.forEach((result: { publicId: string; success: boolean; error?: string }) => {
          if (result.success) {
            succeeded.add(result.publicId);
            deleted.push(result.publicId);
          } else {
            failed.push(`${result.publicId}: ${result.error || "Delete failed."}`);
          }
        });
        setMediaItems((current) =>
          current.filter((item) => !item.publicId || !succeeded.has(item.publicId)),
        );
      } catch (error) {
        console.error("Delete error:", error);
        failed.push(
          error instanceof Error ? error.message : "Delete request failed.",
        );
      }
    }

    return { deleted, failed };
  };

  const handleBulkDelete = async () => {
    const itemsToDelete = mediaItems.filter((item) =>
      selectedIds.has(String(item.id)),
    );
    if (itemsToDelete.length === 0) return;
    if (!window.confirm(`Hapus ${itemsToDelete.length} memori secara permanen?`)) {
      return;
    }
    if (!apiConnected) {
      alert("Gagal menghapus: API Server sedang offline.");
      return;
    }

    setIsDeleting(true);
    const result = await deleteMediaItems(itemsToDelete);
    setIsDeleting(false);
    setSelectedIds(new Set());
    if (selected && result.deleted.includes(selected.publicId || "")) {
      setSelected(null);
    }
    if (result.failed.length > 0) {
      alert(
        `${result.deleted.length} berhasil dihapus; ${result.failed.length} gagal. Contoh: ${result.failed[0]}`,
      );
    } else {
      alert(`${result.deleted.length} item berhasil dihapus! 🗑️`);
    }
  };

// ─── Download Media Handler (Solusi Akhir 100% Work) ────────────────
  const handleDownload = async (e: React.MouseEvent, item: MediaItem) => {
    e.stopPropagation(); // Biar lightbox gak ketutup pas diklik

    let url = getUrl(item);
    if (!url) {
      alert("Gagal mengunduh: URL media tidak ditemukan.");
      return;
    }

    try {
      // JIKA RECORSED DARI CLOUDINARY (BAIK VIDEO MAUPUN GAMBAR)
      // Kita kembalikan URL ke format aslinya yang bersih (tanpa f_auto, q_auto, dll) 
      // agar tidak memicu error 423 dari server Cloudinary.
      let cleanUrl = url;
      if (cleanUrl.includes("/upload/")) {
        // Kita buang semua transformasi menyelip (seperti f_auto,q_auto) dan kembalikan ke /upload/ kosongan
        const parts = cleanUrl.split("/upload/");
        if (parts[1] && parts[1].includes("/")) {
          const subParts = parts[1].split("/");
          // Jika sub-bagian pertama mengandung vXXXXX (version), berarti bersih. 
          // Tapi jika mengandung teks transformasi, kita buang.
          if (!subParts[0].startsWith("v") && subParts.length > 1) {
            subParts.shift(); // Buang parameter transformasinya
          }
          cleanUrl = `${parts[0]}/upload/${subParts.join("/")}`;
        }
      }

      // Gunakan trik pembukaan tab download bypass yang aman
      // Trik ini akan memaksa browser membuka file murni, lalu kita instruksikan download.
      const response = await fetch(cleanUrl);
      if (!response.ok) throw new Error("Gagal mengambil file via Blob.");
      const blob = await response.blob();
      
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      
      // Deteksi ekstensi file asli dari url akhir
      const extension = isVideo(item) ? "mp4" : "jpg";
      link.download = `${item.title.replace(/[^a-zA-Z0-9]/g, "_") || "memori"}.${extension}`;
      
      document.body.appendChild(link);
      link.click();
      
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch (error) {
      console.warn("Blob fetch terhalang CORS atau pembatasan, menggunakan Fallback Tab...", error);
      
      // 3. FALLBACK TERAKHIR (Paling Aman): 
      // Jika server Cloudinary menolak di-fetch via js, kita bersihkan URL-nya 
      // lalu buka di tab baru agar user bisa 'Klik Kanan -> Save Video As' atau download via tombol native browser player.
      let fallbackUrl = url;
      if (fallbackUrl.includes("f_auto,q_auto")) {
        fallbackUrl = fallbackUrl.replace("f_auto,q_auto,", "").replace("f_auto,q_auto", "");
      }
      if (fallbackUrl.includes("fl_attachment")) {
        fallbackUrl = fallbackUrl.replace("fl_attachment,", "").replace("fl_attachment", "");
      }
      // Bersihkan double slash akibat pembersihan string jika ada
      fallbackUrl = fallbackUrl.replace("/upload//", "/upload/");

      const newWindow = window.open(fallbackUrl, "_blank");
      if (!newWindow) {
        alert("Pop-up diblokir! Harap izinkan pop-up untuk mengunduh video.");
      }
    }
  };
  
  const getUrl = (item: MediaItem): string => item.imageData || "";

  const isVideo = (item: MediaItem): boolean => {
    if (item.type === "video" || item.fileType === "video") return true;
    if (item.imageData) {
      const url = item.imageData.toLowerCase();
      return (
        url.includes("video/upload") ||
        url.endsWith(".mp4") ||
        url.endsWith(".webm") ||
        url.endsWith(".mov") ||
        url.startsWith("data:video")
      );
    }
    return false;
  };

  const visibleItems = mediaItems.filter((item) => {
    if (filter === "image") return !isVideo(item);
    if (filter === "video") return isVideo(item);
    return true;
  });

  const toggleSelection = (item: MediaItem, extendRange = false) => {
    const currentIndex = visibleItems.findIndex(
      (visibleItem) => visibleItem.id === item.id,
    );
    setSelectedIds((current) => {
      const next = new Set(current);
      const lastIndex = lastSelectedIndexRef.current;
      if (
        extendRange &&
        lastIndex !== null &&
        currentIndex >= 0 &&
        lastIndex >= 0
      ) {
        const start = Math.min(lastIndex, currentIndex);
        const end = Math.max(lastIndex, currentIndex);
        visibleItems
          .slice(start, end + 1)
          .forEach((rangeItem) => next.add(String(rangeItem.id)));
      } else {
        const id = String(item.id);
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      return next;
    });
    lastSelectedIndexRef.current = currentIndex;
  };

  const selectAllVisible = () => {
    setSelectedIds((current) => {
      const allVisibleSelected = visibleItems.every((item) =>
        current.has(String(item.id)),
      );
      if (allVisibleSelected) {
        const next = new Set(current);
        visibleItems.forEach((item) => next.delete(String(item.id)));
        return next;
      }
      return new Set([
        ...current,
        ...visibleItems.map((item) => String(item.id)),
      ]);
    });
  };

  return (
    <div>
      {/* Upper Navigation controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 sm:mb-8 gap-3">
        <div>
          <h2 className="text-xl sm:text-3xl font-bold text-[#FF00FF] tracking-widest">
            GALERI EA
          </h2>
          <p className="text-[#FFD700] text-xs sm:text-sm mt-1">
            24 EA • Memori Doksli
          </p>
        </div>
        <div className="flex gap-3 items-center flex-wrap">
          <div
            className={`text-[10px] px-2 py-1 rounded border ${apiConnected ? "bg-green-100 border-green-500 text-green-800" : "bg-red-100 border-red-500 text-red-800"}`}
          >
            {apiConnected ? "🟢 API Online" : "🔴 API Offline"}
          </div>
          <button
            onClick={loadAllMedia}
            className="nes-btn is-primary text-xs px-2 py-1"
            disabled={isLoading}
          >
            {isLoading ? "⟳" : "🔄"}
          </button>
          <button
            onClick={() => setView("grid")}
            className={`nes-btn ${view === "grid" ? "is-primary" : ""} text-xs`}
          >
            GRID
          </button>
          <button
            onClick={() => setView("list")}
            className={`nes-btn ${view === "list" ? "is-primary" : ""} text-xs`}
          >
            LIST
          </button>
        </div>
      </div>

      <section
        aria-label="Gallery filters and selection"
        className="mb-4 p-3 border-2 border-[#FF00FF] bg-white/80 flex flex-col gap-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-bold text-[#4B0082]">FILTER MEDIA TYPE</p>
            <div className="flex flex-wrap gap-2">
              {(["all", "image", "video"] as const).map((filterType) => (
                <button
                  key={filterType}
                  type="button"
                  onClick={() => {
                    setFilter(filterType);
                    setSelectedIds(new Set());
                    lastSelectedIndexRef.current = null;
                  }}
                  className={`nes-btn text-xs px-3 py-2 ${filter === filterType ? "is-primary" : ""}`}
                  aria-pressed={filter === filterType}
                >
                  {filterType === "all"
                    ? "ALL MEDIA"
                    : filterType === "image"
                      ? "IMAGES ONLY"
                      : "VIDEOS ONLY"}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsSelecting((current) => !current);
              setSelectedIds(new Set());
              lastSelectedIndexRef.current = null;
            }}
            className={`nes-btn ${isSelecting ? "is-warning" : "is-primary"} text-xs px-3 py-2`}
            aria-pressed={isSelecting}
          >
            {isSelecting ? "EXIT SELECT MODE" : "SELECT ITEMS (BULK DELETE)"}
          </button>
        </div>
      </section>

      {/* Analytics info string */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[10px] text-[#4B0082] mb-3 bg-white/50 p-2 rounded border border-[#FF00FF]/30">
        <div className="flex items-center gap-2">
          <span>
            📦 {mediaItems.length} loaded items{hasMore ? " • more available" : ""}
          </span>
          <span className="text-[#FF00FF]">|</span>
          <span>
            ☁️ {mediaItems.filter((i) => i.source === "cloudinary").length}{" "}
            Cloudinary
          </span>
        </div>
      </div>

      {isSelecting && (
        <div className="flex flex-wrap items-center gap-2 mb-4 p-2 border-2 border-[#C44BFF] bg-white">
          <button
            type="button"
            onClick={selectAllVisible}
            className="nes-btn text-xs"
            disabled={visibleItems.length === 0 || isDeleting}
          >
            {visibleItems.length > 0 &&
            visibleItems.every((item) => selectedIds.has(String(item.id)))
              ? "DESELECT VISIBLE"
              : "SELECT VISIBLE"}
          </button>
          <span className="text-xs font-bold text-[#4B0082]">
            {selectedIds.size} selected
          </span>
          <button
            type="button"
            onClick={handleBulkDelete}
            className="nes-btn is-error text-xs"
            disabled={selectedIds.size === 0 || isDeleting}
          >
            {isDeleting ? "DELETING..." : "DELETE SELECTED"}
          </button>
          <span className="text-[10px] text-gray-600">
            Shift-click cards to select a range.
          </span>
        </div>
      )}

      {fetchError && (
        <div className="mb-4 p-3 bg-yellow-100 border-2 border-yellow-500 rounded text-xs text-yellow-800 flex flex-wrap items-center justify-between gap-2">
          <span role="alert">⚠️ {fetchError}</span>
          {mediaItems.length === 0 && (
            <button
              type="button"
              onClick={loadAllMedia}
              disabled={isLoading}
              className="nes-btn is-warning text-xs"
            >
              {isLoading ? "LOADING..." : "TRY AGAIN"}
            </button>
          )}
        </div>
      )}

      {isLoading && mediaItems.length === 0 && (
        <div role="status" className="py-12 text-center text-[#4B0082]">
          <span className="inline-block animate-spin mr-2">⟳</span>
          Loading memories from Cloudinary...
        </div>
      )}

      {!isLoading && !fetchError && mediaItems.length === 0 && (
        <div className="py-12 text-center text-[#4B0082]">
          Belum ada foto atau video di galeri.
        </div>
      )}

      {/* Primary Grid Layout */}
      {mediaItems.length > 0 && visibleItems.length > 0 ? (
        <div
          className={
            view === "grid"
              ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6"
              : "space-y-4"
          }
        >
          {visibleItems.map((item) => (
            <div
              key={item.id}
              onClick={(event) => {
                if (isSelecting) toggleSelection(item, event.shiftKey);
                else setSelected(item);
              }}
              className={`group relative cursor-pointer bg-white border-4 ${selectedIds.has(String(item.id)) && isSelecting ? "border-[#00A000]" : "border-[#FF00FF]"} hover:border-[#C44BFF] transition-all rounded-lg overflow-hidden hover:scale-[1.02]`}
            >
              {isSelecting ? (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleSelection(item, event.shiftKey);
                  }}
                  className="absolute top-2 left-2 z-10 w-7 h-7 bg-white border-2 border-[#4B0082] rounded flex items-center justify-center text-sm"
                  aria-label={`${selectedIds.has(String(item.id)) ? "Deselect" : "Select"} ${item.title}`}
                  aria-pressed={selectedIds.has(String(item.id))}
                >
                  {selectedIds.has(String(item.id)) ? "✓" : ""}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={(e) => handleDelete(e, item)}
                  disabled={isDeleting}
                  className="absolute top-2 left-2 z-10 bg-red-600 text-white p-1.5 rounded-md hover:bg-red-700 active:scale-95 transition-all text-xs opacity-0 group-hover:opacity-100 flex items-center justify-center shadow-md border border-white disabled:opacity-50"
                  title="Hapus Momen"
                >
                  🗑️
                </button>
              )}

              <div className="relative aspect-video">
                {isVideo(item) ? (
                  <div className="w-full h-full bg-black flex items-center justify-center relative overflow-hidden">
                    <video
                      src={getUrl(item)}
                      className="absolute inset-0 w-full h-full object-cover opacity-70"
                      muted
                      preload="metadata"
                    />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-12 h-12 bg-[#FF00FF]/80 rounded-full flex items-center justify-center text-white text-2xl">
                        ▶
                      </div>
                    </div>
                    <div className="absolute top-2 right-2 bg-[#FF00FF] text-white text-xs px-2 py-1 rounded-full font-bold">
                      VIDEO
                    </div>
                  </div>
                ) : (
                  <>
                    <LazyImage
                      src={getUrl(item)}
                      alt={item.title}
                      className="w-full h-full"
                    />
                    <div className="absolute top-2 right-2 bg-black/70 text-white text-xs px-2 py-1 rounded-full">
                      {item.type}
                    </div>
                  </>
                )}
              </div>
              <div className="p-3">
                <p className="font-bold text-[#2D1B4E] group-hover:text-[#FF00FF] line-clamp-2 text-sm">
                  {item.title}
                </p>
                <div className="flex justify-between items-end mt-1">
                  <div>
                    <p className="text-xs text-[#FF00FF]">by {item.uploader}</p>
                    <p className="text-xs text-gray-500">{item.date}</p>
                  </div>
                  <span
                    onClick={(e) => handleDelete(e, item)}
                    className="sm:hidden text-sm bg-gray-100 p-1 rounded border border-gray-300"
                  >
                    🗑️
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {mediaItems.length > 0 && visibleItems.length === 0 && (
        <div className="py-8 text-center text-[#4B0082]">
          No {filter === "image" ? "images" : "videos"} found in the loaded gallery.
        </div>
      )}
      {hasMore && (
        <div className="flex justify-center py-6">
          <button
            type="button"
            onClick={() => loadAllMedia(false)}
            disabled={isLoading}
            className="nes-btn is-primary text-xs"
          >
            {isLoading ? "LOADING..." : "LOAD MORE"}
          </button>
        </div>
      )}

      {/* Lightbox Section */}
      <AnimatePresence>
        {selected && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-black/95 flex flex-col justify-between z-[200] overflow-hidden"
          >
            {/* Top Bar Area */}
<div className="p-4 flex justify-between items-center z-30 w-full bg-gradient-to-b from-black/80 to-transparent">
  <div className="flex gap-2 items-center">
    {lightboxZoom.scale > 1.1 && (
      <div className="bg-black/60 text-white px-3 py-1 rounded-full text-xs font-mono">
        {Math.round(lightboxZoom.scale * 100)}%
      </div>
    )}
    
    {/* 👇 TOMBOL DOWNLOAD BARU */}
    <button
      onClick={(e) => handleDownload(e, selected)}
      className="bg-green-600 text-white px-3 py-1.5 rounded-full font-bold text-xs flex items-center gap-1 hover:bg-green-700 active:scale-95 transition-transform border border-white/50"
    >
      📥 Download
    </button>

    <button
      onClick={(e) => handleDelete(e, selected)}
      className="bg-red-600 text-white px-3 py-1.5 rounded-full font-bold text-xs flex items-center gap-1 hover:bg-red-700 active:scale-95 transition-transform border border-white/50"
    >
      🗑️ Hapus
    </button>
  </div>
  <button
    onClick={(e) => {
      e.stopPropagation();
      setSelected(null);
    }}
    className="w-12 h-12 bg-[#FF00FF] text-white rounded-full flex items-center justify-center text-xl font-bold border-2 border-white shadow-md active:scale-90 transition-transform"
  >
    ✕
  </button>
</div>

            {/* Central Media Viewer Frame */}
            <div
              ref={lightboxZoom.containerRef}
              {...lightboxZoom.handlers}
              onDragStart={(e) => e.preventDefault()}
              className="relative flex-1 w-full flex items-center justify-center overflow-hidden p-2 touch-none select-none"
              onClick={() => {
                if (lightboxZoom.scale <= 1.1) setSelected(null);
              }}
            >
              {isVideo(selected) ? (
                <video
                  src={getUrl(selected)}
                  className="max-w-full max-h-[65vh] sm:max-h-[80vh] object-contain select-none z-10"
                  controls
                  autoPlay
                  playsInline
                />
              ) : (
                <motion.img
                  src={getUrl(selected)}
                  alt={selected.title}
                  className={`max-w-full max-h-[85vh] object-contain select-none ${
                    lightboxZoom.scale > 1.1 ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                  }`}
                  animate={{
                    scale: lightboxZoom.scale,
                    x: lightboxZoom.position.x,
                    y: lightboxZoom.position.y,
                  }}
                  transition={{
                    type: lightboxZoom.scale === 1 ? "spring" : "tween",
                    stiffness: 250,
                    damping: 25,
                    duration: lightboxZoom.scale === 1 ? 0.25 : 0,
                  }}
                  draggable={false}
                />
              )}
            </div>

            {/* Bottom Info Title Card */}
            <div className="bg-gradient-to-t from-black via-black/90 to-transparent p-4 pb-6 sm:p-6 z-20 w-full border-t border-white/10">
              <h3 className="text-white font-bold text-base sm:text-lg">
                {selected.title}
              </h3>
              <p className="text-[#FF00FF] text-xs sm:text-sm">
                by {selected.uploader} • {selected.date}
              </p>
              <p className="text-white/60 text-[11px] mt-1.5 leading-tight">
                {isVideo(selected) ? "🎬 Video Player" : "📸 Image Viewer"} •{" "}
                {lightboxZoom.scale > 1.1
                  ? "PC: Geser dengan klik-kiri mouse | Mobile: Geser dengan 1 jari"
                  : "PC: Scroll mouse/trackpad untuk zoom, double-klik reset | Mobile: Cubit gambar"}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
