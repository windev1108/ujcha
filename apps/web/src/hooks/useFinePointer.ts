import { useSyncExternalStore } from "react";

const FINE_POINTER = "(hover: hover) and (pointer: fine)";

export function useFinePointer() {
    return useSyncExternalStore(
        (cb) => {
            const m = window.matchMedia(FINE_POINTER);
            m.addEventListener("change", cb);
            return () => m.removeEventListener("change", cb);
        },
        () => window.matchMedia(FINE_POINTER).matches,
        () => false,
    );
}