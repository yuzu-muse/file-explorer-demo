import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./index.css";
import { App } from "./App.tsx";

// Demo entry, adapted from the Space main.tsx: the Space mounts on
// [data-generated-space-root] with the SDK QueryClient and the
// hatch-space-root wrapper; the demo mounts on #root with its own
// QueryClient and a plain dark wrapper. JetBrains Mono loads from the
// @font-face rule in index.css (the Space theme.css, verbatim) using the
// copied woff2 asset, so this file carries no second font import.
const queryClient = new QueryClient();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <div className="dark">
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
