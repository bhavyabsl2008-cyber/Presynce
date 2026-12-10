import { useSyncExternalStore } from "react";
import { useStore } from "@/store";

function subscribe(onChange: () => void) {
  const offStart = useStore.persist.onHydrate(onChange);
  const offFinish = useStore.persist.onFinishHydration(onChange);
  return () => { offStart(); offFinish(); };
}

export function useStoreHydrated() {
  return useSyncExternalStore(subscribe, () => useStore.persist.hasHydrated(), () => false);
}
