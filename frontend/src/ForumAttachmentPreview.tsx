import { useEffect, useRef, useState } from "react";
import { API_URL, api, previewForumAttachment } from "./api";

type Attachment = Record<string, unknown>;

const failedAttachmentIds = new Set<number>();
function markAttachmentFailed(id: number) {
  if (id > 0) failedAttachmentIds.add(id);
}


function field(file: Attachment, names: string[]): string {
  for (const name of names) {
    const value = file[name];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

function fileId(file: Attachment): number {
  return Number(file.id ?? file.attachment_id ?? file.file_id ?? 0);
}

function fileName(file: Attachment): string {
  return field(file, [
    "original_filename",
    "original_name",
    "filename",
    "file_name",
    "name",
    "stored_filename"
  ]) || `Файл ${fileId(file)}`;
}

function fileKind(file: Attachment): "image" | "video" | "audio" | "document" {
  const mime = field(file, [
    "content_type",
    "mime_type",
    "media_type",
    "file_type"
  ]).toLowerCase();

  const extension = fileName(file).split(".").pop()?.toLowerCase() || "";

  if (mime.startsWith("image/") ||
      ["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(extension)) {
    return "image";
  }

  if (mime.startsWith("video/") ||
      ["mp4", "webm", "mov", "m4v", "ogv"].includes(extension)) {
    return "video";
  }

  if (mime.startsWith("audio/") ||
      ["mp3", "wav", "ogg", "m4a", "aac", "flac"].includes(extension)) {
    return "audio";
  }

  return "document";
}

function authHeaders(): HeadersInit {
  const token = localStorage.getItem("comind_access_token") || localStorage.getItem("access_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function usableMediaBlob(blob: Blob, file: Attachment): Blob {
  const declared = field(file, ["content_type", "mime_type", "media_type"]).toLowerCase();
  if (declared.startsWith("image/") || declared.startsWith("audio/") || declared.startsWith("video/")) {
    return new Blob([blob], { type: declared });
  }
  if (blob.type && blob.type !== "application/octet-stream") return blob;

  const extension = fileName(file).split(".").pop()?.toLowerCase() || "";
  const byExtension: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
    mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", ogv: "video/ogg",
    mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
  };
  const type = byExtension[extension];
  return type ? new Blob([blob], { type }) : blob;
}

async function downloadFile(file: Attachment) {
  const response = await fetch(
    `${API_URL.replace(/\/+$/, "")}/api/forum/attachments/${fileId(file)}/download`,
    { headers: authHeaders() }
  );

  if (!response.ok) throw new Error("Не удалось скачать вложение");

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = fileName(file);
  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function ForumAttachmentPreview({
  attachments,
  showVideoPreview = true,
}: {
  attachments?: Attachment[] | null;
  showVideoPreview?: boolean;
}) {
  const files = (attachments || []).filter(file => fileId(file) > 0);
  const signature = JSON.stringify(files);

  const [media, setMedia] = useState<Record<number, string>>({});
  const [videoMedia, setVideoMedia] = useState<Record<number, string>>({});
  const [videoLoading, setVideoLoading] = useState<Record<number, boolean>>({});
  const [videoErrors, setVideoErrors] = useState<Record<number, string>>({});
  const videoUrlsRef = useRef<string[]>([]);
  const videoLoadStartedRef = useRef<Set<number>>(new Set());
  const galleryRef = useRef<HTMLDivElement | null>(null);

  async function loadVideoPreview(file: Attachment) {
    const id = fileId(file);
    if (id <= 0 || failedAttachmentIds.has(id)) return;
    try {
      const url = `${API_URL.replace(/\/+$/, "")}/api/forum/attachments/${id}/download`;
      const res = await fetch(url, { headers: authHeaders() });
      if (!res.ok) {
        markAttachmentFailed(id);
        return;
      }
      const blob = await res.blob();
      const usable = usableMediaBlob(blob, file);
      const objectUrl = URL.createObjectURL(usable);
      setVideoMedia((prev: any) => ({ ...prev, [id]: objectUrl }));
    } catch {
      markAttachmentFailed(id);
    }
  }

  useEffect(() => {
    if (!showVideoPreview) return;
    const root = galleryRef.current;
    if (!root) return;
    const videoFiles = files.filter((file) => fileKind(file) === "video");
    if (!videoFiles.length) return;

    const elements = Array.from(root.querySelectorAll<HTMLElement>("[data-video-preview-id]"));
    if (typeof IntersectionObserver === "undefined") {
      videoFiles.forEach((file) => void loadVideoPreview(file));
      return;
    }

    const byId = new Map(videoFiles.map((file) => [String(fileId(file)), file]));
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = (entry.target as HTMLElement).dataset.videoPreviewId || "";
        const file = byId.get(id);
        if (file) void loadVideoPreview(file);
        observer.unobserve(entry.target);
      }
    }, { rootMargin: "220px 0px" });

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [signature, showVideoPreview]);

  useEffect(() => {
    let active = true;
    const urls: string[] = [];

    async function loadMedia() {
      const currentFiles = JSON.parse(signature) as Attachment[];
      const loaded: Record<number, string> = {};

      for (const file of currentFiles) {
        const kind = fileKind(file);

        if (kind !== "image" && kind !== "audio") continue;

        const id = fileId(file);
        if (id <= 0 || failedAttachmentIds.has(id)) continue;

        try {
          const response = await fetch(
            `${API_URL.replace(/\/+$/, "")}/api/forum/attachments/${id}/download`,
            { headers: authHeaders() }
          );

          if (!response.ok) {
            markAttachmentFailed(id);
            continue;
          }

          const blob = usableMediaBlob(await response.blob(), file);
          const url = URL.createObjectURL(blob);

          if (!active) {
            URL.revokeObjectURL(url);
            continue;
          }

          urls.push(url);
          loaded[id] = url;
        } catch {
          markAttachmentFailed(id);
        }
      }

      if (active) setMedia(loaded);
    }

    setMedia({});
    void loadMedia();

    return () => {
      active = false;
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [signature]);

  useEffect(() => {
    setVideoMedia({});
    setVideoLoading({});
    setVideoErrors({});
    videoLoadStartedRef.current.clear();
    return () => {
      videoUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      videoUrlsRef.current = [];
    };
  }, [signature]);

  if (!files.length) return null;

  return (
    <div className="viamucus-attachment-gallery" ref={galleryRef}>
      {files.map(file => {
        const id = fileId(file);
        const name = fileName(file);
        const kind = fileKind(file);

        return (
          <div className="viamucus-attachment-item" key={id} data-video-preview-id={kind === "video" ? String(id) : undefined}>
            {kind === "image" && (
              media[id] ? (
                <img
                  src={media[id]}
                  alt={name}
                  className="viamucus-gallery-image"
                  title="Нажмите, чтобы открыть фотографию в полном размере"
                  loading="lazy"
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    void previewForumAttachment(id, name).catch((error) => {
                      console.error(error);
                      alert(error instanceof Error ? error.message : "Не удалось открыть фотографию.");
                    });
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      void previewForumAttachment(id, name).catch((error) => {
                        console.error(error);
                        alert(error instanceof Error ? error.message : "Не удалось открыть фотографию.");
                      });
                    }
                  }}
                />
              ) : (
                <span className="viamucus-media-loading">
                  Загрузка изображения...
                </span>
              )
            )}

            {kind === "audio" && (
              media[id] ? (
                <audio controls preload="metadata" src={media[id]} />
              ) : (
                <span className="viamucus-media-loading">
                  Загрузка аудио...
                </span>
              )
            )}

            {kind === "video" && (
              <>
                <span className="viamucus-attachment-name">{name}</span>
                {videoMedia[id] ? (
                  <video
                    key={id}
                    className="viamucus-inline-video-preview"
                    src={videoMedia[id]}
                    controls
                    preload="metadata"
                    playsInline
                    onClickCapture={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => event.stopPropagation()}
                    onError={() => setVideoErrors((current) => ({ ...current, [id]: "Браузер не поддерживает этот видеокодек или контейнер." }))}
                  >
                    Ваш браузер не поддерживает воспроизведение этого видео.
                  </video>
                ) : showVideoPreview ? (
                  <div className="viamucus-video-preview-actions">
                    <span>{videoLoading[id] ? "Подготавливается предпросмотр..." : "Предпросмотр загружается при появлении на экране."}</span>
                    <button type="button" onClick={() => { void downloadFile(file).catch(() => setVideoErrors((current) => ({ ...current, [id]: "Не удалось скачать видео." }))); }}>
                      Скачать
                    </button>
                  </div>
                ) : (
                  <span className="viamucus-video-preview-hint">Предпросмотр доступен в публикации.</span>
                )}
                {videoErrors[id] && (
                  <div className="viamucus-video-preview-error">
                    <small>{videoErrors[id]}</small>
                    <button type="button" onClick={() => { void downloadFile(file).catch(() => setVideoErrors((current) => ({ ...current, [id]: "Не удалось скачать видео." }))); }}>Скачать файл</button>
                  </div>
                )}
              </>
            )}

            {kind === "document" && (
              <>
                <span className="viamucus-attachment-name">{name}</span>
                <div className="viamucus-attachment-actions">
                  <button type="button" onClick={() => { void downloadFile(file).catch(() => alert("Не удалось скачать файл.")); }}>Скачать</button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function TopicAttachmentPreview({ topicId, showVideoPreview = false }: { topicId: number; showVideoPreview?: boolean }) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    setLoaded(false);
    api.getForumTopicAttachments(topicId)
      .then((items) => {
        if (active) setAttachments(Array.isArray(items) ? (items as unknown as Attachment[]) : []);
      })
      .catch(() => {
        if (active) setAttachments([]);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => { active = false; };
  }, [topicId]);
  if (!loaded && attachments.length === 0) return null;
  const visible = attachments.filter((f) => !failedAttachmentIds.has(fileId(f)));
  if (visible.length === 0) return null;
  return <ForumAttachmentPreview attachments={visible} showVideoPreview={showVideoPreview} />;
}

export function HomeForumAttachmentFeed() {
  const [ids, setIds] = useState<number[]>([]);

  useEffect(() => {
    let active = true;

    fetch(`${API_URL.replace(/\/+$/, "")}/api/forum/topics`, {
      headers: authHeaders()
    })
      .then(response => {
        if (!response.ok) throw new Error("Не удалось получить темы");
        return response.json();
      })
      .then(result => {
        const items = Array.isArray(result.items) ? result.items : [];
        if (active) {
          setIds(items.slice(0, 8).map((item: { id: number }) => item.id));
        }
      })
      .catch(error => console.error("Вложения главной:", error));

    return () => {
      active = false;
    };
  }, []);

  if (!ids.length) return null;

  return (
    <section className="viamucus-home-attachments">
      {ids.map(id => (
        <TopicAttachmentPreview key={id} topicId={id} />
      ))}
    </section>
  );
}