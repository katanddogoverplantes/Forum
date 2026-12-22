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
  created_at?: string;
};

export type PrivacySettings = {
  profile_visibility: "everyone" | "friends" | "nobody";
  show_status: boolean;
  allow_friend_requests: boolean;
  friends_visibility: "everyone" | "friends" | "nobody";
  allow_direct_messages: "everyone" | "friends";
  discoverable_in_search: boolean;
  updated_at?: string;
};

export type PrivacyBlockedUser = {
  id: number;
  username: string;
  display_name: string;
  avatar_url: string;
  reason: string;
  created_at: string;
};

export type PublicProfileFriend = {
  id: number;
  username: string;
  display_name: string;
  avatar_url: string;
  status: "online" | "away" | "busy" | "offline" | null;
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

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");

  if (options.body !== undefined && options.body !== null) {
    headers.set("Content-Type", "application/json");
  }

  const token = localStorage.getItem("comind_access_token");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;

  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      `Не удалось подключиться к COMIND API (${API_URL}). Проверь backend.`,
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

  getPrivacySettings(): Promise<PrivacySettings> {
    return request("/api/privacy/settings");
  },

  updatePrivacySettings(data: Partial<PrivacySettings>): Promise<PrivacySettings> {
    return request("/api/privacy/settings", {
      method: "PATCH",
      body: body(data),
    });
  },

  getPrivacyBlockedUsers(): Promise<PrivacyBlockedUser[]> {
    return request("/api/privacy/blocked");
  },

  addPrivacyBlockedUser(username: string): Promise<{ status: string; user_id: number }> {
    return request("/api/privacy/blocked", {
      method: "POST",
      body: body({ username }),
    });
  },

  removePrivacyBlockedUser(userId: number): Promise<{ status: string; user_id: number }> {
    return request(`/api/privacy/blocked/${userId}`, { method: "DELETE" });
  },

  getPublicProfileFriends(username: string): Promise<{ items: PublicProfileFriend[]; visible: boolean }> {
    return request(`/api/profile/${encodeURIComponent(username)}/friends`);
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
    const token = localStorage.getItem("comind_access_token");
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
    const token = localStorage.getItem("comind_access_token");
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
  const token = localStorage.getItem("comind_access_token");
  if (!token) throw new Error("Необходима авторизация");

  const base = API_URL.TrimEnd("/");
  const response = await fetch(`${base}/api/forum/attachments/${id}/download`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  if (!response.ok) throw new Error("Не удалось открыть файл");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const ext = (filename.split(".").pop() || "").toLowerCase();

  const types: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    gif: "image/gif", webp: "image/webp",
    mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
    mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg",
    m4a: "audio/mp4", pdf: "application/pdf"
  };

  const mime = blob.type || types[ext] || "";
  const overlay = document.createElement("div");
  overlay.className = "viamucus-preview-backdrop";

  const dialog = document.createElement("div");
  dialog.className = "viamucus-preview-dialog";

  const header = document.createElement("div");
  header.className = "viamucus-preview-header";

  const title = document.createElement("span");
  title.textContent = filename;

  const close = document.createElement("button");
  close.textContent = "Закрыть";
  close.onclick = () => {
    overlay.remove();
    URL.revokeObjectURL(url);
  };

  header.append(title, close);

  const content = document.createElement("div");
  content.className = "viamucus-preview-content";

  let media: HTMLElement;

  if (mime.startsWith("image/")) {
    const img = document.createElement("img");
    img.src = url;
    img.alt = filename;
    media = img;
  } else if (mime.startsWith("video/")) {
    const video = document.createElement("video");
    video.src = url;
    video.controls = true;
    video.playsInline = true;
    media = video;
  } else if (mime.startsWith("audio/")) {
    const audio = document.createElement("audio");
    audio.src = url;
    audio.controls = true;
    media = audio;
  } else if (mime === "application/pdf") {
    const frame = document.createElement("iframe");
    frame.src = url;
    frame.title = filename;
    media = frame;
  } else {
    const message = document.createElement("p");
    message.textContent = "Для этого формата доступно только скачивание.";
    media = message;
  }

  content.appendChild(media);
  dialog.append(header, content);
  overlay.appendChild(dialog);
  overlay.onclick = e => {
    if (e.target === overlay) close.click();
  };
  document.body.appendChild(overlay);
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
  tags: string[]
): Promise<ForumTag[]> {
  return request(`/api/forum/topics/${topicId}/tags`, {
    method: "PUT",
    body: body({ tags }),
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
