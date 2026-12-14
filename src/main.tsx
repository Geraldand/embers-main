import "./index.css";

import { Component, lazy, ReactNode, Suspense, useEffect, useMemo } from "react";
import { BrowserRouter, Route, Routes, useSearchParams } from "react-router";
import { createRoot, Root } from "react-dom/client";
import { BaseOBRProvider } from "./react-obr/providers/BaseOBRProvider.tsx";
import { setupAudioUnlock } from "./utils.ts";

const Main = lazy(() => import("./views/Main.tsx"));
const SpellSelectionPopover = lazy(() => import("./views/SpellSelectionPopover.tsx"));
const NewSpellModal = lazy(() => import("./views/NewSpellModal.tsx"));
const LegacyReaderModal = lazy(() => import("./views/LegacyReaderModal.tsx"));
const ShopModal = lazy(() => import("./views/ShopModal.tsx"));
const LootModal = lazy(() => import("./views/LootModal.tsx"));
const ImageViewerModal = lazy(() => import("./views/ImageViewerModal.tsx"));
const Docs = lazy(() => import("./views/Docs.tsx"));
const Listings = lazy(() => import("./views/Listings.tsx"));
const Tutorials = lazy(() => import("./views/Tutorials.tsx"));

function LoadingShell() {
    return (
        <div className="h-screen w-full bg-panel-base flex items-center justify-center">
            <div className="w-5 h-5 rounded-full border-2 border-panel-active border-t-transparent animate-spin" />
        </div>
    );
}

class AppErrorBoundary extends Component<
    { children: ReactNode },
    { error: Error | null }
> {
    constructor(props: { children: ReactNode }) {
        super(props);
        this.state = { error: null };
    }

    static getDerivedStateFromError(error: Error) {
        return { error };
    }

    componentDidCatch(error: Error) {
        console.error("[Embers] UI render error:", error);
    }

    render() {
        if (this.state.error) {
            return (
                <div className="h-screen w-full bg-panel-base text-white p-4 flex flex-col items-center justify-center gap-3 text-center">
                    <div className="text-sm font-bold text-rose-300">介面載入發生錯誤</div>
                    <div className="text-xs text-gray-300 break-all max-w-full bg-black/30 rounded-lg p-2.5 font-mono">
                        {this.state.error.message || String(this.state.error)}
                    </div>
                    <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="px-4 py-1.5 rounded-lg bg-panel-active text-xs font-bold text-white"
                    >
                        重新載入
                    </button>
                </div>
            );
        }
        return this.props.children;
    }
}

let root: Root | null = null;

function ExtensionMultiplexer() {
    const [searchParams] = useSearchParams();
    const viewParam = searchParams.get("view");
    const hasObrRef = Boolean(searchParams.get("obrref"));

    useEffect(() => {
        setupAudioUnlock();
    }, []);

    const content = useMemo(() => {
        if (viewParam === "legacy-reader") {
            return (
                <Suspense fallback={<LoadingShell />}>
                    <LegacyReaderModal />
                </Suspense>
            );
        }
        if (viewParam === "shop-modal") {
            return (
                <Suspense fallback={<LoadingShell />}>
                    <ShopModal />
                </Suspense>
            );
        }
        if (viewParam === "loot-modal") {
            return (
                <Suspense fallback={<LoadingShell />}>
                    <LootModal />
                </Suspense>
            );
        }
        if (viewParam === "image-viewer") {
            return (
                <Suspense fallback={<LoadingShell />}>
                    <ImageViewerModal />
                </Suspense>
            );
        }

        if (hasObrRef) {
            return (
                <BaseOBRProvider>
                    <div className="h-screen w-full bg-panel-base text-white">
                        <Suspense fallback={<LoadingShell />}>
                            <Routes>
                                <Route index element={<Main />} />
                                <Route
                                    path="spell-selection-popover"
                                    element={<SpellSelectionPopover />}
                                />
                                <Route
                                    path="new-spell-modal/:spellID?"
                                    element={<NewSpellModal />}
                                />
                            </Routes>
                        </Suspense>
                    </div>
                </BaseOBRProvider>
            );
        }

        return (
            <Suspense fallback={<LoadingShell />}>
                <Routes>
                    <Route index element={<Docs />} />
                    <Route path="tutorials" element={<Tutorials />} />
                    <Route path="listings" element={<Listings />} />
                    <Route path="legacy-reader" element={<LegacyReaderModal />} />
                </Routes>
            </Suspense>
        );
    }, [viewParam, hasObrRef]);

    return <AppErrorBoundary>{content}</AppErrorBoundary>;
}

const params = new URLSearchParams(window.location.search);
const rootElement = document.getElementById("root") as HTMLElement;

if (!root) {
    root = createRoot(rootElement);
}

const initialView = params.get("view");
if (initialView === "legacy-reader") {
    setupAudioUnlock();
    root.render(
        <AppErrorBoundary>
            <Suspense fallback={<LoadingShell />}>
                <LegacyReaderModal />
            </Suspense>
        </AppErrorBoundary>
    );
} else if (initialView === "shop-modal") {
    setupAudioUnlock();
    root.render(
        <AppErrorBoundary>
            <Suspense fallback={<LoadingShell />}>
                <ShopModal />
            </Suspense>
        </AppErrorBoundary>
    );
} else if (initialView === "loot-modal") {
    setupAudioUnlock();
    root.render(
        <AppErrorBoundary>
            <Suspense fallback={<LoadingShell />}>
                <LootModal />
            </Suspense>
        </AppErrorBoundary>
    );
} else if (initialView === "image-viewer") {
    root.render(
        <AppErrorBoundary>
            <Suspense fallback={<LoadingShell />}>
                <ImageViewerModal />
            </Suspense>
        </AppErrorBoundary>
    );
} else {
    root.render(
        <BrowserRouter>
            <ExtensionMultiplexer />
        </BrowserRouter>
    );
}
