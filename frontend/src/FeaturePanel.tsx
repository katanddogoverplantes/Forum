import { useEffect, useMemo, useState, type FormEvent } from "react";
import "./FeaturePanel.css";

type Tab = "profile" | "notifications" | "search" | "moderation";

type Item = {
  id?: number;
  title?: string;
  message?: string;
  body?: string;
  username?: string;
  display_name?: string;
  category_slug?: string;
  content?: string;
  excerpt?: string;
  status?: string;
  reason?: string;
  created_at?: string;
  topic_id?: number | null;
  post_id?: number | null;
  is_read?: number | boolean;
  [key: string]: unknown;
};

type ProfileForm = {
  display_name: string;
  bio: string;
  avatar_url: string;
  status: "online" | "away" | "busy" | "offline";
};

type FeaturePanelProps = {
  username: string;
  communityId: number | null;
  channelId: number | null;
  userIsAdmin?: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onCommunityDeleted: () => void;
};

const API_URL = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

function explainApiError(status: number, body: string): string {
  let parsed: unknown;
  try {
    parsed = body ? JSON.parse(body) : null;
  } catch {
    parsed = null;
  }

  if (status === 403) return "Доступ к этому разделу есть только у администраторов платформы.";

  const record = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : null;
  const detail = record?.detail ?? record?.message ?? record?.error;
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  if (Array.isArray(detail)) {
    const messages = detail.map((entry) => {
      if (entry && typeof entry === "object" && "msg" in entry) {
        return String((entry as { msg?: unknown }).msg ?? "");
      }
      return "";
    }).filter(Boolean);
    if (messages.length) return messages.join("; ");
  }

  if (status === 401) return "Сеанс завершён. Войдите в аккаунт повторно.";
  if (status === 404) return "Запрашиваемая функция сейчас недоступна.";
  if (status >= 500) return "Внутренняя ошибка сервера. Повторите попытку позже.";
  return `Не удалось выполнить запрос (HTTP ${status}).`;
}

async function request<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("comind_access_token") || localStorage.getItem("access_token");
  const response = await fetch(`${API_URL}${path}`, {
    cache: "no-store",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const body = await response.text();
  if (!response.ok) throw new Error(explainApiError(response.status, body));
  if (!body.trim()) return undefined as T;

  try {
    return JSON.parse(body) as T;
  } catch {
    return body as T;
  }
}

function asArray(value: unknown): Item[] {
  if (Array.isArray(value)) return value as Item[];
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  for (const key of ["items", "results", "notifications", "reports", "users", "topics"]) {
    if (Array.isArray(record[key])) return record[key] as Item[];
  }
  return [];
}

function itemTitle(item: Item): string {
  return item.title || item.display_name || (item.username ? `@${item.username}` : "Уведомление");
}

function itemSubtitle(item: Item): string {
  return item.body || item.message || item.reason || item.status || "";
}

export default function FeaturePanel({ username, userIsAdmin = false, onClose }: FeaturePanelProps) {
  const [tab, setTab] = useState<Tab>("profile");
  const [verifiedAdmin, setVerifiedAdmin] = useState(false);
  const canModerate = userIsAdmin || verifiedAdmin;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [profile, setProfile] = useState<ProfileForm>({
    display_name: "",
    bio: "",
    avatar_url: "",
    status: "online",
  });
  const [notifications, setNotifications] = useState<Item[]>([]);
  const [reports, setReports] = useState<Item[]>([]);
  const [results, setResults] = useState<Item[]>([]);
  const [query, setQuery] = useState("");
  const [searchType, setSearchType] = useState<"users" | "topics">("users");

  const tabs = useMemo(() => {
    const available: { id: Tab; label: string; symbol: string }[] = [
      { id: "profile", label: "Профиль", symbol: "◉" },
      { id: "notifications", label: "Уведомления", symbol: "♧" },
      { id: "search", label: "Поиск", symbol: "⌕" },
    ];
    if (canModerate) available.push({ id: "moderation", label: "Модерация", symbol: "◇" });
    return available;
  }, [canModerate]);

  async function loadProfile() {
    const data = await request<Record<string, unknown>>("/api/profile/me");
    setProfile({
      display_name: String(data?.display_name ?? ""),
      bio: String(data?.bio ?? ""),
      avatar_url: String(data?.avatar_url ?? ""),
      status: (data?.status === "away" || data?.status === "busy" || data?.status === "offline" ? data.status : "online") as ProfileForm["status"],
    });
  }

  async function loadNotifications() {
    setNotifications(asArray(await request("/api/notifications?limit=100")));
  }

  async function openNotification(item: Item) {
    if (item.id) {
      try { await request(`/api/notifications/${item.id}/read`, { method: "POST" }); } catch { /* Keep navigation available if marking as read fails. */ }
    }

    const titleAndBody = `${item.title || ""} ${item.body || item.message || ""}`.toLocaleLowerCase();
    const topicId = Number(item.topic_id);
    const postId = Number(item.post_id);
    const url = new URL(window.location.href);
    const hashRoutes = window.location.protocol === "file:" ||
      window.location.protocol === "capacitor:" ||
      window.location.protocol === "ionic:" || window.location.hash.startsWith("#/");

    url.searchParams.delete("topic");
    url.searchParams.delete("post");

    const explicitTarget = [item.url, item.href, item.link, item.action_url]
      .find((value) => typeof value === "string" && value.trim().startsWith("/"));

    if (typeof explicitTarget === "string") {
      const targetUrl = new URL(explicitTarget, window.location.origin);
      if (targetUrl.origin === window.location.origin) {
        if (hashRoutes) {
          url.hash = targetUrl.pathname + targetUrl.search + targetUrl.hash;
        } else {
          url.pathname = targetUrl.pathname;
          url.search = targetUrl.search;
          url.hash = targetUrl.hash;
        }
      }
    } else if (Number.isInteger(topicId) && topicId > 0) {
      const targetSection = /(стать|публикац|фотоистор)/i.test(titleAndBody)
        ? "articles"
        : /(новост|анонс|обновлени)/i.test(titleAndBody) ? "news" : "forum";
      if (hashRoutes) {
        const query = new URLSearchParams({ topic: String(topicId) });
        if (Number.isInteger(postId) && postId > 0) query.set("post", String(postId));
        url.hash = `/${targetSection}?${query.toString()}`;
      } else {
        url.pathname = `/${targetSection}`;
        url.searchParams.set("topic", String(topicId));
        url.hash = Number.isInteger(postId) && postId > 0 ? `post-${postId}` : "";
      }
    } else if (typeof item.username === "string" && item.username.trim()) {
      const target = `/users?username=${encodeURIComponent(item.username.trim())}`;
      if (hashRoutes) url.hash = target;
      else { url.pathname = "/users"; url.searchParams.set("username", item.username.trim()); url.hash = ""; }
    } else if (/(запрос|друг|сообщени|переписк|чат)/i.test(titleAndBody)) {
      if (hashRoutes) url.hash = "/chats";
      else { url.pathname = "/chats"; url.hash = ""; }
    } else if (/(стать|публикац|фотоистор)/i.test(titleAndBody)) {
      if (hashRoutes) url.hash = "/articles";
      else { url.pathname = "/articles"; url.hash = ""; }
    } else if (/(новост|анонс|обновлени)/i.test(titleAndBody)) {
      if (hashRoutes) url.hash = "/news";
      else { url.pathname = "/news"; url.hash = ""; }
    } else if (/(форум|обсужден|упомин|коммент|тем)/i.test(titleAndBody)) {
      if (hashRoutes) url.hash = "/forum";
      else { url.pathname = "/forum"; url.hash = ""; }
    } else if (/(профил|аккаунт)/i.test(titleAndBody)) {
      if (hashRoutes) url.hash = "/profile";
      else { url.pathname = "/profile"; url.hash = ""; }
    } else {
      setMessage("Ссылка на исходное событие отсутствует.");
      return;
    }

    window.history.pushState({ viamucusNotificationRoute: true }, "", url.pathname + url.search + url.hash);
    onClose();
    // Synchronize both the workspace section and the open topic after the panel closes.
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  }

  async function loadReports() {
    if (!canModerate) return;
    setReports(asArray(await request("/api/moderation/reports")));
  }

  async function performSearch(value: string) {
    const endpoint = searchType === "users"
      ? `/api/search?q=${encodeURIComponent(value)}`
      : `/api/forum/topics?q=${encodeURIComponent(value)}&limit=30`;
    const data = await request<Record<string, unknown> | Item[]>(endpoint);
    const items = asArray(data);
    setResults(items);
    if (!items.length) setMessage(searchType === "users" ? "Пользователи не найдены." : "Темы не найдены.");
  }

  function openSearchResult(item: Item) {
    const url = new URL(window.location.href);
    const hashRoutes = window.location.protocol === "file:" || window.location.protocol === "capacitor:" || window.location.protocol === "ionic:" || window.location.hash.startsWith("#/");
    if (searchType === "users" && item.username) {
      if (hashRoutes) url.hash = `/users?username=${encodeURIComponent(item.username)}`;
      else { url.pathname = "/users"; url.search = `?username=${encodeURIComponent(item.username)}`; url.hash = ""; }
    } else {
      const id = Number(item.id);
      if (!Number.isInteger(id) || id <= 0) return;
      const section = item.category_slug === "guides" ? "articles" : item.category_slug === "gaming-news" ? "news" : "forum";
      if (hashRoutes) url.hash = `/${section}?topic=${id}`;
      else { url.pathname = `/${section}`; url.search = `?topic=${id}`; url.hash = ""; }
    }
    window.history.pushState({ viamucusToolSearch: true }, "", url.pathname + url.search + url.hash);
    onClose();
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  }

  async function loadTab(selected: Tab) {
    if (selected === "moderation" && !canModerate) {
      setTab("profile");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (selected === "profile") await loadProfile();
      if (selected === "notifications") await loadNotifications();
      if (selected === "search") {
        const value = query.trim();
        if (value) await performSearch(value);
        else setResults([]);
      }
      if (selected === "moderation") await loadReports();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось загрузить данные.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    void request<Record<string, unknown>>("/api/auth/me")
      .then((identity) => {
        if (!active) return;
        const role = identity?.is_admin;
        setVerifiedAdmin(role === true || role === 1 || role === "1");
      })
      .catch(() => {
        if (active) setVerifiedAdmin(false);
      });
    void loadTab("profile");
    return () => { active = false; };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request("/api/profile/me", { method: "PATCH", body: JSON.stringify(profile) });
      setMessage("Изменения профиля сохранены.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить профиль.");
    } finally {
      setBusy(false);
    }
  }

  async function searchAll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    setBusy(true);
    setError("");
    setMessage("");
    setResults([]);
    try {
      await performSearch(value);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Поиск не выполнен.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="tools-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="tools-modal" role="dialog" aria-modal="true" aria-labelledby="tools-title">
        <header className="tools-header">
          <div className="tools-header-brand">
            <div className="tools-brand-mark" aria-hidden="true">V<span>.</span></div>
            <div className="tools-heading-copy">
              <p className="tools-eyebrow">VIAMUCUS / CONTROL CENTER</p>
              <h2 id="tools-title">Функции VIAMUCUS</h2>
              <p className="tools-username">Настройки и управление</p>
            </div>
          </div>
          <button type="button" className="tools-close" onClick={onClose} aria-label="Закрыть панель">
            <span aria-hidden="true">×</span><small>Закрыть</small>
          </button>
        </header>

        <nav className="tools-tabs" aria-label="Разделы инструментов">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => { setTab(item.id); void loadTab(item.id); }}
              className={`tools-tab${tab === item.id ? " is-active" : ""}`}
              aria-pressed={tab === item.id}
            >
              <span className="tools-tab-symbol" aria-hidden="true">{item.symbol}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="tools-content" aria-live="polite">
          {busy && <div className="tools-state tools-loading"><span className="tools-spinner" />Загрузка данных...</div>}
          {error && <div className="tools-state tools-error" role="alert">{error}</div>}
          {message && <div className="tools-state tools-success" role="status">{message}</div>}

          {tab === "profile" && (
            <section className="tools-section">
              <div className="tools-section-heading">
                <div>
                  <p className="tools-section-kicker">ACCOUNT SETTINGS</p>
                  <h3>Настройки профиля</h3>
                  <p>Управляйте публичной информацией и статусом аккаунта.</p>
                </div>
                <div className="tools-profile-avatar" aria-hidden="true">
                  {profile.avatar_url ? <img src={profile.avatar_url} alt="" /> : (profile.display_name || username).slice(0, 1).toUpperCase()}
                </div>
              </div>
              <form onSubmit={saveProfile} className="tools-form">
                <label className="tools-field">
                  <span className="tools-label">Отображаемое имя</span>
                  <input value={profile.display_name} onChange={(event) => setProfile({ ...profile, display_name: event.target.value })} className="tools-input" placeholder="Как вас видеть другим пользователям" maxLength={80} />
                </label>
                <label className="tools-field">
                  <span className="tools-label">Статус</span>
                  <select value={profile.status} onChange={(event) => setProfile({ ...profile, status: event.target.value as ProfileForm["status"] })} className="tools-select">
                    <option value="online">В сети</option>
                    <option value="away">Отошёл</option>
                    <option value="busy">Занят</option>
                    <option value="offline">Не в сети</option>
                  </select>
                </label>
                <label className="tools-field tools-field-wide">
                  <span className="tools-label">О себе</span>
                  <textarea value={profile.bio} onChange={(event) => setProfile({ ...profile, bio: event.target.value })} rows={4} className="tools-textarea" placeholder="Расскажите немного о себе..." maxLength={500} />
                  <span className="tools-hint">До 500 символов</span>
                </label>
                <label className="tools-field tools-field-wide">
                  <span className="tools-label">Ссылка на аватар</span>
                  <input value={profile.avatar_url} onChange={(event) => setProfile({ ...profile, avatar_url: event.target.value })} className="tools-input" placeholder="https://example.com/avatar.png" type="url" />
                </label>
                <div className="tools-form-footer">
                  <span className="tools-hint">Изменения появятся в профиле после сохранения.</span>
                  <button type="submit" disabled={busy} className="tools-primary-button">{busy ? "Сохранение..." : "Сохранить профиль"}</button>
                </div>
              </form>
            </section>
          )}

          {tab === "notifications" && (
            <section className="tools-section">
              <div className="tools-section-heading tools-section-heading-simple">
                <div><p className="tools-section-kicker">YOUR ACTIVITY</p><h3>Уведомления</h3><p>Последние события, связанные с вашим аккаунтом.</p></div>
              </div>
              {notifications.length === 0 ? (
                <div className="tools-empty"><span>♧</span><strong>Новых уведомлений нет</strong><p>Здесь появятся обновления активности.</p></div>
              ) : (
                <div className="tools-list tools-notification-list">{notifications.map((item, index) => (
                  <button key={item.id ?? index} type="button" className="tools-list-card tools-notification-card" onClick={() => void openNotification(item)}>
                    <span className="tools-list-icon">♧</span>
                    <span className="tools-notification-copy"><strong>{itemTitle(item)}</strong>{itemSubtitle(item) && <small>{itemSubtitle(item)}</small>}{item.created_at && <time>{item.created_at}</time>}</span>
                    <span className="tools-notification-arrow" aria-hidden="true">→</span>
                  </button>
                ))}</div>
              )}
            </section>
          )}

          {tab === "search" && (
            <section className="tools-section">
              <div className="tools-section-heading tools-section-heading-simple">
                <div><p className="tools-section-kicker">DISCOVER</p><h3>Поиск</h3><p>Найдите пользователя или тему VIAMUCUS.</p></div>
              </div>
              <form className="tools-search-form tools-search-form-typed" onSubmit={searchAll}>
                <select className="tools-select tools-search-type" value={searchType} onChange={(event) => { setSearchType(event.target.value as "users" | "topics"); setResults([]); setMessage(""); }}>
                  <option value="users">Пользователи</option>
                  <option value="topics">Темы</option>
                </select>
                <input className="tools-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={searchType === "users" ? "Имя пользователя..." : "Название темы..."} maxLength={100} />
                <button className="tools-primary-button" type="submit" disabled={busy || !query.trim()}>Найти</button>
              </form>
              {results.length > 0 && <div className="tools-list">{results.map((item, index) => (
                <button key={item.id ?? index} type="button" className="tools-list-card tools-search-result" onClick={() => openSearchResult(item)}>
                  <span className="tools-list-icon">{searchType === "users" ? "◉" : "▤"}</span>
                  <span className="tools-search-result-copy"><strong>{searchType === "users" && item.username ? `@${item.username}` : itemTitle(item)}</strong>{(item.display_name || itemSubtitle(item)) && <small>{searchType === "users" ? item.display_name : itemSubtitle(item)}</small>}</span>
                  <span className="tools-notification-arrow" aria-hidden="true">→</span>
                </button>
              ))}</div>}
            </section>
          )}

          {tab === "moderation" && canModerate && (
            <section className="tools-section">
              <div className="tools-section-heading tools-section-heading-simple">
                <div><p className="tools-section-kicker">SAFETY CENTER</p><h3>Жалобы и модерация</h3><p>Обращения, требующие внимания модераторов.</p></div>
              </div>
              {reports.length === 0 ? (
                <div className="tools-empty"><span>◇</span><strong>Открытых жалоб нет</strong><p>Новые обращения будут отображаться здесь.</p></div>
              ) : (
                <div className="tools-list">{reports.map((item, index) => (
                  <article key={item.id ?? index} className="tools-list-card"><span className="tools-list-icon">◇</span><div><p>{item.title || item.message || `Жалоба №${item.id ?? index + 1}`}</p><small>{item.username || item.reason || item.status || ""}</small>{item.created_at && <time>{item.created_at}</time>}</div></article>
                ))}</div>
              )}
            </section>
          )}
        </div>
      </div>
    </section>
  );
}
