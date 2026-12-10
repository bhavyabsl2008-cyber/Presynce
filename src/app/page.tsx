"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/store";
import { useStoreHydrated } from "@/hooks/useStoreHydrated";

export default function Home() {
  const router = useRouter();
  const student = useStore((state) => state.student);
  const isHydrated = useStoreHydrated();

  useEffect(() => {
    if (!isHydrated) return;
    if (!student || !student.isOnboarded) {
      router.replace("/onboarding");
    } else {
      router.replace("/today");
    }
  }, [isHydrated, student, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper">
      <div className="w-4 h-4 rounded-full border-2 border-ink-v2 border-t-transparent animate-spin" />
    </div>
  );
}
