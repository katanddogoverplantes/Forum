import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { api, getForumTopicTags, getPopularForumTags, getForumTags, getForumTagTopics, setForumTopicTags, reportForumTag, type ForumTag, type ForumCategory, type ForumTopic, type ForumPost, type Profile, type PublicProfile, type PublicProfileFriend, type Notification, type SearchResults, type PrivacySettings, getForumUsers} from "./api";
import "./ForumShell.css";
import { ForumAttachmentPreview, TopicAttachmentPreview } from "./ForumAttachmentPreview";

function AttachmentList({
  attachments,
  onDownload,
}: {
  attachments?: import("./api").ForumAttachment[];
  onDownload: (id: number, name: string) => void;
}) {
  if (!attachments?.length) return null;

  return (
    <div className="forum-attachments">
      <strong>Вложения ({attachments.length})</strong>
      {attachments.map((file) => (
        <button
          type="button"
          className="forum-attachment"
          key={file.id}
          onClick={() => onDownload(file.id, file.original_name)}
          title="Скачать файл"
        >
          <span className="forum-attachment-icon">в†§</span>
          <span className="forum-attachment-name">{file.original_name}</span>
          <small>{(file.file_size / 1024 / 1024).toFixed(2)} МБ</small>
        </button>
      ))}
    </div>
  );
}


// VIAMUCUS_TOPIC_SLUG_FRONTEND_V6
const topicTransliteration: Record<number, string> = {
  0x430:"a", 0x431:"b", 0x432:"v", 0x433:"g", 0x434:"d",
  0x435:"e", 0x451:"yo", 0x436:"zh", 0x437:"z", 0x438:"i",
  0x439:"y", 0x43a:"k", 0x43b:"l", 0x43c:"m", 0x43d:"n",
  0x43e:"o", 0x43f:"p", 0x440:"r", 0x441:"s", 0x442:"t",
  0x443:"u", 0x444:"f", 0x445:"kh", 0x446:"ts", 0x447:"ch",
  0x448:"sh", 0x449:"shch", 0x44a:"", 0x44b:"y", 0x44c:"",
  0x44d:"e", 0x44e:"yu", 0x44f:"ya",
  0x4d9:"ae", 0x4e9:"oe", 0x4af:"ue", 0x4b1:"u",
  0x49b:"q", 0x493:"gh", 0x4a3:"ng", 0x4bb:"h", 0x456:"i"
};

function topicTitleToSlug(title: string): string {
  const raw = Array.from(title.normalize("NFC").toLowerCase())
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      if (topicTransliteration[code] !== undefined) {
        return topicTransliteration[code];
      }
      if (
        (code >= 97 && code <= 122) ||
        (code >= 48 && code <= 57)
      ) {
        return character;
      }
      return "-";
    })
    .join("");

  const cleaned = raw
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100)
    .replace(/-+$/g, "");

  return cleaned || "publication";
}

type Page = "home" | "forum" | "news" | "articles" | "users" | "profile" | "privacy" | "policy";

type Props = {
  page: Page;
  username: string;
  userId: number;
  userIsAdmin: boolean;
  onNavigate: (section: Page) => void;
};

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateOnly(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}


function parseForumHashtags(value: string): string[] {
  const matches = Array.from(value.matchAll(/#([\p{L}\p{N}_]{2,30})/gu));
  const result: string[] = [];
  const seen = new Set<string>();

  for (const match of matches) {
    const name = match[1].normalize("NFKC");
    const key = name.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(name);
    }
  }

  return result.slice(0, 8);
}

function HashtagChips({
  tags,
  onSelect,
}: {
  tags?: ForumTag[];
  onSelect: (name: string) => void;
}) {
  if (!tags?.length) return null;

  return (
    <div className="forum-hashtag-list">
      {tags.map((tag) => (
        <span className="forum-hashtag-item" key={tag.id}>
          <span
            className="forum-hashtag"
            role="button"
            tabIndex={0}
            onClick={(event) => {
              event.stopPropagation();
              onSelect(tag.name);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                onSelect(tag.name);
              }
            }}
          >
            #{tag.name}
          </span>
          <span
            className="forum-hashtag-report"
            role="button"
            tabIndex={0}
            title="Пожаловаться на хештег"
            onClick={(event) => {
              event.stopPropagation();
              void reportForumTag(tag.id)
                .then(() => window.alert("Жалоба отправлена модераторам."))
                .catch((error) => window.alert(error instanceof Error ? error.message : "Не удалось отправить жалобу."));
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                void reportForumTag(tag.id)
                  .then(() => window.alert("Жалоба отправлена модераторам."))
                  .catch((error) => window.alert(error instanceof Error ? error.message : "Не удалось отправить жалобу."));
              }
            }}
          >
            {"\u2691"}
          </span>
        </span>
      ))}
    </div>
  );
}

export default function ForumShell({
  page,
  userId,
  userIsAdmin,
  onNavigate,
}: Props) {
  const [categories, setCategories] = useState<ForumCategory[]>([]);
  const [topics, setTopics] = useState<ForumTopic[]>([]);
  const [totalTopics, setTotalTopics] = useState(0);
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<ForumTopic | null>(null);
  const [posts, setPosts] = useState<ForumPost[]>([]);
  const [creating, setCreating] = useState(false);
  const [editingTopic, setEditingTopic] = useState(false);
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState<number | "">("");
  const [newText, setNewText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyTargetPostId, setReplyTargetPostId] = useState<number | null>(null);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [replyFiles, setReplyFiles] = useState<File[]>([]);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editPostContent, setEditPostContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [newTags, setNewTags] = useState("");
  const [editTags, setEditTags] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [popularTags, setPopularTags] = useState<ForumTag[]>([]);
  const [tagSuggestions, setTagSuggestions] = useState<ForumTag[]>([]);
  const [showAllHashtags, setShowAllHashtags] = useState(false);
  const [allHashtags, setAllHashtags] = useState<ForumTag[]>([]);
  const [allHashtagsLoading, setAllHashtagsLoading] = useState(false);
  const [hashtagDirectoryQuery, setHashtagDirectoryQuery] = useState("");




  // VIAMUCUS_GOOGLE_STYLE_MEDIA_VIEWER
  useEffect(() => {
    let overlay: HTMLDivElement | null = null;
    let objectUrl: string | null = null;
    let activeVideo: HTMLVideoElement | null = null;

    const closeViewer = () => {
      if (activeVideo) {
        activeVideo.pause();
        activeVideo.removeAttribute("src");
        activeVideo.load();
        activeVideo = null;
      }

      if (overlay) {
        overlay.remove();
        overlay = null;
      }

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }

      document.removeEventListener("keydown", onKeyDown);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeViewer();
    };

    const openViewer = async (
      source: string,
      kind: "image" | "video",
      needsAuth: boolean,
      filename: string
    ) => {
      closeViewer();

      try {
        let mediaSource = source;

        if (needsAuth) {
          const token = localStorage.getItem("comind_access_token");

          const response = await fetch(source, {
            headers: token
              ? { Authorization: `Bearer ${token}` }
              : {}
          });

          if (!response.ok) {
            throw new Error("Не удалось загрузить вложение");
          }

          const blob = await response.blob();
          objectUrl = URL.createObjectURL(blob);
          mediaSource = objectUrl;
        }

        const backdrop = document.createElement("div");
        backdrop.className = "viamucus-media-lightbox";

        const panel = document.createElement("div");
        panel.className = "viamucus-media-lightbox-panel";

        const header = document.createElement("div");
        header.className = "viamucus-media-lightbox-header";

        const title = document.createElement("span");
        title.className = "viamucus-media-lightbox-title";
        title.textContent = filename || (kind === "image" ? "Изображение" : "Видео");

        const closeButton = document.createElement("button");
        closeButton.type = "button";
        closeButton.className = "viamucus-media-lightbox-close";
        closeButton.textContent = "вњ•";
        closeButton.setAttribute("aria-label", "Закрыть просмотр");
        closeButton.onclick = closeViewer;

        header.append(title, closeButton);

        const content = document.createElement("div");
        content.className = "viamucus-media-lightbox-content";

        if (kind === "image") {
          const image = document.createElement("img");
          image.src = mediaSource;
          image.alt = filename || "Изображение";
          image.className = "viamucus-media-lightbox-image";
          content.appendChild(image);
        } else {
          const video = document.createElement("video");
          video.src = mediaSource;
          video.controls = true;
          video.autoplay = true;
          video.playsInline = true;
          video.className = "viamucus-media-lightbox-video";
          activeVideo = video;
          content.appendChild(video);
          video.play().catch(() => {});
        }

        panel.append(header, content);
        backdrop.appendChild(panel);

        backdrop.addEventListener("click", (event) => {
          if (event.target === backdrop) closeViewer();
        });

        document.body.appendChild(backdrop);
        overlay = backdrop;
        document.addEventListener("keydown", onKeyDown);
      } catch (error) {
        console.error("VIAMUCUS media viewer:", error);
        alert("Не удалось открыть изображение или видео.");
        closeViewer();
      }
    };

    const onMediaClick = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Element)) return;

      const image = target.closest("img");
      const video = target.closest("video");
      const anchor = target.closest("a");

      const excluded = target.closest(
        '.avatar, .user-avatar, .profile-avatar, [class*="avatar"]'
      );

      if (excluded) return;

      const href = anchor instanceof HTMLAnchorElement
        ? anchor.href
        : "";

      const attachmentRoute =
        /\/attachments\/\d+\/download(?:[?#]|$)/i.test(href);

      const mediaContainer = target.closest(
        '.forum-attachments, .forum-attachment, ' +
        '.topic-attachments, .topic-attachment, ' +
        '.forum-post, .forum-post-content, .topic-post, ' +
        '.attachment-preview, [data-attachment-id], [class*="attachment"]'
      );

      const filename = (
        (anchor instanceof HTMLAnchorElement
          ? anchor.download || anchor.title || anchor.textContent
          : "") ||
        (image instanceof HTMLImageElement ? image.alt : "") ||
        href ||
        "Вложение"
      ).trim();

      let kind: "image" | "video" | null = null;
      let source = "";

      if (image instanceof HTMLImageElement && (mediaContainer || image.src)) {
        kind = "image";
        source = image.currentSrc || image.src || href;
      } else if (video instanceof HTMLVideoElement) {
        kind = "video";
        const sourceElement = video.querySelector("source");
        source = video.currentSrc || video.src || sourceElement?.src || "";
      } else if (attachmentRoute || mediaContainer) {
        const extension = (
          filename.match(/\.([a-z0-9]{2,5})(?:[?#\s]|$)/i) ||
          href.match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i) ||
          []
        )[1]?.toLowerCase();

        if (["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(extension || "")) {
          kind = "image";
        }

        if (["mp4", "webm", "mov", "m4v", "ogv"].includes(extension || "")) {
          kind = "video";
        }

        source = href;
      }

      if (!kind || !source) return;

      event.preventDefault();
      event.stopPropagation();

      const needsAuth =
        /\/attachments\/\d+\/download(?:[?#]|$)/i.test(source);

      void openViewer(source, kind, needsAuth, filename);
    };

    document.addEventListener("click", onMediaClick, true);

    return () => {
      document.removeEventListener("click", onMediaClick, true);
      closeViewer();
    };
  }, []);

  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [publicProfileLoading, setPublicProfileLoading] = useState(false);
  const [publicProfileError, setPublicProfileError] = useState("");
  const [publicProfileFriends, setPublicProfileFriends] = useState<PublicProfileFriend[]>([]);
  const [publicProfileFriendsVisible, setPublicProfileFriendsVisible] = useState(false);
  const [shareNoticePostId, setShareNoticePostId] = useState<number | null>(null);
  const [shareNotice, setShareNotice] = useState("");
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationsUnread, setNotificationsUnread] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarProcessing, setAvatarProcessing] = useState(false);
  const [privacySettings, setPrivacySettings] = useState<PrivacySettings | null>(null);
  const [privacyLoading, setPrivacyLoading] = useState(false);
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState("");

  const [userQuery, setUserQuery] = useState("");
  const [foundUsers, setFoundUsers] = useState<SearchResults["users"]>([]);
  const [allUsers, setAllUsers] = useState<SearchResults["users"]>([]);
  const [allUsersLoading, setAllUsersLoading] = useState(false);

  const [usersSearched, setUsersSearched] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);

  async function loadNotifications() {
    setNotificationsLoading(true);
    try {
      const result = await api.getNotifications();
      setNotifications(result.items || []);
      setNotificationsUnread(result.unread || 0);
    } catch {
      // Ошибка уведомлений не должна блокировать форум
    } finally {
      setNotificationsLoading(false);
    }
  }

  async function markNotificationRead(id: number) {
    try {
      await api.readNotification(id);
      setNotifications((items) =>
        items.map((item) => item.id === id ? { ...item, is_read: 1 } : item)
      );
      setNotificationsUnread((count) => Math.max(0, count - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отметить уведомление");
    }
  }

  async function markAllNotificationsRead() {
    try {
      await api.readAllNotifications();
      setNotifications((items) => items.map((item) => ({ ...item, is_read: 1 })));
      setNotificationsUnread(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отметить уведомления");
    }
  }

  async function openNotification(item: Notification) {
    if (!item.is_read) {
      await markNotificationRead(item.id);
    }
    setNotificationsOpen(false);
    if (!item.topic_id) return;

    const url = new URL(window.location.href);
    url.searchParams.set("topic", String(item.topic_id));
    url.hash = item.post_id ? `post-${item.post_id}` : "";
    window.history.pushState(
      { viamucusTopicRoute: true },
      "",
      url.pathname + url.search + url.hash
    );
    await openTopic(item.topic_id, false);
    if (item.post_id) {
      window.setTimeout(() => {
        document.getElementById(`post-${item.post_id}`)?.scrollIntoView({
          behavior: "smooth", block: "center"
        });
      }, 120);
    }
  }

  useEffect(() => {
    void loadNotifications();
    const interval = window.setInterval(() => void loadNotifications(), 30000);
    return () => window.clearInterval(interval);
  }, []);

  async function openPublicProfile(username: string) {
    setPublicProfile(null);
    setPublicProfileError("");
    setPublicProfileFriends([]);
    setPublicProfileFriendsVisible(false);
    setPublicProfileLoading(true);

    try {
      const result = await api.getPublicProfile(username);
      setPublicProfile(result);
      if (result.friends_visible) {
        try {
          const friends = await api.getPublicProfileFriends(username);
          setPublicProfileFriendsVisible(friends.visible);
          setPublicProfileFriends(friends.items || []);
        } catch {
          setPublicProfileFriendsVisible(false);
          setPublicProfileFriends([]);
        }
      }
    } catch (err) {
      setPublicProfileError(
        err instanceof Error ? err.message : "Не удалось открыть профиль"
      );
    } finally {
      setPublicProfileLoading(false);
    }
  }

  function closePublicProfile() {
    setPublicProfile(null);
    setPublicProfileError("");
    setPublicProfileFriends([]);
    setPublicProfileFriendsVisible(false);
  }

  async function sharePost(postId: number) {
    if (!selectedTopic) return;
    const url = new URL(window.location.href);
    url.searchParams.set("topic", String(selectedTopic.id));
    url.hash = `post-${postId}`;
    const shareUrl = url.toString();
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({
          title: selectedTopic.title,
          text: `Комментарий в обсуждении «${selectedTopic.title}» на VIAMUCUS`,
          url: shareUrl,
        });
        setShareNotice("Ссылка отправлена через меню обмена.");
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setShareNotice("Ссылка на комментарий скопирована.");
      } else {
        const field = document.createElement("textarea");
        field.value = shareUrl;
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("Не удалось скопировать ссылку");
        setShareNotice("Ссылка на комментарий скопирована.");
      }
      setShareNoticePostId(postId);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Не удалось поделиться ссылкой");
    }
  }

  async function loadCategories() {
    try {
      const result = await api.getForumCategories();
      setCategories(result);
      setNewCategory((current) => current === "" ? (result[0]?.id ?? "") : current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить категории");
    }
  }

  function selectForumTag(name: string) {
    setSelectedTag(name);
    setSelectedCategory(null);
    setQuery("");
    setSelectedTopic(null);
    setPosts([]);
    setCreating(false);
    setEditingTopic(false);
  }

  async function loadTopics() {
    setLoading(true);
    setError("");
    try {
      const pageCategorySlug =
        page === "news" ? "gaming-news" :
        page === "articles" ? "guides" :
        null;

      const pageCategory = pageCategorySlug
        ? categories.find((item) => item.slug === pageCategorySlug)
        : null;

      if (pageCategorySlug && !pageCategory) {
        setTopics([]);
        setTotalTopics(0);
        return;
      }

      const topicOptions = {
        category_id: pageCategorySlug ? pageCategory!.id : selectedCategory ?? undefined,
        q: query.trim() || undefined,
        limit: 100,
        offset: 0,
      };
      const result = selectedTag
        ? await getForumTagTopics(selectedTag, topicOptions)
        : await api.getForumTopics(topicOptions);
      const visibleItems = page === "forum" && selectedCategory === null
        ? result.items.filter((item) =>
            !["guides", "gaming-news"].includes(item.category_slug)
          )
        : result.items;
      const tagsByTopic = await getForumTopicTags(visibleItems.map((item) => item.id));
      setTopics(visibleItems.map((item) => ({
        ...item,
        tags: tagsByTopic[String(item.id)] || [],
      })));
      setTotalTopics(
        page === "forum" && selectedCategory === null
          ? visibleItems.length
          : result.total
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить темы");
    } finally {
      setLoading(false);
    }
  }

  function clearTopicView() {
    setSelectedTopic(null);
    setPosts([]);
    setReplyText("");
      setReplyTargetPostId(null);
    setError("");
    setEditingTopic(false);
    setEditingPostId(null);
    setCreating(false);
  }

  function goBackToTopics() {
    if (window.history.state?.viamucusTopicRoute) {
      window.history.back();
      return;
    }

    const url = new URL(window.location.href);
    url.searchParams.delete("topic");

    window.history.replaceState(
      null,
      "",
      url.pathname + url.search + url.hash
    );

    clearTopicView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function openTopic(topicId: number, updateUrl = true) {
    setLoading(true);
    setError("");
    setCreating(false);
    setEditingTopic(false);
    setEditingPostId(null);

    try {
      // Сначала открываем саму тему.
      const topic = await api.getForumTopic(topicId);

      if (updateUrl) {
        const currentUrl = new URL(window.location.href);
        currentUrl.searchParams.set("topic", topicTitleToSlug(topic.title));

        window.history.pushState(
          { viamucusTopicRoute: true },
          "",
          currentUrl.pathname + currentUrl.search + currentUrl.hash
        );
      }

      window.scrollTo({ top: 0, behavior: "smooth" });
      const topicTagMap = await getForumTopicTags([topicId]);
      const loadedTopic = {
        ...topic,
        tags: topicTagMap[String(topicId)] || [],
      };
      setEditTags((loadedTopic.tags || []).map((tag) => `#${tag.name}`).join(" "));


      setSelectedTopic(loadedTopic);
      setPosts([]);
      setReplyText("");
      setReplyTargetPostId(null);

      // Ответы загружаются независимо от открытия темы.
      try {
        const result = await api.getForumPosts(topicId);
        setPosts(result.items);
      } catch (postsError) {
        setError(
          "Тема открыта, но ответы не загрузились: " +
          (postsError instanceof Error ? postsError.message : "ошибка сервера")
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не удалось открыть тему"
      );
    } finally {
      setLoading(false);
    }
  }



  async function openTopicBySlug(slug: string) {
    setError("");
    try {
      const topic = await api.getForumTopicBySlug(slug);
      await openTopic(topic.id, false);
    } catch (err) {
      setSelectedTopic(null);
      setPosts([]);
      setError(
        err instanceof Error
          ? err.message
          : "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044c \u0442\u0435\u043c\u044b"
      );
    }
  }

  // VIAMUCUS_TOPIC_URL_NAVIGATION
  useEffect(() => {
    const syncTopicFromUrl = () => {
      const url = new URL(window.location.href);
      const topicKey = url.searchParams.get("topic") || "";

      if (/^\d+$/.test(topicKey)) {
        void openTopic(Number(topicKey), false);
      } else if (topicKey) {
        void openTopicBySlug(topicKey);
      } else {
        clearTopicView();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };

    window.addEventListener("popstate", syncTopicFromUrl);

    const initialUrl = new URL(window.location.href);
    const initialTopic = initialUrl.searchParams.get("topic") || "";

    if (/^\d+$/.test(initialTopic)) {
      void openTopic(Number(initialTopic), false);
    } else if (initialTopic) {
      void openTopicBySlug(initialTopic);
    }

    return () => {
      window.removeEventListener("popstate", syncTopicFromUrl);
    };
  }, []);

  useEffect(() => {
    clearTopicView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [page]);

  useEffect(() => {
    void loadCategories();
  }, []);

  useEffect(() => {
    let active = true;
    getPopularForumTags()
      .then((items) => {
        if (active) {
          setPopularTags(items);
          setTagSuggestions(items);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const source = editingTopic ? editTags : newTags;
    const match = source.match(/(?:^|\\s)#([\\p{L}\\p{N}_]{1,30})$/u);

    if (!match || !match[1]) {
      setTagSuggestions(popularTags);
      return;
    }

    const timer = window.setTimeout(() => {
      getForumTags(match[1])
        .then(setTagSuggestions)
        .catch(() => {});
    }, 180);

    return () => window.clearTimeout(timer);
  }, [newTags, editTags, editingTopic, popularTags]);


  useEffect(() => {
    const topicPages: Page[] = ["home", "forum", "news", "articles"];
    if (topicPages.includes(page) && !selectedTopic && !creating) void loadTopics();
  }, [selectedCategory, query, selectedTopic, creating, page, categories, selectedTag]);

  useEffect(() => {
    if (page !== "privacy") return;

    let active = true;
    setPrivacyLoading(true);
    setPrivacyNotice("");
    api.getPrivacySettings()
      .then((result) => { if (active) setPrivacySettings(result); })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Не удалось загрузить настройки конфиденциальности");
      })
      .finally(() => { if (active) setPrivacyLoading(false); });

    return () => { active = false; };
  }, [page]);

  useEffect(() => {
    if (page !== "profile") return;

    let active = true;
    setProfileLoading(true);
    setError("");

    api.getProfile()
      .then((result) => {
        if (active) setProfile(result);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Не удалось загрузить профиль");
        }
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page]);


  // VIAMUCUS_LOAD_ALL_USERS_EFFECT
  useEffect(() => {
    if (page !== "users") return;

    let active = true;
    setAllUsersLoading(true);

    getForumUsers(500)
      .then((result) => {
        if (active) { console.log("[VIAMUCUS directory]", { total: result.total, received: result.items?.length }); setAllUsers(result.items); }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Не удалось загрузить участников");
        }
      })
      .finally(() => {
        if (active) setAllUsersLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page]);

  const selectedCategoryName = useMemo(
    () => categories.find((item) => item.id === selectedCategory)?.name ?? "Все категории",
    [categories, selectedCategory],
  );

  const heading: Record<Page, string> = {
    home: "Главная",
    forum: "Форум",
    news: "Новости",
    articles: "Статьи",
    users: "Пользователи",
    profile: "Мой профиль",
    privacy: "Настройки конфиденциальности",
    policy: "Политика конфиденциальности",
  };


  const pageHeroCopy: Record<Page, { kicker: string; description: string }> = {
    home: {
      kicker: "GAMING COMMUNITY PLATFORM",
      description: "\u041e\u0431\u0441\u0443\u0436\u0434\u0430\u0439\u0442\u0435 \u0438\u0433\u0440\u044b, \u0434\u0435\u043b\u0438\u0442\u0435\u0441\u044c \u043e\u043f\u044b\u0442\u043e\u043c, \u043d\u0430\u0445\u043e\u0434\u0438\u0442\u0435 \u0435\u0434\u0438\u043d\u043e\u043c\u044b\u0448\u043b\u0435\u043d\u043d\u0438\u043a\u043e\u0432 \u0438 \u0441\u043e\u0437\u0434\u0430\u0432\u0430\u0439\u0442\u0435 \u0441\u043e\u0431\u0441\u0442\u0432\u0435\u043d\u043d\u044b\u0435 \u0442\u0435\u043c\u044b.",
    },
    forum: {
      kicker: "GAMING DISCUSSIONS",
      description: "\u0421\u043e\u0437\u0434\u0430\u0432\u0430\u0439\u0442\u0435 \u0442\u0435\u043c\u044b, \u0437\u0430\u0434\u0430\u0432\u0430\u0439\u0442\u0435 \u0432\u043e\u043f\u0440\u043e\u0441\u044b, \u0434\u0435\u043b\u0438\u0442\u0435\u0441\u044c \u043c\u043d\u0435\u043d\u0438\u044f\u043c\u0438 \u0438 \u0443\u0447\u0430\u0441\u0442\u0432\u0443\u0439\u0442\u0435 \u0432 \u0434\u0438\u0441\u043a\u0443\u0441\u0441\u0438\u044f\u0445 \u043e\u0431 \u0438\u0433\u0440\u0430\u0445.",
    },
    news: {
      kicker: "LATEST GAMING NEWS",
      description: "\u0421\u043b\u0435\u0434\u0438\u0442\u0435 \u0437\u0430 \u043e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u044f\u043c\u0438 \u0438\u0433\u0440, \u0430\u043d\u043e\u043d\u0441\u0430\u043c\u0438, \u0441\u043e\u0431\u044b\u0442\u0438\u044f\u043c\u0438, \u0440\u0435\u043b\u0438\u0437\u0430\u043c\u0438 \u0438 \u0432\u0430\u0436\u043d\u044b\u043c\u0438 \u043d\u043e\u0432\u043e\u0441\u0442\u044f\u043c\u0438 \u0438\u043d\u0434\u0443\u0441\u0442\u0440\u0438\u0438.",
    },
    articles: {
      kicker: "GUIDES AND REVIEWS",
      description: "\u0418\u0437\u0443\u0447\u0430\u0439\u0442\u0435 \u0440\u0443\u043a\u043e\u0432\u043e\u0434\u0441\u0442\u0432\u0430, \u0441\u043e\u0432\u0435\u0442\u044b, \u0440\u0430\u0437\u0431\u043e\u0440\u044b \u043c\u0435\u0445\u0430\u043d\u0438\u043a, \u0438\u0433\u0440\u043e\u0432\u044b\u0435 \u0441\u0442\u0440\u0430\u0442\u0435\u0433\u0438\u0438 \u0438 \u043f\u043e\u043b\u0435\u0437\u043d\u044b\u0435 \u043c\u0430\u0442\u0435\u0440\u0438\u0430\u043b\u044b.",
    },
    users: {
      kicker: "VIAMUCUS MEMBERS",
      description: "\u041d\u0430\u0445\u043e\u0434\u0438\u0442\u0435 \u0434\u0440\u0443\u0433\u0438\u0445 \u0438\u0433\u0440\u043e\u043a\u043e\u0432, \u0437\u043d\u0430\u043a\u043e\u043c\u044c\u0442\u0435\u0441\u044c \u0441 \u0443\u0447\u0430\u0441\u0442\u043d\u0438\u043a\u0430\u043c\u0438 \u0438 \u043e\u0442\u043a\u0440\u044b\u0432\u0430\u0439\u0442\u0435 \u043d\u043e\u0432\u044b\u0435 \u0438\u0433\u0440\u043e\u0432\u044b\u0435 \u0437\u043d\u0430\u043a\u043e\u043c\u0441\u0442\u0432\u0430.",
    },
    profile: {
      kicker: "YOUR ACCOUNT",
      description: "\u0423\u043f\u0440\u0430\u0432\u043b\u044f\u0439\u0442\u0435 \u0441\u0432\u043e\u0438\u043c \u043f\u0440\u043e\u0444\u0438\u043b\u0435\u043c \u0438 \u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0430\u043c\u0438 \u0430\u043a\u043a\u0430\u0443\u043d\u0442\u0430.",
    },
    privacy: {
      kicker: "ACCOUNT PRIVACY",
      description: "Управляйте видимостью профиля, онлайн-статуса и запросами в друзья.",
    },
    policy: {
      kicker: "VIAMUCUS POLICY",
      description: "Информация о данных, которые используются в VIAMUCUS, и настройках их видимости.",
    },  };

  const canManageTopic = Boolean(
    selectedTopic && (selectedTopic.author_id === userId || userIsAdmin),
  );

  function startEditTopic() {
    if (!selectedTopic) return;
    setEditTitle(selectedTopic.title);
    setEditContent(selectedTopic.content);
    setEditingTopic(true);
  }

  async function createTopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const requiredSlug =
      page === "news" ? "gaming-news" :
      page === "articles" ? "guides" :
      null;

    const requiredCategory = requiredSlug
      ? categories.find((item) => item.slug === requiredSlug)
      : null;

    if (requiredSlug && !requiredCategory) {
      setError("Не найдена категория для этого раздела. Обновите список категорий.");
      return;
    }

    const categoryId = requiredCategory?.id ?? newCategory;

    if (!newTitle.trim() || !newText.trim() || categoryId === "") return;

    setSaving(true);
    setError("");
    try {
      const topic = await api.createForumTopic({
        category_id: Number(categoryId),
        title: newTitle.trim(),
        content: newText.trim(),
      });
      await setForumTopicTags(topic.id, parseForumHashtags(newTags), false);
      setNewTags("");
      for (const file of newFiles) {
        await api.uploadForumAttachment("topic", topic.id, file);
      }
      setNewFiles([]);
      setNewTitle("");
      setNewText("");
      setCreating(false);
      setSelectedCategory(null);
      await openTopic(topic.id);
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать тему");
    } finally {
      setSaving(false);
    }
  }


  async function saveForumTopicTags(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTopic) return;

    setSaving(true);
    setError("");
    try {
      const result = await setForumTopicTags(
        selectedTopic.id,
        parseForumHashtags(editTags)
      );
      setSelectedTopic({
        ...selectedTopic,
        tags: result.tags,
        edited_at: result.edited_at,
        updated_at: result.updated_at,
      });
      setEditTags(result.tags.map((tag) => `#${tag.name}`).join(" "));
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить хештеги");
    } finally {
      setSaving(false);
    }
  }

  async function saveTopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTopic) return;

    setSaving(true);
    setError("");
    try {
      const updated = await api.updateForumTopic(selectedTopic.id, {
        title: editTitle.trim(),
        content: editContent.trim(),
      });
      setSelectedTopic(updated);
      setEditingTopic(false);

      const currentUrl = new URL(window.location.href);
      if (currentUrl.searchParams.has("topic")) {
        currentUrl.searchParams.set("topic", topicTitleToSlug(updated.title));
        window.history.replaceState(
          window.history.state,
          "",
          currentUrl.pathname + currentUrl.search + currentUrl.hash
        );
      }

      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось изменить тему");
    } finally {
      setSaving(false);
    }
  }

  async function deleteTopic() {
    if (!selectedTopic || !window.confirm("Удалить эту тему и все её ответы?")) return;

    setSaving(true);
    setError("");
    try {
      await api.deleteForumTopic(selectedTopic.id);
      setSelectedTopic(null);
      setPosts([]);
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить тему");
    } finally {
      setSaving(false);
    }
  }

  async function createPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTopic || !replyText.trim()) return;

    setSaving(true);
    setError("");
    try {
      const createdPost = await api.createForumPost(selectedTopic.id, replyText.trim(), replyTargetPostId);
      for (const file of replyFiles) {
        await api.uploadForumAttachment("post", createdPost.id, file);
      }
      setReplyFiles([]);
      setReplyText("");
      setReplyTargetPostId(null);
      const result = await api.getForumPosts(selectedTopic.id);
      setPosts(result.items);
      const updatedTopic = await api.getForumTopic(selectedTopic.id);
      setSelectedTopic(updatedTopic);
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отправить ответ");
    } finally {
      setSaving(false);
    }
  }

  async function votePost(postId: number, vote: 1 | -1) {
    if (!selectedTopic) return;

    const currentPost = posts.find((item) => item.id === postId);
    const nextVote = currentPost?.my_vote === vote ? null : vote;

    try {
      await api.voteForumPost(postId, nextVote);
      const result = await api.getForumPosts(selectedTopic.id);
      setPosts(result.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043e\u0442\u043f\u0440\u0430\u0432\u0438\u0442\u044c \u043e\u0442\u0432\u0435\u0442");
    }
  }

  async function savePost(postId: number) {
    if (!editPostContent.trim()) return;

    setSaving(true);
    setError("");
    try {
      await api.updateForumPost(postId, editPostContent.trim());
      setEditingPostId(null);
      const result = await api.getForumPosts(selectedTopic!.id);
      setPosts(result.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось изменить ответ");
    } finally {
      setSaving(false);
    }
  }

  async function deletePost(postId: number) {
    if (!window.confirm("Удалить этот ответ?")) return;

    setSaving(true);
    setError("");
    try {
      await api.deleteForumPost(postId);
      const result = await api.getForumPosts(selectedTopic!.id);
      setPosts(result.items);
      const updatedTopic = await api.getForumTopic(selectedTopic!.id);
      setSelectedTopic(updatedTopic);
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить ответ");
    } finally {
      setSaving(false);
    }
  }


  async function openAllHashtags() {
    setShowAllHashtags(true);
    setAllHashtagsLoading(true);
    setHashtagDirectoryQuery("");

    try {
      const result = await getForumTags("", 5000);
      setAllHashtags(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить хештеги");
    } finally {
      setAllHashtagsLoading(false);
    }
  }

  async function searchUsers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const normalizedQuery = userQuery.trim();

    if (!normalizedQuery) {
      setFoundUsers([]);
      setUsersSearched(false);
      setError("");
      return;
    }

    if (normalizedQuery.length < 2) {
      setFoundUsers([]);
      setUsersSearched(false);
      setError("Введите минимум 2 символа для поиска.");
      return;
    }

    setSearchLoading(true);
    setError("");

    try {
      const result = await api.search(normalizedQuery);
      setFoundUsers(result.users ?? []);
      setUsersSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось выполнить поиск");
    } finally {
      setSearchLoading(false);
    }
  }


  // VIAMUCUS_LOCAL_PROFILE_PHOTO_V2
  async function handleAvatarFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";

    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(file.type)) {
      setError("\u0412\u044b\u0431\u0435\u0440\u0438 JPG, PNG \u0438\u043b\u0438 WebP.");
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setError("\u0424\u0430\u0439\u043b \u043d\u0435 \u0434\u043e\u043b\u0436\u0435\u043d \u043f\u0440\u0435\u0432\u044b\u0448\u0430\u0442\u044c 15 \u041c\u0411.");
      return;
    }

    setAvatarProcessing(true);
    setError("");

    let bitmap: ImageBitmap | undefined;

    try {
      bitmap = await createImageBitmap(file);

      const canvas = document.createElement("canvas");
      let scale = Math.min(
        1,
        512 / Math.max(bitmap.width, bitmap.height)
      );

      let finalDataUrl = "";

      for (let attempt = 0; attempt < 10; attempt++) {
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));

        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext("2d");
        if (!context) {
          throw new Error("Canvas is unavailable.");
        }

        context.drawImage(bitmap, 0, 0, width, height);

        const quality = Math.max(0.48, 0.86 - attempt * 0.05);
        const candidate = canvas.toDataURL("image/webp", quality);

        if (candidate.length <= 380000) {
          finalDataUrl = candidate;
          break;
        }

        scale *= 0.82;
      }

      if (!finalDataUrl) {
        throw new Error(
          "\u0424\u043e\u0442\u043e \u0441\u043b\u0438\u0448\u043a\u043e\u043c \u0431\u043e\u043b\u044c\u0448\u043e\u0435 \u0434\u0430\u0436\u0435 \u043f\u043e\u0441\u043b\u0435 \u0441\u0436\u0430\u0442\u0438\u044f."
        );
      }

      setProfile((current) =>
        current
          ? { ...current, avatar_url: finalDataUrl }
          : current
      );

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043e\u0431\u0440\u0430\u0431\u043e\u0442\u0430\u0442\u044c \u0444\u043e\u0442\u043e."
      );
    } finally {
      bitmap?.close();
      setAvatarProcessing(false);
    }
  }

  async function savePrivacySettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!privacySettings) return;

    setPrivacySaving(true);
    setError("");
    setPrivacyNotice("");
    try {
      const updated = await api.updatePrivacySettings({
        profile_visibility: privacySettings.profile_visibility,
        show_status: privacySettings.show_status,
        show_friends: privacySettings.show_friends,
        allow_friend_requests: privacySettings.allow_friend_requests,
      });
      setPrivacySettings(updated);
      setPrivacyNotice("Настройки конфиденциальности сохранены.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить настройки конфиденциальности");
    } finally {
      setPrivacySaving(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;

    setProfileSaving(true);
    setError("");

    try {
      const updated = await api.updateProfile({
        display_name: profile.display_name,
        bio: profile.bio,
        avatar_url: profile.avatar_url,
        status: profile.status,
      });

      setProfile(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить профиль");
    } finally {
      setProfileSaving(false);
    }
  }

  return (
    <main className="forum-shell">
      <div className="forum-content">
        <nav className="forum-breadcrumb" aria-label={"Форум"}>
          <button
            type="button"
            className="forum-breadcrumb-link forum-breadcrumb-brand"
            onClick={() => { clearTopicView(); onNavigate("home"); }}
            title={"\u041d\u0430 \u0433\u043b\u0430\u0432\u043d\u0443\u044e"}
          >
            VIAMUCUS
          </button>

          <span className="forum-breadcrumb-separator">/</span>

          <button
            type="button"
            className="forum-breadcrumb-link"
            onClick={goBackToTopics}
            title={"\u0420\u0430\u0437\u0434\u0435\u043b: " + heading[page]}
          >
            {heading[page]}
          </button>

          {selectedTopic && (
            <>
              <span className="forum-breadcrumb-separator">/</span>
              <button
                type="button"
                className="forum-breadcrumb-link forum-breadcrumb-topic"
                onClick={() => void openTopic(selectedTopic.id)}
                title={"\u041e\u0442\u043a\u0440\u044b\u0442\u044c \u0442\u0435\u043c\u0443"}
              >
                {selectedTopic.title}
              </button>
            </>
          )}
        </nav>
        <div className="forum-notifications">
          <button
            type="button"
            className="forum-notifications-toggle"
            onClick={() => {
              setNotificationsOpen((open) => !open);
              void loadNotifications();
            }}
            aria-expanded={notificationsOpen}
          >
            Уведомления
            {notificationsUnread > 0 && (
              <span className="forum-notifications-count">{notificationsUnread}</span>
            )}
          </button>

          {notificationsOpen && (
            <section className="forum-notifications-panel">
              <div className="forum-notifications-header">
                <strong>Уведомления</strong>
                <button type="button" onClick={() => void markAllNotificationsRead()}>
                  Прочитать все
                </button>
              </div>
              {notificationsLoading && <p>Загрузка...</p>}
              {!notificationsLoading && notifications.length === 0 && (
                <p>Пока нет уведомлений.</p>
              )}
              {notifications.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`forum-notification-item${item.is_read ? "" : " is-unread"}`}
                  onClick={() => void openNotification(item)}
                >
                  <strong>{item.title}</strong>
                  {item.body && <span>{item.body}</span>}
                  <small>{item.created_at}</small>
                </button>
              ))}
            </section>
          )}
        </div>

        {error && (
          <div className="forum-error">
            <span>{error}</span>
            <button onClick={() => setError("")}>Закрыть</button>
          </div>
        )}

        {selectedTopic ? (
          <section className="topic-detail">
            <div className="forum-topic-navigation">
  <button
    type="button"
    className="forum-back"
    onClick={goBackToTopics}
  >
    ← К списку тем
  </button>

  <div className="forum-topic-switcher">
    <button
      type="button"
      disabled={topics.findIndex((item) => item.id === selectedTopic?.id) <= 0}
      onClick={() => {
        const index = topics.findIndex((item) => item.id === selectedTopic?.id);
        if (index > 0) void openTopic(topics[index - 1].id);
      }}
    >
      ← Предыдущая
    </button>

    <button
      type="button"
      disabled={
        topics.findIndex((item) => item.id === selectedTopic?.id) < 0 ||
        topics.findIndex((item) => item.id === selectedTopic?.id) >= topics.length - 1
      }
      onClick={() => {
        const index = topics.findIndex((item) => item.id === selectedTopic?.id);
        if (index >= 0 && index < topics.length - 1) {
          void openTopic(topics[index + 1].id);
        }
      }}
    >
      Следующая →
    </button>
  </div>
</div>

            <div className="forum-kicker">
              {selectedTopic.category} · {selectedTopic.is_locked ? "Тема закрыта" : "Обсуждение"}
            </div>

            {editingTopic ? (
              <form className="forum-edit-form" onSubmit={saveTopic}>
                <label>Заголовок
                  <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} minLength={5} maxLength={140} required />
                </label>
                <label>Текст публикации
                  <textarea value={editContent} onChange={(e) => setEditContent(e.target.value)} minLength={10} maxLength={20000} rows={8} required />
                </label>
                <div className="create-actions">
                  <button type="button" className="forum-secondary" onClick={() => setEditingTopic(false)}>Отмена</button>
                  <button type="submit" className="forum-primary" disabled={saving}>Сохранить</button>
                </div>
              </form>
            ) : (
              <>
                <h1>{selectedTopic.title}</h1>
                <div className="topic-author">
                  <div className="forum-avatar">{selectedTopic.author.slice(0, 1).toUpperCase()}</div>
                  <div>
                    <strong>{selectedTopic.author}</strong>
                    <small>{formatDate(selectedTopic.created_at)}</small>
                    {selectedTopic.edited_at && (
                      <small className="forum-edited-marker">Редактировано {formatDateOnly(selectedTopic.edited_at)}</small>
                    )}
                  </div>
                </div>
                <button type="button" className="forum-back-to-topics" onClick={goBackToTopics}>← К списку тем</button><article className="topic-post">
                  <TopicAttachmentPreview topicId={selectedTopic.id} />
                        {selectedTopic.content.split("\n").map((line, index) => (
                    <p key={index}>{line || "\u00a0"}</p>
                  ))}
                
                <HashtagChips tags={selectedTopic.tags || []} onSelect={selectForumTag} />
                {canManageTopic && (
                  <form className="forum-edit-hashtags" onSubmit={saveForumTopicTags}>
                    <label>Изменить хештеги публикации
                      <input
                        value={editTags}
                        onChange={(event) => setEditTags(event.target.value)}
                        placeholder="#PUBG #Тактика #Гайд"
                        list="viamucus-hashtag-suggestions"
                      />
                      <small>Чтобы удалить тег, уберите его из строки и сохраните.</small>
                    </label>
                    <datalist id="viamucus-hashtag-suggestions">
                      {tagSuggestions.map((tag) => <option key={tag.id} value={`#${tag.name}`} />)}
                    </datalist>
                    <button type="submit" disabled={saving}>Сохранить хештеги</button>
                  </form>
                )}
</article>
                <AttachmentList
                  attachments={selectedTopic.attachments}
                  onDownload={(id, name) => void api.downloadForumAttachment(id, name).catch((err) => setError(err.message))}
                />
                {canManageTopic && (
                  <div className="forum-manage-actions">
                    <button className="forum-secondary" onClick={startEditTopic}>Редактировать тему</button>
                    <button className="forum-danger" onClick={deleteTopic} disabled={saving}>Удалить тему</button>
                  </div>
                )}
              </>
            )}

            <div className="topic-actions">
              <span>◌ {selectedTopic.views} просмотров</span>
              <span>▤ {selectedTopic.replies} ответов</span>
            </div>

            <div className="forum-section-title">
              <h2>Обсуждение</h2>
              <span>{posts.length} ответов</span>
            </div>

            <div className="forum-post-list">
              {(() => {
                const childrenByParent = new Map<number, ForumPost[]>();

                posts.forEach((item) => {
                  if (item.parent_post_id != null) {
                    const siblings = childrenByParent.get(item.parent_post_id) ?? [];
                    siblings.push(item);
                    childrenByParent.set(item.parent_post_id, siblings);
                  }
                });

                const renderPost = (post: ForumPost, depth = 0) => {
                  const canManagePost = post.author_id === userId || userIsAdmin;

                  return (
                    <div className="forum-post-tree-item" key={post.id}>
                      <article className="forum-post-card" id={`post-${post.id}`}>
                        <div className="forum-post-heading">
                          <div className="forum-avatar">{post.author.slice(0, 1).toUpperCase()}</div>
                          <div>
                            <strong>{post.display_name || post.author}</strong>
                            <button
                              type="button"
                              className="forum-post-username forum-mention-link"
                              onClick={() => void openPublicProfile(post.author)}
                            >
                              @{post.author}
                            </button>
                            <small>{formatDate(post.created_at)}</small>
                            {post.edited_at && (
                              <small className="forum-edited-marker">Редактировано {formatDateOnly(post.edited_at)}</small>
                            )}
                          </div>
                        </div>

                        {editingPostId === post.id ? (
                          <div className="forum-edit-form">
                            <textarea value={editPostContent} onChange={(e) => setEditPostContent(e.target.value)} rows={5} maxLength={10000} />
                            <div className="create-actions">
                              <button className="forum-secondary" onClick={() => setEditingPostId(null)}>Отмена</button>
                              <button className="forum-primary" onClick={() => void savePost(post.id)} disabled={saving}>Сохранить</button>
                            </div>
                          </div>
                        ) : (
                          <div className="forum-post-content">
                            <ForumAttachmentPreview attachments={(post as any).attachments || []} />
                            {post.content.split("\n").map((line, index) => (
                              <p key={index}>
                                {line
                                  ? line.split(/(@[A-Za-z0-9_]{3,32})/g).map((part, partIndex) =>
                                      /^@[A-Za-z0-9_]{3,32}$/.test(part) ? (
                                        <button
                                          key={partIndex}
                                          type="button"
                                          className="forum-mention-link"
                                          onClick={() => void openPublicProfile(part.slice(1))}
                                        >
                                          {part}
                                        </button>
                                      ) : part
                                    )
                                  : "\u00a0"}
                              </p>
                            ))}
                          </div>
                        )}
                        <AttachmentList
                          attachments={post.attachments}
                          onDownload={(id, name) => void api.downloadForumAttachment(id, name).catch((err) => setError(err.message))}
                        />

                        <div className="forum-post-actions">
                          <div className="forum-vote-actions">
                            <button
                              type="button"
                              className={`forum-vote-button${post.my_vote === 1 ? " is-active" : ""}`}
                              aria-pressed={post.my_vote === 1}
                              onClick={() => void votePost(post.id, 1)}
                            >
                              {"\u{1F44D}"} {post.likes ?? 0}
                            </button>
                            <button
                              type="button"
                              className={`forum-vote-button${post.my_vote === -1 ? " is-active" : ""}`}
                              aria-pressed={post.my_vote === -1}
                              onClick={() => void votePost(post.id, -1)}
                            >
                              {"\u{1F44E}"} {post.dislikes ?? 0}
                            </button>
                          </div>
                          <button
                            type="button"
                            className="forum-share-button"
                            onClick={() => void sharePost(post.id)}
                            title="Поделиться прямой ссылкой на комментарий"
                          >
                            ↗ Поделиться
                          </button>
                          {!selectedTopic.is_locked && (
                            <button
                              className="forum-secondary"
                              onClick={() => {
                                setReplyTargetPostId(post.id);
                                setReplyText(`@${post.author} `);
                                setReplyFiles([]);
                              }}
                            >
                              {"\u041e\u0442\u0432\u0435\u0442\u0438\u0442\u044c"}
                            </button>
                          )}

                          {canManagePost && editingPostId !== post.id && (
                            <div className="forum-manage-actions">
                              <button className="forum-secondary" onClick={() => {
                                setEditingPostId(post.id);
                                setEditPostContent(post.content);
                              }}>Изменить</button>
                              <button className="forum-danger" onClick={() => void deletePost(post.id)} disabled={saving}>Удалить</button>
                            </div>
                          )}
                        </div>
                        {shareNoticePostId === post.id && shareNotice && (
                          <small className="forum-share-notice">{shareNotice}</small>
                        )}
                      </article>

                      {replyTargetPostId === post.id && !selectedTopic.is_locked && (
                        <form className="forum-inline-reply-form" onSubmit={createPost}>
                          <h4>{"\u041e\u0442\u0432\u0435\u0442 \u043d\u0430 \u043a\u043e\u043c\u043c\u0435\u043d\u0442\u0430\u0440\u0438\u0439"}</h4>
                          <textarea
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder={"\u041d\u0430\u043f\u0438\u0448\u0438\u0442\u0435 \u043e\u0442\u0432\u0435\u0442..."}
                            rows={4}
                            maxLength={10000}
                            required
                          />
                          <label className="forum-file-picker">
                            {"\u041f\u0440\u0438\u043a\u0440\u0435\u043f\u0438\u0442\u044c \u0444\u0430\u0439\u043b\u044b"}
                            <input
                              type="file"
                              multiple
                              accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.mp3,.wav,.ogg,.mp4,.webm,.mov"
                              onChange={(e) => setReplyFiles(Array.from(e.target.files ?? []).slice(0, 5))}
                            />
                            {replyFiles.length > 0 && <small>Выбрано файлов: {replyFiles.length}</small>}
                          </label>
                          <div className="create-actions">
                            <button
                              className="forum-secondary"
                              type="button"
                              onClick={() => {
                                setReplyTargetPostId(null);
                                setReplyText("");
                                setReplyFiles([]);
                              }}
                            >
                              Отмена
                            </button>
                            <button className="forum-primary" type="submit" disabled={saving || !replyText.trim()}>
                              {saving ? "Отправка..." : "Отправить ответ"}
                            </button>
                          </div>
                        </form>
                      )}

                      {(childrenByParent.get(post.id) ?? []).map((child) => renderPost(child, depth + 1))}
                    </div>
                  );
                };

                const rootPosts = posts.filter(
                  (item) => item.parent_post_id == null || !posts.some((candidate) => candidate.id === item.parent_post_id)
                );

                return rootPosts.map((post) => renderPost(post));
              })()}              {!posts.length && <div className="forum-empty">Пока нет ответов. Начните обсуждение.</div>}
            </div>

            {!selectedTopic.is_locked && replyTargetPostId === null ? (
              <form className="forum-reply-form" onSubmit={createPost}>
                <h3>Ваш ответ</h3>
                <textarea value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Напишите сообщение..." rows={5} maxLength={10000} required />
                <label className="forum-file-picker">
                  Прикрепить файлы (до 5, максимум 15 МБ каждый)
                  <input
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.mp3,.wav,.ogg,.mp4,.webm,.mov"
                    onChange={(e) => setReplyFiles(Array.from(e.target.files ?? []).slice(0, 5))}
                  />
                  {replyFiles.length > 0 && <small>Выбрано файлов: {replyFiles.length}</small>}
                </label>
                <button className="forum-primary" type="submit" disabled={saving || !replyText.trim()}>
                  {saving ? "Отправка..." : "Отправить ответ"}
                </button>
              </form>
            ) : (
              <div className="forum-empty">Эта тема закрыта для новых ответов.</div>
            )}
          </section>
        ) : creating ? (
          <section className="create-topic">
            <button className="forum-back" onClick={() => setCreating(false)}>← Назад к темам</button>
            <div className="forum-kicker">СООБЩЕСТВО VIAMUCUS</div>
            <h1>Создать тему</h1>
            <p className="forum-subtitle">Поделитесь идеей, задайте вопрос или начните обсуждение.</p>
            <form onSubmit={createTopic}>
              <label>Заголовок темы
                <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Введите заголовок..." minLength={5} maxLength={140} required />
              </label>
              <label>Категория
                <select
                  value={
                    page === "news"
                      ? (categories.find((item) => item.slug === "gaming-news")?.id ?? newCategory)
                      : page === "articles"
                        ? (categories.find((item) => item.slug === "guides")?.id ?? newCategory)
                        : newCategory
                  }
                  onChange={(e) => setNewCategory(Number(e.target.value))}
                  disabled={page === "news" || page === "articles"}
                  required
                >
                  {categories.map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </label>
              <label>Текст публикации
                <textarea value={newText} onChange={(e) => setNewText(e.target.value)} placeholder="О чём хотите рассказать?" rows={8} minLength={10} maxLength={20000} required />
              </label>
              <label className="forum-hashtag-input-label">Хештеги
                <input
                  value={newTags}
                  onChange={(event) => setNewTags(event.target.value)}
                  placeholder="#PUBG #Тактика #Гайд"
                  list="viamucus-hashtag-suggestions"
                />
                <small>До 8 тегов. Новые хештеги создаются автоматически.</small>
                <datalist id="viamucus-hashtag-suggestions">
                  {tagSuggestions.map((tag) => <option key={tag.id} value={`#${tag.name}`} />)}
                </datalist>
              </label>

              <label className="forum-file-picker">
                Прикрепить файлы (до 5, максимум 15 МБ каждый)
                <input
                  type="file"
                  multiple
                  accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.mp3,.wav,.ogg,.mp4,.webm,.mov"
                  onChange={(e) => setNewFiles(Array.from(e.target.files ?? []).slice(0, 5))}
                />
                {newFiles.length > 0 && <small>Выбрано файлов: {newFiles.length}</small>}
              </label>
              <div className="create-actions">
                <span>Публикация будет сохранена в базе VIAMUCUS.</span>
                <button type="submit" className="forum-primary" disabled={saving || !categories.length}>
                  {saving ? "Публикация..." : "Опубликовать тему"}
                </button>
              </div>
            </form>
          </section>
        ) : page === "privacy" ? (
          <section className="forum-section privacy-page-section">
            <div className="forum-section-title">
              <div><div className="forum-kicker">ACCOUNT PRIVACY</div><h2>Настройки конфиденциальности</h2></div>
              <button type="button" className="forum-secondary" onClick={() => onNavigate("profile")}>К профилю</button>
            </div>
            {privacyLoading && <div className="forum-empty">Загрузка настроек...</div>}
            {!privacyLoading && privacySettings && (
              <form className="privacy-settings-form" onSubmit={savePrivacySettings}>
                <div className="privacy-setting-card">
                  <label className="privacy-setting-control" htmlFor="privacy-profile-visibility">
                    <span>Видимость профиля</span>
                    <small>Кто может открыть твою публичную страницу.</small>
                  </label>
                  <select id="privacy-profile-visibility" value={privacySettings.profile_visibility}
                    onChange={(event) => setPrivacySettings({ ...privacySettings, profile_visibility: event.target.value as PrivacySettings["profile_visibility"] })}>
                    <option value="everyone">Все пользователи</option>
                    <option value="friends">Только друзья</option>
                    <option value="nobody">Никто, кроме меня</option>
                  </select>
                </div>
                <label className="privacy-setting-card privacy-setting-toggle">
                  <span><strong>Показывать онлайн-статус</strong><small>При отключении другие пользователи не увидят твой статус в профиле и списках друзей.</small></span>
                  <input type="checkbox" checked={privacySettings.show_status}
                    onChange={(event) => setPrivacySettings({ ...privacySettings, show_status: event.target.checked })} />
                </label>
                <label className="privacy-setting-card privacy-setting-toggle">
                  <span><strong>Показывать список друзей</strong><small>При отключении другие пользователи не увидят список твоих друзей в публичном профиле.</small></span>
                  <input type="checkbox" checked={privacySettings.show_friends}
                    onChange={(event) => setPrivacySettings({ ...privacySettings, show_friends: event.target.checked })} />
                </label>
                <label className="privacy-setting-card privacy-setting-toggle">
                  <span><strong>Разрешить запросы в друзья</strong><small>При отключении другие пользователи не смогут отправлять тебе новые запросы в друзья.</small></span>
                  <input type="checkbox" checked={privacySettings.allow_friend_requests}
                    onChange={(event) => setPrivacySettings({ ...privacySettings, allow_friend_requests: event.target.checked })} />
                </label>
                {privacyNotice && <p className="privacy-settings-notice">{privacyNotice}</p>}
                <div className="privacy-settings-actions">
                  <button type="submit" className="forum-primary" disabled={privacySaving}>{privacySaving ? "Сохранение..." : "Сохранить настройки"}</button>
                  <button type="button" className="forum-secondary" onClick={() => onNavigate("policy")}>Политика конфиденциальности</button>
                </div>
              </form>
            )}
            {!privacyLoading && !privacySettings && <div className="forum-empty">Не удалось загрузить настройки. Проверьте подключение к серверу.</div>}
          </section>
        ) : page === "policy" ? (
          <section className="forum-section privacy-policy-page">
            <div className="forum-section-title">
              <div><div className="forum-kicker">VIAMUCUS POLICY</div><h2>Политика конфиденциальности</h2></div>
              <button type="button" className="forum-secondary" onClick={() => onNavigate("privacy")}>Настройки конфиденциальности</button>
            </div>
            <p className="privacy-policy-updated">Описание обработки данных в текущей версии VIAMUCUS.</p>
            <article className="privacy-policy-content">
              <h3>1. Какие данные использует платформа</h3>
              <p>При регистрации VIAMUCUS использует имя пользователя, адрес электронной почты и пароль. Пароль сохраняется в виде хешированного значения. В профиле могут храниться отображаемое имя, фотография, описание и статус.</p>
              <p>При использовании платформы также обрабатываются созданные пользователем темы, публикации, комментарии, голоса, запросы в друзья, личные сообщения, уведомления и обращения к модерации.</p>
              <p>Прикреплённые к публикациям и ответам файлы хранятся в файловом хранилище приложения; сведения о вложениях связаны с записями форума.</p>

              <h3>2. Для чего используются данные</h3>
              <p>Данные аккаунта используются для регистрации, входа и определения пользователя. Информация профиля отображается с учётом выбранных настроек конфиденциальности. Данные форума нужны для публикации и отображения обсуждений, а сведения о друзьях и личных сообщениях — для работы соответствующих функций.</p>

              <h3>3. Настройки видимости</h3>
              <p>В разделе «Настройки конфиденциальности» можно выбрать видимость профиля: для всех пользователей, только для друзей или только для себя. Также можно скрыть онлайн-статус и отключить получение новых запросов в друзья.</p>

              <h3>4. Личные сообщения и доступ</h3>
              <p>Личные сообщения доступны участникам соответствующего диалога. Доступ к защищённым функциям платформы проверяется сервером с использованием авторизации и прав пользователя.</p>

              <h3>5. Хранение данных</h3>
              <p>Основные структурированные данные платформы хранятся в базе SQLite. Загруженные вложения хранятся отдельно на стороне приложения. Для авторизованной сессии используется токен доступа, который клиентское приложение сохраняет в локальном хранилище браузера или оболочки приложения.</p>

              <h3>6. Управление данными</h3>
              <p>Пользователь может изменить доступные сведения профиля и параметры конфиденциальности через интерфейс VIAMUCUS. Эта страница описывает функции, предусмотренные текущей версией приложения.</p>

              <h3>7. Сведения об операторе и сроках хранения</h3>
              <p>В текущей сборке не указаны юридические сведения об операторе платформы, контакт для обращений и отдельные сроки хранения данных. Эти сведения необходимо добавить владельцу платформы до её публичного запуска.</p>
            </article>
            <div className="privacy-settings-actions">
              <button type="button" className="forum-secondary" onClick={() => onNavigate("profile")}>Вернуться к профилю</button>
              <button type="button" className="forum-primary" onClick={() => onNavigate("privacy")}>Открыть настройки конфиденциальности</button>
            </div>
          </section>
        ) : (
          <>
            <section className="forum-hero">
              <div className="forum-hero-copy">
                <div className="forum-kicker">{pageHeroCopy[page].kicker}</div>
                <h1>{page === "home" ? <>Место, где <span>игры</span><br />объединяют людей.</> : heading[page]}</h1>
                <p>{pageHeroCopy[page].description}</p>
                <div className="forum-hero-actions">
                  <button className="forum-primary" onClick={() => setCreating(true)}>＋ Создать тему</button>
                  <button className="forum-secondary" onClick={() => document.getElementById("forum-topics")?.scrollIntoView({ behavior: "smooth" })}>Смотреть обсуждения</button>
                </div>
              </div>
              <div className="forum-hero-art">
                <div className="orbit orbit-one" />
                <div className="orbit orbit-two" />
                <div className="hero-core">C<span>.</span></div>
                <div className="hero-floating hero-floating-one">GAMES</div>
                <div className="hero-floating hero-floating-two">COMMUNITY</div>
              </div>
            </section>

            <section className="forum-stats">
              <div><strong>{totalTopics.toLocaleString("ru-RU")}</strong><span>Обсуждений</span></div>
              <div><strong>{categories.length}</strong><span>Категорий</span></div>
              <div><strong>{topics.reduce((sum, topic) => sum + topic.replies, 0).toLocaleString("ru-RU")}</strong><span>Ответов в списке</span></div>
              <div><strong>24/7</strong><span>Активность</span></div>
            </section>

            {(page === "home" || page === "forum") && (
              <>
                <section className="forum-section" id="forum-topics">
                  <div className="forum-section-title">
                    <div>
                      <div className="forum-kicker">COMMUNITY DISCUSSIONS</div>
                      <h2>Обсуждения сообщества</h2>
                    </div>
                    <button className="forum-link" onClick={() => {
                      setSelectedCategory(null);
                      setQuery("");
                    }}>Все темы →</button>
                  </div>

                  <div className="forum-toolbar">
                    <div className="forum-search">
                      <span>{"\u2315"}</span>
                      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по темам..." />
                    </div>
                    <select value={selectedCategory ?? ""} onChange={(e) => setSelectedCategory(e.target.value ? Number(e.target.value) : null)}>
                      <option value="">Все категории</option>
                      {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                    <button className="forum-primary" onClick={() => setCreating(true)}>＋ Новая тема</button>
                  </div>

                  <div className="forum-list-caption">
                    {selectedCategoryName} · Найдено тем: {totalTopics}
                  </div>

                  
                  {selectedTag && (
                    <div className="forum-selected-hashtag">
                      <span>Фильтр: #{selectedTag}</span>
                      <button type="button" onClick={() => setSelectedTag(null)}>Сбросить</button>
                    </div>
                  )}
                  {popularTags.length > 0 && (
                    <div className="forum-popular-hashtags">
                      <strong>Популярные хештеги</strong>
                      <button
                        type="button"
                        className="forum-all-hashtags-button"
                        onClick={() => void openAllHashtags()}
                      >
                        Все хештеги
                      </button>
                      <HashtagChips tags={popularTags} onSelect={selectForumTag} />
                    </div>
                  )}

                  <div className="topic-list">
                    {loading && <div className="forum-empty">Загрузка...</div>}
                    {!loading && topics.map((topic) => (
                      <button className="topic-row" key={topic.id} onClick={() => void openTopic(topic.id)}>
                        <div className="topic-icon">{"\u25C6"}</div>
                        <div className="topic-main">
                          <strong>{topic.title}</strong><TopicAttachmentPreview topicId={topic.id} />
                          <span>{topic.category} <i>{"\u00B7"}</i> {topic.author} <i>{"\u00B7"}</i> {formatDate(topic.created_at)}</span>
                          {topic.edited_at && <small className="forum-edited-marker">Редактировано {formatDateOnly(topic.edited_at)}</small>}
                          <HashtagChips tags={topic.tags || []} onSelect={selectForumTag} />
                        </div>
                        <div className="topic-metric"><strong>{topic.replies}</strong><span>ответов</span></div>
                        <div className="topic-metric"><strong>{topic.views.toLocaleString("ru-RU")}</strong><span>просмотров</span></div>
                        {topic.is_pinned ? <span className="forum-pin">Закреплено</span> : null}
                        <span className="topic-arrow">{"\u203A"}</span>
                      </button>
                    ))}
                    {!loading && !topics.length && <div className="forum-empty">Тем пока нет. Создайте первую публикацию.</div>}
                  </div>
                </section>

                <section className="forum-section">
                  <div className="forum-section-title">
                    <div><div className="forum-kicker">EXPLORE</div><h2>Категории форума</h2></div>
                  </div>
                  <div className="category-grid">
                    {categories.filter((item) => !["guides", "gaming-news"].includes(item.slug)).map((item) => (
                      <button className="category-card" key={item.id} onClick={() => {
                        setSelectedTag(null);
                        setSelectedCategory(item.id);
                        document.getElementById("forum-topics")?.scrollIntoView({ behavior: "smooth" });
                      }}>
                        <span className="category-icon">{"\u25C6"}</span>
                        <strong>{item.name}</strong>
                        <p>{item.description}</p>
                        <small>{item.topic_count} тем <span>→</span></small>
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}

            {(page === "news" || page === "articles") && (
              <section className="forum-section">
                <div className="forum-section-title">
                  <div>
                    <div className="forum-kicker">{page === "news" ? "LATEST UPDATES" : "EDITORIAL"}</div>
                    <h2>{page === "news" ? "Новости игровой индустрии" : "Статьи и руководства"}</h2>
                  </div>
                  <span>{totalTopics} публикаций</span>
                </div>

                
                  {selectedTag && (
                    <div className="forum-selected-hashtag">
                      <span>Фильтр: #{selectedTag}</span>
                      <button type="button" onClick={() => setSelectedTag(null)}>Сбросить</button>
                    </div>
                  )}
                  {popularTags.length > 0 && (
                    <div className="forum-popular-hashtags">
                      <strong>Популярные хештеги</strong>
                      <button
                        type="button"
                        className="forum-all-hashtags-button"
                        onClick={() => void openAllHashtags()}
                      >
                        Все хештеги
                      </button>
                      <HashtagChips tags={popularTags} onSelect={selectForumTag} />
                    </div>
                  )}

                  <div className="topic-list">
                  {loading && <div className="forum-empty">Загрузка публикаций...</div>}

                  {!loading && topics.map((topic) => (
                    <button className="topic-row" key={topic.id} onClick={() => void openTopic(topic.id)}>
                      <div className="topic-icon">{"\u25C6"}</div>
                      <div className="topic-main">
                        <strong>{topic.title}</strong><TopicAttachmentPreview topicId={topic.id} />
                        <span>{topic.category} <i>{"\u00B7"}</i> {topic.author} <i>{"\u00B7"}</i> {formatDate(topic.created_at)}</span>
                          {topic.edited_at && <small className="forum-edited-marker">Редактировано {formatDateOnly(topic.edited_at)}</small>}
                          <HashtagChips tags={topic.tags || []} onSelect={selectForumTag} />
                      </div>
                      <div className="topic-metric">
                        <strong>{topic.replies}</strong>
                        <span>ответов</span>
                      </div>
                      <div className="topic-metric">
                        <strong>{topic.views.toLocaleString("ru-RU")}</strong>
                        <span>просмотров</span>
                      </div>
                      {topic.is_pinned ? <span className="forum-pin">Закреплено</span> : null}
                      <span className="topic-arrow">{"\u203A"}</span>
                    </button>
                  ))}

                  {!loading && !topics.length && (
                    <div className="forum-empty">
                      В этой категории пока нет публикаций.
                    </div>
                  )}
                </div>
              </section>
            )}

            {page === "users" && (
              <section className="forum-section">
                <div className="forum-section-title">
                  <div>
                    <div className="forum-kicker">COMMUNITY</div>
                    <h2>Участники VIAMUCUS</h2>
                  </div>
                </div>

                <form className="directory-search" onSubmit={searchUsers}>
                  <input
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder="Введите имя пользователя..."
                    maxLength={100}
                  />
                  <button className="forum-primary" type="submit" disabled={searchLoading}>
                    {searchLoading ? "Поиск..." : "Найти"}
                  </button>
                </form>

                {allUsersLoading && (
                  <div className="forum-empty">Загрузка участников...</div>
                )}

                {(usersSearched || !allUsersLoading) && (
                  <div className="directory-results">
                    {(usersSearched ? foundUsers : allUsers).map((user) => (
                      <article className="directory-user" key={user.id} role="button" tabIndex={0} onClick={() => void openPublicProfile(user.username)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void openPublicProfile(user.username); } }}>
                        {user.avatar_url ? (
                          <img className="forum-avatar directory-avatar" src={user.avatar_url} alt="" />
                        ) : (
                          <div className="forum-avatar">
                            {(user.display_name || user.username).slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="directory-user-identity"><strong>{user.display_name || user.username}</strong><button type="button" className="forum-mention-link directory-user-handle" onClick={(event) => { event.stopPropagation(); void openPublicProfile(user.username); }}>@{user.username}</button></div>
                          
                        </div>
                      </article>
                    ))}

                    {(usersSearched ? foundUsers : allUsers).length === 0 && (
                      <div className="forum-empty">
                        {usersSearched ? "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u044B." : "\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u0437\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0445 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432."}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}
            {page === "profile" && (
              <section className="forum-section">
                <div className="forum-section-title">
                  <div>
                    <div className="forum-kicker">YOUR ACCOUNT</div>
                    <h2>Профиль пользователя</h2>
                  </div>
                  <div className="profile-privacy-links">
                    <button type="button" className="forum-secondary" onClick={() => onNavigate("privacy")}>Конфиденциальность</button>
                    <button type="button" className="forum-secondary" onClick={() => onNavigate("policy")}>Политика</button>
                  </div>
                </div>

                {profileLoading && <div className="forum-empty">Загрузка профиля...</div>}

                {!profileLoading && profile && (
                  <form className="profile-editor" onSubmit={saveProfile}>
                    <div className="profile-editor-heading">
                      {profile.avatar_url ? (
                        <img className="forum-avatar profile-avatar-image" src={profile.avatar_url} alt="Аватар" />
                      ) : (
                        <div className="forum-avatar">
                          {(profile.display_name || profile.username).slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <strong>{profile.display_name || profile.username}</strong>
                        <p>@{profile.username}</p>
                        <small>{userIsAdmin ? "Администратор" : "Участник"} · ID {profile.id}</small>
                      </div>
                    </div>

                    <label>
                      Отображаемое имя
                      <input
                        value={profile.display_name}
                        maxLength={60}
                        onChange={(e) => setProfile({ ...profile, display_name: e.target.value })}
                      />
                    </label>

                    <label>
                      О себе
                      <textarea
                        value={profile.bio}
                        maxLength={500}
                        rows={5}
                        onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
                        placeholder="Расскажите о себе..."
                      />
                    </label>

                    <label className="profile-avatar-upload">
                      <span>{"\u0424\u043e\u0442\u043e \u043f\u0440\u043e\u0444\u0438\u043b\u044f \u0441 \u0443\u0441\u0442\u0440\u043e\u0439\u0441\u0442\u0432\u0430"}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={avatarProcessing || profileSaving}
                        onChange={(event) => void handleAvatarFile(event)}
                      />
                      <small>
                        {avatarProcessing
                          ? "\u041e\u0431\u0440\u0430\u0431\u043e\u0442\u043a\u0430 \u0444\u043e\u0442\u043e..."
                          : "\u0412\u044b\u0431\u0435\u0440\u0438 JPG, PNG \u0438\u043b\u0438 WebP. \u0424\u043e\u0442\u043e \u0441\u0436\u0438\u043c\u0430\u0435\u0442\u0441\u044f \u0430\u0432\u0442\u043e\u043c\u0430\u0442\u0438\u0447\u0435\u0441\u043a\u0438."}
                      </small>
                      <small>
                        {"\u041f\u043e\u0441\u043b\u0435 \u0432\u044b\u0431\u043e\u0440\u0430 \u0444\u043e\u0442\u043e \u043d\u0430\u0436\u043c\u0438 \u00ab\u0421\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u044c \u043f\u0440\u043e\u0444\u0438\u043b\u044c\u00bb."}
                      </small>
                    </label>

                    <label>
                      {"\u0418\u043b\u0438 \u0438\u0441\u043f\u043e\u043b\u044c\u0437\u0443\u0439 \u0441\u0441\u044b\u043b\u043a\u0443 \u043d\u0430 \u0438\u0437\u043e\u0431\u0440\u0430\u0436\u0435\u043d\u0438\u0435"}
                      <input
                        value={profile.avatar_url.startsWith("data:image/") ? "" : profile.avatar_url}
                        maxLength={500000}
                        onChange={(e) => setProfile({ ...profile, avatar_url: e.target.value })}
                        placeholder="https://..."
                      />
                    </label>

                    <label>
                      Статус
                      <select
                        value={profile.status}
                        onChange={(e) => setProfile({
                          ...profile,
                          status: e.target.value as Profile["status"],
                        })}
                      >
                        <option value="online">В сети</option>
                        <option value="away">Отошёл</option>
                        <option value="busy">Не беспокоить</option>
                        <option value="offline">Не в сети</option>
                      </select>
                    </label>

                    <div className="profile-editor-footer">
                      <span>{profile.email}</span>
                      <button className="forum-primary" type="submit" disabled={profileSaving || avatarProcessing}>
                        {profileSaving ? "Сохранение..." : "Сохранить профиль"}
                      </button>
                    </div>
                  </form>
                )}

                {!profileLoading && !profile && (
                  <div className="forum-empty">Не удалось загрузить профиль. Проверьте авторизацию.</div>
                )}
              </section>
            )}
          </>
        )}


        {/* VIAMUCUS_ALL_HASHTAGS_MODAL */}
        {showAllHashtags && (
          <div
            className="forum-hashtag-modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setShowAllHashtags(false);
            }}
          >
            <section
              className="forum-hashtag-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="forum-hashtag-modal-title"
            >
              <header className="forum-hashtag-modal-header">
                <div>
                  <div className="forum-kicker">VIAMUCUS TAG DIRECTORY</div>
                  <h2 id="forum-hashtag-modal-title">Все хештеги</h2>
                  <p>Все существующие игровые и тематические хештеги</p>
                </div>
                <button
                  type="button"
                  className="forum-hashtag-modal-close"
                  onClick={() => setShowAllHashtags(false)}
                  aria-label="Закрыть"
                >
                  Г—
                </button>
              </header>

              <input
                className="forum-hashtag-directory-search"
                value={hashtagDirectoryQuery}
                onChange={(event) => setHashtagDirectoryQuery(event.target.value)}
                placeholder="Найти хештег..."
                autoFocus
              />

              {allHashtagsLoading && (
                <div className="forum-empty">Загрузка хештегов...</div>
              )}

              {!allHashtagsLoading && (
                <div className="forum-hashtag-directory-list">
                  {allHashtags
                    .filter((tag) =>
                      tag.name.toLocaleLowerCase().includes(
                        hashtagDirectoryQuery.trim().replace(/^#/, "").toLocaleLowerCase()
                      )
                    )
                    .map((tag) => (
                      <button
                        type="button"
                        className="forum-hashtag-directory-item"
                        key={tag.id}
                        onClick={() => {
                          setShowAllHashtags(false);
                          selectForumTag(tag.name);
                        }}
                      >
                        <strong>#{tag.name}</strong>
                        <small>{tag.usage_count} публикаций</small>
                      </button>
                    ))}

                  {!allHashtags.length && (
                    <div className="forum-empty">Хештегов пока нет.</div>
                  )}

                  {!!allHashtags.length && !allHashtags.some((tag) =>
                    tag.name.toLocaleLowerCase().includes(
                      hashtagDirectoryQuery.trim().replace(/^#/, "").toLocaleLowerCase()
                    )
                  ) && (
                    <div className="forum-empty">Ничего не найдено.</div>
                  )}
                </div>
              )}

              <div className="forum-hashtag-modal-footer">
                Всего хештегов: {allHashtags.length}
              </div>
            </section>
          </div>
        )}

        {(publicProfileLoading || publicProfile || publicProfileError) && (
          <div className="forum-profile-modal-backdrop" onClick={closePublicProfile} role="presentation">
            <section className="forum-profile-modal" role="dialog" aria-modal="true" aria-label="Профиль пользователя" onClick={(event) => event.stopPropagation()}>
              <button type="button" className="forum-public-profile-close" onClick={closePublicProfile}>Закрыть</button>
              {publicProfileLoading ? (
                <p>Загрузка профиля...</p>
              ) : publicProfileError ? (
                <p className="forum-profile-error">{publicProfileError}</p>
              ) : publicProfile ? (
                <>
                  <div className="forum-public-profile-heading">
                    {publicProfile.avatar_url ? (
                      <img className="forum-avatar profile-avatar-image" src={publicProfile.avatar_url} alt="" />
                    ) : (
                      <div className="forum-avatar">{(publicProfile.display_name || publicProfile.username).slice(0, 1).toUpperCase()}</div>
                    )}
                    <div className="forum-profile-heading-copy">
                      <strong>{publicProfile.display_name || publicProfile.username}</strong>
                      <div>@{publicProfile.username}</div>
                      {publicProfile.status ? (
                        <span className={`forum-profile-status status-${publicProfile.status}`}>
                          {publicProfile.status === "online" ? "В сети" : publicProfile.status === "away" ? "Отошёл" : publicProfile.status === "busy" ? "Занят" : "Не в сети"}
                        </span>
                      ) : (
                        <span className="forum-profile-status status-hidden">Статус скрыт настройками</span>
                      )}
                    </div>
                  </div>
                  {publicProfile.bio && <p className="forum-profile-bio">{publicProfile.bio}</p>}
                  {publicProfile.created_at && <small className="forum-profile-joined">На VIAMUCUS с {formatDateOnly(publicProfile.created_at)}</small>}
                  {!publicProfile.is_owner && !publicProfile.can_receive_friend_requests && (
                    <p className="forum-profile-private-note">Пользователь отключил запросы в друзья.</p>
                  )}
                  {publicProfileFriendsVisible ? (
                    <section className="forum-profile-friends">
                      <h3>Друзья</h3>
                      {publicProfileFriends.length ? (
                        <div className="forum-profile-friends-list">
                          {publicProfileFriends.map((friend) => (
                            <button type="button" key={friend.id} onClick={() => void openPublicProfile(friend.username)}>
                              {friend.avatar_url ? <img src={friend.avatar_url} alt="" /> : <span>{(friend.display_name || friend.username).slice(0, 1).toUpperCase()}</span>}
                              <span>{friend.display_name || friend.username}<small>@{friend.username}</small></span>
                            </button>
                          ))}
                        </div>
                      ) : <small>Пользователь пока не добавил друзей.</small>}
                    </section>
                  ) : (
                    <p className="forum-profile-private-note">Список друзей скрыт настройками пользователя.</p>
                  )}
                </>
              ) : null}
            </section>
          </div>
        )}

        <footer className="forum-footer">
          <span>VIAMUCUS</span>
          <span className="forum-footer-donate"><strong>Донат</strong><a href="https://ko-fi.com/" target="_blank" rel="noopener noreferrer">Поддержать проект</a></span>
          <span>В© 2026</span>
        </footer>
      </div>
    </main>
  );
}


