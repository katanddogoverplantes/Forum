import { useEffect, useState, type FormEvent } from "react";

type Tab = "profile" | "notifications" | "search" | "moderation";

type Item = {
  id?: number;
  title?: string;
  message?: string;
  username?: string;
  status?: string;
  created_at?: string;
  [key: string]: any;
};

const API = "http://127.0.0.1:8000";

async function request<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("access_token");

  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `HTTP ${response.status}`);
  }

  if (response.status === 204) return undefined as T;
  return response.json();
}

function asArray(value: any): Item[] {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.results)) return value.results;
  if (Array.isArray(value?.notifications)) return value.notifications;
  if (Array.isArray(value?.reports)) return value.reports;
  return [];
}

export default function FeaturePanel({
  username,
  onClose,
}: {
  username: string;
  communityId: number | null;
  channelId: number | null;
  onClose: () => void;
  onRefresh: () => void;
  onCommunityDeleted: () => void;
}) {
  const [tab, setTab] = useState<Tab>("profile");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [profile, setProfile] = useState({
    display_name: "",
    bio: "",
    avatar_url: "",
    status: "online",
  });

  const [notifications, setNotifications] = useState<Item[]>([]);
  const [reports, setReports] = useState<Item[]>([]);
  const [results, setResults] = useState<any[]>([]);
  const [query, setQuery] = useState("");

  async function loadProfile() {
    const data = await request<any>("/api/profile/me");
    setProfile({
      display_name: data?.display_name ?? "",
      bio: data?.bio ?? "",
      avatar_url: data?.avatar_url ?? "",
      status: data?.status ?? "online",
    });
  }

  async function loadNotifications() {
    const data = await request<any>("/api/notifications");
    setNotifications(asArray(data));
  }

  async function loadReports() {
    const data = await request<any>("/api/moderation/reports");
    setReports(asArray(data));
  }

  async function loadTab(selected: Tab) {
    setBusy(true);
    setError("");
    setMessage("");

    try {
      if (selected === "profile") await loadProfile();
      if (selected === "notifications") await loadNotifications();
      if (selected === "moderation") await loadReports();
    } catch (e: any) {
      setError(e.message || "Не удалось загрузить данные");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void loadTab("profile");
  }, []);

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      await request("/api/profile/me", {
        method: "PATCH",
        body: JSON.stringify(profile),
      });
      setMessage("Профиль сохранён");
    } catch (e: any) {
      setError(e.message || "Не удалось сохранить профиль");
    } finally {
      setBusy(false);
    }
  }

  async function searchAll(event: FormEvent) {
    event.preventDefault();
    if (!query.trim()) return;

    setBusy(true);
    setError("");
    setResults([]);

    try {
      const data = await request<any>(
        `/api/search?q=${encodeURIComponent(query.trim())}`
      );

      if (Array.isArray(data)) {
        setResults(data);
      } else {
        setResults([
          ...asArray(data?.users),
          ...asArray(data?.results),
          ...asArray(data?.items),
        ]);
      }
    } catch (e: any) {
      setError(e.message || "Поиск не выполнен");
    } finally {
      setBusy(false);
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "profile", label: "Профиль" },
    { id: "notifications", label: "Уведомления" },
    { id: "search", label: "Поиск" },
    { id: "moderation", label: "Модерация" },
  ];

  return (
    <section className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#10172a] text-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 p-5">
          <div>
            <h2 className="text-xl font-bold">Функции VIAMUCUS</h2>
            <p className="text-sm text-gray-400">{username}</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg px-3 py-2 text-gray-300 hover:bg-white/10"
          >
            Закрыть
          </button>
        </header>

        <nav className="flex flex-wrap gap-2 border-b border-white/10 p-3">
          {tabs.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setTab(item.id);
                void loadTab(item.id);
              }}
              className={`rounded-lg px-4 py-2 text-sm ${
                tab === item.id
                  ? "bg-purple-600 text-white"
                  : "bg-white/5 text-gray-300 hover:bg-white/10"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {busy && <p className="mb-4 text-sm text-gray-400">Загрузка...</p>}
          {error && (
            <p className="mb-4 rounded-lg bg-red-950/50 p-3 text-sm text-red-300">
              {error}
            </p>
          )}
          {message && (
            <p className="mb-4 rounded-lg bg-green-950/50 p-3 text-sm text-green-300">
              {message}
            </p>
          )}

          {tab === "profile" && (
            <form onSubmit={saveProfile} className="space-y-4">
              <h3 className="text-lg font-semibold">Настройки профиля</h3>

              <label className="block text-sm text-gray-300">
                Отображаемое имя
                <input
                  value={profile.display_name}
                  onChange={(e) =>
                    setProfile({ ...profile, display_name: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#080d1c] p-3 text-white"
                />
              </label>

              <label className="block text-sm text-gray-300">
                О себе
                <textarea
                  value={profile.bio}
                  onChange={(e) =>
                    setProfile({ ...profile, bio: e.target.value })
                  }
                  rows={4}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#080d1c] p-3 text-white"
                />
              </label>

              <label className="block text-sm text-gray-300">
                Ссылка на аватар
                <input
                  value={profile.avatar_url}
                  onChange={(e) =>
                    setProfile({ ...profile, avatar_url: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#080d1c] p-3 text-white"
                />
              </label>

              <label className="block text-sm text-gray-300">
                Статус
                <select
                  value={profile.status}
                  onChange={(e) =>
                    setProfile({ ...profile, status: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-white/10 bg-[#080d1c] p-3 text-white"
                >
                  <option value="online">В сети</option>
                  <option value="away">Отошёл</option>
                  <option value="busy">Занят</option>
                  <option value="offline">Не в сети</option>
                </select>
              </label>

              <button
                disabled={busy}
                className="rounded-lg bg-purple-600 px-5 py-3 font-medium hover:bg-purple-500 disabled:opacity-50"
              >
                Сохранить профиль
              </button>
            </form>
          )}

          {tab === "notifications" && (
            <div className="space-y-3">
              <h3 className="text-lg font-semibold">Уведомления</h3>
              {notifications.length === 0 && (
                <p className="text-gray-400">Уведомлений нет.</p>
              )}
              {notifications.map((item, index) => (
                <article
                  key={item.id ?? index}
                  className="rounded-lg border border-white/10 bg-white/5 p-4"
                >
                  <p>{item.title ?? item.message ?? JSON.stringify(item)}</p>
                  {item.created_at && (
                    <p className="mt-2 text-xs text-gray-500">
                      {item.created_at}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}

          {tab === "search" && (
            <div className="space-y-4">
              <h3 className="text-lg font-semibold">Поиск</h3>
              <form onSubmit={searchAll} className="flex gap-2">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Введите запрос..."
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#080d1c] p-3 text-white"
                />
                <button
                  disabled={busy}
                  className="rounded-lg bg-purple-600 px-5 py-3 disabled:opacity-50"
                >
                  Найти
                </button>
              </form>
              {results.map((item, index) => (
                <article
                  key={item.id ?? index}
                  className="rounded-lg border border-white/10 bg-white/5 p-4"
                >
                  {item.username ?? item.title ?? item.display_name ?? JSON.stringify(item)}
                </article>
              ))}
            </div>
          )}

          {tab === "moderation" && (
            <div className="space-y-3">
              <h3 className="text-lg font-semibold">Жалобы и модерация</h3>
              {reports.length === 0 && (
                <p className="text-gray-400">Открытых жалоб нет.</p>
              )}
              {reports.map((item, index) => (
                <article
                  key={item.id ?? index}
                  className="rounded-lg border border-white/10 bg-white/5 p-4"
                >
                  <p className="font-medium">
                    {item.title ?? item.message ?? `Жалоба №${item.id ?? index + 1}`}
                  </p>
                  <p className="mt-1 text-sm text-gray-400">
                    {item.username ?? item.reason ?? item.status ?? ""}
                  </p>
                  <p className="mt-2 text-xs text-gray-500">
                    {item.created_at ?? ""}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
