"use client";

import { useEffect, useRef, useState } from "react";

export async function writeBookingDraft(body: object, keepalive = false) {
  const response = await fetch("/api/booking/draft", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive,
  });
  if (!response.ok) throw new Error("Could not save booking draft.");
  return response.json();
}

export function useBookingDraft<T extends object>(
  fields: T,
  restore: (fields: Partial<T>) => void,
  completed: boolean,
  bindAccount: boolean,
  isConfirmationReload: () => boolean,
) {
  const [status, setStatus] = useState<"loading" | "saved" | "saving" | "error">("loading");
  const initialized = useRef(false);
  const opening = useRef<ReturnType<typeof writeBookingDraft> | null>(null);
  const restoreRef = useRef(restore);
  const isConfirmationReloadRef = useRef(isConfirmationReload);
  const revision = useRef(0);
  const lastSaved = useRef("");
  const writes = useRef(Promise.resolve());
  const payload = JSON.stringify({ fields, bindAccount });
  const loading = status === "loading";

  useEffect(() => {
    if (isConfirmationReloadRef.current()) return;
    let active = true;
    opening.current ??= writeBookingDraft({}, true);
    opening.current.then((draft) => {
      if (!active) return;
      restoreRef.current(draft.fields ?? {});
      revision.current = draft.revision;
      initialized.current = true;
      setStatus("saved");
    }).catch(() => { if (active) setStatus("error"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!initialized.current || completed || payload === lastSaved.current) return;
    let active = true;
    const save = (keepalive = false) => {
      writes.current = writes.current.then(async () => {
        if (payload === lastSaved.current) return;
        try {
          const saved = await writeBookingDraft({ ...JSON.parse(payload), revision: revision.current }, keepalive);
          revision.current = saved.revision;
          lastSaved.current = payload;
          if (active) setStatus("saved");
        } catch {
          if (active) setStatus("error");
        }
      });
    };
    setStatus("saving");
    const timer = window.setTimeout(() => save(), 350);
    const flush = () => save(true);
    const reconnect = () => save();
    window.addEventListener("pagehide", flush);
    window.addEventListener("online", reconnect);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", reconnect);
    };
  }, [payload, completed, loading]);

  useEffect(() => {
    if (!completed || !initialized.current) return;
    void writes.current.then(() => writeBookingDraft({
      ...JSON.parse(payload), completed: true, revision: revision.current,
    }, true))
      .catch(() => setStatus("error"));
  }, [completed, payload]);

  return status;
}
