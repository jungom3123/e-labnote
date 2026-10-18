import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { LoginPage } from "./features/auth/LoginPage";
import { loadMe, logout, Me } from "./features/auth/session";

function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    loadMe().then(setMe, () => setMe(null));
  }, []);

  if (me === undefined) return null;
  if (me === null) return <LoginPage onLogin={setMe} />;
  return (
    <header style={{ display: "flex", gap: 12, alignItems: "center", padding: 12 }}>
      <span>{me.display_name}님</span>
      <button onClick={() => logout().finally(() => setMe(null))}>로그아웃</button>
    </header>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
