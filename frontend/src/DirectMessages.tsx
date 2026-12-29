import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

const DM_API = (
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

type Conversation = {
  id: number;
  friend_id: number;
  friend_username: string;
  last_message: string;
  last_message_id: number | null;
  last_message_at: string | null;
  last_read_message_id: number;
  is_blocked_by_me: boolean;
  is_blocked_by_them: boolean;
  can_send: boolean;
};

type DirectMessageItem = {
  id: number;
  conversation_id: number;
  sender_id: number;
  sender_username: string;
  content: string;
  created_at: string;
  edited_at: string | null;
  is_deleted: boolean;
};

type Friend = {
  id: number;
  username: string;
  display_name?: string | null;
  avatar_url?: string | null;
  status?: string | null;
};

type FriendRequest = Friend & { request_id: number };

type FriendsPayload = {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
};

type SidebarTab = "dialogs" | "requests";

type Props = { userId?: number };

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("comind_access_token");
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body !== undefined && options.body !== null) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${DM_API}${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const detail = data?.detail;
    const message = Array.isArray(detail)
      ? detail.map((item: { msg?: string }) => item.msg || "").filter(Boolean).join(", ")
      : typeof detail === "string" ? detail : `Ошибка ${response.status}`;
    throw new Error(message || "Не удалось выполнить запрос");
  }

  if (response.status === 204) return undefined as T;
  return data as T;
}

function dmRequest<T>(path: string, options: RequestInit = {}) {
  return apiRequest<T>(`/api/dm${path}`, options);
}

function personName(person: Pick<Friend, "display_name" | "username">) {
  return person.display_name?.trim() || person.username;
}

function initials(person: Pick<Friend, "display_name" | "username">) {
  return personName(person).slice(0, 1).toUpperCase() || "?";
}

function formatTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Avatar({ person, className = "" }: { person: Friend; className?: string }) {
  return (
    <span className={`dm-avatar ${className}`}>
      {person.avatar_url ? <img src={person.avatar_url} alt="" /> : initials(person)}
      {person.status === "online" && <i className="dm-online-dot" />}
    </span>
  );
}

export default function DirectMessages({ userId }: Props) {
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("dialogs");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [friendsData, setFriendsData] = useState<FriendsPayload>({ friends: [], incoming: [], outgoing: [] });
  const [active, setActive] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<DirectMessageItem[]>([]);
  const [draft, setDraft] = useState("");
  const [requestUsername, setRequestUsername] = useState("");
  const [conversationSearch, setConversationSearch] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");
  const [loading, setLoading] = useState(false);
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const aliasStorageKey = `viamucus_dm_aliases_${userId ?? "local"}`;
  const [localAliases, setLocalAliases] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(`viamucus_dm_aliases_${userId ?? "local"}`);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, string> : {};
    } catch { return {}; }
  });
  const [aliasDialogOpen, setAliasDialogOpen] = useState(false);
  const [aliasDraft, setAliasDraft] = useState("");

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<Record<number, number>>({});

  useEffect(() => {
    try { localStorage.setItem(aliasStorageKey, JSON.stringify(localAliases)); } catch { /* Local aliases are an optional convenience. */ }
  }, [aliasStorageKey, localAliases]);

  function displayPersonName(person: Pick<Friend, "id" | "display_name" | "username">) {
    return localAliases[String(person.id)]?.trim() || personName(person);
  }

  function saveLocalAlias() {
    if (!active) return;
    const key = String(active.friend_id);
    const value = aliasDraft.trim().slice(0, 40);
    setLocalAliases((current) => {
      const next = { ...current };
      if (value) next[key] = value; else delete next[key];
      return next;
    });
    setAliasDialogOpen(false);
  }

  const loadConversations = useCallback(async () => {
    try {
      const result = await dmRequest<Conversation[]>("/conversations");
      setConversations(result);
      setActive(current => {
        if (!current) return current;
        const updated = result.find(item => item.id === current.id);
        if (!updated) return null;
        const unchanged = current.id === updated.id &&
          current.last_message_id === updated.last_message_id &&
          current.last_read_message_id === updated.last_read_message_id &&
          current.last_message === updated.last_message &&
          current.last_message_at === updated.last_message_at &&
          current.is_blocked_by_me === updated.is_blocked_by_me &&
          current.is_blocked_by_them === updated.is_blocked_by_them &&
          current.can_send === updated.can_send;
        return unchanged ? current : updated;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить диалоги");
    }
  }, []);

  const loadFriends = useCallback(async () => {
    try {
      const result = await apiRequest<FriendsPayload>("/api/friends");
      setFriendsData({
        friends: Array.isArray(result.friends) ? result.friends : [],
        incoming: Array.isArray(result.incoming) ? result.incoming : [],
        outgoing: Array.isArray(result.outgoing) ? result.outgoing : [],
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить запросы в друзья");
    }
  }, []);

  const loadMessages = useCallback(async (conversation: Conversation) => {
    try {
      const after = messagesRef.current[conversation.id] || 0;
      const result = await dmRequest<DirectMessageItem[]>(
        `/${conversation.id}/updates?after_id=${after}`
      );

      if (result.length) {
        setMessages(current => {
          const merged = [...current, ...result];
          const unique = Array.from(new Map(merged.map(item => [item.id, item])).values());
          return unique.sort((a, b) => a.id - b.id);
        });
        messagesRef.current[conversation.id] = Math.max(after, ...result.map(item => item.id));
        const last = Math.max(...result.map(item => item.id));
        void dmRequest(`/${conversation.id}/read?message_id=${last}`, { method: "POST" });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка загрузки сообщений");
    }
  }, []);

  const openConversation = async (conversation: Conversation) => {
    setActive(conversation);
    setMessages([]);
    setEditingId(null);
    setDraft("");
    messagesRef.current[conversation.id] = 0;
    setError("");
    setNotice("");
    setLoading(true);

    try {
      const result = await dmRequest<DirectMessageItem[]>(`/${conversation.id}/messages`);
      setMessages(result);
      const lastId = result.length ? result[result.length - 1].id : 0;
      messagesRef.current[conversation.id] = lastId;
      if (lastId) {
        await dmRequest(`/${conversation.id}/read?message_id=${lastId}`, { method: "POST" });
        void loadConversations();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка загрузки переписки");
    } finally {
      setLoading(false);
    }
  };

  const startConversation = async (friendId: number) => {
    setError("");
    setNotice("");
    try {
      const result = await dmRequest<{ id: number; friend_id: number }>("/conversations", {
        method: "POST",
        body: JSON.stringify({ friend_id: friendId }),
      });
      const list = await dmRequest<Conversation[]>("/conversations");
      setConversations(list);
      const found = list.find(item => item.id === result.id);
      setSidebarTab("dialogs");
      setConversationSearch("");
      if (found) await openConversation(found);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось открыть диалог");
    }
  };

  const sendFriendRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const username = requestUsername.trim().replace(/^@/, "");
    if (!/^[a-zA-Z0-9_]{3,32}$/.test(username)) {
      setError("Укажи имя пользователя: 3–32 символа, латинские буквы, цифры или _.");
      return;
    }

    setSubmittingRequest(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<{ status: string; username: string }>("/api/friends/requests", {
        method: "POST",
        body: JSON.stringify({ username }),
      });
      const messagesByStatus: Record<string, string> = {
        pending: `Запрос пользователю @${result.username} отправлен.`,
        already_pending: `Запрос пользователю @${result.username} уже ожидает ответа.`,
        already_friends: `Вы уже друзья с @${result.username}.`,
        accepted: `Встречный запрос @${result.username} принят. Теперь вы друзья.`,
      };
      setNotice(messagesByStatus[result.status] || "Запрос обработан.");
      setRequestUsername("");
      await loadFriends();
      if (result.status === "accepted" || result.status === "already_friends") {
        setSidebarTab("dialogs");
        setConversationSearch(result.username);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отправить запрос");
    } finally {
      setSubmittingRequest(false);
    }
  };

  const respondToRequest = async (request: FriendRequest, action: "accept" | "reject") => {
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/friends/requests/${request.request_id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      setNotice(action === "accept"
        ? `Вы и @${request.username} теперь друзья.`
        : `Запрос от @${request.username} отклонён.`);
      await loadFriends();
      if (action === "accept") {
        setSidebarTab("dialogs");
        setConversationSearch(request.username);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось обработать запрос");
    }
  };

  const cancelFriendRequest = async (request: FriendRequest) => {
    setError("");
    try {
      await apiRequest(`/api/friends/requests/${request.request_id}`, { method: "DELETE" });
      setNotice(`Запрос пользователю @${request.username} отменён.`);
      await loadFriends();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отменить запрос");
    }
  };

  const sendMessage = async () => {
    if (!active || !draft.trim() || !active.can_send) return;
    const content = draft.trim();
    setDraft("");
    setError("");
    try {
      const result = await dmRequest<DirectMessageItem>(`/${active.id}/messages`, {
        method: "POST",
        body: JSON.stringify({ content }),
      });
      setMessages(current => [...current, result]);
      messagesRef.current[active.id] = result.id;
      await loadConversations();
    } catch (e) {
      setDraft(content);
      setError(e instanceof Error ? e.message : "Не удалось отправить сообщение");
    }
  };

  const saveEdit = async (messageId: number) => {
    if (!active || !editingText.trim()) return;
    try {
      const updated = await dmRequest<DirectMessageItem>(`/${active.id}/messages/${messageId}`, {
        method: "PATCH",
        body: JSON.stringify({ content: editingText.trim() }),
      });
      setMessages(current => current.map(item => item.id === messageId ? updated : item));
      setEditingId(null);
      setEditingText("");
      setError("");
      await loadConversations();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось изменить сообщение");
    }
  };

  const deleteMessage = async (messageId: number) => {
    if (!active || !window.confirm("Удалить это сообщение для обоих участников?")) return;
    try {
      const updated = await dmRequest<DirectMessageItem>(`/${active.id}/messages/${messageId}`, {
        method: "DELETE",
      });
      setMessages(current => current.map(item => item.id === messageId ? updated : item));
      setError("");
      await loadConversations();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось удалить сообщение");
    }
  };

  const clearHistory = async () => {
    if (!active) return;
    const conversationId = active.id;
    setError("");
    setNotice("");
    try {
      const result = await dmRequest<{ cleared_before_message_id: number }>(`/${conversationId}/clear`, { method: "POST" });
      const clearedBefore = Number(result.cleared_before_message_id) || 0;
      messagesRef.current[conversationId] = clearedBefore;
      setMessages([]);
      setEditingId(null);
      setEditingText("");
      setClearConfirmOpen(false);

      // Verify the participant-specific clear boundary on the server.
      const visibleMessages = await dmRequest<DirectMessageItem[]>(`/${conversationId}/messages`);
      setMessages(visibleMessages);
      messagesRef.current[conversationId] = visibleMessages.length
        ? visibleMessages[visibleMessages.length - 1].id
        : clearedBefore;
      setNotice("История переписки очищена в вашем аккаунте. У собеседника сообщения сохранены.");
      await loadConversations();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось очистить историю переписки");
    }
  };

  const deleteConversation = async () => {
    if (!active || !window.confirm("Удалить диалог из твоего списка? История собеседника сохранится.")) return;
    try {
      await dmRequest(`/conversations/${active.id}`, { method: "DELETE" });
      setActive(null);
      setMessages([]);
      setEditingId(null);
      await loadConversations();
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось удалить диалог");
    }
  };

  const toggleBlock = async () => {
    if (!active) return;
    const currentlyBlocked = active.is_blocked_by_me;
    const question = currentlyBlocked
      ? "Разблокировать этого пользователя?"
      : "Заблокировать пользователя? Он не сможет отправлять тебе сообщения.";
    if (!window.confirm(question)) return;

    try {
      await dmRequest(`/${active.id}/block`, { method: currentlyBlocked ? "DELETE" : "POST" });
      setActive(current => current ? {
        ...current,
        is_blocked_by_me: !currentlyBlocked,
        can_send: currentlyBlocked ? !current.is_blocked_by_them : false,
      } : current);
      await loadConversations();
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось изменить блокировку");
    }
  };

  useEffect(() => {
    void loadConversations();
    void loadFriends();
    const timer = window.setInterval(() => {
      void loadConversations();
      void loadFriends();
      if (active) void loadMessages(active);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [active, loadConversations, loadFriends, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const filteredConversations = useMemo(() => {
    const query = conversationSearch.trim().toLocaleLowerCase();
    if (!query) return conversations;
    const friendsById = new Map(friendsData.friends.map((friend) => [friend.id, friend]));
    return conversations.filter((item) => {
      const friend = friendsById.get(item.friend_id);
      const alias = localAliases[String(item.friend_id)] || "";
      return item.friend_username.toLocaleLowerCase().includes(query) ||
        Boolean(friend?.display_name?.toLocaleLowerCase().includes(query)) ||
        alias.toLocaleLowerCase().includes(query);
    });
  }, [conversations, friendsData.friends, conversationSearch, localAliases]);

  const filteredFriends = useMemo(() => {
    const query = conversationSearch.trim().toLocaleLowerCase();
    if (!query) return [];
    const existingFriendIds = new Set(conversations.map((item) => item.friend_id));
    return friendsData.friends.filter((friend) =>
      !existingFriendIds.has(friend.id) && (
        friend.username.toLocaleLowerCase().includes(query) ||
        (friend.display_name || "").toLocaleLowerCase().includes(query) ||
        (localAliases[String(friend.id)] || "").toLocaleLowerCase().includes(query)
      )
    );
  }, [friendsData.friends, conversations, conversationSearch, localAliases]);

  const canSend = Boolean(active?.can_send);
  const unreadCount = conversations.filter(item =>
    item.last_message_id !== null && item.last_message_id > item.last_read_message_id
  ).length;

  return (
    <section className={`dm-center${active ? " has-active" : ""}`} aria-label="Личные сообщения">
      <aside className="dm-sidebar">
        <div className="dm-sidebar-head">
          <div>
            <span className="dm-sidebar-eyebrow">YOUR SPACE</span>
            <h2>Общение</h2>
          </div>
          <span className="dm-sidebar-indicator" title="Синхронизация активна"><i /></span>
        </div>

        <nav className="dm-tabs" aria-label="Разделы чатов">
          <button type="button" className={sidebarTab === "dialogs" ? "active" : ""} onClick={() => { setSidebarTab("dialogs"); setActive(null); }}>
            <span>Диалоги</span>
            {unreadCount > 0 && <b>{unreadCount}</b>}
          </button>
          <button type="button" className={sidebarTab === "requests" ? "active" : ""} onClick={() => { setSidebarTab("requests"); setActive(null); }}>
            <span>Запросы</span>
            {friendsData.incoming.length > 0 && <b>{friendsData.incoming.length}</b>}
          </button>
        </nav>

        {sidebarTab === "dialogs" && (
          <div className="dm-sidebar-content">
            <label className="dm-search">
              <span>⌕</span>
              <input value={conversationSearch} onChange={event => setConversationSearch(event.target.value)} placeholder="Найти человека" />
            </label>
            {conversationSearch.trim() && filteredFriends.length > 0 && (
              <div className="dm-search-friends">
                <div className="dm-section-caption">НАЙДЕННЫЕ ЛЮДИ</div>
                {filteredFriends.map((friend) => (
                  <button type="button" key={friend.id} className="dm-search-person" onClick={() => void startConversation(friend.id)}>
                    <Avatar person={friend} />
                    <span className="dm-search-person-copy"><strong>{displayPersonName(friend)}</strong><small>@{friend.username}</small></span>
                    <span className="dm-search-person-action">Написать</span>
                  </button>
                ))}
              </div>
            )}
            <div className="dm-section-caption">ПЕРЕПИСКИ</div>
            {filteredConversations.length ? filteredConversations.map(item => {
              const hasUnread = item.last_message_id !== null && item.last_message_id > item.last_read_message_id;
              const friendData = friendsData.friends.find((friend) => friend.id === item.friend_id);
              const person: Friend = { ...(friendData || {}), id: item.friend_id, username: item.friend_username };
              return (
                <button type="button" key={item.id} className={`dm-conversation${active?.id === item.id ? " active" : ""}`} onClick={() => void openConversation(item)}>
                  <Avatar person={person} />
                  <span className="dm-conversation-info">
                    <span className="dm-conversation-top"><strong>{displayPersonName(person)}</strong><time>{formatTime(item.last_message_at)}</time></span>
                    <span className="dm-conversation-bottom">
                      <small>{item.is_blocked_by_me ? "Заблокирован тобой" : item.is_blocked_by_them ? "Заблокировал тебя" : item.last_message || "Начните переписку"}</small>
                      {hasUnread && <i className="dm-unread-dot" />}
                    </span>
                  </span>
                </button>
              );
}) : filteredFriends.length ? null : (
              <div className="dm-empty-card">
                <span>✦</span>
                <strong>{conversationSearch ? "Пользователь не найден" : "Пока нет диалогов"}</strong>
                <p>{conversationSearch ? "Поиск выполняется по имени пользователя, отображаемому имени или вашему локальному прозвищу." : "Найдите друга по имени или откройте запросы на связь."}</p>
                {!conversationSearch && <button type="button" onClick={() => setSidebarTab("requests")}>Открыть запросы</button>}
              </div>
            )}
          </div>
        )}

        {sidebarTab === "requests" && (
          <div className="dm-sidebar-content dm-requests-content">
            <div className="dm-request-intro">
              <span className="dm-section-caption">НОВЫЕ ЗНАКОМСТВА</span>
              <p>Отправляй запросы по имени пользователя и принимай входящие приглашения.</p>
            </div>
            <form className="dm-request-form" onSubmit={sendFriendRequest}>
              <label htmlFor="dm-friend-username">Имя пользователя</label>
              <div>
                <span>@</span>
                <input id="dm-friend-username" value={requestUsername} onChange={event => setRequestUsername(event.target.value)} placeholder="username" maxLength={32} autoComplete="off" />
                <button type="submit" disabled={submittingRequest || !requestUsername.trim()}>{submittingRequest ? "..." : "Отправить"}</button>
              </div>
            </form>

            <div className="dm-section-caption dm-section-spaced">ВХОДЯЩИЕ · {friendsData.incoming.length}</div>
            {friendsData.incoming.length ? friendsData.incoming.map(request => (
              <article className="dm-request-card" key={request.request_id}>
                <Avatar person={request} />
                <div className="dm-request-person"><strong>{displayPersonName(request)}</strong><small>@{request.username}</small></div>
                <div className="dm-request-actions">
                  <button type="button" className="dm-accept" title="Принять запрос" onClick={() => void respondToRequest(request, "accept")}>✓</button>
                  <button type="button" className="dm-reject" title="Отклонить запрос" onClick={() => void respondToRequest(request, "reject")}>×</button>
                </div>
              </article>
            )) : <p className="dm-muted-empty">Новых запросов пока нет.</p>}

            <div className="dm-section-caption dm-section-spaced">ОТПРАВЛЕННЫЕ · {friendsData.outgoing.length}</div>
            {friendsData.outgoing.length ? friendsData.outgoing.map(request => (
              <article className="dm-request-card dm-outgoing" key={request.request_id}>
                <Avatar person={request} />
                <div className="dm-request-person"><strong>{displayPersonName(request)}</strong><small>@{request.username} · ожидает ответа</small></div>
                <button type="button" className="dm-cancel-request" onClick={() => void cancelFriendRequest(request)}>Отменить</button>
              </article>
            )) : <p className="dm-muted-empty">Отправленных запросов нет.</p>}
          </div>
        )}

      </aside>

      <section className="dm-chat-pane">
        {active ? (
          <>
            <header className="dm-chat-heading">
              <button type="button" className="dm-mobile-back" onClick={() => setActive(null)} aria-label="Назад к списку">←</button>
              <span className="dm-chat-avatar">{active.friend_username.slice(0, 1).toUpperCase()}</span>
              <div className="dm-chat-title"><strong>{displayPersonName({ id: active.friend_id, username: active.friend_username })}</strong><small>@{active.friend_username} · {active.can_send ? "Личная переписка" : "Отправка сообщений ограничена"}</small></div>
              <div className="dm-dialog-actions">
                <button type="button" title="Задать имя, видимое только вам" onClick={() => { setAliasDraft(localAliases[String(active.friend_id)] || ""); setAliasDialogOpen(true); }}>Прозвище</button>
                <button type="button" title="Скрыть историю только в вашем аккаунте" onClick={() => setClearConfirmOpen(true)}>Очистить</button>
                <button type="button" title="Удалить диалог из своего списка" onClick={() => void deleteConversation()}>Удалить</button>
                <button type="button" className={active.is_blocked_by_me ? "dm-unblock" : "dm-block"} onClick={() => void toggleBlock()}>{active.is_blocked_by_me ? "Разблокировать" : "Заблокировать"}</button>
              </div>
            </header>

            {active.is_blocked_by_them && <div className="dm-warning">Этот пользователь заблокировал тебя. Отправка недоступна.</div>}
            {active.is_blocked_by_me && <div className="dm-warning">Пользователь заблокирован тобой. Разблокируй его для отправки.</div>}
            {!canSend && !active.is_blocked_by_me && !active.is_blocked_by_them && <div className="dm-warning">Отправка недоступна: для личных сообщений необходимо быть друзьями.</div>}

            <div className="dm-messages">
              {loading && <p className="dm-empty">Загрузка переписки...</p>}
              {!loading && messages.length === 0 && <div className="dm-empty-thread"><span>✧</span><strong>Начни разговор</strong><p>Напиши первое сообщение — оно появится здесь.</p></div>}
              {messages.map(message => {
                const mine = message.sender_id === userId;
                return (
                  <article key={message.id} className={`dm-message${mine ? " mine" : ""}${message.is_deleted ? " deleted" : ""}`}>
                    {!mine && <div className="dm-message-author">{message.sender_username}</div>}
                    {editingId === message.id ? (
                      <div className="dm-edit-area">
                        <textarea value={editingText} onChange={event => setEditingText(event.target.value)} maxLength={10000} autoFocus />
                        <div className="dm-message-actions">
                          <button type="button" onClick={() => void saveEdit(message.id)}>Сохранить</button>
                          <button type="button" onClick={() => { setEditingId(null); setEditingText(""); }}>Отмена</button>
                        </div>
                      </div>
                    ) : <div className="dm-message-content">{message.content}</div>}
                    <div className="dm-message-meta">
                      {message.edited_at && !message.is_deleted && <span>изменено</span>}
                      <time>{formatTime(message.created_at)}</time>
                    </div>
                    {mine && !message.is_deleted && editingId !== message.id && (
                      <div className="dm-message-actions">
                        <button type="button" onClick={() => { setEditingId(message.id); setEditingText(message.content); }}>Изменить</button>
                        <button type="button" className="dm-danger-text" onClick={() => void deleteMessage(message.id)}>Удалить</button>
                      </div>
                    )}
                  </article>
                );
              })}
              <div ref={bottomRef} />
            </div>

            <form className="dm-composer" onSubmit={event => { event.preventDefault(); void sendMessage(); }}>
              <input value={draft} onChange={event => setDraft(event.target.value)} placeholder={canSend ? "Напишите сообщение..." : "Отправка сообщений недоступна"} maxLength={10000} disabled={!canSend} />
              <button type="submit" disabled={!draft.trim() || !canSend} aria-label="Отправить сообщение">↗</button>
            </form>
          </>
        ) : (
          <div className="dm-welcome">
            <div className="dm-welcome-orbit"><span>✉</span><i /><b /></div>
            <span className="dm-welcome-eyebrow">STAY CONNECTED</span>
            <h2>{sidebarTab === "requests" ? "Запросы на связь" : "Личные диалоги"}</h2>
            <p>{sidebarTab === "requests" ? "Отправляйте и принимайте запросы на связь." : "Выберите переписку или найдите друга по имени."}</p>
          </div>
        )}
      </section>

      {aliasDialogOpen && active && (
        <div className="dm-confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAliasDialogOpen(false); }}>
          <section className="dm-confirm-dialog dm-alias-dialog" role="dialog" aria-modal="true" aria-labelledby="dm-alias-title">
            <h3 id="dm-alias-title">Личное прозвище</h3>
            <p>Это имя видно только в вашем интерфейсе и не меняет имя пользователя для остальных участников.</p>
            <label className="dm-alias-field">
              <span>Отображаемое имя</span>
              <input value={aliasDraft} onChange={(event) => setAliasDraft(event.target.value)} maxLength={40} placeholder={active.friend_username} autoFocus />
            </label>
            <div className="dm-confirm-actions">
              <button type="button" onClick={() => setAliasDialogOpen(false)}>Отмена</button>
              <button type="button" className="dm-confirm-danger" onClick={saveLocalAlias}>Сохранить</button>
            </div>
          </section>
        </div>
      )}

      {clearConfirmOpen && active && (
        <div className="dm-confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setClearConfirmOpen(false); }}>
          <section className="dm-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="dm-clear-title">
            <h3 id="dm-clear-title">Очистить историю переписки?</h3>
            <p>Сообщения будут скрыты только в вашем аккаунте. У собеседника история останется доступной.</p>
            <div className="dm-confirm-actions">
              <button type="button" onClick={() => setClearConfirmOpen(false)}>Отмена</button>
              <button type="button" className="dm-confirm-danger" onClick={() => void clearHistory()}>Очистить историю</button>
            </div>
          </section>
        </div>
      )}

      {(error || notice) && (
        <div className={`dm-feedback${error ? " is-error" : " is-success"}`} role="status">
          <span>{error || notice}</span>
          <button type="button" onClick={() => { setError(""); setNotice(""); }} aria-label="Закрыть уведомление">×</button>
        </div>
      )}
    </section>
  );
}
