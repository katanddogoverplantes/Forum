const API_URL = (
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");


export type ForumAttachment = {
  id: number;
  topic_id: number | null;
  post_id: number | null;
  uploader_id: number;
  original_name: string;
  content_type: string;
  file_size: number;
  created_at: string;
  download_url: string;
};

export type ForumTag = {
  id: number;
  name: string;
  created_by: number | null;
  usage_count: number;
};

export type ForumCategory = {
  id: number;
  slug: string;
  name: string;
  description: string;
  topic_count: number;
};

export type ForumTopic = {
  id: number;
  category_id: number;
  author_id: number;
  title: string;
  content: string;
  author: string;
  category: string;
  category_slug: string;
  views: number;
  replies: number;
  is_pinned: number;
  is_locked: number;
  created_at: string;
  updated_at: string;
  edited_at?: string | null;
  attachments?: ForumAttachment[];
  tags?: ForumTag[];
};

export type ForumPost = {
  id: number;
  topic_id: number;
  parent_post_id?: number | null;
  author_id: number;
  content: string;
  author: string;
  display_name: string;
  created_at: string;
  edited_at: string | null;
  likes: number;
  dislikes: number;
  my_vote: 1 | -1 | null;
  attachments?: ForumAttachment[];
};
export type ApiRecord = {
  id: number;
  [key: string]: unknown;
};

export type Community = ApiRecord & {
  name: string;
  description?: string | null;
  member_count?: number;
};

export type Channel = ApiRecord & {
  name: string;
  channel_type?: string;
  community_id?: number;
};

export type Message = ApiRecord & {
  content: string;
  user_id?: number;
  username?: string;
  created_at?: string;
  edited_at?: string | null;
};

export type AccountDeletionStatus = {
  pending: boolean;
  requested_at: string | null;
  scheduled_for: string | null;
  recovery_days: number;
};

export type Profile = {
  id: number;
  username: string;
  email: string;
  display_name: string;
  avatar_url: string;
  bio: string;
  status: "online" | "away" | "busy" | "offline";
  created_at?: string;
};

export type PublicProfile = {
  id: number;
  username: string;
  display_name: string;
  avatar_url: string;
  bio: string;
  status: "online" | "away" | "busy" | "offline" | null;
  friends_visible: boolean;
  can_receive_friend_requests: boolean;
  is_owner: boolean;
  created_at?: string;
};

export type PublicProfileFriend = {
  id: number;
  username: string;
  display_name: string;
  avatar_url: string;
  status: "online" | "away" | "busy" | "offline" | null;
};

export type PrivacySettings = {
  profile_visibility: "everyone" | "friends" | "nobody";
  show_status: boolean;
  show_friends: boolean;
  allow_friend_requests: boolean;
  updated_at?: string;
};

export type CommunityMember = {
  user_id: number;
  username: string;
  display_name: string;
  avatar_url: string;
  status: string;
  role: "owner" | "admin" | "moderator" | "member";
  joined_at?: string;
};

export type Notification = {
  id: number;
  title: string;
  body: string;
  is_read: number;
  created_at: string;
  topic_id?: number | null;
  post_id?: number | null;
};

export type SearchResults = {
  communities: Community[];
  users: Array<{
    id: number;
    username: string;
    display_name: string;
    avatar_url: string;
  }>;
  messages: Message[];
};

export type Report = {
  id: number;
  reporter_id: number;
  target_user_id: number | null;
  message_id: number | null;
  reason: string;
  status: string;
  resolution?: string;
  created_at: string;
};

function getAuthToken(): string {
  return (
    localStorage.getItem("comind_access_token") ||
    localStorage.getItem("token") ||
    localStorage.getItem("access_token") ||
    ""
  );
}

const unsupportedTopicAttachments = new Set<number>();

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  if (options.body !== undefined && options.body !== null && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const token = getAuthToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;

  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      `Не удалось подключиться к VIAMUCUS API (${API_URL}). Проверь backend.`,
    );
  }

  if (response.status === 204) return undefined as T;

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const detail = (data as { detail?: unknown })?.detail;
    const message = Array.isArray(detail)
      ? detail.map((item: { msg?: string }) => item.msg || "").filter(Boolean).join("; ")
      : typeof detail === "string"
        ? detail
        : `Ошибка HTTP ${response.status}`;

    if (response.status === 401) {
      throw new Error("Сессия истекла. Войди в аккаунт заново.");
    }

    throw new Error(message);
  }

  return data as T;
}

function list<T>(value: unknown, label: string): T[] {
  if (Array.isArray(value)) return value as T[];

  if (value && typeof value === "object") {
    const obj = value as { items?: unknown; results?: unknown };
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.results)) return obj.results as T[];
  }

  throw new Error(`Неожиданный формат ответа API: ${label}`);
}

function body(data: unknown): string {
  return JSON.stringify(data);
}

export const api = {
  // Сообщества
  async getCommunities(): Promise<Community[]> {
    return list(await request("/api/communities/"), "communities");
  },

  getCommunity(id: number): Promise<Community> {
    return request(`/api/communities/${id}`);
  },

  createCommunity(data: { name: string; description: string }): Promise<Community> {
    return request("/api/communities/", {
      method: "POST",
      body: body(data),
    });
  },

  joinCommunity(id: number) {
    return request<{ status: string; community_id: number }>(
      `/api/communities/${id}/join`,
      { method: "POST" },
    );
  },

  updateCommunity(id: number, data: { name: string; description: string }) {
    return request<Community>(`/api/communities/${id}`, {
      method: "PATCH",
      body: body(data),
    });
  },

  deleteCommunity(id: number) {
    return request<{ status: string; community_id: number }>(
      `/api/communities/${id}`,
      { method: "DELETE" },
    );
  },

  async getMembers(id: number): Promise<CommunityMember[]> {
    return list(await request(`/api/communities/${id}/members`), "members");
  },

  setMemberRole(
    communityId: number,
    userId: number,
    role: "admin" | "moderator" | "member",
  ) {
    return request(`/api/communities/${communityId}/members/${userId}`, {
      method: "PATCH",
      body: body({ role }),
    });
  },

  // Текстовые и голосовые каналы
  async getChannels(communityId: number): Promise<Channel[]> {
    return list(
      await request(`/api/communities/${communityId}/channels`),
      "channels",
    );
  },

  createChannel(communityId: number, name: string): Promise<Channel> {
    return request(`/api/communities/${communityId}/channels`, {
      method: "POST",
      body: body({ name }),
    });
  },

  createVoiceChannel(communityId: number, name: string): Promise<Channel> {
    return request(`/api/communities/${communityId}/voice-channels`, {
      method: "POST",
      body: body({ name }),
    });
  },

  renameChannel(id: number, name: string) {
    return request(`/api/channels/${id}`, {
      method: "PATCH",
      body: body({ name }),
    });
  },

  deleteChannel(id: number) {
    return request(`/api/channels/${id}`, { method: "DELETE" });
  },

  // Сообщения
  async getMessages(channelId: number, limit = 50): Promise<Message[]> {
    return list(
      await request(`/api/channels/${channelId}/messages?limit=${limit}`),
      "messages",
    );
  },

  sendMessage(channelId: number, content: string): Promise<Message> {
    return request(`/api/channels/${channelId}/messages`, {
      method: "POST",
      body: body({ content }),
    });
  },

  editMessage(id: number, content: string) {
    return request(`/api/messages/${id}`, {
      method: "PATCH",
      body: body({ content }),
    });
  },

  deleteMessage(id: number) {
    return request(`/api/messages/${id}`, { method: "DELETE" });
  },

  // Профиль пользователя
  getPublicProfile(username: string): Promise<PublicProfile> {
    return request(`/api/profile/${encodeURIComponent(username)}`);
  },

  getPublicProfileFriends(username: string): Promise<{ items: PublicProfileFriend[]; visible: boolean }> {
    return request(`/api/profile/${encodeURIComponent(username)}/friends`);
  },

  getProfile(): Promise<Profile> {
    return request("/api/profile/me");
  },

  updateProfile(data: Partial<Pick<
    Profile,
    "display_name" | "bio" | "avatar_url" | "status"
  >>) {
    return request<Profile>("/api/profile/me", {
      method: "PATCH",
      body: body(data),
    });
  },



  getAccountDeletionStatus(): Promise<AccountDeletionStatus> {
    return request<AccountDeletionStatus>("/api/auth/deletion-status");
  },

  requestAccountDeletion(password: string, confirmation: string) {
    return request<{ status: string; scheduled_for?: string; recovery_days?: number }>(
      "/api/auth/deletion-request",
      { method: "POST", body: body({ password, confirmation }) },
    );
  },

  cancelAccountDeletion(password: string) {
    return request<{ status: string }>("/api/auth/deletion-cancel", {
      method: "POST",
      body: body({ password }),
    });
  },

  changeAccountPassword(currentPassword: string, newPassword: string) {
    return request<{ status: string }>("/api/auth/change-password", {
      method: "POST",
      body: body({ current_password: currentPassword, new_password: newPassword }),
    });
  },

  changeAccountEmail(currentPassword: string, newEmail: string) {
    return request<{ status: string; email: string }>("/api/auth/change-email", {
      method: "POST",
      body: body({ current_password: currentPassword, new_email: newEmail }),
    });
  },

  getPrivacySettings(): Promise<PrivacySettings> {
    return request("/api/privacy/settings");
  },

  updatePrivacySettings(data: Partial<PrivacySettings>): Promise<PrivacySettings> {
    return request("/api/privacy/settings", {
      method: "PATCH",
      body: body(data),
    });
  },

  // Поиск
  search(query: string): Promise<SearchResults> {
    return request(`/api/search?q=${encodeURIComponent(query)}`);
  },

  // Уведомления
  getNotifications(limit = 50) {
    return request<{ items: Notification[]; unread: number }>(
      `/api/notifications?limit=${limit}`,
    );
  },

  readNotification(id: number) {
    return request(`/api/notifications/${id}/read`, { method: "POST" });
  },

  readAllNotifications() {
    return request("/api/notifications/read-all", { method: "POST" });
  },

  // Жалобы и модерация
  createReport(data: {
    target_user_id?: number;
    message_id?: number;
    reason: string;
  }) {
    return request<Report>("/api/reports", {
      method: "POST",
      body: body(data),
    });
  },

  getReports() {
    return request<Report[]>("/api/moderation/reports");
  },

  resolveReport(
    id: number,
    status: "resolved" | "rejected",
    resolution: string,
  ) {
    return request(`/api/moderation/reports/${id}/resolve`, {
      method: "POST",
      body: body({ status, resolution }),
    });
  },

  blockUser(userId: number, reason = "", communityId?: number) {
    const query = communityId === undefined
      ? ""
      : `?community_id=${communityId}`;

    return request(`/api/moderation/users/${userId}/block${query}`, {
      method: "POST",
      body: body({ reason }),
    });
  },

  getModerationLog(communityId?: number) {
    const query = communityId === undefined
      ? ""
      : `?community_id=${communityId}`;

    return request(`/api/moderation/log${query}`);
  },

  // Голосовые комнаты: управление участием и сигналами
  joinVoice(channelId: number) {
    return request(`/api/voice/${channelId}/join`, { method: "POST" });
  },

  leaveVoice(channelId: number) {
    return request(`/api/voice/${channelId}/leave`, { method: "POST" });
  },

  getVoicePresence(channelId: number) {
    return request(`/api/voice/${channelId}/presence`);
  },

  muteVoice(channelId: number, muted: boolean) {
    return request(`/api/voice/${channelId}/mute`, {
      method: "PATCH",
      body: body({ muted }),
    });
  },

  sendVoiceSignal(
    channelId: number,
    receiverId: number,
    signal: Record<string, unknown>,
  ) {
    return request(`/api/voice/${channelId}/signal`, {
      method: "POST",
      body: body({
        receiver_id: receiverId,
        payload: JSON.stringify(signal),
      }),
    });
  },

  getVoiceSignals(channelId: number) {
    return request<Array<{
      id: number;
      sender_id: number;
      receiver_id: number;
      payload: string;
    }>>(`/api/voice/${channelId}/signals`);
  },

  // Форум VIAMUCUS
  async getForumCategories(): Promise<ForumCategory[]> {
    return list(await request("/api/forum/categories"), "forum categories");
  },

  async getForumTopics(options: {
    category_id?: number;
    q?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<{
    items: ForumTopic[];
    total: number;
    limit: number;
    offset: number;
  }> {
    const params = new URLSearchParams();

    if (options.category_id !== undefined)
      params.set("category_id", String(options.category_id));

    if (options.q) params.set("q", options.q);
    if (options.limit) params.set("limit", String(options.limit));
    if (options.offset) params.set("offset", String(options.offset));

    return request(`/api/forum/topics?${params.toString()}`);
  },

  getForumTopic(id: number): Promise<ForumTopic> {
    return request(`/api/forum/topics/${id}`);
  },

  async getForumTopicAttachments(id: number): Promise<ForumAttachment[]> {
    if (unsupportedTopicAttachments.has(id)) return [];
    try {
      return await request(`/api/forum/topics/${id}/attachments`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (
        msg.includes("401") ||
        msg.includes("403") ||
        msg.includes("404") ||
        msg.includes("415")
      ) {
        unsupportedTopicAttachments.add(id);
        return [];
      }
      throw err;
    }
  },

  getForumTopicBySlug(slug: string): Promise<ForumTopic> {
    return request(`/api/forum/topics/by-slug/${encodeURIComponent(slug)}`);
  },

  createForumTopic(data: {
    category_id: number;
    title: string;
    content: string;
  }): Promise<ForumTopic> {
    return request("/api/forum/topics", {
      method: "POST",
      body: body(data),
    });
  },

  updateForumTopic(id: number, data: {
    title: string;
    content: string;
  }): Promise<ForumTopic> {
    return request(`/api/forum/topics/${id}`, {
      method: "PATCH",
      body: body(data),
    });
  },

  deleteForumTopic(id: number) {
    return request(`/api/forum/topics/${id}`, { method: "DELETE" });
  },

  async getForumPosts(id: number): Promise<{
    items: ForumPost[];
    total: number;
  }> {
    return request(`/api/forum/topics/${id}/posts`);
  },

  createForumPost(id: number, content: string, parentPostId: number | null = null): Promise<ForumPost> {
    return request(`/api/forum/topics/${id}/posts`, {
      method: "POST",
      body: body({ content, parent_post_id: parentPostId }),
    });
  },

  updateForumPost(id: number, content: string): Promise<ForumPost> {
    return request(`/api/forum/posts/${id}`, {
      method: "PATCH",
      body: body({ content }),
    });
  },

  deleteForumPost(id: number) {
    return request(`/api/forum/posts/${id}`, { method: "DELETE" });
  },

  voteForumPost(
    postId: number,
    vote: 1 | -1 | null
  ): Promise<{ post_id: number; likes: number; dislikes: number; my_vote: 1 | -1 | null }> {
    return request(`/api/forum/posts/${postId}/vote`, {
      method: "PUT",
      body: body({ vote }),
    });
  },
  // Вложения форума
  async uploadForumAttachment(
    entity: "topic" | "post",
    id: number,
    file: File,
  ): Promise<ForumAttachment> {
    const token = getAuthToken();
    const form = new FormData();
    form.append("file", file);

    let response: Response;
    try {
      response = await fetch(
        `${API_URL}/api/forum/${entity === "topic" ? "topics" : "posts"}/${id}/attachments`,
        {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        },
      );
    } catch {
      throw new Error("Не удалось загрузить вложение. Проверьте соединение с сервером.");
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        typeof data.detail === "string" ? data.detail : `Ошибка загрузки: HTTP ${response.status}`,
      );
    }
    return data as ForumAttachment;
  },

  async downloadForumAttachment(id: number, filename: string): Promise<void> {
    const token = getAuthToken();
    const response = await fetch(`${API_URL}/api/forum/attachments/${id}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

    if (!response.ok) {
      throw new Error(response.status === 404 ? "Файл не найден" : "Не удалось скачать файл");
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  },

  deleteForumAttachment(id: number) {
    return request(`/api/forum/attachments/${id}`, { method: "DELETE" });
  },

  // Проверка backend
  health() {
    return request<{ status: string; service?: string }>("/api/health");
  },

  featureHealth() {
    return request<{
      status: string;
      features: string[];
      voice_media: string;
    }>("/api/health/features");
  },
};

export { API_URL };



export async function previewForumAttachment(id: number, filename: string): Promise<void> {
  const token = localStorage.getItem("comind_access_token") || localStorage.getItem("access_token");
  if (!token) throw new Error("Необходима авторизация");

  const base = API_URL.replace(/\/+$/, "");
  let response: Response;
  try {
    response = await fetch(`${base}/api/forum/attachments/${id}/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error("Не удалось подключиться к серверу вложений. Проверьте, запущен ли backend.");
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error("Нет доступа к файлу. Обновите сеанс и попробуйте снова.");
    }
    if (response.status === 404) throw new Error("Файл не найден на сервере.");
    throw new Error(`Не удалось открыть файл (HTTP ${response.status}).`);
  }

  const originalBlob = await response.blob();
  const ext = (filename.split(".").pop() || "").toLowerCase();
  const extensionTypes: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
    mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4", ogv: "video/ogg",
    ogg: "audio/ogg", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
    pdf: "application/pdf",
  };
  const headerMime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const blobMime = (originalBlob.type || "").split(";")[0].trim().toLowerCase();
  const usefulMime = (value: string) => value.startsWith("image/") || value.startsWith("video/") || value.startsWith("audio/") || value === "application/pdf";
  const mime = usefulMime(headerMime) ? headerMime : usefulMime(blobMime) ? blobMime : extensionTypes[ext] || "application/octet-stream";
  const blob = new Blob([originalBlob], { type: mime });
  const url = URL.createObjectURL(blob);

  const overlay = document.createElement("div");
  overlay.className = "viamucus-preview-backdrop";
  const dialog = document.createElement("div");
  dialog.className = "viamucus-preview-dialog";
  const header = document.createElement("div");
  header.className = "viamucus-preview-header";
  const title = document.createElement("span");
  title.textContent = filename;
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Закрыть";
  const content = document.createElement("div");
  content.className = "viamucus-preview-content";
  content.style.overflow = "auto";

  const zoomBar = document.createElement("div");
  zoomBar.className = "viamucus-preview-zoom";
  const zoomOut = document.createElement("button");
  zoomOut.type = "button";
  zoomOut.textContent = "−";
  const zoomRange = document.createElement("input");
  zoomRange.type = "range";
  zoomRange.min = "25"; zoomRange.max = "150"; zoomRange.step = "5"; zoomRange.value = "100";
  const zoomValue = document.createElement("strong");
  zoomValue.textContent = "100%";
  const zoomIn = document.createElement("button");
  zoomIn.type = "button"; zoomIn.textContent = "+";
  const zoomReset = document.createElement("button");
  zoomReset.type = "button"; zoomReset.textContent = "100%";
  let fittedImageWidth = 0;
  const setZoom = (value: number, image?: HTMLImageElement) => {
    const next = Math.max(25, Math.min(150, value));
    zoomRange.value = String(next);
    zoomValue.textContent = `${next}%`;
    if (image && fittedImageWidth) image.style.width = `${Math.round(fittedImageWidth * next / 100)}px`;
  };
  const prepareImageZoom = (image: HTMLImageElement) => {
    const fit = () => {
      if (!image.naturalWidth || !image.naturalHeight) return;
      const maxWidth = Math.max(240, Math.min(window.innerWidth * .9, 1400) - 40);
      const maxHeight = Math.max(240, window.innerHeight * .78);
      const scale = Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
      fittedImageWidth = image.naturalWidth * scale;
      setZoom(Number(zoomRange.value), image);
    };
    image.addEventListener("load", fit, { once: true });
    if (image.complete) fit();
    content.addEventListener("wheel", (event) => {
      event.preventDefault();
      setZoom(Number(zoomRange.value) + (event.deltaY < 0 ? 5 : -5), image);
    }, { passive: false });
  };
  zoomOut.addEventListener("click", () => setZoom(Number(zoomRange.value) - 5, content.querySelector("img") || undefined));
  zoomIn.addEventListener("click", () => setZoom(Number(zoomRange.value) + 5, content.querySelector("img") || undefined));
  zoomReset.addEventListener("click", () => setZoom(100, content.querySelector("img") || undefined));
  zoomRange.addEventListener("input", () => setZoom(Number(zoomRange.value), content.querySelector("img") || undefined));
  zoomBar.append(zoomOut, zoomRange, zoomValue, zoomIn, zoomReset);

  let closed = false;
  const closePreview = () => {
    if (closed) return;
    closed = true;
    const activeMedia = content.querySelector("video, audio");
    if (activeMedia instanceof HTMLMediaElement) {
      activeMedia.pause();
      activeMedia.removeAttribute("src");
      activeMedia.load();
    }
    overlay.remove();
    document.removeEventListener("keydown", onPreviewKeyDown);
    URL.revokeObjectURL(url);
  };
  const onPreviewKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") closePreview();
  };
  close.addEventListener("click", closePreview);
  header.append(title, close);

  if (mime.startsWith("image/")) {
    const image = document.createElement("img");
    image.src = url;
    image.alt = filename;
    image.className = "viamucus-preview-image-full";
    image.style.width = "100%";
    image.style.maxWidth = "none";
    image.style.maxHeight = "none";
    image.style.height = "auto";
    content.appendChild(image);
    prepareImageZoom(image);
  } else if (mime.startsWith("video/")) {
    const video = document.createElement("video");
    video.src = url;
    video.controls = true;
    video.autoplay = false;
    video.preload = "metadata";
    video.playsInline = true;
    video.className = "viamucus-preview-video";
    video.addEventListener("error", () => {
      if (closed) return;
      const notice = document.createElement("p");
      notice.textContent = "Браузер не смог воспроизвести этот контейнер или видеокодек. Можно скачать файл и открыть его локально.";
      const download = document.createElement("a");
      download.href = url;
      download.download = filename;
      download.textContent = "Скачать видео";
      download.className = "viamucus-preview-download-link";
      content.replaceChildren(notice, download);
    }, { once: true });
    content.appendChild(video);
  } else if (mime.startsWith("audio/")) {
    const audio = document.createElement("audio");
    audio.src = url;
    audio.controls = true;
    audio.preload = "metadata";
    content.appendChild(audio);
  } else if (mime === "application/pdf") {
    const frame = document.createElement("iframe");
    frame.src = url;
    frame.title = filename;
    content.appendChild(frame);
  } else {
    const notice = document.createElement("p");
    notice.textContent = "Предпросмотр для этого формата недоступен. Файл можно скачать.";
    const download = document.createElement("a");
    download.href = url;
    download.download = filename;
    download.textContent = "Скачать файл";
    download.className = "viamucus-preview-download-link";
    content.append(notice, download);
  }

  if (mime.startsWith("image/")) dialog.append(header, zoomBar, content);
  else dialog.append(header, content);
  overlay.appendChild(dialog);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) closePreview();
  });
  document.body.appendChild(overlay);
  document.addEventListener("keydown", onPreviewKeyDown);
}

// VIAMUCUS_HASHTAGS_API_V1
export async function getForumTags(q = "", limit = 15): Promise<ForumTag[]> {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  params.set("limit", String(limit));
  return request(`/api/forum/tags?${params.toString()}`);
}

export function getPopularForumTags(): Promise<ForumTag[]> {
  return request("/api/forum/tags/popular");
}

export function getForumTopicTags(
  topicIds: number[]
): Promise<Record<string, ForumTag[]>> {
  if (!topicIds.length) return Promise.resolve({});
  const params = new URLSearchParams();
  params.set("topic_ids", topicIds.join(","));
  return request(`/api/forum/tags/topics?${params.toString()}`);
}

export function setForumTopicTags(
  topicId: number,
  tags: string[],
  markEdited = true,
): Promise<{ tags: ForumTag[]; edited_at: string | null; updated_at: string }> {
  return request(`/api/forum/topics/${topicId}/tags`, {
    method: "PUT",
    body: body({ tags, mark_edited: markEdited }),
  });
}

export function getForumTagTopics(
  tag: string,
  options: {
    category_id?: number;
    q?: string;
    limit?: number;
    offset?: number;
  } = {}
): Promise<{
  items: ForumTopic[];
  total: number;
  limit: number;
  offset: number;
}> {
  const params = new URLSearchParams();
  if (options.category_id !== undefined)
    params.set("category_id", String(options.category_id));
  if (options.q) params.set("q", options.q);
  if (options.limit) params.set("limit", String(options.limit));
  if (options.offset) params.set("offset", String(options.offset));
  return request(`/api/forum/tags/${encodeURIComponent(tag)}/topics?${params.toString()}`);
}

export function reportForumTag(tagId: number): Promise<{ ok: boolean; message: string }> {
  return request(`/api/forum/tags/${tagId}/report`, {
    method: "POST",
    body: body({ reason: "Пользователь сообщил о неподходящем хештеге" }),
  });
}

export function getForumTagReports(): Promise<unknown[]> {
  return request("/api/forum/tags/reports");
}

export function moderateForumTag(tagId: number, isBlocked: boolean) {
  return request(`/api/forum/tags/${tagId}/moderation`, {
    method: "PATCH",
    body: body({ is_blocked: isBlocked }),
  });
}


// VIAMUCUS_DIRECTORY_USERS_API_V1
export function getForumUsers(
  limit = 200,
  offset = 0,
  q = ""
): Promise<{
  items: SearchResults["users"];
  total: number;
  limit: number;
  offset: number;
}> {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  if (q) params.set("q", q);

  return request(`/api/forum/directory/users?${params.toString()}`);
}


export async function deleteForumAttachment(attachmentId: number): Promise<void> {
  const base = (import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE || "https://viamucus-api.onrender.com").replace(/\/+$/, "");
  const token = getAuthToken();
  const res = await fetch(`${base}/api/forum/attachments/${attachmentId}`, {
    method: "DELETE",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    throw new Error(`\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0443\u0434\u0430\u043b\u0438\u0442\u044c \u0432\u043b\u043e\u0436\u0435\u043d\u0438\u0435 (${res.status})`);
  }
}
