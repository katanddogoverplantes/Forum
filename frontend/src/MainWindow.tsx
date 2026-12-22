import { useState } from "react";
import FeaturePanel from "./FeaturePanel";
import DirectMessages from "./DirectMessages";

export default function MainWindow({
  username,
  userId,
  onLogout,
}: {
  username: string;
  userId?: number;
  userIsAdmin?: boolean;
  onLogout: () => void;
}) {
  const [showFeatures, setShowFeatures] = useState(false);

  return (
    <main className="min-h-screen w-full bg-[#080d1c] text-white">
      <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <div>
          <h1 className="text-xl font-bold">VIAMUCUS</h1>
          <p className="text-sm text-gray-400">{username}</p>
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => setShowFeatures(!showFeatures)}
            className="rounded-lg bg-purple-600 px-4 py-2 hover:bg-purple-500"
          >
            Функции
          </button>

          <button
            onClick={onLogout}
            className="rounded-lg border border-white/20 px-4 py-2 hover:bg-white/10"
          >
            Выйти
          </button>
        </div>
      </header>

      {showFeatures && (
        <FeaturePanel
          username={username}
          communityId={null}
          channelId={null}
          onClose={() => setShowFeatures(false)}
          onRefresh={() => {}}
          onCommunityDeleted={() => {}}
        />
      )}

      <section className="p-4">
        <DirectMessages userId={userId} />
      </section>
    </main>
  );
}


