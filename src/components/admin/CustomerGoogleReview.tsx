"use client";

import React, { useEffect, useId, useState } from "react";

export function CustomerGoogleReview({
  customerId,
  preview,
}: {
  customerId: string;
  preview: boolean;
}) {
  const url = `/api/admin/customers/${customerId}/google-review`;
  const descriptionId = useId();
  const [reviewed, setReviewed] = useState<boolean | null>(preview ? false : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (preview) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as { reviewed: boolean };
        setReviewed(body.reviewed);
      } catch {
        if (!controller.signal.aborted) {
          setError("Could not load the Google review status. Reopen this record to retry.");
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [url, preview]);

  async function save(nextReviewed: boolean) {
    if (preview) {
      setReviewed(nextReviewed);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewed: nextReviewed }),
      });
      if (!response.ok) throw new Error();
      setReviewed(nextReviewed);
    } catch {
      setError("Could not save the Google review status. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-4">
      <label className="inline-flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={reviewed === true}
          disabled={reviewed === null || saving}
          onChange={(event) => void save(event.currentTarget.checked)}
          aria-describedby={descriptionId}
          className="size-4 accent-gold-dark"
        />
        Already left a Google review
      </label>
      <p id={descriptionId} className="text-sm text-text-muted" role="status">
        {saving
          ? "Saving…"
          : reviewed === null && !error
            ? "Loading Google review status…"
            : reviewed
              ? "The next-day follow-up and review request text will be skipped."
              : "Check this box to skip the next-day follow-up and review request text."}
      </p>
      {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
    </div>
  );
}
